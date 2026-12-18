import { scrub, hostOnly, isHostName, token } from './report-redact.js';

// What the app knows about HOW a download reached it: the browser, the page, the kind of capture, and (extension 0.12.5 and later)
// the extension's own small diagnostic summary for that capture. It is kept with the job (job.context), shown in the failure report and
// removed with the job; it is never written to the history. Everything in it is rebuilt here from the request: the extension is not trusted,
// so an over-long, odd or private-looking value is cut or dropped, and an older extension that sends nothing simply leaves that part out.

const MAX_BYTES = 1800; // the extension part, as JSON

export function browserOf(userAgent) {
  const ua = typeof userAgent === 'string' ? userAgent.slice(0, 512) : '';
  const pick = pattern => pattern.exec(ua)?.[1];
  const version = value => (value ? value.split('.')[0] : null);
  const edge = pick(/\bEdg(?:e|A|iOS)?\/([\d.]+)/), opera = pick(/\bOPR\/([\d.]+)/), firefox = pick(/\bFirefox\/([\d.]+)/), chrome = pick(/\bChrome\/([\d.]+)/), safari = pick(/\bVersion\/([\d.]+).*Safari/);
  const found = edge ? ['Edge', edge] : opera ? ['Opera', opera] : firefox ? ['Firefox', firefox] : chrome ? ['Chrome-family', chrome] : safari ? ['Safari', safari] : null;
  return found ? `${found[0]} ${version(found[1])}` : null;
}

const count = (value, max) => (Number.isInteger(value) && value >= 0 ? Math.min(value, max) : null);
const hostField = value => (typeof value === 'string' && isHostName(value.trim().toLowerCase()) ? value.trim().toLowerCase() : null);
const prune = object => { for (const key of Object.keys(object)) if (object[key] === null || object[key] === undefined || (Array.isArray(object[key]) && !object[key].length)) delete object[key]; return object; };
const kindField = value => (typeof value === 'string' && /^[A-Za-z][A-Za-z0-9]{1,11}$/.test(value) ? value.toUpperCase() : null);

// The extension's summary, rebuilt field by field. Anything that is not in this list is thrown away.
export function cleanExtensionContext(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const list = (value, max, build) => (Array.isArray(value) ? value.slice(0, max).map(build).filter(Boolean) : []);
  const clean = prune({
    v: raw.v === 1 ? 1 : null,
    ext: typeof raw.ext === 'string' && /^\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(raw.ext) ? raw.ext : null,
    browser: typeof raw.browser === 'string' ? (/^[A-Za-z][A-Za-z -]{1,24} \d{1,4}$/.exec(raw.browser.trim())?.[0] || null) : null,
    page: hostField(raw.page),
    seen: count(raw.seen, 999),
    drm: raw.drm === true ? true : null,
    frames: count(raw.frames, 99),
    candidates: list(raw.candidates, 8, item => item && typeof item === 'object' ? prune({
      kind: kindField(item.kind), host: hostField(item.host), mime: typeof item.mime === 'string' && /^[a-z0-9.+-]{1,30}\/[a-z0-9.+-]{1,40}$/i.test(item.mime) ? item.mime.toLowerCase() : null,
      size: count(item.size, 2 ** 40), partial: item.partial === true ? true : null, playing: item.playing === true ? true : null
    }) : null),
    chosen: raw.chosen && typeof raw.chosen === 'object' ? prune({ kind: kindField(raw.chosen.kind), host: hostField(raw.chosen.host), index: count(raw.chosen.index, 99), seenMs: count(raw.chosen.seenMs, 86400000 * 7), why: token(raw.chosen.why, 24) }) : null,
    lookups: list(raw.lookups, 6, item => item && typeof item === 'object' ? prune({
      kind: kindField(item.kind), host: hostField(item.host), ms: count(item.ms, 600000), ok: typeof item.ok === 'boolean' ? item.ok : null, options: count(item.options, 99), error: typeof item.error === 'string' ? scrub(item.error, { max: 100 }) : null
    }) : null),
    errors: list(raw.errors, 4, item => (typeof item === 'string' ? scrub(item, { max: 120 }) || null : null))
  });
  if (!clean.v && !clean.ext) return null;
  // Over the size limit: drop the long lists first, then the shorter ones, until it fits.
  for (const key of ['lookups', 'candidates', 'errors']) { if (Buffer.byteLength(JSON.stringify(clean)) <= MAX_BYTES) break; delete clean[key]; }
  return Buffer.byteLength(JSON.stringify(clean)) <= MAX_BYTES ? clean : null;
}

// job: the job just made (its address, kind and chosen quality are already checked by add()).
export function handoffContext(input = {}, job = {}, client = 'window') {
  const kind = job.nativeHls ? 'HLS' : job.engine === 'direct' ? 'HTTP' : 'PAGE';
  const context = prune({
    client: client === 'extension' ? 'extension' : 'window',
    at: Date.now(),
    browser: browserOf(input.userAgent),
    page: input.pageUrl ? (hostOnly(input.pageUrl) === '?' ? null : hostOnly(input.pageUrl)) : null,
    media: job.url ? hostOnly(job.url) : null,
    kind,
    quality: typeof job.formatLabel === 'string' ? scrub(job.formatLabel, { max: 60 }) : job.quality && job.quality !== 'best' ? token(job.quality) : null,
    format: token(job.formatId),
    audioTrack: token(job.audioTrack),
    subtitles: Array.isArray(input.subtitleTracks) ? count(input.subtitleTracks.length, 99) : null,
    extension: cleanExtensionContext(input.context)
  });
  return context;
}
