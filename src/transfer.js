import { m } from './messages.js';
import { setAside } from './leftovers.js';
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { requestRemote } from './network.js';
import { createHash } from 'node:crypto';
import { AdaptiveWindow } from './connection-budget.js';
import { RemoteResponseError, isTransient, explainCut } from './recovery.js';

export class RangeUnsupportedError extends Error {}

// Up to `limit` indexes spread over [0, count), always including the first and the last.
export function spreadIndexes(count, limit) {
  if (count <= 0 || limit <= 0) return [];
  if (count <= limit) return Array.from({ length: count }, (_, i) => i);
  if (limit === 1) return [count - 1];
  return [...new Set(Array.from({ length: limit }, (_, i) => Math.round(i * (count - 1) / (limit - 1))))];
}
export class SourceChangedError extends Error {}
export class SourceExpiredError extends Error {}
export class IntegrityError extends Error {}
export class RateLimitedError extends RemoteResponseError {
  constructor(milliseconds, status = 429) { super(status); this.message = m('e.the-server-applied-a-temporary-connection'); this.retryAfter = milliseconds; }
}

function checkStatus(response) {
  if ([401, 403, 410].includes(response.statusCode)) throw Object.assign(new SourceExpiredError(m('e.http-code-the-source-address-access', { code: response.statusCode })), { status: response.statusCode });
  if ([429, 503].includes(response.statusCode)) {
    const value = response.headers['retry-after'];
    const ms = /^\d+(?:\.\d+)?$/.test(value || '') ? Number(value) * 1000 : Date.parse(value) - Date.now();
    throw new RateLimitedError(Number.isFinite(ms) ? Math.max(0, ms) : 1000, response.statusCode);
  }
  if ([202, 408, 425, 500, 502, 504].includes(response.statusCode)) throw new RemoteResponseError(response.statusCode, response.headers);
}

// The response's own validator when it differs from the expected one, otherwise null.
function foreignValidator(response, validator) {
  if (!validator) return null;
  const value = response.headers[validator.type === 'etag' ? 'etag' : 'last-modified'];
  return value && value !== validator.value ? value : null;
}

function checkValidator(response, validator) {
  if (foreignValidator(response, validator)) throw new SourceChangedError(m('e.the-source-file-changed-during-the'));
}

async function hashRange(file, start, end, signal) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { start, end, signal })) hash.update(chunk);
  return hash.digest('hex');
}

async function hashFile(file, signal) {
  const hash = createHash('sha256');
  for await (const chunk of fs.createReadStream(file, { signal })) hash.update(chunk);
  return hash.digest('hex');
}

export async function publishFile(partial, destination, signal) {
  signal?.throwIfAborted();
  const total = fs.statSync(partial).size;
  let reusedExisting = false, sha256 = null;
  if (fs.existsSync(destination)) {
    if (fs.statSync(destination).size !== total) throw new Error(m('e.the-target-file-already-exists-and'));
    const hashes = await Promise.all([hashFile(partial, signal), hashFile(destination, signal)]);
    if (hashes[0] !== hashes[1]) throw new Error(m('e.the-content-of-the-target-file'));
    sha256 = hashes[0]; reusedExisting = true;
    signal?.throwIfAborted(); fs.rmSync(partial);
  } else {
    try { await fs.promises.link(partial, destination); }
    catch (error) {
      if (!['EPERM', 'ENOTSUP', 'EOPNOTSUPP'].includes(error.code)) throw error;
      await fs.promises.copyFile(partial, destination, fs.constants.COPYFILE_EXCL);
    }
    fs.rmSync(partial);
  }
  return { reusedExisting, sha256 };
}

export async function probeRange({ url, headers = {}, signal, request = requestRemote }) {
  signal?.throwIfAborted();
  const { response, url: finalUrl } = await request(url, signal, { ...headers, Range: 'bytes=0-0' });
  try {
    checkStatus(response);
    const match = /^bytes 0-0\/(\d+)$/.exec(response.headers['content-range'] || '');
    const total = match ? Number(match[1]) : 0;
    // What the server did say stays with the error, so a caller can use the headers without asking a second time.
    if (!Number.isSafeInteger(total) || total <= 0) throw Object.assign(new RangeUnsupportedError(m('e.the-source-does-not-support-byte-range')), { observed: { status: response.statusCode, headers: { ...response.headers }, url: String(finalUrl?.href || finalUrl || url) } });
    validateRange(response, 0, 0, total);
    const etag = response.headers.etag;
    const modified = response.headers['last-modified'];
    const validator = typeof etag === 'string' && /^"[^"\x00-\x20\x7f]*"$/.test(etag) ? { type: 'etag', value: etag }
      : typeof modified === 'string' && /GMT$/.test(modified) && Number.isFinite(Date.parse(modified)) ? { type: 'modified', value: modified } : null;
    return { total, validator, contentType: String(response.headers['content-type'] || ''), disposition: String(response.headers['content-disposition'] || ''), url: String(finalUrl || url) };
  } catch (error) {
    if (error instanceof RateLimitedError) error.host = new URL(finalUrl || url).hostname;
    throw error;
  } finally { response.destroy(); }
}

export function planRanges(total, blockSize = 2 * 1024 * 1024) {
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(blockSize) || blockSize <= 0) throw new Error(m('e.invalid-file-part-size'));
  if (Math.ceil(total / blockSize) > 100000) throw new Error(m('e.the-file-has-too-many-parts'));
  return Array.from({ length: Math.ceil(total / blockSize) }, (_, index) => ({ index, start: index * blockSize, end: Math.min(total - 1, (index + 1) * blockSize - 1) }));
}

export function validateRange(response, start, end, total) {
  checkStatus(response);
  const match = /^bytes (\d+)-(\d+)\/(\d+)$/.exec(response.headers['content-range'] || '');
  if (response.statusCode !== 206 || !match || Number(match[1]) !== start || Number(match[2]) !== end || Number(match[3]) !== total) {
    throw new RangeUnsupportedError(m('e.the-server-did-not-confirm-the', { code: response.statusCode }));
  }
  if (response.headers['content-encoding'] && response.headers['content-encoding'] !== 'identity') throw new RangeUnsupportedError(m('e.safe-segmented-download-is-not-possible'));
  if (response.headers['content-length'] && Number(response.headers['content-length']) !== end - start + 1) throw new RangeUnsupportedError(m('e.the-part-size-does-not-match'));
}

// Checkpoint v2 stores an exact partition plus hashes of committed segments.
// v1/malformed/changed checkpoints are archived, never guessed or discarded.
// `workDirectory`: where the half file and its checkpoint live (the hidden work folder, so the download folder shows finished files only);
// default = next to `destination`, the earlier behaviour. The finished file is linked into `destination` only after verification.
export async function downloadParallel({ workDirectory = null, url, headers = {}, destination, sourceKey, signal, connections = 8, blockSize = 2 * 1024 * 1024, request = requestRemote, sourceProbe, onProgress = () => {}, verify = async () => {}, overlap = 64, minSplitBytes = 128 * 1024, retryDelay = 250, maxResumeSamples = 12, resumeRetryDelay = 1500, onThrottle = () => {}, onLimit = () => {}, rateWaitMax = 120000, rateGiveUpMs = 240000, throttle = async () => {}, contended = () => false, throughputWindowMs = 3000, plateauHoldMs = 60000, clock = () => performance.now() }) {
  signal?.throwIfAborted();
  const { total, validator } = sourceProbe || await probeRange({ url, headers, signal, request });
  if (!Number.isInteger(overlap) || overlap < 1 || overlap > 4096) throw new Error(m('e.invalid-overlap-size'));
  const maximum = Math.min(Math.max(1, Math.trunc(connections) || 1), 8);
  const window = new AdaptiveWindow(maximum, 2, { plateauHoldMs, contended });
  const home = workDirectory || path.dirname(destination), partial = path.join(home, `${path.basename(destination)}.parallel.part`), checkpoint = path.join(home, `${path.basename(destination)}.ranges.json`);
  const identity = { version: 2, total, blockSize, sourceKey, validator, overlap };
  let parts = planRanges(total, blockSize).map(p => ({ id: p.index, start: p.start, end: p.end, cursor: p.start, reservedEnd: p.start, state: 'pending', hash: null, leftHash: null }));
  const started = performance.now();
  let networkBytes = 0, payloadBytes = 0, verificationBytes = 0, resume = false, resumeReason = null;
  // `tolerant`: the checkpoint came from a server with another validator, so the sample is compared byte by byte
  // by the caller instead of being refused for its validator (and no If-Range is sent, which would make the server answer 200).
  async function remoteSlice(start, end, tolerant = false) {
    let response;
    try {
      const h = { ...headers, Range: `bytes=${start}-${end}` }; if (!tolerant) h['If-Range'] = validator.value;
      ({ response } = await request(url, signal, h)); validateRange(response, start, end, total); if (!tolerant) checkValidator(response, validator);
      const chunks = []; let bytes = 0;
      for await (const chunk of response) { bytes += chunk.length; if (bytes > end - start + 1) throw new IntegrityError(m('e.too-much-data-was-received-in')); chunks.push(chunk); }
      if (bytes !== end - start + 1) throw new IntegrityError(m('e.too-little-data-was-received-in'));
      verificationBytes += bytes; networkBytes += bytes; return Buffer.concat(chunks);
    } finally { response?.destroy(); }
  }
  // A 401/403 on a tiny sample right after a fresh URL is usually a per-URL rate limit: back off, then let the caller refresh.
  async function remoteSampleWithRetry(start, end, tolerant = false) {
    for (let attempt = 0; ; attempt++) {
      try { return await remoteSlice(start, end, tolerant); }
      catch (error) {
        if (!(error instanceof SourceExpiredError) || attempt >= 2) throw error;
        await delay(resumeRetryDelay * (attempt + 1), null, { signal });
      }
    }
  }
  if (fs.existsSync(partial) || fs.existsSync(checkpoint)) {
    onProgress({ received: 0, total, speed: 0, connections: 0, targetConnections: window.target, phase: 'checking-resume', resumeSupported: Boolean(validator), networkBytes: 0, resumedBytes: 0 });
    try {
      const saved = JSON.parse(fs.readFileSync(checkpoint, 'utf8'));
      // Same file, other validator (e.g. the same content on another server of one site): everything else must be equal and the
      // content is then compared with a larger, mandatory sample before anything is kept.
      const sameIdentity = JSON.stringify(saved.identity) === JSON.stringify(identity);
      const validatorChanged = !sameIdentity && Boolean(validator) && saved.identity?.validator?.type === validator.type && Boolean(saved.identity.validator.value)
        && JSON.stringify({ ...saved.identity, validator: null }) === JSON.stringify({ ...identity, validator: null });
      if (!validator || (!sameIdentity && !validatorChanged) || !fs.statSync(partial).isFile() || fs.statSync(partial).size !== total) throw new IntegrityError(m('e.the-source-id-validator-or-the'));
      if (!Array.isArray(saved.parts) || !saved.parts.length || saved.parts.length > 100000 || !Array.isArray(saved.completed)) throw new IntegrityError(m('e.the-checkpoint-structure-is-invalid'));
      const ids = new Set(); let nextByte = 0;
      for (const p of [...saved.parts].sort((a, b) => a.start - b.start)) {
        if (!Number.isSafeInteger(p.id) || p.id < 0 || p.id >= 100000 || ids.has(p.id) || p.start !== nextByte || !Number.isSafeInteger(p.end) || p.end < p.start || p.end >= total) throw new IntegrityError(m('e.the-checkpoint-ranges-have-a-gap'));
        ids.add(p.id); nextByte = p.end + 1;
      }
      if (nextByte !== total || saved.completed.some(id => !ids.has(id))) throw new IntegrityError(m('e.the-checkpoint-does-not-cover-the'));
      const completed = new Set(saved.completed);
      const toCheck = saved.parts.filter(p => completed.has(p.id));
      // Disk already holds these bytes; show them while they are being compared instead of "0".
      const claimed = toCheck.reduce((sum, p) => sum + p.end - p.start + 1, 0);
      let checked = 0;
      const report = () => onProgress({ received: claimed, total, speed: 0, connections: 0, targetConnections: window.target, phase: 'checking-resume', resumeSupported: true, networkBytes, resumedBytes: 0, resumeChecked: checked, resumeTotal: toCheck.length });
      report();
      // Local digests cover every committed block (disk only). Remote comparison is a bounded,
      // evenly spread sample: hundreds of tiny parallel requests make some CDNs answer 401 per URL.
      const sampled = new Set(spreadIndexes(toCheck.length, validatorChanged ? Math.max(maxResumeSamples, 24) : maxResumeSamples));
      const sampleLength = validatorChanged ? 1024 : overlap;
      const checkLocal = async p => {
        if (!/^[a-f0-9]{64}$/.test(p.hash || '') || (p.start && !/^[a-f0-9]{64}$/.test(p.leftHash || '')) || await hashRange(partial, p.start, p.end, signal) !== p.hash) throw new IntegrityError(m('e.the-block-digest-of-the-local'));
        checked++; report();
      };
      let next = 0, checkFailure = null;
      await Promise.all(Array.from({ length: Math.min(4, toCheck.length) }, async () => {
        while (!checkFailure && next < toCheck.length) {
          try { await checkLocal(toCheck[next++]); } catch (error) { checkFailure ||= error; }
        }
      }));
      if (checkFailure) throw checkFailure;
      for (const index of sampled) {
        const p = toCheck[index];
        for (const [start, end] of [[p.start, Math.min(p.end, p.start + sampleLength - 1)], [Math.max(p.start, p.end - sampleLength + 1), p.end]]) {
          const bytes = await remoteSampleWithRetry(start, end, validatorChanged);
          if (await hashRange(partial, start, end, signal) !== createHash('sha256').update(bytes).digest('hex')) throw new IntegrityError(m('e.the-new-source-data-did-not'));
        }
      }
      parts = saved.parts.map(p => ({ id: p.id, start: p.start, end: p.end, hash: completed.has(p.id) ? p.hash : null, leftHash: completed.has(p.id) ? p.leftHash : null, state: completed.has(p.id) ? 'done' : 'pending', cursor: completed.has(p.id) ? p.end + 1 : p.start, reservedEnd: p.start }));
      resume = true;
    } catch (error) {
      if (signal?.aborted || error instanceof SourceExpiredError || error instanceof RateLimitedError) throw error;
      resumeReason = m('e.message-the-earlier-data-was-kept', { message: error.message });
    }
    if (!resume) {
      // The untrusted half file is set aside (hidden work folder of the same download folder; removed by the program, see leftovers.js).
      if (fs.existsSync(partial)) setAside(partial);
      if (fs.existsSync(checkpoint)) setAside(checkpoint);
    }
  }
  if (workDirectory) fs.mkdirSync(home, { recursive: true }); // another download may have just removed an empty work folder
  const file = await fs.promises.open(partial, resume ? 'r+' : 'wx');
  const localAbort = new AbortController(), combined = signal ? AbortSignal.any([signal, localAbort.signal]) : localAbort.signal;
  const resumedBytes = parts.filter(p => p.state === 'done').reduce((sum, p) => sum + p.end - p.start + 1, 0);
  const active = new Map(); let peak = 0, networkActive = 0, splits = 0, failure = null, phase = 'downloading';
  let limitSeen = false, refusedSince = null, lastRound = -Infinity, rounds = 0, pauseUntil = 0;
  let lastTime = performance.now(), lastBytes = networkBytes;
  let nextId = parts.reduce((max, p) => Math.max(max, p.id), -1) + 1;
  function save() {
    const snapshot = parts.map(({ id, start, end, hash, leftHash }) => ({ id, start, end, hash, leftHash }));
    fs.writeFileSync(`${checkpoint}.tmp`, JSON.stringify({ identity, parts: snapshot, completed: parts.filter(p => p.state === 'done').map(p => p.id).sort((a, b) => a - b) }));
    fs.renameSync(`${checkpoint}.tmp`, checkpoint);
  }
  // Total throughput of the file over fixed windows; only windows where the connections stayed at the target are judged.
  let thrStart = clock(), thrLast = thrStart, thrBytes = networkBytes, thrAtTarget = 0, thrConnMs = 0, thrTarget = window.target;
  function throughput() {
    const now = clock(), step = now - thrLast; thrLast = now;
    if (phase !== 'downloading') { thrStart = now; thrBytes = networkBytes; thrAtTarget = 0; thrConnMs = 0; thrTarget = window.target; return; }
    if (step > 0) { thrConnMs += networkActive * step; if (networkActive >= thrTarget) thrAtTarget += step; }
    if (window.target !== thrTarget) { thrStart = now; thrBytes = networkBytes; thrAtTarget = 0; thrConnMs = 0; thrTarget = window.target; return; }
    const elapsed = now - thrStart; if (elapsed < throughputWindowMs) return;
    const sustained = thrAtTarget >= elapsed * 0.9;
    window.observe((networkBytes - thrBytes) * 1000 / elapsed, sustained ? thrTarget : Math.min(thrTarget - 1, Math.floor(thrConnMs / elapsed)), now);
    thrStart = now; thrBytes = networkBytes; thrAtTarget = 0; thrConnMs = 0; thrTarget = window.target;
  }
  function progress(force = false) {
    throughput();
    const now = performance.now(); if (!force && now - lastTime < 300) return;
    onProgress({ received: parts.reduce((sum, p) => sum + (p.state === 'done' ? p.end - p.start + 1 : p.cursor - p.start), 0), total,
      speed: phase === 'downloading' ? (networkBytes - lastBytes) * 1000 / Math.max(1, now - lastTime) : 0,
      connections: networkActive, targetConnections: window.target, ceilingConnections: window.ceiling, maxConnections: maximum, splits, reductions: window.reductions,
      resumedBytes, resumeSupported: Boolean(validator), resumeReason, phase, elapsedSeconds: (now - started) / 1000, networkBytes, payloadBytes, verificationBytes });
    lastTime = now; lastBytes = networkBytes;
  }
  function claim() {
    let part = parts.find(p => p.state === 'pending');
    if (!part && maximum > 1 && parts.length < 100000) {
      const candidates = parts.filter(p => p.state === 'active' && p.end + 1 - Math.max(p.cursor, p.reservedEnd) >= minSplitBytes * 2);
      const owner = candidates.sort((a, b) => (b.end + 1 - Math.max(b.cursor, b.reservedEnd)) - (a.end + 1 - Math.max(a.cursor, a.reservedEnd)))[0];
      if (owner) {
        const begin = Math.max(owner.cursor, owner.reservedEnd), midpoint = begin + Math.floor((owner.end + 1 - begin) / 2);
        part = { id: nextId++, start: midpoint, end: owner.end, cursor: midpoint, reservedEnd: midpoint, state: 'pending', hash: null, leftHash: null };
        owner.end = midpoint - 1; parts.push(part); splits++; save();
      }
    }
    if (part) {
      part.state = 'active';
      // The server limited us (it may count requests, not only streams): fewer, longer requests. Only after a limit signal;
      // a pending neighbour joins this part (a part that fails is requested again from its start, so the length stays bounded).
      if (limitSeen) for (;;) {
        const next = parts.find(p => p.state === 'pending' && p.start === part.end + 1);
        if (!next || next.end - part.start + 1 > blockSize * 16) break;
        part.end = next.end; parts.splice(parts.indexOf(next), 1);
      }
    }
    return part;
  }
  async function readDisk(start, length) {
    // The download handle may be write-only, so a short-lived read handle is used.
    const reader = await fs.promises.open(partial, 'r');
    try {
      const buffer = Buffer.alloc(length); let offset = 0;
      while (offset < length) { const { bytesRead } = await reader.read(buffer, offset, length - offset, start + offset); if (!bytesRead) break; offset += bytesRead; }
      return offset === length ? buffer : null;
    } finally { await reader.close(); }
  }
  function doneCovers(from, to) {
    for (let position = from; position <= to;) {
      const p = parts.find(q => q.state === 'done' && q.start <= position && position <= q.end);
      if (!p) return false; position = p.end + 1;
    }
    return true;
  }
  // A slice came from a server with another validator but the same total. Accept it only if its bytes agree with what is on disk:
  // its own overlap prefix when the part before it is already written, otherwise a small extra range at the end of a finished block.
  async function verifyForeign(part, prefix, abort) {
    const changed = () => new SourceChangedError(m('e.the-source-file-changed-during-the'));
    if (prefix.length && doneCovers(part.start - prefix.length, part.start - 1)) {
      const onDisk = await readDisk(part.start - prefix.length, prefix.length);
      if (!onDisk || !onDisk.equals(prefix)) throw changed();
      return;
    }
    const anchor = parts.filter(p => p.state === 'done').sort((a, b) => a.start - b.start)[0];
    // Nothing finished yet to compare with: this slice becomes the baseline. Later slices are compared with it, and the
    // overlap prefixes of neighbouring parts are compared again at assembly (any difference fails there).
    // (Only for ETags, which differ between servers of one site; a changed Last-Modified with nothing to compare stays a change.)
    if (!anchor) { if (validator.type === 'etag') return; throw changed(); }
    const length = Math.min(overlap, anchor.end - anchor.start + 1), start = anchor.end - length + 1;
    let response;
    try {
      // Priority look-up lane: this worker still holds its own download slot, so waiting for a second normal slot could deadlock.
      ({ response } = await request(url, abort, { ...headers, Range: `bytes=${start}-${anchor.end}` }, { priority: true }));
      try { validateRange(response, start, anchor.end, total); } catch (error) { if (error instanceof RangeUnsupportedError) throw changed(); throw error; }
      const chunks = []; let bytes = 0;
      for await (const chunk of response) { bytes += chunk.length; if (bytes > length) throw changed(); chunks.push(chunk); }
      if (bytes !== length) throw changed();
      networkBytes += bytes; verificationBytes += bytes;
      const onDisk = await readDisk(start, length);
      if (!onDisk || !onDisk.equals(Buffer.concat(chunks))) throw changed();
    } finally { response?.destroy(); }
  }
  // A 429/503 arrived. The first refusal of a burst (requests asked before it was handled) lowers the cap (the streams that were running, or half) and sets a pause
  // for new requests (Retry-After, at least a growing back-off); later refusals of the same burst only wait with it.
  function limited(error, effectiveUrl, others, askedAt) {
    const now = performance.now();
    refusedSince ??= now;
    if (error.retryAfter > rateWaitMax) throw error;
    if (askedAt < lastRound) return; // asked before this burst was handled
    lastRound = now; rounds++; limitSeen = true;
    const wait = Math.min(rateWaitMax, Math.max(error.retryAfter ?? 0, Math.min(10000, retryDelay * 4 * 2 ** Math.min(rounds - 1, 6))));
    if (window.maximum === 1 && now - refusedSince + wait > rateGiveUpMs) throw error;
    const before = window.maximum;
    window.limitTo(others > 0 && others < before ? others : Math.floor(before / 2));
    pauseUntil = Math.max(pauseUntil, now + wait);
    const host = new URL(effectiveUrl).hostname;
    onThrottle(host, wait); onLimit({ connections: window.maximum, previous: before, waitMs: wait, status: error.status });
  }
  async function worker(part) {
    let sawData = false; // any byte of this part, on any attempt (see explainCut)
    for (let attempt = 0; ; attempt++) {
      combined.throwIfAborted(); let response, counted = false, effectiveUrl = url;
      const attemptStart = performance.now();
      part.cursor = part.start; part.reservedEnd = part.start; part.hash = null; part.leftHash = null;
      const requestStart = Math.max(0, part.start - overlap), requestEnd = part.end;
      try {
        const h = { ...headers, Range: `bytes=${requestStart}-${requestEnd}` }; if (validator) h['If-Range'] = validator.value;
        const reply = await request(url, combined, h); response = reply.response; effectiveUrl = String(reply.url || url);
        checkStatus(response); refusedSince = null; rounds = 0; // a refused request is not a stream: it never counts as a connection
        throughput(); networkActive++; counted = true; peak = Math.max(peak, networkActive);
        progress(true);
        let foreign = foreignValidator(response, validator), foreignChecked = false;
        if (foreign && response.statusCode === 200 && Number(response.headers['content-length']) === total) {
          // If-Range with the old validator makes a server holding another copy answer with the whole file: ask again without it.
          response.destroy();
          const retryHeaders = { ...h }; delete retryHeaders['If-Range'];
          const again = await request(url, combined, retryHeaders); response = again.response; effectiveUrl = String(again.url || url);
          foreign = foreignValidator(response, validator);
        }
        if (foreign) {
          // Same total, other validator: possibly the same content on another server. Content is compared before bytes are kept.
          try { validateRange(response, requestStart, requestEnd, total); }
          catch (error) { if (error instanceof RangeUnsupportedError) throw new SourceChangedError(m('e.the-source-file-changed-during-the')); throw error; }
        } else validateRange(response, requestStart, requestEnd, total);
        let wire = 0; const prefixes = [];
        for await (const chunk of response) {
          combined.throwIfAborted();
          await throttle(chunk.length, combined);
          if (wire + chunk.length > requestEnd - requestStart + 1) throw new IntegrityError(m('e.the-server-sent-too-much-part'));
          networkBytes += chunk.length; sawData = true;
          const position = requestStart + wire, prefixLength = Math.max(0, Math.min(chunk.length, part.start - position));
          if (prefixLength) prefixes.push(chunk.subarray(0, prefixLength));
          if (foreign && !foreignChecked && position + chunk.length >= part.start) { foreignChecked = true; await verifyForeign(part, Buffer.concat(prefixes), combined); }
          const payload = chunk.subarray(prefixLength), absolute = position + prefixLength;
          const length = Math.max(0, Math.min(payload.length, part.end - absolute + 1));
          if (length) {
            if (absolute !== part.cursor) throw new IntegrityError(m('e.a-gap-appeared-at-the-part'));
            part.reservedEnd = absolute + length;
            let offset = 0;
            while (offset < length) {
              const written = await file.write(payload, offset, length - offset, absolute + offset);
              if (!written.bytesWritten) throw new Error(m('e.the-file-could-not-be-written')); offset += written.bytesWritten;
            }
            part.cursor = absolute + length; payloadBytes += length;
          }
          wire += chunk.length; progress();
          if (part.cursor === part.end + 1 && part.end < requestEnd) { response.destroy(); break; }
        }
        if (part.cursor !== part.end + 1) throw new Error(m('e.the-server-sent-the-part-incompletely'));
        if (part.end === requestEnd && wire !== requestEnd - requestStart + 1) throw new Error(m('e.the-server-sent-the-part-incompletely'));
        part.leftHash = part.start ? createHash('sha256').update(Buffer.concat(prefixes)).digest('hex') : null;
        await file.sync(); part.hash = await hashRange(partial, part.start, part.end, combined);
        part.state = 'done'; save(); throughput(); window.sample(part.end - part.start + 1, performance.now() - attemptStart); return;
      } catch (error) {
        response?.destroy(); part.cursor = part.start; part.reservedEnd = part.start; throughput();
        if (error instanceof RateLimitedError && !combined.aborted) {
          // Not a failure of the part: the server allows fewer parallel streams. Lower this download's cap, put the part back and let
          // the dispatcher wait; only a refusal that lasts with a single connection ends the download (see `limited`).
          limited(error, effectiveUrl, networkActive - (counted ? 1 : 0), attemptStart);
          part.state = 'pending'; return;
        }
        window.failure();
        if (combined.aborted || error instanceof RangeUnsupportedError || error instanceof SourceChangedError || error instanceof SourceExpiredError || error instanceof IntegrityError) throw error;
        // A reset or timeout is waited out (8 retries, the wait growing to 4 s, the connection count already halved by `failure`);
        // every other kind of failure keeps the short limit of 2 retries.
        if (attempt >= (isTransient(error) ? 8 : 2)) throw explainCut(error, sawData);
        if (error instanceof RemoteResponseError && (!error.retryable || error.retryAfter > 30000)) throw error;
        const wait = Math.max(attempt < 2 ? retryDelay * (attempt + 1) : Math.min(4000, retryDelay * 2 ** attempt), error instanceof RemoteResponseError ? error.retryAfter ?? 0 : 0);
        if (error instanceof RateLimitedError) onThrottle(new URL(effectiveUrl).hostname, wait);
        await delay(wait, null, { signal: combined });
      } finally { if (counted) { throughput(); networkActive--; progress(true); } response?.destroy(); }
    }
  }
  try {
    if (!resume) { await file.truncate(total); save(); }
    progress(true);
    while (true) {
      combined.throwIfAborted();
      const paused = pauseUntil - performance.now();
      if (paused > 0) { // the server asked for a break: no new request until it is over (running streams carry on)
        const wake = new AbortController(), sleeping = delay(paused, null, { signal: AbortSignal.any([combined, wake.signal]) }).catch(() => {});
        await Promise.race([sleeping, ...active.values()]); wake.abort(); combined.throwIfAborted();
        if (failure) { await Promise.allSettled(active.values()); throw failure; }
        continue;
      }
      while (active.size < window.target) {
        const part = claim(); if (!part) break;
        const task = worker(part).catch(error => { failure ||= error; localAbort.abort(error); }).finally(() => active.delete(part.id));
        active.set(part.id, task);
      }
      if (!active.size) break;
      await Promise.race(active.values());
      if (failure) { await Promise.allSettled(active.values()); throw failure; }
    }
    if (parts.some(p => p.state !== 'done')) throw new IntegrityError(m('e.not-all-parts-were-completed'));
    await file.sync();
    for (const part of parts.filter(p => p.start > 0)) {
      if (await hashRange(partial, Math.max(0, part.start - overlap), part.start - 1, combined) !== part.leftHash) throw new IntegrityError(m('e.the-overlapping-bytes-of-neighbouring-parts'));
    }
    await file.close(); phase = 'verifying'; progress(true); await verify(partial, combined); combined.throwIfAborted();
    const publication = await publishFile(partial, destination, combined); fs.rmSync(checkpoint, { force: true });
    phase = 'completed'; progress(true);
    return { total, connections: peak, maxConnections: maximum, targetConnections: window.target, plateaus: window.plateaus, splits, reductions: window.reductions, resumedBytes, resumeSupported: Boolean(validator), resumeReason, networkBytes, payloadBytes, verificationBytes, elapsedSeconds: (performance.now() - started) / 1000, ...publication };
  } finally {
    if (active.size) { localAbort.abort(); await Promise.allSettled(active.values()); }
    await file.close().catch(() => {});
  }
}
