import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable, PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { DownloadQueue } from '../src/downloads.js';
import { WORK_FOLDER, WORK_ORPHAN_GRACE_MS, ensureWorkFolder, placeWork, removeJobWork } from '../src/leftovers.js';

// 0.22.5: while a download runs, the download folder shows finished files only. Everything unfinished (half files, checkpoints, HLS pieces,
// yt-dlp stage, merge parts) lives in the hidden work folder of the same folder and is renamed into place when the file is complete.
const data = Buffer.alloc(3 * 1024 * 1024); for (let i = 0; i < data.length; i++) data[i] = (i * 31 + (i >> 8)) & 255;
const HOST = 'https://files.example.org';
const visible = dir => fs.readdirSync(dir).filter(name => name !== WORK_FOLDER).sort();
const workOf = dir => { try { return fs.readdirSync(path.join(dir, WORK_FOLDER)).sort(); } catch { return []; } };
async function until(check, what) { for (let i = 0; i < 800; i++) { if (check()) return; await wait(10); } throw new Error(`timeout: ${what}`); }
const idle = queue => until(() => !queue.active.size && !queue.jobs.some(job => ['queued', 'running'].includes(job.status)), 'queue idle');

// A byte-range source. With `hold`, every block but the first stops half way until the gate opens (or the download is aborted).
function source({ hold = null, requests = [], bytes = data } = {}) {
  const rangeRequest = async (url, signal, headers) => {
    signal?.throwIfAborted(); requests.push(headers.Range);
    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range); const start = Number(first), end = Number(last);
    const half = start + Math.max(1, Math.floor((end - start + 1) / 2));
    async function* body() {
      if (!hold || start === 0 || end === start || hold.open) { yield bytes.subarray(start, end + 1); return; }
      yield bytes.subarray(start, half);
      await new Promise((resolve, reject) => { hold.waiters.push(resolve); signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }); });
      yield bytes.subarray(half, end + 1);
    }
    return { response: Object.assign(Readable.from(body()), { statusCode: 206, headers: { 'content-range': `bytes ${start}-${end}/${bytes.length}`, 'content-length': String(end - start + 1), 'content-type': 'application/octet-stream', etag: '"v1"' } }), url: new URL(url) };
  };
  return { rangeRequest };
}
const gate = () => ({ open: false, waiters: [], release() { this.open = true; this.waiters.splice(0).forEach(resolve => resolve()); } });

function open(t, root, extra = {}) {
  fs.mkdirSync(root, { recursive: true });
  for (const name of ['yt-dlp.exe', 'ffmpeg.exe', 'ffprobe.exe']) fs.writeFileSync(path.join(root, name), 'test-double');
  const queue = new DownloadQueue({ directory: path.join(root, 'downloads'), stateFile: path.join(root, 'queue.json'), toolsDirectory: root, mediaVerifier: async () => ({ height: 720, width: 1280, audio: true }), ...extra });
  t.after(async () => { queue.stop(); await until(() => !queue.active.size, 'drain').catch(() => {}); });
  return queue;
}
const tempRoot = t => { const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hypernab-work-test-')); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; };

test('direct parallel download: only the hidden work folder next to nothing during the download, only the finished file after it', async t => {
  const hold = gate(), queue = open(t, tempRoot(t), source({ hold }));
  const id = queue.add({ url: `${HOST}/a.bin`, engine: 'direct', title: 'A' });
  await until(() => workOf(queue.directory).some(n => n.endsWith('.ranges.json')), 'checkpoint in the work folder');
  assert.deepEqual(visible(queue.directory), [], 'nothing but the hidden folder is in the download folder while it downloads');
  assert.ok(workOf(queue.directory).some(n => n.endsWith('.parallel.part')) && workOf(queue.directory).some(n => n.endsWith('.ranges.json')));
  hold.release(); await idle(queue);
  const job = queue.jobs.find(j => j.id === id); assert.equal(job.status, 'completed', job.error);
  assert.deepEqual(visible(queue.directory), [job.file]); assert.deepEqual(fs.readFileSync(path.join(queue.directory, job.file)), data);
  assert.equal(fs.existsSync(path.join(queue.directory, WORK_FOLDER)), false, 'the empty work folder is removed with the last job in it');
});

test('direct single connection (no ranges): the half file is in the work folder, the final file is published when complete', async t => {
  const hold = gate();
  const queue = open(t, tempRoot(t), {
    rangeRequest: async () => ({ response: Object.assign(Readable.from([]), { statusCode: 200, headers: {} }) }),
    remoteOpener: async (url, signal) => ({ response: Object.assign(Readable.from((async function* () { yield data.subarray(0, 1000); if (!hold.open) await new Promise(resolve => hold.waiters.push(resolve)); yield data.subarray(1000, 5000); })()), { headers: { 'content-type': 'application/pdf', 'content-length': '5000' } }), url: new URL(url) })
  });
  queue.add({ url: `${HOST}/b.pdf`, engine: 'direct', title: 'B' });
  await until(() => workOf(queue.directory).some(n => n.endsWith('.pdf.part') && fs.statSync(path.join(queue.directory, WORK_FOLDER, n)).size >= 1000), 'half file in the work folder');
  assert.deepEqual(visible(queue.directory), []);
  hold.release(); await idle(queue);
  const job = queue.jobs[0]; assert.equal(job.status, 'completed', job.error);
  assert.deepEqual(visible(queue.directory), [job.file]); assert.deepEqual(fs.readFileSync(path.join(queue.directory, job.file)), data.subarray(0, 5000));
  assert.deepEqual(workOf(queue.directory), []);
});

test('pause keeps the half file in the work folder, resume continues from it (bytes reused) and the file is exact', async t => {
  const hold = gate(), requests = [], queue = open(t, tempRoot(t), source({ hold, requests }));
  const id = queue.add({ url: `${HOST}/p.bin`, engine: 'direct', title: 'P' });
  await until(() => workOf(queue.directory).some(n => n.endsWith('.ranges.json') && JSON.parse(fs.readFileSync(path.join(queue.directory, WORK_FOLDER, n), 'utf8')).completed.length > 0), 'a committed block');
  queue.pause(id); await until(() => !queue.active.size, 'paused');
  assert.deepEqual(visible(queue.directory), []); assert.ok(workOf(queue.directory).length >= 2, 'the work folder keeps the half file and its checkpoint');
  hold.release(); queue.resume(id); await idle(queue);
  const job = queue.jobs[0]; assert.equal(job.status, 'completed', job.error); assert.ok(job.transfer.resumedBytes > 0);
  assert.deepEqual(fs.readFileSync(path.join(queue.directory, job.file)), data); assert.deepEqual(visible(queue.directory), [job.file]);
});

test('separate video and sound: stream files, half files and the merge part are in the work folder; the folder shows the finished file only', async t => {
  const info = host => ({ url: `https://${host}/video.mp4`, protocol: 'https', ext: 'mp4', format_id: host, title: 'Split', duration: 10, vcodec: 'h264', acodec: 'aac' });
  const seen = [];
  const queue = open(t, tempRoot(t), {
    infoExtractor: async () => ({ title: 'Split video', duration: 10, requested_formats: [{ ...info('video.example.org'), acodec: 'none', format_id: 'v' }, { ...info('audio.example.org'), vcodec: 'none', ext: 'm4a', format_id: 'a' }] }),
    ...source(),
    mediaMerger: async (files, output) => {
      seen.push({ visible: visible(queue.directory), inWork: files.every(file => path.dirname(file) === path.join(queue.directory, WORK_FOLDER)), output: path.dirname(output) });
      fs.writeFileSync(output, 'merged bytes');
    }
  });
  queue.add({ url: `${HOST}/split`, engine: 'extractor' }); await idle(queue);
  const job = queue.jobs[0]; assert.equal(job.status, 'completed', job.error);
  assert.deepEqual(seen, [{ visible: [], inWork: true, output: path.join(queue.directory, WORK_FOLDER) }]);
  assert.deepEqual(visible(queue.directory), [job.file]); assert.equal(fs.readFileSync(path.join(queue.directory, job.file), 'utf8'), 'merged bytes'); assert.deepEqual(workOf(queue.directory), []);
});

test('HLS: the piece folder is in the work folder; the finished file is published after the check', async t => {
  const hold = gate(), root = tempRoot(t), listing = [];
  const queue = open(t, root, {
    rangeRequest: async url => {
      const index = Number(/(\d+)\.ts$/.exec(url)[1]);
      if (index === 2 && !hold.open) await new Promise(resolve => hold.waiters.push(resolve));
      return { response: Object.assign(Readable.from([Buffer.alloc(20000, 3)]), { statusCode: 200, headers: { 'content-length': '20000', 'content-type': 'video/mp2t' } }) };
    },
    processSpawner: (_exe, args) => { const child = new EventEmitter(); child.stderr = new PassThrough(); setImmediate(() => { fs.writeFileSync(args.at(-1), 'merged'); child.emit('close', 0); }); return child; }
  });
  const job = { id: randomUUID(), status: 'running', title: 'Clip', directory: queue.directory, headers: {}, url: 'https://cdn.example.org/list.m3u8', kind: 'video' };
  queue.jobs.push(job); fs.mkdirSync(queue.directory, { recursive: true });
  const playlist = { variants: [], live: false, map: null, segments: [0, 1, 2, 3].map(i => ({ url: `https://cdn.example.org/seg/${i}.ts`, duration: 2 })) };
  const run = queue.transferHls(job, { hlsPlaylist: playlist, url: job.url, duration: 8, vcodec: 'h264', acodec: 'aac' }, new AbortController().signal);
  await until(() => workOf(queue.directory).includes(`hls-${job.id}`), 'piece folder in the work folder');
  listing.push(visible(queue.directory)); assert.deepEqual(listing[0], [], 'no piece folder in the download folder');
  hold.release(); await run;
  assert.deepEqual(visible(queue.directory), [`${job.id}-Clip.mp4`]); assert.deepEqual(workOf(queue.directory), []);
});

test('yt-dlp: its stage folder (all .part/.ytdl/.fNNN intermediates) is made inside the work folder via -o; the folder shows the finished file only', async t => {
  const calls = [];
  const spawner = (_command, args) => {
    const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    setImmediate(() => {
      const output = path.join(path.dirname(args[args.indexOf('-o') + 1]), 'payload.mp4');
      fs.writeFileSync(`${output}.part`, 'half'); // an intermediate while it runs
      calls.push({ args, stage: path.dirname(output), visible: visible(queue.directory) });
      fs.rmSync(`${output}.part`); fs.writeFileSync(output, 'native-bytes');
      child.stdout.end(`HYPERNAB_FILE:${JSON.stringify(output)}\n`); child.stderr.end(); setImmediate(() => child.emit('close', 0));
    });
    return child;
  };
  const queue = open(t, tempRoot(t), { autoRetries: 0, processSpawner: spawner, infoExtractor: async () => ({ title: 'Nat', duration: 10, protocol: 'http_dash_segments', requested_formats: [{ format_id: '137', filesize: 1000, url: 'https://cdn.example.org/v' }] }) });
  const id = queue.add({ url: `${HOST}/watch`, engine: 'extractor' }); await idle(queue);
  const job = queue.jobs.find(j => j.id === id); assert.equal(job.status, 'completed', job.error);
  assert.equal(calls.length, 1); assert.equal(calls[0].stage, path.join(queue.directory, WORK_FOLDER, `${id}.native-stage`));
  assert.deepEqual(calls[0].visible, [], 'yt-dlp left nothing in the download folder while it ran');
  assert.ok(!calls[0].args.includes('--paths') && !calls[0].args.includes('--no-part'));
  assert.deepEqual(visible(queue.directory), [job.file]); assert.deepEqual(workOf(queue.directory), []);
});

test('sorted into type folders: each folder gets its own hidden work folder; the root and the type folder show finished files only', async t => {
  const hold = gate(), queue = open(t, tempRoot(t), source({ hold }));
  queue.setSettings({ sortByType: true });
  const id = queue.add({ url: `${HOST}/s.bin`, engine: 'direct', title: 'S', fileName: 'report.pdf', kind: 'file' });
  const job = queue.jobs.find(j => j.id === id), folder = job.directory;
  assert.notEqual(path.resolve(folder), path.resolve(queue.directory));
  await until(() => workOf(folder).some(n => n.endsWith('.ranges.json')), 'checkpoint in the type folder\'s work folder');
  assert.deepEqual(visible(folder), []); assert.ok(!fs.existsSync(path.join(queue.directory, WORK_FOLDER)), 'the root has no work folder');
  hold.release(); await idle(queue);
  assert.equal(job.status, 'completed', job.error); assert.deepEqual(visible(folder), [job.file]); assert.deepEqual(visible(queue.directory), [path.basename(folder)]);
});

// ---- Older versions left half files next to the download ----
async function interrupted(t) {
  const root = tempRoot(t), hold = gate(), first = open(t, root, source({ hold }));
  const id = first.add({ url: `${HOST}/m.bin`, engine: 'direct', title: 'M' });
  await until(() => workOf(first.directory).some(n => n.endsWith('.ranges.json') && JSON.parse(fs.readFileSync(path.join(first.directory, WORK_FOLDER, n), 'utf8')).completed.length > 0), 'a committed block');
  first.pause(id); await until(() => !first.active.size, 'paused'); first.save(); first.stop();
  // what version 0.22.4 would have left: the half file and its checkpoint next to the download, a paused job
  const dir = first.directory, work = path.join(dir, WORK_FOLDER), moved = fs.readdirSync(work);
  for (const name of moved) fs.renameSync(path.join(work, name), path.join(dir, name));
  fs.rmdirSync(work);
  return { root, dir, id, moved };
}

test('migration: a paused job with half file + checkpoint next to the download resumes (bytes reused), completes byte-exact, and ends with the file only', async t => {
  const { root, dir, id, moved } = await interrupted(t);
  const requests = [], queue = open(t, root, source({ requests }));
  assert.equal(queue.jobs[0].status, 'paused'); assert.deepEqual(visible(dir).sort(), [...moved].sort());
  queue.resume(id); await idle(queue);
  const job = queue.jobs[0]; assert.equal(job.status, 'completed', job.error); assert.ok(job.transfer.resumedBytes > 0, 'resumed bytes survive the move');
  assert.deepEqual(fs.readFileSync(path.join(dir, job.file)), data); assert.deepEqual(visible(dir), [job.file]); assert.deepEqual(workOf(dir), []);
});

test('migration at start: moveLegacyWork() renames old half files into the work folder (nothing deleted), then the job resumes from there', async t => {
  const { root, dir, id, moved } = await interrupted(t);
  const queue = open(t, root, source());
  const before = Object.fromEntries(moved.map(name => [name, fs.readFileSync(path.join(dir, name)).toString('hex')]));
  queue.moveLegacyWork();
  assert.deepEqual(visible(dir), []); assert.deepEqual(workOf(dir), [...moved].sort());
  for (const name of moved) assert.equal(fs.readFileSync(path.join(dir, WORK_FOLDER, name)).toString('hex'), before[name], 'byte for byte the same');
  queue.resume(id); await idle(queue);
  const job = queue.jobs[0]; assert.equal(job.status, 'completed', job.error); assert.ok(job.transfer.resumedBytes > 0); assert.deepEqual(fs.readFileSync(path.join(dir, job.file)), data);
});

test('migration failure (a rename throws): everything goes back, the job resumes from the old place, no bytes lost', async t => {
  const { root, dir, id, moved } = await interrupted(t);
  const real = fs.renameSync; let failed = 0;
  fs.renameSync = (from, to) => { if (String(to).includes(WORK_FOLDER) && String(to).endsWith('.ranges.json') && !String(to).includes('.previous-')) { failed++; throw Object.assign(new Error('simulated'), { code: 'EPERM' }); } return real(from, to); };
  t.after(() => { fs.renameSync = real; });
  const queue = open(t, root, source());
  assert.equal(queue.moveLegacyWork(), 0);
  assert.ok(failed > 0); assert.deepEqual(visible(dir).sort(), [...moved].sort(), 'the half file was moved back'); assert.deepEqual(workOf(dir), []);
  queue.resume(id); await idle(queue);
  fs.renameSync = real;
  const job = queue.jobs[0]; assert.equal(job.status, 'completed', job.error); assert.ok(job.transfer.resumedBytes > 0, 'resumed from the old place');
  assert.deepEqual(fs.readFileSync(path.join(dir, job.file)), data); assert.deepEqual(visible(dir), [job.file]);
});

test('work folder cannot be made (a file has its name): the download works where it always did and completes', async t => {
  const hold = gate(), root = tempRoot(t), queue = open(t, root, source({ hold }));
  fs.mkdirSync(queue.directory, { recursive: true }); fs.writeFileSync(path.join(queue.directory, WORK_FOLDER), 'in the way');
  assert.equal(ensureWorkFolder(queue.directory), null); assert.equal(placeWork(queue.directory, ['x']), queue.directory);
  queue.add({ url: `${HOST}/f.bin`, engine: 'direct', title: 'F' });
  await until(() => fs.readdirSync(queue.directory).some(n => n.endsWith('.ranges.json')), 'checkpoint next to the download (today\'s place)');
  hold.release(); await idle(queue);
  const job = queue.jobs[0]; assert.equal(job.status, 'completed', job.error); assert.deepEqual(fs.readFileSync(path.join(queue.directory, job.file)), data);
  assert.equal(fs.readFileSync(path.join(queue.directory, WORK_FOLDER), 'utf8'), 'in the way', 'the thing in the way is never touched');
});

test('the work folder gets the Windows hidden attribute; a path that would get too long keeps today\'s place', async t => {
  const root = tempRoot(t), folder = ensureWorkFolder(root);
  assert.equal(folder, path.join(root, WORK_FOLDER));
  if (process.platform === 'win32') { // set by a background process
    for (let i = 0; i < 200 && !/\bH\b/.test(spawnSync('attrib', [folder], { encoding: 'utf8' }).stdout); i++) await wait(25);
    assert.match(spawnSync('attrib', [folder], { encoding: 'utf8' }).stdout, /\bH\b/);
  }
  assert.equal(placeWork(root, ['a'.repeat(250)]), root);
  assert.equal(placeWork(root, ['short.part']), folder);
});

// ---- cancel / remove: only that job's files ----
test('cancel deletes that job\'s files in the work folder (and its hls-<id> folder, links not followed); other jobs and unknown files stay', async t => {
  const queue = open(t, tempRoot(t)), dir = queue.directory, work = path.join(dir, WORK_FOLDER); fs.mkdirSync(work, { recursive: true });
  const mine = randomUUID(), other = randomUUID(), outside = fs.mkdtempSync(path.join(os.tmpdir(), 'hypernab-outside-')); t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  fs.writeFileSync(path.join(outside, 'precious.bin'), 'keep');
  const make = id => { for (const n of [`${id}-F.mp4.parallel.part`, `${id}-F.mp4.ranges.json`, `${id}-F.mp4.parallel.part.previous-${randomUUID()}`, `${id}.stream-0.mp4`]) fs.writeFileSync(path.join(work, n), 'half'); fs.mkdirSync(path.join(work, `hls-${id}`)); fs.writeFileSync(path.join(work, `hls-${id}`, '0-0.ts'), 'piece'); fs.mkdirSync(path.join(work, `${id}.native-stage`)); fs.writeFileSync(path.join(work, `${id}.native-stage`, 'payload.mp4.part'), 'half'); };
  make(mine); make(other); fs.writeFileSync(path.join(work, 'unknown.txt'), 'mine'); fs.mkdirSync(path.join(dir, `hls-${mine}`)); fs.writeFileSync(path.join(dir, `hls-${mine}`, '0-0.ts'), 'old place piece');
  try { fs.symlinkSync(outside, path.join(work, `hls-${mine}`, 'link'), 'junction'); } catch { /* not permitted here */ }
  const a = { id: mine, url: 'https://example.com/a.mp4', engine: 'direct', title: 'T', status: 'paused', received: 5, speed: 0 }, b = { ...a, id: other };
  queue.jobs = [a, b];
  queue.cancel(mine);
  assert.deepEqual(workOf(dir).filter(n => n.startsWith(mine) || n === `hls-${mine}`), []); assert.equal(fs.existsSync(path.join(dir, `hls-${mine}`)), false, 'old-place hls folder goes too');
  assert.equal(workOf(dir).filter(n => n.startsWith(other) || n === `hls-${other}`).length, 6, 'the other job keeps its 4 files, its hls folder and its stage');
  assert.ok(fs.existsSync(path.join(work, 'unknown.txt'))); assert.equal(fs.readFileSync(path.join(outside, 'precious.bin'), 'utf8'), 'keep', 'a link inside the folder is never followed');
});

test('removing an unfinished (cancelled) job from the list deletes its work-folder files; a paused job keeps them', t => {
  const queue = open(t, tempRoot(t)), dir = queue.directory, work = path.join(dir, WORK_FOLDER); fs.mkdirSync(work, { recursive: true });
  const gone = randomUUID(), kept = randomUUID(); queue.jobs = [{ id: gone, url: 'https://example.com/a', engine: 'direct', title: 'T', status: 'cancelled', received: 0, speed: 0 }, { id: kept, url: 'https://example.com/b', engine: 'direct', title: 'T', status: 'paused', received: 9, speed: 0 }];
  for (const id of [gone, kept]) { fs.writeFileSync(path.join(work, `${id}-F.mp4.ranges.json`), 'x'); fs.mkdirSync(path.join(work, `hls-${id}`)); }
  assert.deepEqual(queue.clearFinished().removedIds, [gone]);
  assert.deepEqual(workOf(dir), [`${kept}-F.mp4.ranges.json`, `hls-${kept}`].sort());
  // removeJobWork never reaches outside the exact id
  removeJobWork(dir, 'not-an-id'); removeJobWork('relative', kept); assert.equal(workOf(dir).length, 2);
});

// ---- start-up sweep of the work folder ----
test('sweep: orphan half files in the work folder go after 7 days (exact names, plain files); the download folder and direct .part are never swept', async t => {
  const queue = open(t, tempRoot(t)), dir = queue.directory, work = path.join(dir, WORK_FOLDER); fs.mkdirSync(work, { recursive: true });
  const orphan = randomUUID(), paused = randomUUID(), done = randomUUID();
  queue.jobs = [{ id: paused, status: 'paused', directory: dir, title: 'p', url: 'https://e.org/p' }, { id: done, status: 'completed', directory: dir, title: 'd', url: 'https://e.org/d', file: 'd.mp4' }];
  const w = name => { const file = path.join(work, name); fs.writeFileSync(file, 'half'); return file; };
  const swept = [w(`${orphan}-A.mp4.parallel.part`), w(`${orphan}-A.mp4.ranges.json`), w(`${orphan}-A.mp4.ranges.json.tmp`), w(`${orphan}-A.merge.part.mp4`), w(`${orphan}.stream-0.mp4`), w(`${done}-D.mp4.parallel.part`)];
  const stays = [w(`${paused}-P.mp4.parallel.part`), w(`${orphan}-A.mp4.part`), w('random.parallel.part'), w(`${orphan}-A.mp4.parallel.partial`)];
  fs.mkdirSync(path.join(work, `hls-${orphan}`)); fs.mkdirSync(path.join(work, `${orphan}.native-stage`));
  const inDownloads = [path.join(dir, `${orphan}-B.mp4.parallel.part`), path.join(dir, `${orphan}-B.mp4.ranges.json`), path.join(dir, `${orphan}-B.mp4.part`)]; for (const f of inDownloads) fs.writeFileSync(f, 'old');
  let result = await queue.sweepLeftovers();
  assert.deepEqual(swept.filter(f => !fs.existsSync(f)), [swept[5]], 'only the finished job\'s part goes at once; young orphans stay'); assert.equal(result.failed, 0);
  queue.leftoverFinder().clock = () => Date.now() + WORK_ORPHAN_GRACE_MS + 1000;
  result = await queue.sweepLeftovers();
  for (const f of swept) assert.equal(fs.existsSync(f), false, f);
  for (const f of [...stays, ...inDownloads, path.join(work, `hls-${orphan}`), path.join(work, `${orphan}.native-stage`)]) assert.ok(fs.existsSync(f), f);
});
