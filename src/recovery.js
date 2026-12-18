import { m } from './messages.js';
import { setTimeout as delay } from 'node:timers/promises';
import { NetworkStallError } from './network.js';
import { Deadline, anySignal } from './deadline.js';
import { tag, inherit } from './failure.js';

const transientStatuses = new Set([202, 408, 425, 429, 500, 502, 503, 504]);
const networkCodes = new Set(['ECONNRESET', 'ECONNREFUSED', 'ETIMEDOUT', 'EAI_AGAIN', 'EPIPE', 'ERR_STREAM_PREMATURE_CLOSE', 'UND_ERR_SOCKET', 'UND_ERR_CONNECT_TIMEOUT']);

export class RemoteResponseError extends Error {
  constructor(status, headers = {}, resource = m('e.resource.source')) {
    super(`${m('e.http.not-fetched', { status, resource })}${status === 202 ? ` ${m('e.http.not-ready')}` : ''}`);
    this.status = status;
    this.retryable = transientStatuses.has(status);
    const value = headers['retry-after'];
    const ms = /^\d+(?:\.\d+)?$/.test(String(value ?? '')) ? Number(value) * 1000 : Date.parse(value) - Date.now();
    this.retryAfter = Number.isFinite(ms) ? Math.max(0, ms) : null;
  }
}
export class IncompleteResourceError extends Error {}

// A host whose connections are reset again and again before a single byte arrives (during the handshake or at the first read) is
// being cut by the network (a filter, a security program), not by a flaky line: say so plainly. The code stays ECONNRESET.
const resetCodes = new Set(['ECONNRESET', 'UND_ERR_SOCKET', 'EPIPE']);
export class ConnectionCutError extends Error {
  constructor(cause) { super(m('e.connection-cut-by-network')); this.code = cause?.code || 'ECONNRESET'; this.cause = cause; inherit(this, cause); }
}
export const isReset = error => resetCodes.has(error?.code);
// `sawData` also travels with the error (hnSawData) so the failure record can say whether any byte of the piece ever arrived.
export const explainCut = (error, sawData) => {
  const explained = !sawData && isReset(error) ? new ConnectionCutError(error) : error;
  return tag(explained, { hnSawData: Boolean(sawData) });
};

const retryCode = error => {
  const code = typeof error?.code === 'string' ? error.code : error?.constructor?.name === 'NetworkStallError' ? 'NETWORK_STALL' : error?.name === 'TimeoutError' ? 'TIMEOUT' : null;
  return code ? { code } : {};
};

export function isTransient(error) {
  return error instanceof RemoteResponseError ? error.retryable
    : error instanceof NetworkStallError || error instanceof IncompleteResourceError || error?.name === 'TimeoutError' || networkCodes.has(error?.code);
}

// Only idempotent GET/reads belong here. No parsing, permission, disk or integrity failure is guessed transient.
// The parent's cancellation always wins; neither server input nor a jitter can create an endless wait.
export async function recoverRead(operation, { signal, retries = 2, maxElapsedMs = 20000, baseDelayMs = 500, sleep = delay, onRetry = () => {} } = {}) {
  // The limit stops while a request waits for a slot in the app's own connection queue (see deadline.js).
  const limit = new Deadline(maxElapsedMs, () => new DOMException(m('e.the-request-exceeded-the-time-limit'), 'TimeoutError'));
  const deadline = limit.signal;
  const combined = signal ? anySignal([signal, deadline]) : deadline;
  try {
    for (let attempt = 0; ; attempt++) {
      combined.throwIfAborted();
      try { return await operation(combined, attempt); }
      catch (error) {
        signal?.throwIfAborted();
        if (deadline.aborted || !isTransient(error) || attempt >= retries) throw error;
        const backoff = Math.min(4000, baseDelayMs * 2 ** attempt);
        const milliseconds = Math.max(backoff, error.retryAfter ?? 0);
        // Never shorten a long Retry-After and hammer the server. Leave the error to the caller instead.
        if (milliseconds >= limit.left()) throw error;
        onRetry({ attempt: attempt + 1, delayMs: milliseconds, status: error.status || 0, ...retryCode(error), reason: error instanceof IncompleteResourceError ? 'incomplete' : error.status ? 'http' : 'network' });
        await sleep(milliseconds, null, { signal: combined });
      }
    }
  } finally { limit.stop(); }
}

const events = new Set(['resolve', 'source-refresh', 'probe-retry', 'fast-selected', 'hls-selected', 'hls-retry', 'native-selected', 'automatic-retry', 'transfer-observed', 'connection-limit']);
const reasons = new Set(['network', 'http', 'incomplete', 'range', 'source-refused', 'protocol']);
export function recordRecovery(job, event, detail = {}) {
  if (!events.has(event)) return;
  const entry = { event, at: Date.now() };
  if (reasons.has(detail.reason)) entry.reason = detail.reason;
  if (typeof detail.code === 'string' && /^[A-Z0-9_]{3,40}$/.test(detail.code)) entry.code = detail.code; // an error code such as ECONNRESET, nothing else
  for (const key of ['attempt', 'delayMs', 'status', 'connections', 'elapsedMs']) {
    if (Number.isFinite(detail[key]) && detail[key] >= 0) entry[key] = Math.min(1e9, Math.round(detail[key]));
  }
  job.recovery = [...(job.recovery || []).slice(-23), entry];
}
