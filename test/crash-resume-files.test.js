import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { DownloadQueue } from '../src/downloads.js';

// A crash in the middle of a direct download: the saved state still says "running" and the work files may be gone or damaged.
const data = Buffer.alloc(3 * 1024 * 1024); for (let i = 0; i < data.length; i++) data[i] = (i * 31 + (i >> 8)) & 255;
const URL_ = 'https://files.example.org/crash.bin';

function source({ stall = false, requests = [] } = {}) {
  const rangeRequest = async (url, signal, headers) => {
    signal?.throwIfAborted(); requests.push(headers.Range);
    const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range); const start = Number(first), end = Number(last);
    const half = start + Math.max(1, Math.floor((end - start + 1) / 2));
    async function* body() {
      if (!stall || start === 0 || end === start) { yield data.subarray(start, end + 1); return; } // the first block completes, the others hang
      yield data.subarray(start, half);
      await new Promise((_, reject) => signal.addEventListener('abort', () => reject(new Error('aborted')), { once: true }));
    }
    return { response: Object.assign(Readable.from(body()), { statusCode: 206, headers: { 'content-range': `bytes ${start}-${end}/${data.length}`, 'content-length': String(end - start + 1), 'content-type': 'application/octet-stream', etag: '"v1"' } }), url: new URL(url) };
  };
  const remoteOpener = async url => ({ response: Object.assign(Readable.from([data]), { statusCode: 200, headers: { 'content-type': 'application/octet-stream', 'content-length': String(data.length) } }), url: new URL(url) });
  return { rangeRequest, remoteOpener };
}
const open = (root, src) => new DownloadQueue({ directory: path.join(root, 'downloads'), stateFile: path.join(root, 'queue.json'), toolsDirectory: root, ...src });
async function until(check, what) { for (let i = 0; i < 600; i++) { if (check()) return; await wait(10); } throw new Error(`timeout: ${what}`); }
const idle = queue => until(() => !queue.active.size && !queue.jobs.some(job => ['queued', 'running'].includes(job.status)), 'queue idle');
const work = dir => fs.readdirSync(dir, { recursive: true }).map(String).filter(name => /\.part$|ranges\.json$|\.parallel/.test(name));

// Runs a download until half of every range is on disk, then "crashes": the saved file keeps running, the old engine is dropped.
async function crashed(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hypernab-crash-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const first = open(root, source({ stall: true }));
  await first.takeFile({ url: URL_, fileName: 'crash.bin', submissionId: '44444444-4444-4444-8444-444444444444' });
  await until(() => work(first.directory).some(n => n.endsWith('ranges.json') && JSON.parse(fs.readFileSync(path.join(first.directory, n), 'utf8')).completed.length > 0), 'a committed block and its checkpoint on disk');
  first.save();
  const state = fs.readFileSync(path.join(root, 'queue.json'), 'utf8');
  assert.match(state, /"status":\s*"running"/);
  first.stop(); await until(() => !first.active.size, 'old engine drained');
  fs.writeFileSync(path.join(root, 'queue.json'), state); // what a crash leaves behind
  return { root, dir: first.directory };
}

async function finish(t, root, dir) {
  const requests = [], queue = open(root, source({ requests }));
  t.after(async () => { queue.stop(); await until(() => !queue.active.size, 'drain'); });
  assert.equal(queue.jobs[0].status, 'queued');
  queue.pump();
  await idle(queue);
  const [job] = queue.list();
  assert.equal(job.status, 'completed', job.error); assert.equal(job.error ?? null, null);
  assert.deepEqual(fs.readFileSync(path.join(dir, job.file)), data);
  assert.ok(requests.length > 0 && requests.length < 40, 'no request storm / crash loop');
  return queue;
}

test('crash with the half file and checkpoint gone: the download starts from zero and completes correctly', async t => {
  const { root, dir } = await crashed(t);
  for (const name of work(dir)) fs.rmSync(path.join(dir, name), { force: true, recursive: true });
  assert.deepEqual(work(dir), []);
  await finish(t, root, dir);
});

test('crash with a truncated or corrupt checkpoint and half file: nothing wrong is reused, the file completes correctly', async t => {
  const { root, dir } = await crashed(t);
  for (const name of work(dir)) {
    const file = path.join(dir, name); if (!fs.statSync(file).isFile()) continue;
    if (name.endsWith('ranges.json')) fs.writeFileSync(file, '{"version":1,"ranges":[[0,99'); else fs.writeFileSync(file, Buffer.from('garbage'));
  }
  await finish(t, root, dir);
});

test('crash with the checkpoint gone but the half file left: it completes correctly', async t => {
  const { root, dir } = await crashed(t);
  for (const name of work(dir)) if (name.endsWith('ranges.json')) fs.rmSync(path.join(dir, name), { force: true });
  await finish(t, root, dir);
});

test('every way the engine ends keeps running and waiting downloads waiting; a user pause stays paused', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hypernab-stop-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const job = (status, id) => ({ id, url: URL_, engine: 'direct', title: 'T', status, received: 0, speed: 0 });
  fs.writeFileSync(path.join(root, 'queue.json'), JSON.stringify([job('running', 'a'), job('queued', 'b'), job('paused', 'c'), job('failed', 'd')]));
  fs.writeFileSync(path.join(root, 'queue.json.meta.json'), JSON.stringify({ order: 2 }));
  const queue = open(root, source()); queue.stopping = true; queue.stop();
  const saved = JSON.parse(fs.readFileSync(path.join(root, 'queue.json'), 'utf8'));
  assert.deepEqual(saved.map(j => j.status), ['queued', 'queued', 'paused', 'failed']);
  assert.ok(!saved.some(j => j.status === 'interrupted'));
});

test('crash with the half file and checkpoint intact: the committed block is reused, not downloaded again', async t => {
  const { root, dir } = await crashed(t);
  const queue = await finish(t, root, dir);
  assert.ok(queue.list()[0].transfer.resumedBytes > 0, 'resumed bytes come from the earlier run');
});
