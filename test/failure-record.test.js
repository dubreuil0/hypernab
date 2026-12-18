import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { Readable, PassThrough } from 'node:stream';
import { EventEmitter } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { requestRemote } from '../src/network.js';
import { resolveRemote } from '../src/security.js';
import { failureRecord } from '../src/failure.js';
import { explainCut, RemoteResponseError } from '../src/recovery.js';
import { downloadHls } from '../src/hls-download.js';
import { downloadParallel, SourceExpiredError } from '../src/transfer.js';
import { DownloadQueue, assertCompleteResponse } from '../src/downloads.js';
import { m } from '../src/messages.js';

// Every kind of failure is written at the moment it happens: the step it happened in, the code, the host, and whether any byte arrived.
// Sources: a real local server where the network layer itself decides (src/network.js), and the real HLS / parallel-HTTP / yt-dlp paths
// with fake requests and fake programs. The record is read the way the report reads it, with no network.
const user = os.userInfo().username;
const tmp = prefix => fs.mkdtempSync(path.join(process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}/Temp/opencode` : os.tmpdir(), prefix));
const listen = handler => new Promise(resolve => { const server = net.createServer(handler); server.listen(0, '127.0.0.1', () => resolve(server)); });
// A local server is not an allowed address for the real resolver: tests hand the network layer an address of their own.
const local = (server, protocol = 'http') => ({ resolve: async raw => ({ url: Object.assign(new URL(raw.replace(/^https?:/, `${protocol}:`)), { port: String(server.address().port) }), records: [{ address: '127.0.0.1', family: 4 }] }) });
const closed = async () => { const server = await listen(() => {}); const port = server.address().port; await new Promise(resolve => server.close(resolve)); return { address: () => ({ port }) }; };
const record = (error, context = {}) => failureRecord(error, { host: 'media.example.org', kind: 'http', ...context });

test('DNS: a name that does not resolve is step=dns with the host and a DNS code', async () => {
  const error = await resolveRemote('https://hypernab-no-such-name.invalid/video?token=SECRETVALUE').catch(e => e);
  const r = record(error);
  assert.equal(r.step, 'dns'); assert.ok(['ENOTFOUND', 'EAI_AGAIN'].includes(r.code), r.code); assert.equal(r.host, 'hypernab-no-such-name.invalid');
  assert.ok(!JSON.stringify(r).includes('SECRETVALUE'));
});

test('TCP: a closed port is step=tcp, ECONNREFUSED', async () => {
  const server = await closed();
  const error = await requestRemote('http://media.example.org/x', AbortSignal.timeout(5000), {}, 0, null, local(server)).catch(e => e);
  const r = record(error); assert.equal(r.step, 'tcp'); assert.equal(r.code, 'ECONNREFUSED'); assert.equal(r.host, 'media.example.org'); assert.equal(r.family, 4);
});

test('reset before any data: step=read, ECONNRESET, address family and HTTP version recorded, and the plain network-cut message after explainCut', async t => {
  const server = await listen(socket => socket.destroy()); t.after(() => server.close());
  const error = await requestRemote('http://media.example.org/x', AbortSignal.timeout(5000), {}, 0, null, local(server)).catch(e => e);
  const r = record(explainCut(error, false));
  assert.equal(r.step, 'read'); assert.equal(r.code, 'ECONNRESET'); assert.equal(r.sawData, false); assert.equal(r.family, 4); assert.equal(r.http, '1.1');
  assert.equal(r.message, m('e.connection-cut-by-network'));
});

test('reset after data: the original error is kept, sawData=true, bytes counted', async t => {
  const server = await listen(socket => { socket.once('data', () => { socket.write('HTTP/1.1 200 OK\r\nContent-Length: 100\r\n\r\nab'); setTimeout(() => socket.destroy(), 20); }); }); t.after(() => server.close());
  const { response } = await requestRemote('http://media.example.org/x', AbortSignal.timeout(5000), {}, 0, null, local(server));
  let bytes = 0; const error = await new Promise(resolve => { response.on('data', chunk => { bytes += chunk.length; }); response.on('error', resolve); response.on('close', () => resolve(new Error('closed'))); });
  const r = record(explainCut(error, bytes > 0), { bytes, total: 100 });
  assert.equal(r.step, 'read'); assert.equal(r.sawData, true); assert.equal(bytes, 2); assert.equal(r.bytes, 2); assert.equal(r.total, 100); assert.notEqual(r.message, m('e.connection-cut-by-network'));
});

test('TLS: a plain-text server where an encrypted handshake was expected is step=tls (ERR_SSL_*), and a server that drops the handshake is step=tls too', async t => {
  const plain = await listen(socket => socket.end('HTTP/1.1 400 Bad Request\r\n\r\n')); t.after(() => plain.close());
  const dropped = await listen(socket => socket.destroy()); t.after(() => dropped.close());
  for (const server of [plain, dropped]) {
    const error = await requestRemote('https://media.example.org/x', AbortSignal.timeout(5000), {}, 0, null, local(server, 'https')).catch(e => e);
    const r = record(error); assert.equal(r.step, 'tls', `${r.code}: ${r.message}`); assert.ok(r.code, 'a code is recorded');
  }
});

test('timeout: a server that never answers is step=read with a timeout code (not a hang)', async t => {
  const server = await listen(() => {}); t.after(() => server.close());
  const error = await requestRemote('http://media.example.org/x', AbortSignal.timeout(250), {}, 0, null, local(server)).catch(e => e);
  const r = record(error); assert.equal(r.step, 'read'); assert.match(r.code, /TIMEOUT|ABORT/);
});

test('HTTP 403 / 404 / 410 / 503: step=http with the status; an expired source is told apart', () => {
  for (const status of [403, 404, 410, 503]) { const r = record(new RemoteResponseError(status, {})); assert.equal(r.step, 'http'); assert.equal(r.status, status); assert.equal(r.code, `HTTP_${status}`); }
  const expired = record(Object.assign(new SourceExpiredError('address expired'), { status: 403 })); assert.equal(expired.step, 'http'); assert.equal(expired.code, 'SOURCE_EXPIRED'); assert.equal(expired.status, 403);
});

// ---- the HLS path ----
const base = 'https://media.example.org/index.m3u8';
const hlsList = { variants: [], audios: [], subtitles: [], map: null, live: false, segments: Array.from({ length: 4 }, (_, i) => ({ url: `https://media.example.org/s${i}.ts`, duration: 2 })) };
const respond = (body, statusCode = 200, headers = {}) => Object.assign(Readable.from([Buffer.from(body)]), { statusCode, headers });
function hls(t, extra) {
  const directory = tmp('hypernab-failure-hls-'); t.after(() => fs.rmSync(directory, { recursive: true, force: true }));
  const spawn = (_exe, args) => { const child = new EventEmitter(); child.stderr = new PassThrough(); fs.writeFileSync(args.at(-1), 'ok'); setImmediate(() => child.emit('close', 0)); return child; };
  return downloadHls({ directory, toolsDirectory: directory, sources: [{ url: base, hlsPlaylist: hlsList }], signal: AbortSignal.timeout(20000), connections: 1, recovery: { baseDelayMs: 1 }, spawn, ...extra }).catch(e => e);
}
const hlsKind = { kind: 'hls' };

test('HLS: DNS failure, reset before data, reset after data, 403, 404, disk full, merge failure: each leaves the right record', async t => {
  const dnsError = await resolveRemote('https://hypernab-no-such-name.invalid/').catch(e => e);
  assert.equal(record(await hls(t, { request: async () => { throw dnsError; } }), hlsKind).step, 'dns');
  const cut = record(await hls(t, { request: async () => { throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }); } }), hlsKind);
  assert.equal(cut.step, 'read'); assert.equal(cut.code, 'ECONNRESET'); assert.equal(cut.sawData, false); assert.equal(cut.message, m('e.connection-cut-by-network'));
  const after = record(await hls(t, { request: async () => { const body = new Readable({ read() {} }); body.push(Buffer.from('ab')); setImmediate(() => body.destroy(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }))); return { response: Object.assign(body, { statusCode: 200, headers: { 'content-length': '7' } }) }; } }), hlsKind);
  assert.equal(after.step, 'read'); assert.equal(after.sawData, true); assert.equal(after.message, 'read ECONNRESET');
  const forbidden = record(await hls(t, { request: async () => ({ response: respond('', 403) }) }), hlsKind); assert.equal(forbidden.step, 'http'); assert.equal(forbidden.status, 403); assert.equal(forbidden.code, 'SOURCE_EXPIRED');
  const missing = record(await hls(t, { request: async () => ({ response: respond('', 404) }) }), hlsKind); assert.equal(missing.step, 'http'); assert.equal(missing.status, 404);
  const full = record(await hls(t, { request: async () => ({ response: respond('piece-00', 200, { 'content-length': '8' }) }), throttle: async () => { throw Object.assign(new Error('ENOSPC: no space left on device, write'), { code: 'ENOSPC' }); } }), hlsKind);
  assert.equal(full.step, 'write'); assert.equal(full.code, 'ENOSPC');
  const merge = record(await hls(t, { request: async () => ({ response: respond('piece-00', 200, { 'content-length': '8' }) }), spawn: () => { const child = new EventEmitter(); child.stderr = new PassThrough(); setImmediate(() => child.emit('close', 1)); return child; } }), hlsKind);
  assert.equal(merge.step, 'merge'); assert.equal(merge.exit, 1);
});

// ---- the parallel plain-HTTP path ----
function plain(t, request, extra = {}) {
  const dir = tmp('hypernab-failure-http-'); t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return downloadParallel({ url: 'https://media.example.org/file.bin', destination: path.join(dir, 'file.bin'), sourceKey: 'k', connections: 1, blockSize: 2000, retryDelay: 1, request, ...extra }).catch(e => e);
}
const rangeAnswer = (start, end, total, data = Buffer.alloc(end - start + 1, 1)) => ({ response: Object.assign(Readable.from([data]), { statusCode: 206, headers: { 'content-range': `bytes ${start}-${end}/${total}`, 'content-length': String(end - start + 1), etag: '"x"' } }) });

test('plain HTTP: reset before data, reset after data, 403, 404, disk full: each leaves the right record', async t => {
  let first = true; // the size probe works, then every block is reset before a byte arrives\n  const reset = async () => { if (first) { first = false; return rangeAnswer(0, 0, 20000); } throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }); };\n  const cut = record(await plain(t, reset)); assert.equal(cut.step, 'read'); assert.equal(cut.code, 'ECONNRESET'); assert.equal(cut.sawData, false); assert.equal(cut.message, m('e.connection-cut-by-network'));
  let calls = 0;
  const half = async (_url, _signal, headers) => { // the first request (the size probe) works; every block then sends 2 bytes and is reset
    if (calls++ === 0) return rangeAnswer(0, 0, 20000);
    const body = new Readable({ read() {} }); body.push(Buffer.from('ab')); setImmediate(() => body.destroy(Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' })));
    const [, start] = /bytes=(\d+)-(\d+)/.exec(headers.Range);
    return { response: Object.assign(body, { statusCode: 206, headers: { 'content-range': `bytes ${start}-${Number(start) + 1999}/20000`, 'content-length': '2000', etag: '"x"' } }) };
  };
  const after = record(await plain(t, half)); assert.equal(after.step, 'read'); assert.equal(after.sawData, true); assert.equal(after.message, 'read ECONNRESET');
  const forbidden = record(await plain(t, async () => ({ response: respond('', 403) }))); assert.equal(forbidden.step, 'http'); assert.equal(forbidden.status, 403);
  const refused = await plain(t, async () => ({ response: respond('', 404) })); assert.equal(record(refused).code, 'NO_RANGE', 'a source that answers 404 to a range request is handed to the single-connection path');
  const missing = record((() => { try { assertCompleteResponse(respond('', 404)); } catch (error) { return error; } })()); assert.equal(missing.step, 'http'); assert.equal(missing.status, 404); // the single-connection path
  const gone = record((() => { try { assertCompleteResponse(respond('', 410)); } catch (error) { return error; } })()); assert.equal(gone.step, 'http'); assert.equal(gone.status, 410);
  const full = record(await plain(t, async (_u, _s, headers) => { const [, start, end] = /bytes=(\d+)-(\d+)/.exec(headers.Range); return rangeAnswer(Number(start), Number(end), 20000); }, { throttle: async () => { throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' }); } }));
  assert.equal(full.step, 'write'); assert.equal(full.code, 'ENOSPC');
});

// ---- whole jobs through the queue: the record is on the job, the report reads it, nothing private is in either ----
function queueWith(t, options) {
  const root = tmp('hypernab-failure-queue-');
  for (const name of ['yt-dlp.exe', 'ffprobe.exe', 'ffmpeg.exe']) fs.writeFileSync(path.join(root, name), 'test-double');
  const queue = new DownloadQueue({ directory: path.join(root, 'downloads'), stateFile: path.join(root, 'queue.json'), toolsDirectory: root, autoRetries: 0, ...options });
  t.after(async () => { queue.stop(); for (let i = 0; i < 100 && queue.active.size; i++) await wait(10); fs.rmSync(root, { recursive: true, force: true }); });
  return queue;
}
const settle = async queue => { for (let i = 0; i < 600; i++) { if (!queue.active.size && !queue.jobs.some(job => ['queued', 'running'].includes(job.status))) return; await wait(10); } throw new Error('queue timeout'); };

test('yt-dlp: the exit code and the last stderr lines are kept, scrubbed (no address, folder or user name), and classified as an HTTP 403', async t => {
  const stderr = [`[download] Destination: C:\\Users\\${user}\\Videos\\clip.mp4`, `ERROR: unable to download video data: HTTP Error 403: Forbidden (https://cdn.example.org/v/seg.ts?token=SECRETVALUE&sig=abc)`].join('\n');
  const spawner = () => { const child = new EventEmitter(); child.stdout = new PassThrough(); child.stderr = new PassThrough(); setImmediate(() => { child.stdout.end(); child.stderr.end(stderr); setImmediate(() => child.emit('close', 1)); }); return child; };
  const queue = queueWith(t, { processSpawner: spawner, infoExtractor: async () => ({ title: 'Nat', duration: 10, protocol: 'http_dash_segments', requested_formats: [{ format_id: '137', filesize: 1000, url: 'https://cdn.example.org/v' }] }) });
  const id = queue.add({ url: 'https://files.example.org/watch', engine: 'extractor' }); await settle(queue);
  const job = queue.jobs.find(j => j.id === id); assert.equal(job.status, 'failed');
  assert.equal(job.failure.step, 'download'); assert.equal(job.failure.exit, 1); assert.equal(job.failure.status, 403); assert.equal(job.failure.kind, 'yt-dlp');
  const saved = JSON.stringify(JSON.parse(fs.readFileSync(queue.stateFile, 'utf8')).find(j => j.id === id).failure), text = queue.report({ jobId: id }).text;
  for (const written of [saved, text]) for (const secret of ['SECRETVALUE', 'sig=abc', user, 'Videos', '/v/seg.ts']) assert.ok(!written.includes(secret), `${secret} leaked`);
  assert.match(text, /Program output/); assert.match(text, /HTTP Error 403/); assert.match(text, /cdn\.example\.org/);
});

test('a job: the failure record is written when it fails, read by the report without any network call, and is not part of the list the window gets', async t => {
  const calls = []; const queue = queueWith(t, { rangeRequest: async () => { calls.push(1); throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }); }, remoteOpener: async () => { calls.push(1); throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }); } });
  const id = queue.add({ url: 'https://documents.example.org/report.pdf?signature=SECRETVALUE', engine: 'direct' }); await settle(queue);
  const job = queue.jobs.find(j => j.id === id); assert.equal(job.status, 'failed'); assert.equal(job.failure.code, 'ECONNRESET'); assert.equal(job.failure.host, 'documents.example.org');
  const before = calls.length, started = performance.now(), { text } = queue.report({ jobId: id }), took = performance.now() - started;
  assert.equal(calls.length, before, 'building the report makes no request'); assert.ok(took < 200, `the instant part took ${took.toFixed(1)} ms`);
  assert.ok(!text.includes('SECRETVALUE')); assert.match(text, /code ECONNRESET/); assert.match(text, /Hypernab/);
  const listed = queue.list().find(j => j.id === id); assert.ok(!('failure' in listed) && !('context' in listed));
});

test('no failure was recorded (a row from an older version): the report still works from the saved error text', async t => {
  const queue = queueWith(t, { rangeRequest: async () => { throw new Error('boom'); }, remoteOpener: async () => { throw new Error('boom'); } });
  const id = queue.add({ url: 'https://documents.example.org/report.pdf', engine: 'direct' }); await settle(queue);
  const job = queue.jobs.find(j => j.id === id); delete job.failure; job.error = `old error C:\\Users\\${user}\\x.mp4`;
  const { text } = queue.report({ jobId: id }); assert.match(text, /step unknown/); assert.ok(!text.includes(user));
});

test('a download that finishes keeps only the short summary: the failure record goes, the log is cut to the 6 events the list shows', async t => {
  const data = Buffer.alloc(300 * 1024, 5);
  const rangeSource = async (url, signal, headers) => {
    signal?.throwIfAborted(); const [, first, last] = /^bytes=(\d+)-(\d+)$/.exec(headers.Range), start = Number(first), end = Number(last);
    return { response: Object.assign(Readable.from([data.subarray(start, end + 1)]), { statusCode: 206, headers: { 'content-range': `bytes ${start}-${end}/${data.length}`, 'content-length': String(end - start + 1), 'content-type': 'application/pdf', etag: '"stable"' } }), url: new URL(url) };
  };
  const queue = queueWith(t, { rangeRequest: rangeSource, mediaVerifier: async () => ({ height: 720, width: 1280, audio: true }) });
  const id = queue.add({ url: 'https://documents.example.org/report.pdf', engine: 'direct', start: 'queue' });
  const job = queue.jobs.find(j => j.id === id);
  job.failure = { at: Date.now(), step: 'read', code: 'ECONNRESET' }; job.recovery = Array.from({ length: 20 }, (_, i) => ({ event: 'hls-retry', at: Date.now() + i, reason: 'network', code: 'ECONNRESET' }));
  queue.startNow(id); await settle(queue);
  assert.equal(job.status, 'completed'); assert.equal('failure' in job, false); assert.ok(job.recovery.length <= 6 + 3, `the log kept ${job.recovery.length} events`);
  assert.equal(queue.report({ jobId: id }).text.includes('Hypernab report'), true, 'even then a report can still be made');
});
