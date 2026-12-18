import { scrub, scrubLines, hostOnly, token } from './report-redact.js';

// The record of the LAST error of a download (job.failure) or of an attempt that never became a download (an inspection, a hand-over).
// It is written at the moment of the failure from the error object itself, never guessed later, and it holds nothing private:
// a host, an error code, a scrubbed message and a few numbers (see report-redact.js). Small enough to live in queue.json with the job.
//
// The network layer tags an error where it knows more than the error says (network.js, security.js, hls-download.js, media.js):
//   hnStep (dns|tcp|tls|http|read|write|merge|resolve|download|handoff), hnHost, hnFamily (4|6), hnHttp ('1.1'), hnSawData (any byte
//   of the piece arrived), hnStderr + hnExit (a program's last output and exit code).
// A tag never changes how an error is handled; it only travels with the error object.

const dnsCodes = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EAI_NODATA', 'EAI_NONAME']);
const tcpCodes = new Set(['ECONNREFUSED', 'ENETUNREACH', 'EHOSTUNREACH', 'ENETDOWN', 'EADDRNOTAVAIL']);
const writeCodes = new Set(['ENOSPC', 'EACCES', 'EPERM', 'EROFS', 'EBUSY', 'EMFILE', 'ENAMETOOLONG', 'EDQUOT', 'EISDIR', 'ENOTDIR', 'ENOENT']);
const tlsPattern = /^(?:CERT_|ERR_TLS|ERR_SSL|ERR_OSSL|DEPTH_ZERO|UNABLE_TO_|SELF_SIGNED|HOSTNAME_MISMATCH|ERR_CERT)/;
export const STEPS = ['dns', 'tcp', 'tls', 'http', 'read', 'write', 'merge', 'resolve', 'download', 'handoff'];

// Called by the network layer on an error object: keeps what is already known, adds what is new.
export function tag(error, facts) {
  if (!error || typeof error !== 'object') return error;
  for (const [key, value] of Object.entries(facts)) if (value !== undefined && value !== null && error[key] === undefined) { try { Object.defineProperty(error, key, { value, enumerable: false, configurable: true, writable: true }); } catch { /* a frozen error keeps no tag */ } }
  return error;
}

// Copy the tags of one error to another (an explained error keeps what the original carried).
export function inherit(target, source) {
  for (const key of ['hnStep', 'hnHost', 'hnFamily', 'hnHttp', 'hnSawData', 'hnStderr', 'hnExit']) if (source?.[key] !== undefined) tag(target, { [key]: source[key] });
  return target;
}

const codeOf = error => {
  const own = typeof error?.code === 'string' ? error.code : typeof error?.cause?.code === 'string' ? error.cause.code : null;
  if (own) return token(own, 40);
  const name = error?.name;
  if (name === 'TimeoutError') return 'TIMEOUT';
  if (name === 'AbortError') return 'ABORTED';
  const type = error?.constructor?.name;
  if (type === 'NetworkStallError') return 'NETWORK_STALL';
  if (type === 'IncompleteResourceError') return 'INCOMPLETE';
  if (type === 'SourceExpiredError') return 'SOURCE_EXPIRED';
  if (type === 'SourceChangedError') return 'SOURCE_CHANGED';
  if (type === 'IntegrityError') return 'INTEGRITY';
  if (type === 'RangeUnsupportedError') return 'NO_RANGE';
  return null;
};

const statusOf = error => {
  const status = Number(error?.status ?? error?.statusCode);
  if (Number.isInteger(status) && status >= 100 && status < 600) return status;
  const text = String(error?.hnStderr || error?.message || '');
  const found = /HTTP(?: Error)? (\d{3})/i.exec(text);
  return found ? Number(found[1]) : null;
};

// A step named on purpose (a name lookup, a merge, a program) is believed first; then the code, which says more than where the socket
// happened to be; then the socket's own state (tcp / tls / read, see network.js); then the default: the error came while reading.
export function stepOf(error) {
  const named = STEPS.includes(error?.hnStep) ? error.hnStep : null;
  if (named && !['tcp', 'tls', 'read'].includes(named)) return named;
  const code = codeOf(error) || '';
  if (dnsCodes.has(code)) return 'dns';
  if (tcpCodes.has(code)) return 'tcp';
  if (tlsPattern.test(code)) return 'tls';
  if (writeCodes.has(code)) return 'write';
  if (statusOf(error) || ['SOURCE_EXPIRED'].includes(code)) return 'http';
  return named || 'read';
}

// error -> the record. `context` carries what only the caller knows: the kind of transfer, the job's host, sizes, counters.
export function failureRecord(error, context = {}) {
  const status = statusOf(error);
  const record = {
    at: Date.now(),
    step: stepOf(error),
    code: codeOf(error) || (status ? `HTTP_${status}` : null),
    status,
    message: scrub(error?.message || String(error || ''), { max: 240 }),
    host: error?.hnHost ? hostOnly(`https://${error.hnHost}`) : context.host || null,
    family: error?.hnFamily === 6 ? 6 : error?.hnFamily === 4 ? 4 : null,
    http: error?.hnHttp === '1.1' ? '1.1' : null,
    sawData: typeof error?.hnSawData === 'boolean' ? error.hnSawData : null,
    kind: context.kind || null, // hls | http | yt-dlp | inspect | handoff ...
    bytes: Number.isFinite(context.bytes) ? Math.max(0, Math.round(context.bytes)) : null,
    total: Number.isFinite(context.total) ? Math.max(0, Math.round(context.total)) : null,
    attempt: Number.isFinite(context.attempt) ? context.attempt : null,
    connections: Number.isFinite(context.connections) ? context.connections : null,
    elapsedMs: Number.isFinite(context.elapsedMs) ? Math.max(0, Math.round(context.elapsedMs)) : null
  };
  if (error?.hnExit !== undefined && Number.isInteger(error.hnExit)) record.exit = error.hnExit;
  if (error?.hnStderr) record.stderr = scrubLines(error.hnStderr, { count: 20, max: 200 });
  for (const key of Object.keys(record)) if (record[key] === null || record[key] === undefined) delete record[key];
  return record;
}

// An attempt that never became a download (a quality look-up, a pasted list, a hand-over from the extension): the newest few, in memory only.
export const MAX_ATTEMPTS = 5;
export class AttemptLog {
  constructor(makeId) { this.items = []; this.makeId = makeId; }
  add({ kind, error, input = {}, client = 'window', extra = {} }) {
    const host = (() => { try { return hostOnly(input.url) === '?' ? null : hostOnly(input.url); } catch { return null; } })();
    const entry = {
      id: this.makeId(), at: Date.now(), kind: token(kind) || 'inspect', client: client === 'extension' ? 'extension' : 'window',
      failure: failureRecord(error, { host, kind }), host,
      engine: token(input.engine), mediaKind: token(input.mediaKind), ...extra
    };
    for (const key of Object.keys(entry)) if (entry[key] === null || entry[key] === undefined) delete entry[key];
    this.items = [...this.items, entry].slice(-MAX_ATTEMPTS);
    return entry;
  }
  get(id) { return this.items.find(item => item.id === id) || null; }
  list() { return this.items.map(({ id, at, kind, client, host, failure }) => ({ id, at, kind, client, host: host || null, message: failure.message || '', code: failure.code || null })).reverse(); }
}
