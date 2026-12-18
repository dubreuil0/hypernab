import os from 'node:os';

// Everything that goes into a failure record or a report passes through here first. The rules are the extension's `redact` rules
// (extension/float.js: an address is reduced to its shape) taken further, because a report is pasted into a message:
// an address becomes its host, a file path becomes [folder] (the file name stays), and cookies, keys, e-mails, IP addresses,
// the Windows user name and the computer name never survive. The raw text is never stored anywhere.

const names = () => {
  const found = new Set();
  try { const user = os.userInfo().username; if (user && user.length >= 3) found.add(user); } catch { /* no user info */ }
  try { const computer = os.hostname(); if (computer && computer.length >= 3) found.add(computer); } catch { /* no host name */ }
  for (const value of [process.env.USERNAME, process.env.USER, process.env.COMPUTERNAME]) if (value && value.length >= 3) found.add(value);
  return [...found];
};
const escapeRegex = text => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const urlPattern = /\b[a-z][a-z0-9+.-]{1,12}:\/\/[^\s'"<>)\]}]+/gi;
// Folders may hold spaces ("John Smith"), the last part may not: a sentence continuing after a file name is left alone.
const windowsPath = /(?:(?<![A-Za-z0-9])[A-Za-z]:|\\\\[^\s\\/:*?"<>|]+\\[^\s\\/:*?"<>|]+)(?:[\\/][^\\/:*?"<>|\r\n]*(?=[\\/]))*[\\/][^\s\\/:*?"<>|]*/g;
const posixPath = /(?<![\w.:])\/(?:home|users|var|tmp|mnt|opt|usr|etc)\/[^\s'"<>]+/gi;
const emailPattern = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+/g;
const ipv4Pattern = /\b(?:\d{1,3}\.){3}\d{1,3}\b/g;
const ipv6Pattern = /(?<![\w:])(?:[0-9a-f]{0,4}:){2,7}[0-9a-f]{0,4}(?![\w:])/gi;
const headerPattern = /\b(authorization|proxy-authorization|cookie|set-cookie|referer|x-[a-z-]*token|x-api-key)\b\s*[:=]\s*[^\r\n]*/gi;
const secretPattern = /\b(token|access_token|key|apikey|api_key|sig|signature|auth|password|passwd|secret|session|sessionid|sid|jwt|bearer)\s*[=:]\s*[^\s&"',;]+/gi;
const bearerPattern = /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi;

// A host name and nothing else ('?' when the text is not an address). Never a path, query, port, user or password.
export function hostOnly(raw) {
  try { return new URL(String(raw)).hostname.replace(/^\[|\]$/g, '').toLowerCase().slice(0, 253) || '?'; } catch { return '?'; }
}
export const isHostName = value => typeof value === 'string' && value.length <= 253 && /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)*[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(value);

const baseName = path => {
  const last = path.split(/[\\/]/).filter(Boolean).pop() || '';
  return last.length > 60 ? `${last.slice(0, 57)}...` : last;
};

// Plain text in, plain text out: the text with everything private taken out, at most `max` characters.
export function scrub(raw, { max = 300 } = {}) {
  let text = String(raw ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ' ');
  text = text.replace(/\x1b\[[0-9;]*m/g, '');
  text = text.replace(headerPattern, (_all, name) => `${name}: [removed]`);
  text = text.replace(bearerPattern, 'Bearer [removed]');
  text = text.replace(urlPattern, match => `<${hostOnly(match.replace(/[.,;:]+$/, ''))}>`);
  text = text.replace(secretPattern, (_all, name) => `${name}=[removed]`);
  text = text.replace(windowsPath, match => { const file = baseName(match); return file && /\.[a-z0-9]{1,6}$/i.test(file) ? `[folder]\\${file}` : '[folder]'; });
  text = text.replace(posixPath, match => { const file = baseName(match); return file && /\.[a-z0-9]{1,6}$/i.test(file) ? `[folder]/${file}` : '[folder]'; });
  text = text.replace(emailPattern, '[email]');
  text = text.replace(ipv4Pattern, '[ip]');
  text = text.replace(ipv6Pattern, match => (match.includes('::') || (match.match(/:/g) || []).length >= 3 ? '[ip]' : match));
  for (const name of names()) text = text.replace(new RegExp(escapeRegex(name), 'gi'), name === os.hostname() ? '[computer]' : '[user]');
  // Long identifiers (ids, hashes, signed parts) say nothing useful and may be keys: only a word mixing letters and digits is cut.
  text = text.replace(/[A-Za-z0-9_\-+/=]{20,}/g, word => (/\d/.test(word) && /[A-Za-z]/.test(word) ? '[id]' : word));
  text = text.replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

// Several lines (a stderr tail): the last `count` lines, each scrubbed on its own.
export function scrubLines(raw, { count = 20, max = 200 } = {}) {
  return String(raw ?? '').split(/\r?\n/).map(line => scrub(line, { max })).filter(Boolean).slice(-count);
}

// A short token such as an error code or a kind name: letters, digits, underscore, dot and dash only.
export const token = (value, max = 40) => (typeof value === 'string' && /^[A-Za-z0-9_.-]{1,64}$/.test(value) ? value.slice(0, max) : null);
