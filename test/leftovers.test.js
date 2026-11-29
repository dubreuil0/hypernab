import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as delay } from 'node:timers/promises';
import { Readable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { DownloadQueue } from '../src/downloads.js';
import { LEFTOVER_PATTERN, WORK_FOLDER, ORPHAN_GRACE_MS, setAside, removeSetAside } from '../src/leftovers.js';

const temp = () => fs.mkdtempSync(path.join(process.env.LOCALAPPDATA, 'Temp/opencode/hypernab-leftovers-'));
function fixture(t, options = {}) {
  const root = temp(), downloads = path.join(root, 'downloads'); fs.mkdirSync(downloads);
  const queue = new DownloadQueue({ directory: downloads, stateFile: path.join(root, 'queue.json'), toolsDirectory: root, rangeRequest: async () => ({ response: Object.assign(Readable.from([]), { statusCode: 200, headers: {} }) }), ...options });
  t.after(async () => { queue.stop(); for (let i = 0; i < 100 && queue.active.size; i++) await delay(10); fs.rmSync(root, { recursive: true, force: true }); });
  return { root, downloads, work: path.join(downloads, WORK_FOLDER), queue };
}
const make = (folder, id, bytes = 10, name = 'film.mp4.parallel.part') => { fs.mkdirSync(folder, { recursive: true }); const file = path.join(folder, `${id}-${name}.previous-${randomUUID()}`); fs.writeFileSync(file, 'x'.repeat(bytes)); return file; };
const historyJob = (queue, directory, id = randomUUID()) => {
  queue.history.record([{ id, title: 'Film', status: 'completed', directory, file: `${id}-film.mp4`, total: 5, completedAt: '2026-10-28T10:00:00.000Z', createdAt: '2026-10-28T09:00:00.000Z', url: 'https://example.org/a' }]);
  return id;
};
const addJob = (queue, directory, status, extra = {}) => { const id = randomUUID(); queue.jobs.push({ id, status, directory, title: status, url: 'https://example.org/c', received: 0, ...extra }); return id; };
const later = (queue, ms) => { queue.leftoverFinder().clock = () => Date.now() + ms; }; // a clock far enough ahead for the 24 hour rule

test('pattern: only <jobId>-<name>.previous-<uuid>', () => {
  const id = randomUUID(), u = randomUUID();
  for (const name of [`${id}-a.mp4.parallel.part.previous-${u}`, `${id}-a.mp4.ranges.json.previous-${u}`, `${id.toUpperCase()}-x.previous-${u}`]) assert.ok(LEFTOVER_PATTERN.test(name), name);
  for (const name of [`${id}-a.mp4.previous-${u}.part`, `${id}-a.mp4.previous-x`, `${id}-a.mp4.previous-`, `${id}-a.mp4.previous${u}`, `a.mp4.previous-${u}`, `${id}.previous-${u}`, `${id}.native-stage.previous-${u}`, 'film.mp4.parallel.part', `${id}-film.mp4`, `${id}-a.mp4.previous-${u}x`]) assert.ok(!LEFTOVER_PATTERN.test(name), name);
});

test('set-aside goes to the hidden work folder of the same folder, byte for byte, with the same name', async t => {
  const { downloads, work } = fixture(t);
  const id = randomUUID(), half = path.join(downloads, `${id}-film.mp4.parallel.part`), checkpoint = path.join(downloads, `${id}-film.mp4.ranges.json`);
  fs.writeFileSync(half, Buffer.from([1, 2, 3, 255])); fs.writeFileSync(checkpoint, '{"identity":1}');
  const a = setAside(half), b = setAside(checkpoint);
  assert.ok(!fs.existsSync(half) && !fs.existsSync(checkpoint));
  assert.equal(path.dirname(a), work); assert.equal(path.dirname(b), work);
  assert.match(path.basename(a), new RegExp(`^${id}-film\\.mp4\\.parallel\\.part\\.previous-[0-9a-f-]{36}$`)); assert.ok(LEFTOVER_PATTERN.test(path.basename(b)));
  assert.deepEqual(fs.readFileSync(a), Buffer.from([1, 2, 3, 255])); assert.equal(fs.readFileSync(b, 'utf8'), '{"identity":1}');
  assert.equal(fs.readdirSync(downloads).filter(n => n.includes('.previous-')).length, 0);
  if (process.platform === 'win32') { // the attribute is set by a background process
    for (let i = 0; i < 200 && !/\bH\b/.test(spawnSync('attrib', [work], { encoding: 'utf8' }).stdout); i++) await delay(25);
    assert.match(spawnSync('attrib', [work], { encoding: 'utf8' }).stdout, /\bH\b/, 'the work folder carries the hidden attribute');
  }
});

test('a completed and verified job loses only its own set-aside parts', async t => {
  let attempt = 0;
  const { downloads, work, queue } = fixture(t, { remoteOpener: async (_url, signal) => {
    attempt++;
    const response = attempt === 1 ? Readable.from((async function* () { yield Buffer.from('first'); await delay(10000, null, { signal }); yield Buffer.from('last'); })()) : Readable.from([Buffer.from('firstlast')]);
    response.headers = { 'content-type': 'video/mp4', 'content-length': '9' };
    return { response, url: new URL('https://example.com/a.mp4') };
  } });
  const settled = async () => { for (let i = 0; i < 300 && queue.active.size; i++) await delay(10); };
  const pausedOther = addJob(queue, downloads, 'paused'), failedOther = addJob(queue, downloads, 'failed', { received: 5 }), unknown = randomUUID();
  const others = [make(work, pausedOther), make(downloads, failedOther), make(work, unknown), make(work, randomUUID())];
  const id = queue.add({ url: 'https://example.com/a.mp4', engine: 'direct' });
  for (let i = 0; i < 200 && !fs.readdirSync(downloads).some(n => n.endsWith('.part') && fs.statSync(path.join(downloads, n)).size >= 5); i++) await delay(5);
  queue.pause(id); await settled();
  const own = [make(work, id, 4), make(downloads, id, 4, 'x.ranges.json')]; // what an earlier resume of this job set aside
  queue.resume(id); await settled();
  const job = queue.jobs.find(j => j.id === id);
  assert.equal(job.status, 'completed', job.error); assert.equal(fs.readFileSync(path.join(downloads, job.file), 'utf8'), 'firstlast');
  for (const file of own) assert.ok(!fs.existsSync(file), `own part removed: ${file}`);
  for (const file of others) assert.ok(fs.existsSync(file), `other job's part kept: ${file}`);
  assert.equal(queue.cleanupNotice ?? null, null, 'a routine deletion is silent');
});

test('paused, failed, queued, running and interrupted jobs keep every part; cancel removes that job\'s parts (hidden and old place), never the finished file', t => {
  const { downloads, work, queue } = fixture(t);
  const kept = [];
  for (const status of ['paused', 'failed', 'queued', 'running', 'interrupted']) { const id = addJob(queue, downloads, status, { received: 50 }); kept.push(make(work, id), make(downloads, id, 7, 'x.ranges.json')); }
  const cancelId = addJob(queue, downloads, 'paused', { received: 50 }), neighbour = addJob(queue, downloads, 'paused', { received: 50 });
  const doomed = [make(work, cancelId), make(downloads, cancelId, 5, 'y.ranges.json')], neighbourPart = make(work, neighbour);
  const output = path.join(downloads, 'finished-video.mp4'); fs.writeFileSync(output, 'finished'); queue.jobs.find(j => j.id === cancelId).file = 'finished-video.mp4';
  for (const job of queue.jobs.filter(j => ['paused', 'failed', 'queued', 'running', 'interrupted'].includes(j.status))) assert.equal(queue.jobs.includes(job), true);
  queue.cancel(cancelId);
  for (const file of doomed) assert.ok(!fs.existsSync(file), file);
  for (const file of [...kept, neighbourPart, output]) assert.ok(fs.existsSync(file), file);
});

test('removing an unfinished job from the list: only a failed job with nothing on disk or a cancelled one can go, and its parts go with it', t => {
  const { downloads, work, queue } = fixture(t);
  const bare = addJob(queue, downloads, 'failed'), half = addJob(queue, downloads, 'failed', { received: 50 }), cancelled = addJob(queue, downloads, 'cancelled'), paused = addJob(queue, downloads, 'paused');
  const bareParts = [make(work, bare)], halfParts = [make(work, half), make(downloads, half, 5, 'z.ranges.json')], cancelledParts = [make(work, cancelled)], pausedParts = [make(work, paused)];
  const result = queue.clearFinished();
  assert.deepEqual(new Set(result.removedIds), new Set([bare, cancelled])); // unchanged rule: failed work with partial data stays until cancelled
  for (const file of [...bareParts, ...cancelledParts]) assert.ok(!fs.existsSync(file), file);
  for (const file of [...halfParts, ...pausedParts]) assert.ok(fs.existsSync(file), file);
});

test('start-up sweep: finished history and completed jobs lose their parts (hidden folder and old place); everything else stays', async t => {
  const { downloads, work, queue } = fixture(t);
  const byHistory = historyJob(queue, downloads), doneJob = addJob(queue, downloads, 'completed', { file: 'done.mp4', total: 5 });
  const gone = [make(work, byHistory, 100), make(downloads, byHistory, 20, 'a.mp4.ranges.json'), make(work, doneJob, 50), make(downloads, doneJob, 30)];
  const kept = [];
  for (const status of ['running', 'queued', 'paused', 'failed', 'interrupted', 'cancelled']) kept.push(make(work, addJob(queue, downloads, status, { received: 5 })), make(downloads, addJob(queue, downloads, status, { received: 5 })));
  const both = historyJob(queue, downloads); queue.jobs.push({ id: both, status: 'paused', directory: downloads, title: 'again', url: 'https://example.org/d' }); kept.push(make(work, both)); // history AND a live job: the live job wins
  kept.push(make(work, randomUUID()), make(downloads, randomUUID())); // unknown jobs, written just now: orphans younger than 24 hours
  const output = path.join(downloads, `${byHistory}-film.mp4`); fs.writeFileSync(output, 'finished');
  const unusedParts = [path.join(downloads, `${byHistory}-film.mp4.parallel.part`), path.join(downloads, `${byHistory}-film.mp4.ranges.json`), path.join(downloads, `${randomUUID()}-gone.mp4.part`)]; // not set-aside parts: never swept
  for (const file of unusedParts) fs.writeFileSync(file, 'half');
  const result = await queue.sweepLeftovers();
  assert.deepEqual({ ...result }, { deleted: 4, bytes: 200, orphans: 0, oldBytes: 50, failed: 0 });
  for (const file of gone) assert.ok(!fs.existsSync(file), file);
  for (const file of [...kept, output, ...unusedParts]) assert.ok(fs.existsSync(file), file);
  assert.ok(fs.existsSync(work), 'the work folder stays while something is in it');
});

test('look-alike names, folders, links and other places are never touched', async t => {
  const { root, downloads, work, queue } = fixture(t);
  const id = historyJob(queue, downloads), u = randomUUID();
  fs.mkdirSync(work);
  const alike = [`${id}-film.mp4.previous-${u}.part`, `${id}-film.mp4.previous-nothing`, `${id}-film.mp4.previous-`, `film.mp4.previous-${u}`, `${id}.native-stage.previous-${u}`].flatMap(n => [path.join(downloads, n), path.join(work, n)]);
  for (const file of alike) fs.writeFileSync(file, 'data');
  const folder = path.join(downloads, `${id}-folder.previous-${u}`); fs.mkdirSync(folder);
  const inner = path.join(folder, `${id}-inner.previous-${randomUUID()}`); fs.writeFileSync(inner, 'inner'); // inside a folder: not searched
  const sub = path.join(downloads, 'sub'); const nested = make(sub, id, 9); // non-recursive
  const deeper = make(path.join(work, 'deeper'), id, 9);
  const unrelated = path.join(root, 'unrelated'); const elsewhere = make(unrelated, id, 9); // a folder nobody knows
  const outside = temp(), target = path.join(outside, 'keep.bin'); fs.writeFileSync(target, 'keep'); t.after(() => fs.rmSync(outside, { recursive: true, force: true }));
  try { fs.symlinkSync(target, path.join(downloads, `${id}-link.mp4.previous-${randomUUID()}`), 'file'); } catch { /* not permitted here; the lstat check still applies */ }
  try { fs.symlinkSync(outside, path.join(work, `${id}-dirlink.previous-${randomUUID()}`), 'junction'); } catch { /* not permitted here */ }
  later(queue, 3 * ORPHAN_GRACE_MS);
  const result = await queue.sweepLeftovers();
  assert.equal(result.deleted, 0);
  for (const file of [target, inner, nested, deeper, elsewhere, ...alike]) assert.ok(fs.existsSync(file), file);
  assert.equal(fs.readFileSync(target, 'utf8'), 'keep');
});

test('orphans (a job in neither the queue nor the history): kept under 24 hours, deleted after; no notice', async t => {
  const { downloads, work, queue } = fixture(t);
  const orphans = [make(work, randomUUID(), 11), make(downloads, randomUUID(), 13)], live = make(work, addJob(queue, downloads, 'paused'), 17);
  assert.deepEqual({ ...(await queue.sweepLeftovers()) }, { deleted: 0, bytes: 0, orphans: 0, oldBytes: 0, failed: 0 });
  for (const file of orphans) assert.ok(fs.existsSync(file));
  later(queue, ORPHAN_GRACE_MS - 60 * 1000);
  assert.equal((await queue.sweepLeftovers()).deleted, 0);
  later(queue, ORPHAN_GRACE_MS + 60 * 1000);
  const result = await queue.sweepLeftovers();
  assert.deepEqual({ ...result }, { deleted: 2, bytes: 24, orphans: 2, oldBytes: 0, failed: 0 });
  for (const file of orphans) assert.ok(!fs.existsSync(file));
  assert.ok(fs.existsSync(live), 'a live job is never an orphan');
  assert.equal(queue.cleanupNotice ?? null, null, 'orphan deletions are silent, also the one next to the downloads');
});

test('the notice: only for finished downloads\' old files next to the downloads, once, with the right bytes; routine deletions stay silent', async t => {
  const { downloads, work, queue } = fixture(t);
  const id = historyJob(queue, downloads);
  make(work, id, 4000); // hidden folder: routine
  assert.equal((await queue.sweepLeftovers()).deleted, 1);
  assert.equal(queue.cleanupNotice ?? null, null, 'hidden-folder deletion is silent');
  assert.ok(!fs.existsSync(work), 'the empty work folder is removed');
  make(downloads, id, 1000); make(downloads, id, 2500, 'b.ranges.json'); make(work, id, 600);
  assert.equal((await queue.sweepLeftovers()).deleted, 3);
  const notice = (queue.queueInfo().cleanup ?? null);
  assert.equal(notice.bytes, 3500); assert.match(notice.id, /^[0-9a-f-]{36}$/); // 600 bytes of the hidden folder are not counted
  assert.deepEqual(queue.queueInfo().cleanup, notice);
  queue.ackCleanupNotice({ id: 'wrong' }); assert.ok(queue.queueInfo().cleanup);
  queue.ackCleanupNotice({ id: notice.id }); assert.equal(queue.queueInfo().cleanup ?? null, null);
  assert.equal((await queue.sweepLeftovers()).deleted, 0); assert.equal(queue.queueInfo().cleanup ?? null, null, 'nothing new: no second notice');
  make(downloads, randomUUID(), 90); later(queue, 2 * ORPHAN_GRACE_MS); await queue.sweepLeftovers(); assert.equal(queue.queueInfo().cleanup ?? null, null, 'an orphan at the old place is silent too');
});

test('a sweep that cannot read the history deletes nothing; a changed file is kept', async t => {
  const { downloads, queue } = fixture(t);
  const id = historyJob(queue, downloads), file = make(downloads, id, 10);
  const finder = queue.leftoverFinder(), source = finder.source;
  finder.source = () => ({ ...source(), finished: () => { throw new Error('history unreadable'); } });
  assert.equal((await queue.sweepLeftovers()).error, true); assert.ok(fs.existsSync(file));
  finder.source = source;
  const grown = make(downloads, id, 10), original = finder.collect.bind(finder);
  finder.collect = async () => { const found = await original(); fs.appendFileSync(grown, 'more'); return found; }; // changes between listing and deleting
  const result = await queue.sweepLeftovers();
  assert.ok(fs.existsSync(grown)); assert.equal(result.deleted, 1); assert.ok(!fs.existsSync(file));
});

test('removeSetAside only touches the exact job id', () => {
  const root = temp(); const a = randomUUID(), b = randomUUID();
  try {
    const mine = [make(root, a, 3), make(path.join(root, WORK_FOLDER), a, 4)], notMine = [make(root, b, 5), make(path.join(root, WORK_FOLDER), b, 6)];
    const output = path.join(root, `${a}-film.mp4`); fs.writeFileSync(output, 'finished'); const half = path.join(root, `${a}-film.mp4.parallel.part`); fs.writeFileSync(half, 'half');
    assert.equal(removeSetAside(root, a), 7);
    for (const file of mine) assert.ok(!fs.existsSync(file));
    for (const file of [...notMine, output, half]) assert.ok(fs.existsSync(file));
    assert.equal(removeSetAside('relative/path', a), 0); assert.equal(removeSetAside(root, 'not-an-id'), 0);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('API: the notice reaches the window once after the start-up sweep; the extension cannot acknowledge it', async t => {
  const dir = temp(); fs.mkdirSync(path.join(dir, 'data')); fs.mkdirSync(path.join(dir, 'downloads'));
  const doneId = randomUUID(), pausedId = randomUUID();
  fs.writeFileSync(path.join(dir, 'data', 'queue.json'), JSON.stringify([
    { id: doneId, url: 'https://example.com/a.mp4', status: 'completed', file: `${doneId}-video.mp4`, received: 8, total: 8, directory: path.join(dir, 'downloads') },
    { id: pausedId, url: 'https://example.com/c.mp4', status: 'paused', received: 4, directory: path.join(dir, 'downloads') }
  ]));
  const output = path.join(dir, 'downloads', `${doneId}-video.mp4`); fs.writeFileSync(output, 'complete');
  const leftover = make(path.join(dir, 'downloads'), doneId, 2048), keep = make(path.join(dir, 'downloads'), pausedId, 99);
  const probe = http.createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const child = spawn(process.execPath, ['src/server.js'], { cwd: fileURLToPath(new URL('../', import.meta.url)), stdio: ['ignore', 'pipe', 'pipe'],
    env: { ...process.env, HYPERNAB_PORT: String(port), HYPERNAB_DATA_DIR: path.join(dir, 'data'), HYPERNAB_DOWNLOAD_DIR: path.join(dir, 'downloads') } });
  let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => { if (child.exitCode === null) { child.kill(); await once(child, 'exit'); } fs.rmSync(dir, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; ; i++) { try { if ((await fetch(base)).status === 200) break; } catch { /* starting */ } if (child.exitCode !== null || i > 200) throw new Error(stderr || 'no server'); await delay(30); }
  const { token } = await (await fetch(`${base}/api/bootstrap`, { headers: { 'Sec-Fetch-Site': 'same-origin' } })).json();
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };
  assert.equal((await fetch(`${base}/api/leftovers`, { headers })).status, 404); // nothing for the user to manage
  let notice = null;
  for (let i = 0; i < 300 && !notice; i++) { notice = (await (await fetch(`${base}/api/status`, { headers })).json()).queue.cleanup; if (!notice) await delay(50); }
  assert.ok(notice, 'the sweep ran'); assert.equal(notice.bytes, 2048);
  assert.ok(!fs.existsSync(leftover)); assert.ok(fs.existsSync(keep)); assert.ok(fs.existsSync(output));
  const extension = { ...headers, Origin: `chrome-extension://${'a'.repeat(32)}` };
  assert.equal((await fetch(`${base}/api/cleanup-notice/ack`, { method: 'POST', headers: extension, body: JSON.stringify({ id: notice.id }) })).status, 403);
  assert.equal((await fetch(`${base}/api/cleanup-notice/ack`, { method: 'POST', body: '{}' })).status, 401);
  assert.equal((await fetch(`${base}/api/status`, { headers })).status, 200);
  assert.equal((await fetch(`${base}/api/cleanup-notice/ack`, { method: 'POST', headers, body: JSON.stringify({ id: notice.id }) })).status, 200);
  assert.equal((await (await fetch(`${base}/api/status`, { headers })).json()).queue.cleanup ?? null, null);
});
