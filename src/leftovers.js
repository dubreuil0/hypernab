import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';

// Set-aside parts. When a resume cannot be trusted (one byte differs), the half file is not reused: it is put into a hidden work folder
// inside the SAME download folder (same volume, so a cheap rename) as `<jobId>-<name>.parallel.part.previous-<uuid>` (or `.ranges.json.previous-<uuid>`)
// and the download starts again. Versions before 0.22.2 left these next to the download and never removed them.
// They are removed by the program, never by the user:
//   - a job's own parts: when it completed and verified, when it is cancelled, when an unfinished job is removed from the list;
//   - at every engine start (Leftovers.sweep): parts of finished downloads (finished history or a completed queue job), and parts of
//     jobs that exist nowhere (queue or history) once they have not changed for 24 hours (another instance may share the folder).
// Only exact names, plain files (lstat; no links, no folders), non-recursive. Finished files, .part / .ranges.json of any job are never touched.
export const WORK_FOLDER = '.hypernab-work';
const UUID = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const LEFTOVER_PATTERN = new RegExp(`^(${UUID})-.+\\.previous-${UUID}$`, 'i');
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;
const FINISHED = 'completed';

// Windows hidden attribute; a failure is ignored (the folder just stays visible).
function hideFolder(folder) {
  if (process.platform !== 'win32') return;
  try { spawnSync(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'attrib.exe'), ['+h', folder], { windowsHide: true, timeout: 5000, stdio: 'ignore' }); } catch { /* stays visible */ }
}

/** Moves a half file (or its checkpoint) into the hidden work folder of its own folder. Returns the new path. Never loses the file: if the
 *  work folder cannot be made, it is renamed next to the original (the old behaviour; the start-up sweep still finds it). */
export function setAside(file) {
  const name = `${path.basename(file)}.previous-${randomUUID()}`;
  try {
    const folder = path.join(path.dirname(file), WORK_FOLDER), fresh = !fs.existsSync(folder);
    fs.mkdirSync(folder, { recursive: true });
    if (fresh) hideFolder(folder);
    const target = path.join(folder, name);
    fs.renameSync(file, target); return target;
  } catch {
    const target = path.join(path.dirname(file), name);
    fs.renameSync(file, target); return target;
  }
}

const plainFile = stat => stat.isFile() && !stat.isSymbolicLink();
const dropFolderIfEmpty = folder => { try { fs.rmdirSync(folder); } catch { /* not empty, or not there */ } };

/** Deletes the set-aside parts of ONE job (exact id prefix) in its folder and in the work folder. Sync, best effort, never throws. Returns the bytes freed. */
export function removeSetAside(directory, jobId) {
  let bytes = 0; const id = String(jobId).toLowerCase();
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || !/^[0-9a-f-]{36}$/.test(id)) return 0;
  const work = path.join(directory, WORK_FOLDER);
  for (const folder of [directory, work]) {
    let names; try { names = fs.readdirSync(folder); } catch { continue; }
    for (const name of names) {
      const match = LEFTOVER_PATTERN.exec(name);
      if (!match || match[1].toLowerCase() !== id) continue;
      const file = path.join(folder, name);
      try { const stat = fs.lstatSync(file); if (!plainFile(stat)) continue; fs.unlinkSync(file); bytes += stat.size; } catch { /* in use: the next start removes it */ }
    }
  }
  dropFolderIfEmpty(work);
  return bytes;
}

export class Leftovers {
  // `source()` -> { directories, jobs: [{ id, status }], finished(ids) -> Set of lower-case ids in the finished history (may throw: then nothing is deleted) }.
  constructor(source, clock = Date.now) { this.source = source; this.clock = clock; }

  statuses(jobs) {
    const map = new Map();
    for (const job of jobs) { const id = String(job.id).toLowerCase(); (map.get(id) || map.set(id, new Set()).get(id)).add(job.status); }
    return map;
  }

  async collect() {
    const { directories, jobs, finished } = this.source();
    const statuses = this.statuses(jobs), seen = new Set(), folders = [];
    for (const directory of directories) {
      if (typeof directory !== 'string' || !path.isAbsolute(directory)) continue;
      const key = path.resolve(directory).toLowerCase();
      if (!seen.has(key)) { seen.add(key); folders.push(path.resolve(directory)); }
    }
    const candidates = [], work = [];
    for (const directory of folders) {
      for (const folder of [directory, path.join(directory, WORK_FOLDER)]) {
        let names;
        try { names = await fs.promises.readdir(folder); } catch { continue; }
        if (folder !== directory) work.push(folder);
        for (const name of names) {
          const match = LEFTOVER_PATTERN.exec(name);
          if (!match) continue;
          const file = path.join(folder, name);
          let stat; try { stat = await fs.promises.lstat(file); } catch { continue; }
          if (!plainFile(stat)) continue; // no folders, links or junctions
          candidates.push({ file, size: stat.size, mtimeMs: stat.mtimeMs, changedMs: Math.max(stat.mtimeMs, stat.ctimeMs), id: match[1].toLowerCase(), old: folder === directory }); // old = next to the downloads, where versions before 0.22.2 left them
        }
      }
    }
    const inHistory = candidates.length ? finished([...new Set(candidates.map(c => c.id))]) : new Set();
    const now = this.clock(), eligible = [], orphans = [];
    for (const c of candidates) {
      const own = statuses.get(c.id);
      if (own) { if (own.size === 1 && own.has(FINISHED)) eligible.push(c); continue; } // a queue job decides alone: any other state keeps the file
      if (inHistory.has(c.id)) eligible.push(c);
      else if (now - c.changedMs >= ORPHAN_GRACE_MS) orphans.push(c); // belongs to nothing we know, and untouched for 24 hours
    }
    return { eligible, orphans, work };
  }

  /** One pass. Returns { deleted, bytes, orphans, oldBytes, failed }: `orphans` counts the deleted files that belonged to no known job,
   *  `oldBytes` the bytes of finished downloads' files that an earlier version left next to the downloads (the only thing worth a notice). */
  async sweep() {
    const { eligible, orphans, work } = await this.collect();
    const live = this.statuses(this.source().jobs); // a job that started meanwhile keeps its files
    let deleted = 0, bytes = 0, failed = 0, orphaned = 0, oldBytes = 0;
    for (const item of [...eligible.map(i => [i, false]), ...orphans.map(i => [i, true])]) {
      const [file, isOrphan] = item, own = live.get(file.id);
      if (own && !(own.size === 1 && own.has(FINISHED))) continue;
      if (isOrphan && own) continue;
      try {
        const stat = await fs.promises.lstat(file.file);
        if (!plainFile(stat) || stat.size !== file.size || stat.mtimeMs !== file.mtimeMs) continue; // changed since it was listed
        await fs.promises.unlink(file.file);
        deleted++; bytes += file.size; if (isOrphan) orphaned++; else if (file.old) oldBytes += file.size;
      } catch (error) { if (error?.code !== 'ENOENT') failed++; }
    }
    for (const folder of work) dropFolderIfEmpty(folder);
    return { deleted, bytes, orphans: orphaned, oldBytes, failed };
  }
}
