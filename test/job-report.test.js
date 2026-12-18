import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import net from 'node:net';
import http from 'node:http';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { setTimeout as wait } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { DownloadQueue } from '../src/downloads.js';
import { buildReport, runProbe, MAX_REPORT_BYTES, PROBE_BUDGET_MS } from '../src/job-report.js';
import { cleanExtensionContext, handoffContext, browserOf } from '../src/handoff-context.js';
import { failureRecord, MAX_ATTEMPTS } from '../src/failure.js';

const user = os.userInfo().username;
const tmp = prefix => fs.mkdtempSync(path.join(process.env.LOCALAPPDATA ? `${process.env.LOCALAPPDATA}/Temp/opencode` : os.tmpdir(), prefix));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0';
const facts = { app: '0.22.9', windows: '10.0.26100 (Windows 11)', node: '22.13.0', language: 'tr', tools: { ytDlp: true, ffmpeg: true, ffprobe: true }, settings: { maxConnections: 8, autoRetries: 2, speedLimited: false }, folderWritable: true, proxyVariables: false, extensionSeen: true, now: Date.UTC(2026, 11, 18, 12, 0, 0) };

function queueWith(t, options = {}) {
  const root = tmp('hypernab-report-queue-');
  for (const name of ['yt-dlp.exe', 'ffprobe.exe', 'ffmpeg.exe']) fs.writeFileSync(path.join(root, name), 'test-double');
  const queue = new DownloadQueue({ directory: path.join(root, 'downloads'), stateFile: path.join(root, 'queue.json'), toolsDirectory: root, autoRetries: 0, ...options });
  t.after(async () => { queue.stop(); for (let i = 0; i < 100 && queue.active.size; i++) await wait(10); fs.rmSync(root, { recursive: true, force: true }); });
  return queue;
}
const settle = async queue => { for (let i = 0; i < 600; i++) { if (!queue.active.size && !queue.jobs.some(job => ['queued', 'running'].includes(job.status))) return; await wait(10); } throw new Error('queue timeout'); };
const failing = { rangeRequest: async () => { throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }); }, remoteOpener: async () => { throw Object.assign(new Error('read ECONNRESET'), { code: 'ECONNRESET' }); } };

test('the extension summary is rebuilt field by field: odd, long or private-looking values are dropped, and it stays small', () => {
  const hostile = {
    v: 1, ext: '0.12.5', browser: 'Chrome 143', page: 'video.example.org', seen: 3, cookie: 'sid=SECRETCOOKIE', userAgent: UA, headers: { Authorization: 'Bearer SECRETTOKEN' },
    candidates: [{ kind: 'hls', host: 'cdn.example.org', mime: 'application/vnd.apple.mpegurl', size: 2048, url: 'https://cdn.example.org/a/b.m3u8?token=SECRETQUERY' }, { kind: 'x'.repeat(500), host: 'bad host/with path?q=1', mime: '<script>' }, ...Array.from({ length: 40 }, () => ({ kind: 'MP4', host: 'a.example.org' }))],
    chosen: { kind: 'HLS', host: 'cdn.example.org', index: 0, seenMs: 4000, why: 'playing' },
    lookups: Array.from({ length: 30 }, () => ({ kind: 'HLS', host: 'cdn.example.org', ms: 123, ok: false, error: `fail https://cdn.example.org/p?token=SECRETQUERY C:\\Users\\${user}\\a.txt ${'e'.repeat(2000)}` })),
    errors: [`error for ${user} ${'z'.repeat(5000)}`, 42, { a: 1 }]
  };
  const clean = cleanExtensionContext(hostile), json = JSON.stringify(clean);
  assert.ok(Buffer.byteLength(json) <= 1800, `${Buffer.byteLength(json)} bytes`);
  for (const secret of ['SECRETCOOKIE', 'SECRETTOKEN', 'SECRETQUERY', 'Mozilla', user, '<script>', 'bad host', '/a/b.m3u8', 'Authorization']) assert.ok(!json.includes(secret), `${secret} survived`);
  assert.deepEqual(Object.keys(clean).sort().filter(key => !['v', 'ext', 'browser', 'page', 'seen', 'candidates', 'chosen', 'lookups', 'errors'].includes(key)), []);
  assert.equal(clean.chosen.host, 'cdn.example.org'); assert.equal(clean.ext, '0.12.5');
  assert.equal(cleanExtensionContext(null), null); assert.equal(cleanExtensionContext('text'), null); assert.equal(cleanExtensionContext({ ext: 'x' }), null);
});

test('the capture context: the browser is a name and a version (never the full user-agent text), the page is a host (never a query), and an old extension (no summary) works', () => {
  assert.equal(browserOf(UA), 'Edge 143'); assert.equal(browserOf('Mozilla/5.0 (Windows NT 10.0; rv:128.0) Gecko/20100101 Firefox/128.0'), 'Firefox 128'); assert.equal(browserOf('curl/8'), null);
  const job = { url: 'https://cdn.example.org/a/index.m3u8?token=SECRETQUERY', nativeHls: true, engine: 'extractor', formatLabel: '1080p · HLS', formatId: 'v1' };
  const context = handoffContext({ userAgent: UA, pageUrl: 'https://video.example.org/watch?v=SECRETQUERY#t', cookies: [{ name: 'sid', value: 'SECRETCOOKIE' }] }, job, 'extension');
  const json = JSON.stringify(context);
  assert.deepEqual({ client: context.client, browser: context.browser, page: context.page, media: context.media, kind: context.kind }, { client: 'extension', browser: 'Edge 143', page: 'video.example.org', media: 'cdn.example.org', kind: 'HLS' });
  for (const secret of ['SECRETQUERY', 'SECRETCOOKIE', 'Mozilla', 'Windows NT', '/a/index']) assert.ok(!json.includes(secret), `${secret} in the context`);
  assert.equal(context.extension, undefined, 'an extension without a summary leaves that part out');
  const { text } = buildReport({ subject: { base: Date.now(), failure: failureRecord(new Error('x')), context, job: { kindLabel: 'HLS', status: 'failed', mediaHost: 'cdn.example.org', received: 0 } }, facts });
  assert.match(text, /handed over by the extension/); assert.match(text, /older extension version/); assert.ok(!text.includes('Mozilla'));
});

test('a download keeps the capture context with the job (extension summary included), shows it in its report, and it never reaches the window list or the history', async t => {
  const queue = queueWith(t, failing);
  const id = queue.add({ url: 'https://documents.example.org/report.pdf?sig=SECRETQUERY', engine: 'direct', userAgent: UA, pageUrl: 'https://video.example.org/watch?v=SECRETQUERY',
    context: { v: 1, ext: '0.12.5', browser: 'Chrome 143', page: 'video.example.org', seen: 2, candidates: [{ kind: 'HTTP', host: 'documents.example.org', size: 100 }], chosen: { kind: 'HTTP', host: 'documents.example.org', index: 0 }, lookups: [{ kind: 'HTTP', host: 'documents.example.org', ms: 120, ok: true }] } }, { client: 'extension' });
  await settle(queue);
  const job = queue.jobs.find(j => j.id === id); assert.equal(job.context.client, 'extension'); assert.equal(job.context.extension.ext, '0.12.5');
  const { text } = queue.report({ jobId: id });
  assert.match(text, /extension 0\.12\.5/); assert.match(text, /candidate: HTTP \| documents\.example\.org/); assert.match(text, /look-up: HTTP \| documents\.example\.org \| 0\.1 s \| ok/); assert.match(text, /browser Edge 143/);
  for (const secret of ['SECRETQUERY', 'Mozilla', user, 'Windows NT']) assert.ok(!text.includes(secret), `${secret} in the report`);
  assert.ok(!('context' in queue.list().find(j => j.id === id)));
  const saved = JSON.parse(fs.readFileSync(queue.stateFile, 'utf8')).find(j => j.id === id); assert.equal(saved.context.client, 'extension'); // kept with the job
  assert.ok(!JSON.stringify(saved.context).includes('SECRETQUERY'));
  // the history keeps explicit fields only; removing the job removes the context with it
  job.status = 'completed'; job.file = 'a.pdf'; job.directory = queue.directory; fs.writeFileSync(path.join(queue.directory, 'a.pdf'), 'x'); queue.archiveCompleted([job]);
  assert.ok(!JSON.stringify(await queue.historyPage({})).includes('extension'), 'the history holds no capture context');
  queue.clearFinished({ ids: [id] }); assert.equal(queue.jobs.find(j => j.id === id), undefined);
});

test('attempts that never became a download: the newest five, in memory, nothing private in them, each has a report', async t => {
  const queue = queueWith(t);
  const ids = [];
  for (let i = 0; i < 7; i++) ids.push(queue.noteAttempt('inspect', Object.assign(new Error(`failed https://cdn${i}.example.org/p?token=SECRETQUERY C:\\Users\\${user}\\v.mp4`), { code: 'ECONNRESET' }), { url: `https://cdn${i}.example.org/p?token=SECRETQUERY`, engine: 'direct', userAgent: UA }, { client: 'window' }));
  assert.ok(ids.every(Boolean)); const list = queue.attemptList(); assert.equal(list.length, MAX_ATTEMPTS); assert.equal(list[0].host, 'cdn6.example.org');
  assert.ok(!JSON.stringify(list).includes('SECRETQUERY') && !JSON.stringify(list).includes(user));
  assert.equal(queue.noteAttempt('inspect', Object.assign(new Error('x'), { code: 'duplicate' }), {}), null, 'a duplicate is not a failure');
  const { text } = queue.report({ attemptId: ids[6] });
  assert.match(text, /== Attempt ==/); assert.match(text, /kind inspect/); assert.match(text, /code ECONNRESET/); assert.match(text, /host cdn6\.example\.org/);
  for (const secret of ['SECRETQUERY', user, 'Mozilla']) assert.ok(!text.includes(secret));
  assert.throws(() => queue.report({ attemptId: ids[0] }), /./, 'the oldest attempt was dropped');
  assert.throws(() => queue.report({ jobId: 'no-such-job' }), /./);
});

test('size cap: a huge report keeps the newest log events and says what was left out; a normal one is far below the limit', () => {
  const recovery = Array.from({ length: 24 }, (_, i) => ({ event: 'hls-retry', at: 1000 + i * 100, reason: 'network', code: 'ECONNRESET', delayMs: 500, attempt: i, connections: 2 }));
  const subject = { base: 1000, failure: failureRecord(new Error('read ECONNRESET'), { host: 'cdn.example.org', kind: 'hls' }), recovery, job: { kindLabel: 'HLS', status: 'failed', mediaHost: 'cdn.example.org', received: 10, total: 100 }, context: null };
  const normal = buildReport({ subject, facts }); assert.ok(Buffer.byteLength(normal.text) < 20 * 1024); assert.equal(normal.truncated, false); assert.match(normal.text, /\+\d\.\d s {2}hls-retry/);
  const small = buildReport({ subject, facts, maxBytes: 2200 }); assert.ok(Buffer.byteLength(small.text) <= 2200); assert.equal(small.truncated, true); assert.match(small.text, /older events left out/);
  assert.equal(MAX_REPORT_BYTES, 200 * 1024);
});

// ---- the connection test ----
const okDeps = { lookup: async () => [{ address: '203.0.113.9', family: 4 }, { address: '2001:db8::1', family: 6 }], connect: async () => ({}), handshake: async () => ({ protocol: 'TLSv1.3', authorized: true }), request: async () => ({ status: 206, bytes: 1024 }) };
const target = { host: 'cdn.example.org', url: 'https://cdn.example.org/p?token=SECRETQUERY', port: 443, https: true, headers: { 'User-Agent': 'x' } };

test('connection test: ok, DNS failure, reset, TLS failure, HTTP refusal are each named; the address of a public server is shown, the URL is not', async () => {
  const seen = (await runProbe([target], { deps: okDeps })).text;
  assert.match(seen, /DNS: ok .*1 IPv4, 1 IPv6/); assert.match(seen, /TCP 443: ok/); assert.match(seen, /TLS: ok TLSv1\.3/); assert.match(seen, /HTTP 206, 1024 bytes/); assert.ok(!seen.includes('SECRETQUERY'));
  const err = code => async () => { throw Object.assign(new Error(code), { code }); };
  assert.match((await runProbe([target], { deps: { ...okDeps, lookup: err('ENOTFOUND') } })).text, /DNS: ENOTFOUND/);
  assert.match((await runProbe([target], { deps: { ...okDeps, connect: err('ECONNRESET') } })).text, /TCP 443: ECONNRESET/);
  assert.match((await runProbe([target], { deps: { ...okDeps, handshake: err('ECONNRESET') } })).text, /TLS: ECONNRESET/);
  assert.match((await runProbe([target], { deps: { ...okDeps, request: err('ECONNRESET') } })).text, /Request \(first 1 KB, no cookies\): ECONNRESET/);
  assert.match((await runProbe([{ ...target, https: false, port: 80 }], { deps: okDeps })).text, /TLS: not used/);
  const privateAnswer = (await runProbe([target], { deps: { ...okDeps, lookup: async () => [{ address: '192.168.1.5', family: 4 }] } })).text;
  assert.ok(!privateAnswer.includes('192.168.1.5')); assert.match(privateAnswer, /private\/local/);
});

test('connection test budget: a server that accepts and never answers still ends the whole test inside 4 s, and a late step is reported as a timeout', async t => {
  const server = net.createServer(() => {}); await new Promise(resolve => server.listen(0, '127.0.0.1', resolve)); t.after(() => server.close());
  const port = server.address().port;
  const slow = { lookup: async () => [{ address: '127.0.0.1', family: 4 }], connect: (_host, _port, address, signal) => new Promise((resolve, reject) => { const s = net.connect({ host: address, port }); s.once('connect', () => { s.destroy(); resolve({}); }); s.once('error', reject); signal.addEventListener('abort', () => { s.destroy(); reject(Object.assign(new Error('t'), { code: 'TIMEOUT' })); }); }),
    handshake: async () => ({}), request: (_url, _headers, signal) => new Promise((_resolve, reject) => { const req = http.get({ host: '127.0.0.1', port }); req.on('error', reject); signal.addEventListener('abort', () => { req.destroy(); reject(Object.assign(new Error('t'), { code: 'TIMEOUT' })); }); }) };
  const started = performance.now();
  const { text } = await runProbe([{ ...target, https: false, port }, { ...target, host: 'b.example.org' }, { ...target, host: 'c.example.org' }], { deps: slow });
  const took = performance.now() - started;
  assert.ok(took < PROBE_BUDGET_MS + 300, `the test took ${Math.round(took)} ms`); assert.match(text, /Request \(first 1 KB, no cookies\): TIMEOUT/);
  const stuck = { ...okDeps, lookup: () => new Promise(() => {}) }; // a resolver that never answers
  const lookupStarted = performance.now(); assert.match((await runProbe([target], { deps: stuck })).text, /DNS: TIMEOUT/); assert.ok(performance.now() - lookupStarted < 1800, 'DNS has its own 1.5 s limit');
});

test('connection test of a job: only the failing host and the job\'s own hosts (at most 3), only its own User-Agent/Referer headers, never a cookie', async t => {
  const queue = queueWith(t, failing);
  const id = queue.add({ url: 'https://documents.example.org/report.pdf?sig=SECRETQUERY', engine: 'direct', userAgent: 'Agent/1', referer: 'https://page.example.org/watch?x=1' });
  queue.sessions.set(id, [{ name: 'sid', value: 'SECRETCOOKIE', domain: 'documents.example.org' }]);
  await settle(queue);
  const requests = [];
  const deps = { ...okDeps, request: async (url, headers) => { requests.push({ url, headers }); return { status: 206, bytes: 1024 }; } };
  const { text } = await queue.reportProbe({ jobId: id }, { deps });
  assert.equal(requests.length, 1); assert.deepEqual(Object.keys(requests[0].headers).sort(), ['Referer', 'User-Agent']); assert.ok(!JSON.stringify(requests).includes('SECRETCOOKIE'));
  assert.ok(!text.includes('SECRETQUERY') && !text.includes('SECRETCOOKIE')); assert.match(text, /documents\.example\.org/);
});

// ---- the app's own endpoints, on a real engine started on a free port with its own data (never the installed app) ----
test('the engine: a failed quality look-up is remembered and reported; the report and the test answer; the extension may not ask', async t => {
  const temp = tmp('hypernab-report-api-'); fs.mkdirSync(path.join(temp, 'data')); fs.mkdirSync(path.join(temp, 'downloads'));
  const probe = http.createServer(); probe.listen(0, '127.0.0.1'); await once(probe, 'listening');
  const port = probe.address().port; await new Promise(resolve => probe.close(resolve));
  const root = fileURLToPath(new URL('../', import.meta.url));
  const child = spawn(process.execPath, ['src/server.js'], { cwd: root, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, HYPERNAB_PORT: String(port), HYPERNAB_DATA_DIR: path.join(temp, 'data'), HYPERNAB_DOWNLOAD_DIR: path.join(temp, 'downloads') } });
  let stderr = ''; child.stderr.on('data', chunk => { stderr += chunk; });
  t.after(async () => { if (child.exitCode === null) { child.kill(); await once(child, 'exit'); } fs.rmSync(temp, { recursive: true, force: true }); });
  const base = `http://127.0.0.1:${port}`;
  for (let i = 0; i < 100; i++) { try { if ((await fetch(base)).status === 200) break; } catch { /* starting */ } if (child.exitCode !== null) throw new Error(stderr || 'server exited'); await wait(30); }
  const token = (await (await fetch(`${base}/api/bootstrap`, { headers: { 'Sec-Fetch-Site': 'same-origin' } })).json()).token;
  const call = (route, body, headers = {}) => fetch(base + route, { method: body === undefined ? 'GET' : 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...headers }, body: body === undefined ? undefined : JSON.stringify(body) });
  const failed = await call('/api/inspect', { url: 'https://hypernab-no-such-name.invalid/video?token=SECRETQUERY', engine: 'direct' });
  const body = await failed.json(); assert.equal(failed.status, 400); assert.ok(body.attemptId, 'the error answer names the attempt');
  assert.doesNotMatch(body.error, /getaddrinfo|ENOTFOUND|EAI_AGAIN|hypernab-no-such-name/, 'the window gets a plain sentence, not the raw network error'); assert.ok(body.error.length > 30);
  const attempts = await (await call('/api/attempts')).json(); assert.equal(attempts.length, 1); assert.equal(attempts[0].id, body.attemptId); assert.ok(!JSON.stringify(attempts).includes('SECRETQUERY'));
  const started = performance.now(), report = await (await call('/api/report', { attemptId: body.attemptId })).json(), took = performance.now() - started;
  assert.match(report.text, /Hypernab report/); assert.match(report.text, /step dns/); assert.match(report.text, /ENOTFOUND|EAI_AGAIN/, 'the raw code stays in the report'); assert.match(report.text, /hypernab-no-such-name\.invalid/); assert.ok(!report.text.includes('SECRETQUERY')); assert.ok(took < 1000, `report ${Math.round(took)} ms`);
  const testStarted = performance.now(), probed = await (await call('/api/report/probe', { attemptId: body.attemptId })).json();
  assert.match(probed.text, /Connection test/); assert.match(probed.text, /DNS: (ENOTFOUND|EAI_AGAIN|TIMEOUT)/); assert.ok(performance.now() - testStarted < PROBE_BUDGET_MS + 500);
  const refused = await call('/api/report', { attemptId: body.attemptId }, { Origin: `chrome-extension://${'a'.repeat(32)}` }); assert.equal(refused.status, 403);
  assert.equal((await call('/api/report', { attemptId: 'nope' })).status, 400);
});

test('a failed job: the row gets a plain sentence for a network error while the report keeps the raw code; the report tells job restarts from piece retries', async t => {
  const dns = Object.assign(new Error('getaddrinfo ENOTFOUND media.example.org'), { code: 'ENOTFOUND', hostname: 'media.example.org' });
  const queue = queueWith(t, { rangeRequest: async () => { throw dns; }, remoteOpener: async () => { throw dns; } });
  const id = queue.add({ url: 'https://media.example.org/report.pdf', engine: 'direct' }); await settle(queue);
  const job = queue.jobs.find(j => j.id === id); assert.doesNotMatch(job.error, /getaddrinfo|ENOTFOUND/); assert.equal(job.failure.code, 'ENOTFOUND'); assert.match(job.failure.message, /ENOTFOUND/);
  job.recovery = Array.from({ length: 6 }, (_, i) => ({ event: 'hls-retry', at: Date.now() + i, reason: 'network', code: 'ECONNRESET', delayMs: 500, attempt: i + 1 }));
  const { text } = queue.report({ jobId: id }); assert.match(text, /job restarts used 0 \(the whole download started again\)/); assert.match(text, /piece\/request retries in the log 6/); assert.doesNotMatch(text, /automatic retries used/);
});
