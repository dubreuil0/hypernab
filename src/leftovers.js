import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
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
// Unfinished work of a job inside the work folder (0.22.5): plain files only; folders (HLS pieces, yt-dlp stage) and single-connection `.part` are never swept.
export const WORK_PATTERN = new RegExp(`^(${UUID})[-.].+\\.(?:parallel\\.part|ranges\\.json(?:\\.tmp)?|merge\\.part\\.[a-z0-9]{1,10}|subtitles\\.part\\.[a-z0-9]{1,10})$|^(${UUID})\\.stream-\\d+\\.[a-z0-9]{1,10}$`, 'i');
export const ORPHAN_GRACE_MS = 24 * 60 * 60 * 1000;
export const WORK_ORPHAN_GRACE_MS = 7 * 24 * 60 * 60 * 1000;
const FINISHED = 'completed';
const MAX_PATH_SAFE = 240; // the work folder adds 15 characters to every path; a very long path keeps today's place

// Windows hidden attribute; a failure is ignored (the folder just stays visible). Started in the background: waiting for it would stall the
// engine for ~20 ms every time a download makes the folder (the folder is hidden a moment later, before anything is large in it).
export function hideFolder(folder) {
  if (process.platform !== 'win32') return;
  try {
    const child = spawn(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'attrib.exe'), ['+h', folder], { windowsHide: true, stdio: 'ignore' });
    child.on('error', () => {}); child.unref();
  } catch { /* stays visible */ }
}

/** The hidden work folder of a download folder, made (and hidden) when needed. null when it cannot be made: the caller keeps today's place. */
export function ensureWorkFolder(directory) {
  try {
    const folder = path.join(directory, WORK_FOLDER), fresh = !fs.existsSync(folder);
    fs.mkdirSync(folder, { recursive: true });
    if (!fs.statSync(folder).isDirectory()) return null;
    if (fresh) hideFolder(folder);
    return folder;
  } catch { return null; }
}

// Renames the files of one group (e.g. a half file and its checkpoint) from `from` to `to`, all or none. A name already in `to` stays
// (the newer place wins). On any error what was moved goes back and false is returned: the caller then keeps working in `from`. Never deletes.
function moveGroup(from, to, names) {
  const done = [];
  try {
    for (const name of names) {
      if (!fs.existsSync(path.join(from, name)) || fs.existsSync(path.join(to, name))) continue;
      fs.renameSync(path.join(from, name), path.join(to, name)); done.push(name);
    }
    return true;
  } catch {
    for (const name of done.reverse()) { try { fs.renameSync(path.join(to, name), path.join(from, name)); } catch { /* stays in the work folder */ } }
    return false;
  }
}

/** Where a download keeps the unfinished files called `names` (one group that belongs together): the hidden work folder of `directory`, with
 *  files an earlier version left next to the download renamed in (same volume). Answers `directory` itself (today's place) when the work folder
 *  cannot be made, the path would get too long, or an old file could not be moved: a download never fails because of this.
 *  `deepest` = the longest name the tool makes INSIDE a folder of `names`. Never call it for files a running job has open. */
export function placeWork(directory, names, { deepest = 0 } = {}) {
  const work = ensureWorkFolder(directory);
  if (!work) return directory;
  if (path.join(work, '').length + Math.max(0, ...names.map(name => name.length)) + deepest > MAX_PATH_SAFE) return directory;
  return moveGroup(directory, work, names) ? work : directory;
}

/** Moves a half file (or its checkpoint) into the hidden work folder of its own folder. Returns the new path. Never loses the file: if the
 *  work folder cannot be made, it is renamed next to the original (the old behaviour; the start-up sweep still finds it). */
export function setAside(file) {
  const name = `${path.basename(file)}.previous-${randomUUID()}`;
  try {
    const own = path.dirname(file), folder = path.basename(own) === WORK_FOLDER ? own : ensureWorkFolder(own);
    if (!folder) throw new Error('no work folder');
    const target = path.join(folder, name);
    fs.renameSync(file, target); return target;
  } catch {
    const target = path.join(path.dirname(file), name);
    fs.renameSync(file, target); return target;
  }
}

const plainFile = stat => stat.isFile() && !stat.isSymbolicLink();
export const dropFolderIfEmpty = folder => { try { fs.rmdirSync(folder); } catch { /* not empty, or not there */ } };
const JOB_ID = /^[0-9a-f-]{36}$/;

/** Deletes everything ONE job left in the work folder of `directory`: unfinished files, folders (HLS pieces, yt-dlp stage), set-aside parts.
 *  Exact job id only (`<id>-…`, `<id>.…`, `hls-<id>`); links are removed as links, never followed. */
export function removeJobWork(directory, jobId, { dropEmpty = true } = {}) {
  const id = String(jobId).toLowerCase();
  if (typeof directory !== 'string' || !path.isAbsolute(directory) || !JOB_ID.test(id)) return;
  const work = path.join(directory, WORK_FOLDER);
  let names; try { names = fs.readdirSync(work); } catch { return; }
  for (const name of names) {
    const lower = name.toLowerCase();
    if (!(lower.startsWith(`${id}-`) || lower.startsWith(`${id}.`) || lower === `hls-${id}`)) continue;
    removeNoFollow(path.join(work, name));
  }
  if (dropEmpty) dropFolderIfEmpty(work);
}

/** Removes a file or a folder tree without following links (a link or junction is unlinked, its target stays). Best effort. */
export function removeNoFollow(target) {
  try {
    const stat = fs.lstatSync(target);
    if (stat.isDirectory() && !stat.isSymbolicLink()) {
      for (const name of fs.readdirSync(target)) removeNoFollow(path.join(target, name));
      fs.rmdirSync(target);
    } else if (stat.isSymbolicLink()) { try { fs.unlinkSync(target); } catch { fs.rmdirSync(target); } } // a junction is a link to a folder: only the link goes
    else fs.unlinkSync(target);
  } catch { /* in use: the next start removes it */ }
}

/** Deletes the set-aside parts of ONE job (exact id prefix) in its folder and in the work folder. Sync, best effort, never throws. Returns the bytes freed. */
export function removeSetAside(directory, jobId, { dropEmpty = true } = {}) {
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
  if (dropEmpty) dropFolderIfEmpty(work);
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
          const unfinished = !match && folder !== directory ? WORK_PATTERN.exec(name) : null; // unfinished work: the work folder only, never the download folder
          if (!match && !unfinished) continue;
          const file = path.join(folder, name);
          let stat; try { stat = await fs.promises.lstat(file); } catch { continue; }
          if (!plainFile(stat)) continue; // no folders, links or junctions
          candidates.push({ file, size: stat.size, mtimeMs: stat.mtimeMs, changedMs: Math.max(stat.mtimeMs, stat.ctimeMs), id: ((match || unfinished)[1] || unfinished[2]).toLowerCase(), old: folder === directory, unfinished: Boolean(unfinished) }); // old = next to the downloads, where versions before 0.22.2 left them
        }
      }
    }
    const inHistory = candidates.length ? finished([...new Set(candidates.map(c => c.id))]) : new Set();
    const now = this.clock(), eligible = [], orphans = [];
    for (const c of candidates) {
      const own = statuses.get(c.id);
      if (own) { if (own.size === 1 && own.has(FINISHED)) eligible.push(c); continue; } // a queue job decides alone: any other state keeps the file
      if (inHistory.has(c.id)) eligible.push(c);
      else if (now - c.changedMs >= (c.unfinished ? WORK_ORPHAN_GRACE_MS : ORPHAN_GRACE_MS)) orphans.push(c); // belongs to nothing we know, and untouched for 24 hours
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
    const busy = this.source().busy || (() => false);
    for (const folder of work) if (!busy(path.dirname(folder))) dropFolderIfEmpty(folder); // a download of that folder may be about to use it
    return { deleted, bytes, orphans: orphaned, oldBytes, failed };
  }
}
