import { m } from './messages.js';
import { stepOf } from './failure.js';

// A raw network error ("getaddrinfo ENOTFOUND host", "connect ECONNREFUSED 1.2.3.4:443") means nothing to a user. The window shows a plain sentence
// in the app's language; the raw code and message stay in the failure record and in the report. Returns null when the error is not one of these.
const dnsCodes = new Set(['ENOTFOUND', 'EAI_AGAIN', 'EAI_FAIL', 'EAI_NODATA', 'EAI_NONAME']);
const timeoutCodes = new Set(['ETIMEDOUT', 'UND_ERR_CONNECT_TIMEOUT', 'TIMEOUT', 'NETWORK_STALL']);
export function friendlyNetworkMessage(error) {
  const code = typeof error?.code === 'string' ? error.code : error?.name === 'TimeoutError' ? 'TIMEOUT' : error?.constructor?.name === 'NetworkStallError' ? 'NETWORK_STALL' : '';
  if (dnsCodes.has(code)) return m('e.net.not-found');
  if (code === 'ECONNREFUSED') return m('e.net.refused');
  if (timeoutCodes.has(code)) return m('e.net.timeout');
  if (stepOf(error) === 'tls') return m('e.net.tls');
  return null;
}
