import dns from 'node:dns';
import net from 'node:net';
import tls from 'node:tls';
import { requestRemote } from './network.js';
import { isPrivateAddress } from './security.js';
import { scrub, hostOnly, token } from './report-redact.js';

// The report of ONE error (a download, or an attempt that never became one). Plain text, built here and shown to the user first;
// nothing is sent or saved by itself. Two parts: the text itself comes only from records written when the error happened (no network,
// no disk: instant), and the connection test is a separate, bounded step the window starts at the same moment and adds to the text.
// The report is written in English on purpose: it is read by the people who help, in the same words whatever the interface language.

export const MAX_REPORT_BYTES = 200 * 1024;
export const PROBE_BUDGET_MS = 4000;
const STEP_MS = { dns: 1500, tcp: 1500, tls: 1500, request: 2000 };

const bytesText = n => (Number.isFinite(n) && n >= 0 ? (n < 1024 ? `${n} B` : n < 1048576 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1048576).toFixed(1)} MB`) : '?');
const secondsText = ms => (Number.isFinite(ms) ? `${(ms / 1000).toFixed(1)} s` : '?');
const yesNo = value => (value === true ? 'yes' : value === false ? 'no' : 'unknown');
const line = (label, value) => (value === null || value === undefined || value === '' ? null : `${label}: ${value}`);
const join = (...parts) => parts.filter(part => part !== null && part !== undefined && part !== '').join(' | ');

function environment(facts) {
  return ['== Environment ==', join(`Hypernab ${facts.app}`, `Windows ${facts.windows}`, `Node ${facts.node}`, `interface language ${facts.language}`),
    join(`yt-dlp: ${yesNo(facts.tools?.ytDlp)}`, `ffmpeg: ${yesNo(facts.tools?.ffmpeg)}`, `ffprobe: ${yesNo(facts.tools?.ffprobe)}`),
    join(`max connections ${facts.settings?.maxConnections}`, `job restarts allowed ${facts.settings?.autoRetries}`, `speed limit set: ${yesNo(facts.settings?.speedLimited)}`,
      `download folder writable: ${yesNo(facts.folderWritable)}`, `proxy variables set: ${yesNo(facts.proxyVariables)}`),
    join(`browser extension seen in the last 3 min: ${yesNo(facts.extensionSeen)}`, `report made ${new Date(facts.now).toISOString()}`)];
}

function failureSection(failure, base) {
  if (!failure) return ['== Error ==', 'No error was recorded for this item.'];
  return ['== Error ==',
    join(`step ${failure.step}`, `code ${failure.code || 'none'}`, failure.status ? `HTTP ${failure.status}` : null, failure.kind ? `kind ${failure.kind}` : null),
    line('Message', failure.message),
    join(failure.host ? `host ${failure.host}` : null, failure.family ? `IPv${failure.family}` : null, failure.http ? `HTTP/${failure.http}` : null,
      failure.sawData === true ? 'data arrived before the error' : failure.sawData === false ? 'no data arrived before the error' : null),
    join(Number.isFinite(failure.bytes) ? `received ${bytesText(failure.bytes)}${Number.isFinite(failure.total) ? ` of ${bytesText(failure.total)}` : ''}` : null,
      Number.isFinite(failure.attempt) ? `job restart ${failure.attempt}` : null, Number.isFinite(failure.connections) ? `connections ${failure.connections}` : null,
      Number.isFinite(failure.elapsedMs) ? `after ${secondsText(failure.elapsedMs)}` : null,
      Number.isFinite(failure.at) && Number.isFinite(base) ? `+${secondsText(failure.at - base)} from start` : null)].filter(Boolean);
}

function logSection(recovery, base) {
  const entries = recovery.slice(-24);
  if (!entries.length) return ['== Log ==', 'No retries or recovery events.'];
  return ['== Log (newest last) ==', ...entries.map(item => `+${secondsText(item.at - base)}  ${item.event}${item.reason ? ` (${item.reason})` : ''}${item.code ? ` ${item.code}` : ''}${item.status ? ` HTTP ${item.status}` : ''}${item.delayMs ? ` wait ${secondsText(item.delayMs)}` : ''}${Number.isFinite(item.attempt) ? ` #${item.attempt}` : ''}${Number.isFinite(item.connections) ? ` connections ${item.connections}` : ''}${Number.isFinite(item.elapsedMs) && item.event === 'transfer-observed' ? ` first data after ${secondsText(item.elapsedMs)}` : ''}`)];
}

function extensionSection(context) {
  if (!context) return ['== Capture (extension / window) ==', 'No capture information was kept for this item.'];
  const ext = context.extension;
  const lines = ['== Capture (extension / window) ==',
    join(`handed over by the ${context.client}`, context.browser ? `browser ${context.browser}` : null, context.kind ? `kind ${context.kind}` : null, context.quality ? `quality ${context.quality}` : null, context.format ? `format ${context.format}` : null),
    join(context.page ? `page host ${context.page}` : null, context.media ? `media host ${context.media}` : null, context.audioTrack ? `sound ${context.audioTrack}` : null, Number.isFinite(context.subtitles) ? `subtitle tracks ${context.subtitles}` : null)];
  if (!ext) { lines.push(context.client === 'extension' ? 'The extension sent no diagnostic summary (an older extension version).' : null); return lines.filter(Boolean); }
  lines.push(join(`extension ${ext.ext || '?'}`, ext.browser ? `browser ${ext.browser}` : null, ext.page ? `page ${ext.page}` : null, Number.isFinite(ext.seen) ? `${ext.seen} candidates seen` : null, ext.drm ? 'DRM suspected' : null, Number.isFinite(ext.frames) ? `${ext.frames} frames` : null));
  if (ext.chosen) lines.push(join(`chosen: ${ext.chosen.kind || '?'} ${ext.chosen.host || '?'}`, Number.isFinite(ext.chosen.index) ? `rank ${ext.chosen.index + 1}` : null, ext.chosen.why ? `why ${ext.chosen.why}` : null, Number.isFinite(ext.chosen.seenMs) ? `seen ${secondsText(ext.chosen.seenMs)} before the click` : null));
  for (const item of ext.candidates || []) lines.push(`  candidate: ${join(item.kind || '?', item.host || '?', item.mime, Number.isFinite(item.size) ? bytesText(item.size) : null, item.partial ? 'partial' : null, item.playing ? 'playing' : null)}`);
  for (const item of ext.lookups || []) lines.push(`  look-up: ${join(item.kind || '?', item.host || '?', Number.isFinite(item.ms) ? secondsText(item.ms) : null, item.ok === true ? 'ok' : item.ok === false ? 'failed' : null, Number.isFinite(item.options) ? `${item.options} qualities` : null, item.error)}`);
  for (const text of ext.errors || []) lines.push(`  extension error: ${text}`);
  return lines;
}

function jobSection(job) {
  return ['== Download ==',
    join(`kind ${job.kindLabel}`, `status ${job.status}`, job.quality ? `quality ${job.quality}` : null, `hosts: media ${job.mediaHost || '?'}${job.pageHost ? `, page ${job.pageHost}` : ''}${job.audioHost ? `, sound ${job.audioHost}` : ''}`),
    join(`received ${bytesText(job.received)}${Number.isFinite(job.total) && job.total > 0 ? ` of ${bytesText(job.total)}` : ''}`, Number.isFinite(job.autoRetries) ? `job restarts used ${job.autoRetries} (the whole download started again)` : null, Number.isFinite(job.pieceRetries) ? `piece/request retries in the log ${job.pieceRetries}` : null,
      job.connections ? `connections ${job.connections}` : null, job.firstDataMs ? `first data after ${secondsText(job.firstDataMs)}` : null, Number.isFinite(job.elapsedMs) ? `elapsed ${secondsText(job.elapsedMs)}` : null)];
}

// subject: a plain description made by the queue (never the raw job): see DownloadQueue.reportSubject.
export function buildReport({ subject, facts, maxBytes = MAX_REPORT_BYTES }) {
  const base = subject.base;
  const head = ['Hypernab report', 'This text was made on your computer. Nothing was sent. Addresses are reduced to the host, folders and user names are removed.', ''];
  const sections = [environment(facts), subject.job ? jobSection(subject.job) : ['== Attempt ==', join(`kind ${subject.attempt.kind}`, `started by the ${subject.attempt.client}`, subject.attempt.host ? `host ${subject.attempt.host}` : null, subject.attempt.engine ? `engine ${subject.attempt.engine}` : null, subject.attempt.mediaKind ? `media kind ${subject.attempt.mediaKind}` : null, `at ${new Date(subject.attempt.at).toISOString()}`)],
    failureSection(subject.failure, base)];
  if (subject.failure?.stderr?.length) sections.push(['== Program output (last lines, scrubbed) ==', ...subject.failure.stderr.map(text => `  ${text}`)]);
  sections.push(extensionSection(subject.context));
  const logLines = subject.job ? logSection(subject.recovery || [], base) : null;
  const build = skip => [...head, ...sections.flatMap(section => [...section, '']), ...(logLines ? [...(skip ? [logLines[0], `(${skip} older events left out: report size limit)`, ...logLines.slice(1 + skip)] : logLines), ''] : [])].join('\r\n');
  // Over the size limit: the oldest log events go first (a single error is normally under 20 KB).
  let skip = 0, text = build(0), truncated = false;
  while (Buffer.byteLength(text) > maxBytes && logLines && skip < logLines.length - 1) { skip = Math.min(logLines.length - 1, skip + 4); text = build(skip); truncated = true; }
  if (Buffer.byteLength(text) > maxBytes) { text = Buffer.from(text).subarray(0, maxBytes - 40).toString('utf8') + '\r\n(report cut: size limit)'; truncated = true; }
  return { text, truncated };
}

// ---- the connection test: DNS, TCP, TLS and one small ranged request per host; hosts in parallel; one hard limit for everything ----

const remaining = (total, ms) => AbortSignal.any([total, AbortSignal.timeout(ms)]);
// Runs one step with its own timeout inside the total budget. Whatever it returns or throws, it ends by `ms` (a late result is dropped).
function step(total, ms, work) {
  const signal = remaining(total, ms), started = performance.now();
  return new Promise(resolve => {
    const done = value => resolve({ ...value, ms: Math.round(performance.now() - started) });
    if (signal.aborted) return done({ ok: false, code: 'TIMEOUT' });
    signal.addEventListener('abort', () => done({ ok: false, code: 'TIMEOUT' }), { once: true });
    Promise.resolve().then(() => work(signal)).then(value => done({ ok: true, ...value }), error => done({ ok: false, code: token(error?.code) || (error?.name === 'AbortError' || error?.name === 'TimeoutError' ? 'TIMEOUT' : 'ERROR'), detail: scrub(error?.message || '', { max: 80 }) }));
  });
}

export const defaultProbeDeps = {
  lookup: (host, signal) => new Promise((resolve, reject) => { dns.lookup(host, { all: true }, (error, records) => (error ? reject(error) : resolve(records))); signal.addEventListener('abort', () => reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })), { once: true }); }),
  connect: (host, port, address, signal) => new Promise((resolve, reject) => {
    const socket = net.connect({ host: address, port }); const close = () => socket.destroy();
    signal.addEventListener('abort', () => { close(); reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })); }, { once: true });
    socket.once('connect', () => { socket.destroy(); resolve({}); }); socket.once('error', reject);
  }),
  handshake: (host, port, address, signal) => new Promise((resolve, reject) => {
    const socket = tls.connect({ host: address, port, servername: net.isIP(host) ? undefined : host });
    signal.addEventListener('abort', () => { socket.destroy(); reject(Object.assign(new Error('timeout'), { code: 'TIMEOUT' })); }, { once: true });
    socket.once('secureConnect', () => { const info = { protocol: socket.getProtocol?.() || null, authorized: socket.authorized }; socket.destroy(); resolve(info); });
    socket.once('error', reject);
  }),
  request: async (url, headers, signal) => {
    const { response } = await requestRemote(url, signal, { ...headers, Range: 'bytes=0-1023' });
    return new Promise((resolve, reject) => {
      let bytes = 0; const status = response.statusCode;
      response.on('data', chunk => { bytes += chunk.length; if (bytes >= 1024) response.destroy(); });
      response.once('close', () => resolve({ status, bytes, http: response.httpVersion }));
      response.once('error', error => (bytes ? resolve({ status, bytes, http: response.httpVersion }) : reject(error)));
    });
  }
};

const addressClass = address => (isPrivateAddress(address) ? 'private' : 'public');

async function probeHost(target, total, deps) {
  const out = [`  ${target.host}`];
  const dnsResult = await step(total, STEP_MS.dns, async signal => ({ records: await deps.lookup(target.host, signal) }));
  if (!dnsResult.ok) { out.push(`    DNS: ${dnsResult.code} (${dnsResult.ms} ms)`); return out; }
  const records = dnsResult.records || [];
  const v4 = records.filter(r => r.family === 4), v6 = records.filter(r => r.family === 6);
  // Public addresses (a server or CDN, not the user's own) help to tell DNS filtering from a route problem; a private address is only counted.
  const shown = records.filter(r => addressClass(r.address) === 'public').slice(0, 4).map(r => r.address);
  out.push(`    DNS: ok (${dnsResult.ms} ms) ${v4.length} IPv4, ${v6.length} IPv6${shown.length ? ` [${shown.join(', ')}]` : ''}${records.some(r => addressClass(r.address) === 'private') ? ' (a private/local address was returned)' : ''}`);
  const first = records.find(r => r.family === 4) || records[0];
  if (!first) { out.push('    TCP: no address'); return out; }
  const tcp = await step(total, STEP_MS.tcp, signal => deps.connect(target.host, target.port, first.address, signal));
  out.push(`    TCP ${target.port}: ${tcp.ok ? 'ok' : tcp.code} (${tcp.ms} ms, IPv${first.family})`);
  if (tcp.ok && target.https) {
    const secure = await step(total, STEP_MS.tls, signal => deps.handshake(target.host, target.port, first.address, signal));
    out.push(`    TLS: ${secure.ok ? `ok ${secure.protocol || ''}${secure.authorized === false ? ' (certificate not trusted)' : ''}` : secure.code} (${secure.ms} ms)`);
  } else if (tcp.ok) out.push('    TLS: not used (plain http)');
  if (tcp.ok) {
    const request = await step(total, STEP_MS.request, signal => deps.request(target.url, target.headers, signal));
    out.push(`    Request (first 1 KB, no cookies): ${request.ok ? `HTTP ${request.status}, ${request.bytes} bytes` : request.code}${request.detail ? ` ${request.detail}` : ''} (${request.ms} ms)`);
  }
  return out;
}

// targets: [{ host, url, port, https, headers }], at most 3, built from the record by the queue. Returns the text block to add to the report.
export async function runProbe(targets, { budgetMs = PROBE_BUDGET_MS, deps = defaultProbeDeps } = {}) {
  const started = performance.now();
  const total = AbortSignal.timeout(budgetMs);
  const list = targets.slice(0, 3);
  const results = await Promise.all(list.map(target => probeHost(target, total, deps).catch(() => [`  ${target.host}`, '    test failed'])));
  const body = results.flat();
  const ms = Math.round(performance.now() - started);
  return { text: ['== Connection test (made when the report was opened) ==', ...(body.length ? body : ['  no host to test']), `  total ${ms} ms${total.aborted ? ' (time limit reached)' : ''}`].join('\r\n'), ms };
}

export const hostOfAddress = hostOnly;
