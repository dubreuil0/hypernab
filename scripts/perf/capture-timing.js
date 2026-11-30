// Timing of the owner's real flow with the REAL extension in a REAL (isolated) Chrome/Firefox against an isolated app:
// open a video page, click the video once, click the on-page pill as soon as it shows, wait for the quality list,
// "add for later" on the first row (nothing big downloads), check the app got exactly that video, go to the next one.
// Measures: t_pill (navigation start -> pill visible), t_list (pill click -> quality list / error), per-lookup durations
// (extension diagnose report) and the CPU time of the isolated app's process tree (node + yt-dlp/ffprobe it spawns).
// Never touches an installed Hypernab or a personal profile. Report + screenshots go to a temp folder, never the repo.
// Usage: node scripts/perf/capture-timing.js --browser chrome|firefox --urls <file, one URL per line> [--next-selector "<css>"]
//          [--rounds N] [--cores 2] [--throttle]
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { setTimeout as wait } from 'node:timers/promises';
import { buildExtensions } from '../release/build-extensions.js';
import { chromiumBrowser, firefoxBrowser, browserUntil, freePort } from '../e2e/browser-driver.js';
import { installNative, uninstallNative } from '../setup/install-native.js';
import { zipFolder } from '../release/zip-store.js';

const args = process.argv.slice(2);
const opt = (name, fallback) => { const i = args.indexOf(`--${name}`); return i < 0 ? fallback : (args[i + 1] === undefined || args[i + 1].startsWith('--') ? true : args[i + 1]); };
const browserName = opt('browser', 'chrome'), urlFile = opt('urls'), nextSelector = opt('next-selector', ''), rounds = Math.max(1, Number(opt('rounds', 1)) || 1);
const cores = Number(opt('cores', 0)) || 0, throttle = opt('throttle', false) === true, downloadNow = opt('download-now', false) === true, trace = opt('trace', false) === true; // --download-now: press the filled button of the first row and leave the download running // --trace: event/mutation log around the pill click (to find why a click opened nothing)
if (!['chrome', 'firefox'].includes(browserName) || typeof urlFile !== 'string') {
  console.log('Usage: node scripts/perf/capture-timing.js --browser chrome|firefox --urls <file> [--next-selector "<css>"] [--rounds N] [--cores 2] [--throttle]');
  process.exit(2);
}
const urls = fs.readFileSync(urlFile, 'utf8').split(/\r?\n/).map(line => line.trim()).filter(line => /^https?:\/\//.test(line));
if (!urls.length) throw new Error('No URLs in the file.');

const base = path.join(process.env.LOCALAPPDATA, 'Temp/opencode');
const tools = JSON.parse(fs.readFileSync(path.join(base, 'hypernab-browser-tools', 'browsers.json'), 'utf8'));
const dir = fs.mkdtempSync(path.join(base, 'hypernab-timing-'));
fs.mkdirSync(path.join(dir, 'shots'));
const port = await freePort(), origin = `http://127.0.0.1:${port}`, nativeHost = `com.hypernab.timing_${Date.now()}`;
const registration = installNative({ directory: path.join(dir, 'native'), host: nativeHost, port, dataDirectory: path.join(dir, 'data'), downloadDirectory: path.join(dir, 'downloads') });
const builds = buildExtensions(path.join(dir, 'extensions'), { nativeHost });
const chromiumKey = JSON.parse(fs.readFileSync(path.join(builds.chromium, 'manifest.json'), 'utf8')).key;
const chromiumId = createHash('sha256').update(Buffer.from(chromiumKey, 'base64')).digest('hex').slice(0, 32).replace(/[0-9a-f]/g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
const now = () => Date.now();
const median = list => { const v = list.filter(x => Number.isFinite(x)).sort((a, b) => a - b); return v.length ? (v.length % 2 ? v[(v.length - 1) / 2] : (v[v.length / 2 - 1] + v[v.length / 2]) / 2) : null; };
const worst = list => { const v = list.filter(x => Number.isFinite(x)); return v.length ? Math.max(...v) : null; };

const call = async (route, body) => {
  const token = fs.readFileSync(path.join(dir, 'data', 'pairing-token'), 'utf8').trim();
  const response = await fetch(`${origin}${route}`, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  const result = await response.json(); if (!response.ok) throw new Error(result.error); return result;
};

// ---- the isolated app
// A preload (written to the temp folder, the product code is untouched) logs every look-up request the app answers: start, duration, status.
// This is how per-lookup durations and the app's 429 "two inspections already running" answers are seen from outside.
const lookupLog = path.join(dir, 'lookups.jsonl');
const preload = path.join(dir, 'lookup-log.mjs');
fs.writeFileSync(preload, `import http from 'node:http'; import fs from 'node:fs';
const log = process.env.HD_TIMING_LOG, emit = http.Server.prototype.emit;
http.Server.prototype.emit = function (name, req, res) {
  if (name === 'request' && /^\\/api\\/(inspect|sniff|playlist)/.test(req.url || '')) { const t = Date.now(), path = req.url; res.on('close', () => { try { fs.appendFileSync(log, JSON.stringify({ t, ms: Date.now() - t, path, status: res.statusCode }) + '\\n'); } catch {} }); }
  return emit.apply(this, arguments);
};
`);
const readLookups = () => { try { return fs.readFileSync(lookupLog, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line)); } catch { return []; } };
const server = spawn(process.execPath, ['--import', pathToFileURL(preload).href, path.join(import.meta.dirname, '../../src/server.js')], { env: { ...process.env, HYPERNAB_PORT: String(port), HYPERNAB_DATA_DIR: path.join(dir, 'data'), HYPERNAB_DOWNLOAD_DIR: path.join(dir, 'downloads'), HD_TIMING_LOG: lookupLog }, stdio: 'ignore', windowsHide: true });
await browserUntil(async () => fs.existsSync(path.join(dir, 'data', 'pairing-token')) && await fetch(origin).then(() => true, () => false), 30000);
if (cores > 0) { const mask = (1 << cores) - 1; spawnSync('powershell.exe', ['-NoProfile', '-Command', `(Get-Process -Id ${server.pid}).ProcessorAffinity = ${mask}`], { windowsHide: true }); console.log(`app affinity: ${cores} core(s)`); }

// ---- CPU sampler: one long-lived PowerShell looks at the app's process tree and prints cumulative CPU per process (~every 250 ms)
const exePaths = new Set(); const cpuMax = new Map(); // pid -> { name, sec } highest cumulative CPU seen
const sampler = spawn('powershell.exe', ['-NoProfile', '-Command', `
$root = ${server.pid}
while ($true) {
  $all = Get-CimInstance Win32_Process -Property ProcessId,ParentProcessId,Name,ExecutablePath,UserModeTime,KernelModeTime
  $ids = New-Object System.Collections.Generic.HashSet[int]; [void]$ids.Add($root); $grow = $true
  while ($grow) { $grow = $false; foreach ($p in $all) { if ($ids.Contains([int]$p.ParentProcessId) -and -not $ids.Contains([int]$p.ProcessId)) { [void]$ids.Add([int]$p.ProcessId); $grow = $true } } }
  foreach ($p in $all) { if ($ids.Contains([int]$p.ProcessId)) { "$($p.ProcessId)|$($p.Name)|$([double]($p.UserModeTime + $p.KernelModeTime) / 1e7)|$($p.ExecutablePath)" } }
  Start-Sleep -Milliseconds 150
}`], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'] });
let pending = '';
sampler.stdout.on('data', chunk => {
  pending += chunk; const lines = pending.split(/\r?\n/); pending = lines.pop();
  for (const line of lines) { const [pid, name, sec, exe] = line.split('|'); const value = Number(sec); if (pid && Number.isFinite(value) && value >= (cpuMax.get(pid)?.sec || 0)) cpuMax.set(pid, { name, sec: value, exe }); if (/yt-dlp/i.test(name || '') && exe) exePaths.add(exe); }
});
const cpuNow = () => { let total = 0, ytdlp = 0, probe = 0; for (const { name, sec } of cpuMax.values()) { total += sec; if (/yt-dlp/i.test(name)) ytdlp += sec; else if (/ffprobe|ffmpeg/i.test(name)) probe += sec; } return { total, ytdlp, probe }; };
const cpuDiff = (a, b) => ({ total: +(b.total - a.total).toFixed(2), ytdlp: +(b.ytdlp - a.ytdlp).toFixed(2), probe: +(b.probe - a.probe).toFixed(2) });

// ---- page-side helpers (run inside the page through the driver)
const pillExpr = `(() => {
  const host = [...document.body.children].find(e => e.style.zIndex === '2147483647'); if (!host) return null;
  const W = document.documentElement.clientWidth, H = document.documentElement.clientHeight, hit = (x, y) => document.elementFromPoint(x, y) === host;
  // coarse grid first (the pill is 30 px high and over 100 px wide), then a fine scan around the first hit only: a full fine scan is slow on heavy pages
  let seed = null;
  for (let y = 6; y < H && !seed; y += 12) for (let x = 6; x < W; x += 16) if (hit(x, y)) { seed = { x, y }; break; }
  if (!seed) return null;
  let box = null;
  for (let y = Math.max(0, seed.y - 40); y < Math.min(H, seed.y + 40); y += 3) for (let x = Math.max(0, seed.x - 220); x < Math.min(W, seed.x + 220); x += 3) {
    if (!hit(x, y)) continue;
    box = box ? { l: Math.min(box.l, x), r: Math.max(box.r, x), t: Math.min(box.t, y), b: Math.max(box.b, y) } : { l: x, r: x, t: y, b: y };
  }
  return box;
})()`;// The widest bar-sized extent, measured vertically at one x: where the panel ends (Firefox cannot look into the closed shadow root).
const heightExpr = (x, y0) => `(() => { const hosts = [...document.body.children].filter(e => e.style.zIndex === '2147483647'); if (!hosts.length) return null; const H = document.documentElement.clientHeight; let top = null, bottom = null;
  for (let y = Math.max(0, ${y0}); y < H; y += 2) { if (document.elementFromPoint(${x}, y) === hosts[0]) { if (top === null) top = y; bottom = y; } else if (top !== null && y - bottom > 8) break; } return top === null ? null : { top, bottom }; })()`;
const videoExpr = `(() => {
  const list = [...document.querySelectorAll('video')].map(v => ({ v, r: v.getBoundingClientRect() })).filter(i => i.r.width >= 200 && i.r.height >= 100).sort((a, b) => b.r.width * b.r.height - a.r.width * a.r.height);
  if (!list.length) return null; let { v, r } = list[0];
  if (r.top < 0 || r.bottom > innerHeight) { v.scrollIntoView({ block: 'center' }); r = v.getBoundingClientRect(); }
  const top = Math.max(r.top, 0), bottom = Math.min(r.bottom, innerHeight), left = Math.max(r.left, 0), right = Math.min(r.right, innerWidth); // a video taller than the window: click its visible middle
  return { x: Math.round((left + right) / 2), y: Math.round((top + bottom) / 2), w: Math.round(r.width), h: Math.round(r.height), paused: v.paused, ready: v.readyState, href: location.href, docTitle: document.title };
})()`;
const stateExpr = `(() => { const v = [...document.querySelectorAll('video')].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0]; return v ? { paused: v.paused, t: v.currentTime } : null; })()`;
const consentExpr = `(() => { const re = /^(accept all|accept|i agree|agree|allow all|reject all|alle akzeptieren|tout accepter|accepter|tümünü kabul et|kabul ediyorum|aceptar todo|accetta tutto|aceitar tudo|принять все)/i;
  for (const b of document.querySelectorAll('button, [role=button], a.button, input[type=submit]')) { const text = (b.innerText || b.value || '').trim(); if (re.test(text) && b.getBoundingClientRect().width > 0) { b.click(); return text; } } return null; })()`;
const nextExpr = (selector, seen) => `(() => {
  const key = h => { try { const u = new URL(h, location.href); return u.searchParams.get('v') || u.origin + u.pathname; } catch { return h; } };
  const seen = new Set(${JSON.stringify(seen)}.map(key)); seen.add(key(location.href));
  for (const e of document.querySelectorAll(${JSON.stringify(selector)})) { const r = e.getBoundingClientRect(); if (r.width < 5 || r.height < 5 || (e.href && seen.has(key(e.href)))) continue;
    e.scrollIntoView({ block: 'center' }); const q = e.getBoundingClientRect(); return { x: Math.round(q.left + q.width / 2), y: Math.round(q.top + q.height / 2), href: e.href || null }; }
  return null; })()`;
// Chrome only: look inside the closed shadow root through the DevTools protocol.
const panelFn = `function () { const p = this.querySelector('.panel'); if (!p || p.hidden) return { open: false };
  const q = s => p.querySelector(s), c = e => { if (!e) return null; const r = e.getBoundingClientRect(); return { x: Math.round(r.x + r.width / 2), y: Math.round(r.y + r.height / 2) }; };
  const err = [...p.querySelectorAll('.err')].find(e => !e.hidden && e.textContent.trim());
  return { open: true, preparing: Boolean(q('.skel')), title: (q('.ptitle') || {}).textContent || '', rows: p.querySelectorAll('.opt').length, err: err ? err.textContent : '', now: c(q('.opt .ib.now')), later: c(q('.opt .ib.later')), laterAlt: c(q('.pactions .sub')), dupe: Boolean(q('.dupe')) }; }`;

// ---- the browser
const toolsBrowser = () => browserName === 'chrome'
  ? chromiumBrowser(tools.chrome, path.join(dir, 'profile-chrome'), [builds.chromium])
  : firefoxBrowser('C:/Program Files/Mozilla Firefox/firefox.exe', tools.geckodriver, path.join(dir, 'profile-firefox'), zipFolder(builds.firefox, path.join(dir, 'hypernab.xpi')));
let browser = null, tab = null, setup = null;
const all = []; // every video record
const summary = {};
let exitCode = 0;

// A click the driver refuses once (Firefox: first synthesized click can fail) is repeated.
// ---- --trace: page-side recorder (events seen by the window, host add/remove, bar/panel changes inside the closed shadow root through DevTools)
const probeExpr = `(() => { if (window.__hd) return true; const hd = window.__hd = { ev: [], ids: new WeakMap(), n: 0, t0: performance.now() };
  const id = el => { if (!el) return null; if (!hd.ids.has(el)) hd.ids.set(el, ++hd.n); return hd.ids.get(el); }, isHost = el => Boolean(el && el.style && el.style.zIndex === '2147483647');
  hd.id = id; hd.isHost = isHost; hd.log = o => hd.ev.push({ t: Math.round(performance.now() - hd.t0), ...o });
  const desc = e => isHost(e.target) ? 'host#' + id(e.target) : (e.target && e.target.tagName);
  for (const type of ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click']) {
    window.addEventListener(type, e => hd.log({ k: type, trusted: e.isTrusted, x: e.clientX, y: e.clientY, tgt: desc(e) }), true);
    if (type === 'click' || type === 'pointerup') window.addEventListener(type, e => hd.log({ k: type + '-bubble', tgt: desc(e), prevented: e.defaultPrevented }), false);
  }
  new MutationObserver(rs => { for (const r of rs) { for (const n of r.addedNodes) if (isHost(n)) hd.log({ k: 'host+', id: id(n) }); for (const n of r.removedNodes) if (isHost(n)) hd.log({ k: 'host-', id: id(n) }); } }).observe(document.body, { childList: true });
  let last = ''; setInterval(() => { const v = [...document.querySelectorAll('video')].sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0]; if (!v) return; const r = v.getBoundingClientRect(), s = [r.left, r.top, r.right, r.bottom].map(Math.round).join(','); if (s !== last) { last = s; hd.log({ k: 'video', rect: s, paused: v.paused }); } }, 30);
  return true; })()`;
const preclickExpr = (x, y) => `(() => { const hd = window.__hd; if (!hd) return null; const el = document.elementFromPoint(${x}, ${y}); hd.log({ k: 'preclick', x: ${x}, y: ${y}, at: hd.isHost(el) ? 'host#' + hd.id(el) : (el && el.tagName), hosts: [...document.body.children].filter(hd.isHost).map(hd.id), scrollY: Math.round(scrollY) }); return true; })()`;
async function attachPanelProbe() {
  if (browserName !== 'chrome') return;
  const ev = await browser.cdp(tab, 'Runtime.evaluate', { expression: `[...document.body.children].find(e => e.style.zIndex === '2147483647') || null`, returnByValue: false });
  if (!ev.result?.objectId) return;
  const node = await browser.cdp(tab, 'DOM.describeNode', { objectId: ev.result.objectId, pierce: true, depth: 1 });
  const resolved = await browser.cdp(tab, 'DOM.resolveNode', { backendNodeId: node.node.shadowRoots[0].backendNodeId });
  await browser.cdp(tab, 'Runtime.callFunctionOn', { objectId: resolved.object.objectId, returnByValue: true, functionDeclaration: `function () { const hd = window.__hd; if (!hd) return; if (this.__hdA) return; this.__hdA = true; const p = this.querySelector('.panel'), bar = this.querySelector('.bar'), start = this.querySelector('.start');
    new MutationObserver(() => hd.log({ k: 'panel', hidden: p.hidden, kids: p.children.length })).observe(p, { attributes: true, childList: true });
    new MutationObserver(() => hd.log({ k: 'bar', display: bar.style.display, left: bar.style.left, top: bar.style.top, w: bar.offsetWidth, label: start.textContent })).observe(bar, { attributes: true, attributeFilter: ['style'], subtree: true, characterData: true, childList: true });
    for (const type of ['pointerdown', 'pointerup', 'click']) { bar.addEventListener(type, e => hd.log({ k: 'bar-' + type, t2: e.target.className }), true); start.addEventListener(type, e => hd.log({ k: 'start-' + type }), false); }
    hd.log({ k: 'attached', panelHidden: p.hidden, bar: bar.style.cssText, w: bar.offsetWidth, label: start.textContent }); }` });
}
async function click(x, y) { for (let n = 0; ; n++) { try { return await browser.click(tab, x, y); } catch (error) { if (n >= 3) throw error; await wait(120); } } }
async function panelState() {
  if (browserName !== 'chrome') return null;
  const ev = await browser.cdp(tab, 'Runtime.evaluate', { expression: `[...document.body.children].find(e => e.style.zIndex === '2147483647') || null`, returnByValue: false });
  if (!ev.result?.objectId) return null;
  const node = await browser.cdp(tab, 'DOM.describeNode', { objectId: ev.result.objectId, pierce: true, depth: 1 });
  const root = node.node?.shadowRoots?.[0]; if (!root) return null;
  const resolved = await browser.cdp(tab, 'DOM.resolveNode', { backendNodeId: root.backendNodeId });
  const out = await browser.cdp(tab, 'Runtime.callFunctionOn', { objectId: resolved.object.objectId, functionDeclaration: panelFn, returnByValue: true });
  return out.result?.value ?? null;
}

const seenPages = new Set(); let roundTitles = new Set();
const apiName = 'typeof browser !== "undefined" ? browser : chrome';
// (The extension's own diagnose report refuses requests from a tab, so look-up durations come from the app-side log instead.)
const norm = text => { try { text = decodeURIComponent(text); } catch { /* keep */ } return String(text).toLowerCase().replace(/^\(\d+\)\s*/, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim(); };
// The job list carries the title but not the address: the job belongs to THIS video when its title is the page's title
// (the page title may add a site suffix after " - " or " | ") or the file name of a media page.
function jobMatches(job, docTitle, href) {
  const a = norm(docTitle || ''), b = norm(job.title || '');
  if (!b) return false;
  if (a === b || a.startsWith(b + ' ') || b.startsWith(a + ' ')) return true;
  try { const seg = norm(new URL(href).pathname.split('/').filter(Boolean).pop().replace(/^File:/i, '')).replace(/\.[a-z0-9]{2,4}$/, ''); if (seg && (b === seg || b.includes(seg) || seg.includes(b))) return true; } catch { /* no address */ }
  return false;
}

async function measure(index, round, url, inPage) {
  const rec = { round, index, url, inPage, outcome: null };
  const jobsBefore = new Set((await call('/api/jobs')).map(job => job.id));
  if (browserName === 'chrome') await browser.front(tab).catch(() => {});
  const cpu0 = cpuNow();
  let t0 = now();
  try {
    if (inPage) {
      const prev = await browser.eval(tab, '({ href: location.href, title: document.title })');
      seenPages.add(prev.href);
      const link = await browserUntil(() => browser.eval(tab, nextExpr(nextSelector, [...seenPages])), 20000).catch(() => null);
      if (!link) { rec.outcome = 'no-next-link'; return rec; }
      await wait(150); t0 = now();
      await browser.click(tab, link.x, link.y);
      let ok = await browserUntil(async () => (await browser.eval(tab, 'location.href')) !== prev.href, 8000).catch(() => false);
      if (!ok) { const again = await browser.eval(tab, nextExpr(nextSelector, [...seenPages])).catch(() => null); if (again) { await browser.click(tab, again.x, again.y); rec.linkClickRetried = true; } ok = await browserUntil(async () => (await browser.eval(tab, 'location.href')) !== prev.href, 10000).catch(() => false); }
      if (!ok) { rec.outcome = 'no-in-page-navigation'; return rec; }
      rec.tNavigated = now() - t0;
      // the player is reused: wait until the page shows the new video (new title, media ready) before clicking, as a visitor would
      await browserUntil(async () => { const s = await browser.eval(tab, `({ title: document.title, ready: Math.max(0, ...[...document.querySelectorAll('video')].map(v => v.readyState)) })`); return s.title !== prev.title && s.ready >= 2; }, 15000).catch(() => {});
      rec.tReady = now() - t0;
    } else {
      await browser.navigate(tab, url);
    }
    rec.tLoad = now() - t0;
    let spot = null, consent = null;
    const findSpot = async limit => browserUntil(async () => { const s = await browser.eval(tab, videoExpr); return s && s.ready >= 0 ? s : null; }, limit).catch(() => null);
    spot = await findSpot(inPage ? 12000 : 9000);
    if (!spot) { consent = await browser.eval(tab, consentExpr).catch(() => null); if (consent) { rec.consent = consent; await wait(2500); spot = await findSpot(15000); } else spot = await findSpot(15000); }
    if (!spot) { rec.outcome = 'no-video'; await browser.screenshot(tab, path.join(dir, 'shots', `r${round}-${index}-novideo.png`)).catch(() => {}); return rec; }
    rec.href = spot.href; rec.docTitle = spot.docTitle; rec.tVideo = now() - t0; rec.videoWasPlaying = spot.paused === false;
    if (inPage) rec.pillAlreadyThere = Boolean(await browser.eval(tab, pillExpr).catch(() => null)); // the previous video's pill is still on screen
    if (trace) await browser.eval(tab, probeExpr).catch(() => null);
    rec.docOrigin = await browser.eval(tab, 'performance.timeOrigin').catch(() => null);
    if (trace && browserName === 'chrome') rec.mediaEvents = await browser.eval(tab, '(window.__hdMedia || [])').catch(() => null);
    await click(spot.x, spot.y); rec.tVideoClick = now() - t0;
    // the pill: poll (80 ms) until it shows; if the click paused a running video and nothing shows, play it again once (as the owner would)
    let pill = null, replayed = false; const pillDeadline = now() + 25000;
    while (now() < pillDeadline) {
      if (trace) await attachPanelProbe().catch(() => {});
      pill = await browser.eval(tab, pillExpr).catch(() => null);
      if (trace && pill) await browser.eval(tab, `(window.__hd && window.__hd.log({ k: 'detected', l: ${pill.l}, r: ${pill.r}, t: ${pill.t}, b: ${pill.b} }), true)`).catch(() => {});
      if (pill) break;
      if (!replayed && now() - t0 - rec.tVideoClick > 4000) { const st = await browser.eval(tab, stateExpr).catch(() => null); if (st?.paused) { const s2 = await browser.eval(tab, videoExpr).catch(() => null); if (s2) await browser.click(tab, s2.x, s2.y); rec.replayed = true; } replayed = true; }
      await wait(60);
    }
    if (!pill) { rec.outcome = 'no-pill'; await browser.screenshot(tab, path.join(dir, 'shots', `r${round}-${index}-nopill.png`)).catch(() => {}); return rec; }
    rec.docReloaded = (await browser.eval(tab, 'performance.timeOrigin').catch(() => null)) !== rec.docOrigin; // the page replaced its document after the video click
    rec.tPill = now() - t0; rec.pillAfterVideoClick = rec.tPill - rec.tVideoClick;
    // Aim like a visitor: at where the button is NOW (the page may have shifted it since it was first seen), not where it first showed.
    let barBox = await browser.eval(tab, pillExpr).catch(() => null) || pill; rec.aimShift = Math.abs(barBox.l - pill.l) + Math.abs(barBox.t - pill.t);
    if (trace) { await attachPanelProbe().catch(() => {}); await browser.eval(tab, preclickExpr(barBox.l + 18, Math.round((barBox.t + barBox.b) / 2))).catch(() => {}); }
    await click(barBox.l + 18, Math.round((barBox.t + barBox.b) / 2));
    const tClick = now(); rec.clickDelay = tClick - (t0 + rec.tPill); rec.pillClickRetries = 0;
    // wait for the list (or an error). A pill click that opened nothing is repeated (fresh position) after 1.5 s; t_list still counts from the FIRST click.
    let state = null, listAt = null, preparingHeight = null, openBox = null, lastClick = tClick;
    const listDeadline = now() + 70000;
    while (now() < listDeadline) {
      if (now() - lastClick > 1500 && rec.pillClickRetries < 3 && !rec.panelSeen) {
        const fresh = await browser.eval(tab, pillExpr).catch(() => null);
        if (trace && !rec.trace) rec.trace = await browser.eval(tab, '(window.__hd ? window.__hd.ev : "no hd")').catch(e => 'ERR ' + e.message);
        if (fresh) { barBox = fresh; await click(fresh.l + 18, Math.round((fresh.t + fresh.b) / 2)); rec.pillClickRetries++; lastClick = now(); }
      }
      if (browserName === 'chrome') {
        state = await panelState().catch(() => null);
        if (state?.open) rec.panelSeen = true;
        if (state?.open && !state.preparing) { listAt = now(); break; }
      } else {
        const h = await browser.eval(tab, heightExpr(barBox.r - 160, barBox.b + 2)).catch(() => null);
        if (h) rec.panelSeen = true;
        if (h) { const height = h.bottom - h.top; if (preparingHeight === null) preparingHeight = height; if (Math.abs(height - 90) > 6 || (preparingHeight !== null && Math.abs(height - preparingHeight) > 6 && height > 100)) { openBox = h; listAt = now(); break; } }
      }
      await wait(40);
    }
    if (!listAt) { rec.outcome = 'list-timeout'; rec.tList = null; await browser.screenshot(tab, path.join(dir, 'shots', `r${round}-${index}-timeout.png`)).catch(() => {}); }
    else {
      rec.tList = listAt - tClick;
      await browser.screenshot(tab, path.join(dir, 'shots', `r${round}-${index}-list.png`)).catch(() => {});
      if (state) { rec.panel = { title: state.title, rows: state.rows, err: state.err, dupe: state.dupe }; rec.result = state.err && !state.rows ? 'error' : 'ok'; }
      else rec.result = 'unknown(firefox: see job + screenshot)';
    }
    // "add for later" on the first quality row
    let later = null, clickedAt = null;
    if (browserName === 'chrome') { const s2 = await panelState().catch(() => null); if (s2) { rec.rowsAtClick = s2.rows; later = downloadNow ? (s2.now || s2.laterAlt) : (s2.later || s2.laterAlt); } }
    else if (openBox) {
      const bar = barBox, fullBottom = openBox.bottom, below = fullBottom > bar.b + 20;
      const panelTop = below ? bar.b + 6 : openBox.top;
      const y = panelTop + 67;
      // the panel's right edge on the first row's height (the closed shadow root cannot be read in Firefox): the "later" button is 32 px inside it
      const edge = await browser.eval(tab, `(() => { const h = [...document.body.children].find(e => e.style.zIndex === '2147483647'); let right = null; for (let x = ${bar.r - 400}; x < ${bar.r + 40}; x += 2) if (document.elementFromPoint(x, ${y}) === h) right = x; return right; })()`).catch(() => null);
      later = { x: (edge ?? bar.r) - 31, y };
    }
    rec.laterClick = later;
    if (later) { clickedAt = now(); await click(later.x, later.y); }
    else rec.outcome ||= 'no-later-button';
    // exactly one new job for this video?
    let fresh = [];
    if (clickedAt) {
      await browserUntil(async () => { fresh = (await call('/api/jobs')).filter(job => !jobsBefore.has(job.id)); return fresh.length > 0; }, 10000).catch(() => {});
      if (fresh.length) { await wait(800); fresh = (await call('/api/jobs')).filter(job => !jobsBefore.has(job.id)); rec.tJob = now() - clickedAt; }
    }
    rec.jobs = fresh.map(job => ({ status: job.status, title: job.title || job.name || null, keys: undefined }));
    if (fresh.length && !rec.sampleJob) { rec.sampleJobFields = Object.keys(fresh[0]).join(','); }
    rec.missing = clickedAt ? fresh.length === 0 : true;
    rec.duplicate = fresh.length > 1;
    rec.docTitleLater = await browser.eval(tab, 'document.title').catch(() => rec.docTitle);
    // wrong = the job carries the title of an EARLIER video of this round (stale look-up). The job list has no address, and the page's title may be in another language than the app's, so a plain page-title difference is only counted separately.
    rec.titleNotPageTitle = fresh.length >= 1 && !fresh.some(job => jobMatches(job, rec.docTitleLater, rec.href) || jobMatches(job, rec.docTitle, rec.href));
    rec.wrong = fresh.some(job => roundTitles.has(job.title)); for (const job of fresh) roundTitles.add(job.title);
    rec.jobTitle = fresh[0]?.title || null;
    rec.titleMismatch = Boolean(rec.panel?.title && rec.jobTitle && rec.panel.title !== rec.jobTitle);
    if (!downloadNow) for (const job of fresh) if (job.status !== 'held') { rec.notHeld = (rec.notHeld || 0) + 1; await call(`/api/jobs/${job.id}/cancel`, {}).catch(() => {}); }
    rec.outcome ||= 'done';
    if (browserName === 'chrome' && rec.panel?.title && rec.docTitle) { /* panel title vs page title is judged in the report */ }
  } catch (error) { rec.outcome = `error: ${error.message}`; }
  finally {
    if (trace && rec.pillClickRetries > 0 && !rec.trace) rec.trace = await browser.eval(tab, '(window.__hd ? window.__hd.ev : "no hd")').catch(e => 'ERR ' + e.message);
    if (rec.docOrigin) rec.docReloadedAny = (await browser.eval(tab, 'performance.timeOrigin').catch(() => null)) !== rec.docOrigin;
    await wait(400); // let the last look-ups of this video end before the next one starts
    rec.cpu = cpuDiff(cpu0, cpuNow());
    rec.steps = readLookups().filter(item => item.t >= t0 - 50).map(item => ({ at: item.t - t0, ms: item.ms, status: item.status, kind: item.path.replace('/api/', '') }));
    rec.lookups429 = rec.steps.filter(item => item.status === 429).length;
    if (trace && browserName === 'chrome') { // when the player started loading, when it played, when the look-up started (all relative to the navigation start)
      const events = await browser.eval(tab, '(window.__hdMedia || [])').catch(() => rec.mediaEvents) || [];
      const first = type => events.find(e => e.type === type), at = e => e ? e.epoch - t0 : null;
      rec.media = { elementAt: at(first('loadstart')) ?? null, loadstartAt: at(first('loadstart')), loadedmetadataAt: at(first('loadedmetadata')), playingAt: at(first('playing')), lookupAt: rec.steps[0]?.at ?? null };
    }
  }
  return rec;
}

async function cleanJobs() {
  try { const jobs = await call('/api/jobs'); for (const job of jobs) await call(`/api/jobs/${job.id}/cancel`, {}).catch(() => {}); await call('/api/queue/clear', {}).catch(() => {}); } catch { /* app gone */ }
}

try {
  browser = await toolsBrowser();
  setup = browser.extensionUrl ? await browser.create(`${browser.extensionUrl}options.html`) : await browserUntil(async () => (await browser.targets()).find(target => target.type === 'service_worker' && target.url === `chrome-extension://${chromiumId}/background.js`)?.targetId, 30000);
  await wait(800);
  await browser.eval(setup, `(${apiName}).storage.local.set({ transport: 'native' }).then(() => true)`);
  tab = await browser.create('about:blank');
  // --trace (Chrome): record the media events of every page from its first moment (capture-phase listeners; media events do not bubble)
  if (trace && browserName === 'chrome') { await browser.cdp(tab, 'Page.enable'); await browser.cdp(tab, 'Page.addScriptToEvaluateOnNewDocument', { source: `window.__hdMedia = []; for (const type of ['loadstart', 'loadedmetadata', 'canplay', 'playing', 'emptied']) document.addEventListener(type, e => { if (e.target && e.target.localName === 'video') window.__hdMedia.push({ type, epoch: Date.now(), src: String(e.target.currentSrc || '').slice(0, 60) }); }, true);` }); }
  if (browserName === 'chrome') {
    await browser.viewport(tab, 1280, 800);
    if (throttle) { await browser.cdp(tab, 'Network.enable'); await browser.cdp(tab, 'Network.emulateNetworkConditions', { offline: false, latency: 150, downloadThroughput: 500000, uploadThroughput: 250000 }); console.log('throttle: 4 Mbps / 150 ms (page network only)'); }
  } else if (throttle) console.log('throttle: skipped on Firefox (no network emulation in the driver)');
  console.log(`browser: ${browser.name}  urls: ${urls.length}  rounds: ${rounds}  mode: ${nextSelector ? 'in-page (' + nextSelector + ')' : 'new URL'}  cores: ${cores || 'all'}`);
  const runStart = now(), cpuRun0 = cpuNow();
  for (let round = 1; round <= rounds; round++) {
    if (round > 1) { await cleanJobs(); await wait(500); }
    const roundCpu0 = cpuNow(), roundRecs = []; roundTitles = new Set();
    for (let i = 0; i < urls.length; i++) {
      const inPage = Boolean(nextSelector) && i > 0;
      const rec = await measure(i + 1, round, urls[i], inPage);
      roundRecs.push(rec); all.push(rec);
      console.log(`r${round} #${i + 1} ${rec.outcome} pill=${rec.tPill ?? '-'}ms list=${rec.tList ?? '-'}ms ${rec.result || ''} jobs=${rec.jobs?.length ?? '-'} wrong=${rec.wrong ? 1 : 0} cpu=${rec.cpu?.total}s${rec.pillClickRetries ? ' pillRetries=' + rec.pillClickRetries : ''} ${rec.panel?.title ? '“' + rec.panel.title.slice(0, 40) + '”' : ''}`);
    }
    const roundCpu1 = cpuNow(); summary[`round${round}Cpu`] = cpuDiff(roundCpu0, roundCpu1);
  }
  summary.runSeconds = +((now() - runStart) / 1000).toFixed(1); summary.cpuTotal = cpuDiff(cpuRun0, cpuNow());
} catch (error) { console.log('SCRIPT ERROR ' + (error.stack || error.message)); exitCode = 1; }
finally {
  // ---- report
  const f = value => value === null || value === undefined ? '-' : Math.round(value);
  console.log('\n round idx  outcome        t_pill  t_list  result   jobs wrong dup  cpu(s)  lookups(ms)');
  for (const r of all) console.log(`${String(r.round).padStart(5)} ${String(r.index).padStart(3)}  ${String(r.outcome).slice(0, 14).padEnd(14)} ${String(f(r.tPill)).padStart(6)} ${String(f(r.tList)).padStart(7)}  ${String(r.result || '-').slice(0, 7).padEnd(7)} ${String(r.jobs?.length ?? '-').padStart(4)} ${r.wrong ? ' yes' : '  no'} ${r.duplicate ? 'yes' : ' no'} ${String(r.cpu?.total ?? '-').padStart(7)}  ${(r.steps || []).map(s => `${s.kind}@${s.at}:${s.ms}${s.status === 200 ? '' : '!' + s.status}`).join(' ')}`);
  const pills = all.map(r => r.tPill), lists = all.map(r => r.tList);
  summary.videos = all.length; summary.done = all.filter(r => r.outcome === 'done').length;
  summary.tPill = { median: median(pills), worst: worst(pills) }; summary.tList = { median: median(lists), worst: worst(lists) };
  summary.wrong = all.filter(r => r.wrong).length; summary.missing = all.filter(r => r.missing).length; summary.duplicate = all.filter(r => r.duplicate).length;
  summary.titleNotPageTitle = all.filter(r => r.titleNotPageTitle).length; summary.notHeld = all.filter(r => r.notHeld).length; summary.titleMismatch = all.filter(r => r.titleMismatch).length; summary.noPill = all.filter(r => r.outcome === 'no-pill').length;
  if (trace && browserName === 'chrome') summary.mediaTiming = all.filter(r => r.media).map(r => ({ r: r.round, i: r.index, loadstart: r.media.loadstartAt, playing: r.media.playingAt, lookup: r.media.lookupAt, pill: r.tPill }));
  summary.ytdlpPaths = [...exePaths];
  { const by = {}; for (const { name, sec } of cpuMax.values()) by[name] = +((by[name] || 0) + sec).toFixed(2); summary.cpuByProcess = by; }
  summary.docReloaded = all.filter(r => r.docReloadedAny).length; // the page replaced its own document after the video click (not the extension)
  summary.pillAlreadyThere = all.filter(r => r.pillAlreadyThere).length;
  summary.pillClickIgnored = all.filter(r => r.pillClickRetries > 0).length;
  summary.listErrors = all.filter(r => r.result === 'error').length; summary.listTimeouts = all.filter(r => r.outcome === 'list-timeout').length;
  summary.videoWasPlayingWhenClicked = all.filter(r => r.videoWasPlaying).length; summary.replayed = all.filter(r => r.replayed).length;
  summary.rowsGrew = all.filter(r => r.rowsAtClick && r.panel?.rows && r.rowsAtClick !== r.panel.rows).length;
  summary.lookupRequests = all.reduce((n, r) => n + (r.steps || []).length, 0); summary.answers429 = all.reduce((n, r) => n + (r.lookups429 || 0), 0);
  summary.lookupMs = { median: median(all.flatMap(r => (r.steps || []).filter(s => s.status === 200).map(s => s.ms))), worst: worst(all.flatMap(r => (r.steps || []).map(s => s.ms))) };
  console.log('\nSUMMARY ' + JSON.stringify(summary));
  try { fs.writeFileSync(path.join(dir, 'report.json'), JSON.stringify({ args: { browserName, nextSelector, rounds, cores, throttle }, urls, summary, videos: all }, null, 1)); } catch { /* ignore */ }
  // ---- clean up: jobs, app, native host, browser, data
  try { await cleanJobs(); } catch { /* ignore */ }
  try { await browser?.close(); } catch { /* ignore */ }
  try { const status = await call('/api/status'); await call('/api/app/shutdown', { confirm: true, instanceId: status.instanceId }); } catch { /* ignore */ }
  await wait(1000);
  try { sampler.kill(); } catch { /* ignore */ }
  try { uninstallNative(registration.directory); } catch { /* ignore */ }
  try { if (server.exitCode === null) spawnSync('taskkill.exe', ['/pid', String(server.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore' }); } catch { /* ignore */ }
  await wait(800);
  for (const sub of ['data', 'downloads', 'profile-chrome', 'profile-firefox', 'extensions', 'native', 'hypernab.xpi']) fs.rmSync(path.join(dir, sub), { recursive: true, force: true, maxRetries: 5, retryDelay: 400 });
  console.log(`output folder (report.json + shots/): ${dir}`);
  process.exit(exitCode);
}

