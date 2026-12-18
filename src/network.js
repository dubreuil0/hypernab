import { m } from './messages.js';
import http from 'node:http';
import https from 'node:https';
import { resolveRemote } from './security.js';
import { tag } from './failure.js';

// A server that accepted the request but sent nothing for 30 s (some CDNs do this to clients they do not like).
export class NetworkStallError extends Error {}

// Says where a request failed (the failure record, failure.js): before the connection was made, during the encrypted handshake, or
// while waiting for the answer. Read from the socket's state at the moment of the error: no listener, nothing runs on a healthy request.
function tagRequestError(error, req, url, secure, family) {
  const socket = req.socket;
  const step = !socket || socket.connecting ? 'tcp' : secure && !socket.getCipher?.() ? 'tls' : 'read';
  tag(error, { hnStep: step, hnHost: url.hostname.replace(/^\[|\]$/g, ''), hnFamily: family, hnHttp: '1.1' });
}

// Shared by sequential and range transfers. Every redirect gets its own DNS check.
export async function requestRemote(raw, signal, headers = {}, redirects = 0, budget = null, options = {}) {
  if (redirects > 5) throw new Error(m('e.too-many-redirects'));
  const { url, records } = await (options.resolve || resolveRemote)(raw); // options.resolve: tests only (a local server is not an allowed address)
  signal?.throwIfAborted();
  const transport = url.protocol === 'https:' ? https : http;
  const release = budget ? await budget.acquire(url.hostname, signal, 1, { priority: options.priority, owner: options.owner }) : () => {};
  const response = await new Promise((resolve, reject) => {
    let req;
    try { req = transport.get(url, {
      signal, headers: { 'User-Agent': `Hypernab/${process.env.HYPERNAB_VERSION || 'dev'}`, ...headers, 'Accept-Encoding': 'identity' },
      lookup: (_host, options, cb) => options?.all ? cb(null, records) : cb(null, records[0].address, records[0].family)
    }, res => {
      res.once('end', release); res.once('close', release); res.once('error', release); resolve(res);
    }); } catch (error) { release(); reject(error); return; }
    req.setTimeout(30000, () => req.destroy(new NetworkStallError(m('e.the-server-sent-no-data-for'))));
    req.on('error', error => { tagRequestError(error, req, url, transport === https, records[0].family === 6 ? 6 : 4); release(); reject(error); });
  });
  if ([301, 302, 303, 307, 308].includes(response.statusCode)) {
    const location = response.headers.location;
    response.destroy();
    if (!location) throw new Error(m('e.the-redirect-address-is-missing'));
    const next = new URL(location, url);
    // A session cookie belongs to the origin it was issued for: never forward it to another host or scheme.
    const forward = next.origin === url.origin ? headers : Object.fromEntries(Object.entries(headers).filter(([name]) => !/^(?:cookie|authorization)$/i.test(name)));
    return requestRemote(next.href, signal, forward, redirects + 1, budget, options);
  }
  return { response, url };
}
