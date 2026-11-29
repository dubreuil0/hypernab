import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';
import { setTimeout as wait } from 'node:timers/promises';
import { m } from '../src/messages.js';
import { downloadParallel, RateLimitedError } from '../src/transfer.js';
import { AdaptiveWindow } from '../src/connection-budget.js';
import { DownloadQueue } from '../src/downloads.js';

const data = Buffer.from(Array.from({ length: 384 * 1024 }, (_, i) => (i * 7) % 251));
function target(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hypernab-limit-test-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true })); return path.join(root, 'file.bin');
}
// A server that serves at most `limit` simultaneous streams; the next one is answered with `status`. `refuse(n)` can refuse by request number.
function server({ limit = Infinity, status = 429, retryAfter = '0', refuse = () => false, chunk = 8192, pause = 1 } = {}) {
  const state = { open: 0, peakOpen: 0, requests: 0, refused: 0, ranges: [] };
  const request = async (_url, signal, headers) => {
    signal?.throwIfAborted();
    const [, a, b] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range), start = Number(a), end = Number(b);
    if (end === 0) { // the probe is never limited
      const response = Readable.from([data.subarray(0, 1)]); response.statusCode = 206;
      response.headers = { 'content-range': `bytes 0-0/${data.length}`, 'content-length': '1', etag: '"x"' }; return { response };
    }
    state.requests++; state.ranges.push([start, end]);
    if (state.open >= limit || refuse(state.requests)) {
      state.refused++;
      const headersOut = retryAfter === null ? {} : { 'retry-after': retryAfter };
      return { response: Object.assign(Readable.from([]), { statusCode: status, headers: headersOut }) };
    }
    state.open++; state.peakOpen = Math.max(state.peakOpen, state.open);
    let closed = false; const close = () => { if (!closed) { closed = true; state.open--; } };
    const response = Readable.from((async function* () {
      try { for (let offset = start; offset <= end; offset += chunk) { await wait(pause, null, { signal }); yield data.subarray(offset, Math.min(end + 1, offset + chunk)); } }
      finally { close(); }
    })());
    response.on('close', close);
    response.statusCode = 206; response.headers = { 'content-range': `bytes ${start}-${end}/${data.length}`, 'content-length': String(end - start + 1), etag: '"x"' };
    return { response };
  };
  return Object.assign(state, { request });
}
const base = { url: 'https://example.com/a', sourceKey: 'key', blockSize: 24 * 1024, retryDelay: 1, minSplitBytes: 1e9 };

test('429 over N streams: fewer connections, byte-exact file, never above N afterwards', async t => {
  const destination = target(t), s = server({ limit: 2 }), limits = [];
  const result = await downloadParallel({ ...base, destination, request: s.request, onLimit: detail => limits.push(detail) });
  assert.deepEqual(fs.readFileSync(destination), data);
  assert.ok(s.refused > 0 && limits.length > 0); assert.equal(s.peakOpen, 2);
  assert.ok(limits.at(-1).connections <= 2); assert.ok(result.targetConnections <= 2);
});

test('429 without Retry-After: one second back-off, then continues with fewer streams', async t => {
  const destination = target(t), s = server({ limit: 1, retryAfter: null });
  const started = Date.now(); const result = await downloadParallel({ ...base, destination, request: s.request, retryDelay: 250 });
  assert.deepEqual(fs.readFileSync(destination), data); assert.equal(s.peakOpen, 1); assert.ok(Date.now() - started >= 900); assert.equal(result.targetConnections, 1);
});

test('503 bursts are survived: the pause is honoured and every part still arrives', async t => {
  const destination = target(t), s = server({ status: 503, retryAfter: '0.05', refuse: n => n >= 3 && n <= 9 });
  const pauses = [];
  await downloadParallel({ ...base, destination, request: s.request, onThrottle: (_host, ms) => pauses.push(ms) });
  assert.deepEqual(fs.readFileSync(destination), data); assert.ok(pauses.length >= 1 && pauses.every(ms => ms >= 50));
});

test('a server that refuses everything: ends within the bound with the old message, parts kept for the next try', async t => {
  const destination = target(t), s = server({ refuse: n => n > 4 });
  const started = Date.now();
  await assert.rejects(downloadParallel({ ...base, destination, request: s.request, rateGiveUpMs: 400, retryDelay: 20 }), error => error instanceof RateLimitedError && error.message === m('e.the-server-applied-a-temporary-connection'));
  assert.ok(Date.now() - started < 5000); assert.equal(fs.existsSync(destination), false);
  // second run (server healthy again) resumes: fewer bytes than the whole file come over the wire
  const again = server(); const result = await downloadParallel({ ...base, destination, request: again.request });
  assert.deepEqual(fs.readFileSync(destination), data); assert.ok(result.resumedBytes > 0 && result.networkBytes < data.length);
});

test('a huge Retry-After is not waited for: the download ends cleanly at once', async t => {
  const destination = target(t), s = server({ limit: 0, retryAfter: '3600' });
  const started = Date.now();
  await assert.rejects(downloadParallel({ ...base, destination, request: s.request }), RateLimitedError);
  assert.ok(Date.now() - started < 2000); assert.ok(s.requests <= 8);
});

test('Retry-After above the per-wait cap but below the huge limit is capped by rateWaitMax', async t => {
  const destination = target(t), s = server({ limit: 0, retryAfter: '5' });
  await assert.rejects(downloadParallel({ ...base, destination, request: s.request, rateWaitMax: 1000 }), RateLimitedError);
  assert.ok(s.requests <= 8);
});

test('a server that limits the request rate (not the streams): after the first 429 the parts are fetched in longer requests', async t => {
  const destination = target(t); let allowed = 3, last = 0;
  const s = server({ refuse: () => { const now = Date.now(); if (now - last >= 300) { allowed = Math.min(3, allowed + Math.floor((now - last) / 300)); last = now; } if (allowed > 0) { allowed--; return false; } return true; } });
  await downloadParallel({ ...base, destination, request: s.request, connections: 1 });
  assert.deepEqual(fs.readFileSync(destination), data);
  assert.ok(s.requests - s.refused < Math.ceil(data.length / base.blockSize), `accepted ${s.requests - s.refused}`);
});

test('a server without limits: no cap, no pause, no extra request', async t => {
  const destination = target(t), s = server(), limits = []; let throttles = 0;
  const result = await downloadParallel({ ...base, destination, request: s.request, onLimit: d => limits.push(d), onThrottle: () => throttles++ });
  assert.deepEqual(fs.readFileSync(destination), data);
  assert.equal(limits.length, 0); assert.equal(throttles, 0); assert.equal(s.refused, 0); assert.ok(result.targetConnections >= 1);
  assert.equal(s.requests, Math.ceil(data.length / base.blockSize));
});

test('AdaptiveWindow.limitTo: never grows back above the cap', () => {
  const window = new AdaptiveWindow(8); for (let i = 0; i < 30; i++) window.sample(1000, 10);
  assert.equal(window.target, 8); window.limitTo(3); assert.equal(window.target, 3);
  for (let i = 0; i < 30; i++) window.sample(1000, 10);
  assert.equal(window.target, 3); window.limitTo(1); assert.equal(window.target, 1); window.limitTo(5); assert.equal(window.target, 1);
});

test('queue: a connection-limit failure is retried automatically and resumes to completion', async t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hypernab-limit-queue-'));
  for (const name of ['yt-dlp.exe', 'ffprobe.exe', 'ffmpeg.exe']) fs.writeFileSync(path.join(root, name), 'test-double');
  let refusals = 0; const s = server({ refuse: n => { if (n === 1) { refusals++; return true; } return false; }, retryAfter: '600' });
  const queue = new DownloadQueue({ directory: path.join(root, 'downloads'), stateFile: path.join(root, 'queue.json'), toolsDirectory: root, rangeRequest: async (url, signal, headers) => {
    const result = await s.request(url, signal, headers); if (result.response.statusCode === 206) result.response.headers['content-type'] = 'application/pdf'; return { ...result, url: new URL(url) };
  } });
  t.after(async () => { queue.stop(); for (let i = 0; i < 300 && queue.active.size; i++) await wait(10); fs.rmSync(root, { recursive: true, force: true }); });
  queue.add({ url: 'https://documents.example.org/report.pdf', engine: 'direct', title: 'Rapor' });
  for (let i = 0; i < 1000; i++) { await wait(10); const job = queue.jobs[0]; if (['completed', 'failed'].includes(job.status)) break; }
  const [job] = queue.list(); assert.equal(job.status, 'completed', job.error); assert.equal(refusals, 1);
  assert.equal(job.autoRetries, 1); assert.ok(job.recovery.some(e => e.event === 'automatic-retry'));
  assert.deepEqual(fs.readFileSync(path.join(queue.directory, job.file)), data);
});
