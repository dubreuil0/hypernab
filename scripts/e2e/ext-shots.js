// Screenshots of the on-page button and menu (the shipped content scripts, a stubbed extension answer) for a before/after look:
// dark and light, Turkish and Arabic, device scales 100 / 125 / 150 %, plus pixel-zoomed crops of the button and the menu.
// Saves PNGs only, in an isolated temporary profile. Never touches the user's browsers.
// Usage: node scripts/e2e/ext-shots.js --root <repo or worktree folder> --tag <name> --out <folder> [--browsers chrome,firefox]
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { inflateSync, deflateSync } from 'node:zlib';
import { chromiumBrowser, firefoxBrowser } from './browser-driver.js';
import { zipFolder } from '../release/zip-store.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`); return i > 0 ? process.argv[i + 1] : fallback; };
const repo = path.resolve(arg('root', path.resolve(import.meta.dirname, '../..'))), tag = arg('tag', 'new');
const base = path.join(process.env.LOCALAPPDATA, 'Temp/opencode');
const out = path.resolve(arg('out', path.join(base, 'hn-ui', 'shots'))); fs.mkdirSync(out, { recursive: true });
const wanted = arg('browsers', 'chrome').split(',');
const tools = JSON.parse(fs.readFileSync(path.join(base, 'hypernab-browser-tools', 'browsers.json'), 'utf8'));
const { buildExtensions } = await import(pathToFileURL(path.join(repo, 'scripts/release/build-extensions.js')).href);
const dir = fs.mkdtempSync(path.join(base, 'hypernab-shots-'));
const builds = buildExtensions(path.join(dir, 'ext')), built = builds.chromium;
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// ---- tiny PNG tools: crop a screenshot and enlarge it by whole pixels (nearest neighbour), so the real device pixels can be judged
function decode(buffer) {
  let p = 8, w = 0, h = 0, colour = 6; const parts = [];
  while (p < buffer.length) { const length = buffer.readUInt32BE(p), type = buffer.toString('latin1', p + 4, p + 8); if (type === 'IHDR') { w = buffer.readUInt32BE(p + 8); h = buffer.readUInt32BE(p + 12); colour = buffer[p + 17]; } if (type === 'IDAT') parts.push(buffer.subarray(p + 8, p + 8 + length)); p += 12 + length; }
  const bpp = colour === 2 ? 3 : 4, raw = inflateSync(Buffer.concat(parts)), stride = w * bpp, data = Buffer.alloc(h * stride);
  for (let y = 0; y < h; y++) {
    const filter = raw[y * (stride + 1)];
    for (let x = 0; x < stride; x++) {
      const v = raw[y * (stride + 1) + 1 + x], a = x >= bpp ? data[y * stride + x - bpp] : 0, b = y ? data[(y - 1) * stride + x] : 0, c = x >= bpp && y ? data[(y - 1) * stride + x - bpp] : 0;
      let r = v; if (filter === 1) r = v + a; else if (filter === 2) r = v + b; else if (filter === 3) r = v + ((a + b) >> 1); else if (filter === 4) { const pa = Math.abs(b - c), pb = Math.abs(a - c), pc = Math.abs(a + b - 2 * c); r = v + (pa <= pb && pa <= pc ? a : pb <= pc ? b : c); }
      data[y * stride + x] = r & 255;
    }
  }
  if (bpp === 3) { const rgba = Buffer.alloc(w * h * 4, 255); for (let i = 0; i < w * h; i++) data.copy(rgba, i * 4, i * 3, i * 3 + 3); return { w, h, data: rgba }; }
  return { w, h, data };
}
function encode({ w, h, data }) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const chunk = (type, body) => { const t = Buffer.concat([Buffer.from(type), body]); let c = 0xffffffff; for (const byte of t) c = crcTable[(c ^ byte) & 255] ^ (c >>> 8); const head = Buffer.alloc(4), tail = Buffer.alloc(4); head.writeUInt32BE(body.length); tail.writeUInt32BE((c ^ 0xffffffff) >>> 0); return Buffer.concat([head, t, tail]); };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 6;
  const raw = Buffer.alloc((w * 4 + 1) * h); for (let y = 0; y < h; y++) data.copy(raw, y * (w * 4 + 1) + 1, y * w * 4, (y + 1) * w * 4);
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}
function cropZoom(file, box, zoom, target) {
  const image = decode(fs.readFileSync(file)), x0 = Math.max(0, Math.floor(box.x)), y0 = Math.max(0, Math.floor(box.y));
  const w = Math.min(image.w - x0, Math.ceil(box.w)), h = Math.min(image.h - y0, Math.ceil(box.h)), data = Buffer.alloc(w * zoom * h * zoom * 4);
  for (let y = 0; y < h * zoom; y++) for (let x = 0; x < w * zoom; x++) image.data.copy(data, (y * w * zoom + x) * 4, ((y0 + Math.floor(y / zoom)) * image.w + x0 + Math.floor(x / zoom)) * 4, ((y0 + Math.floor(y / zoom)) * image.w + x0 + Math.floor(x / zoom)) * 4 + 4);
  fs.writeFileSync(target, encode({ w: w * zoom, h: h * zoom, data }));
}

const result = look => ({ ok: true, title: 'Örnek film adı — bölüm 3 (uzun bir başlık satırı taşar)', duration: '42:10', defaultOptionId: 'v1080',
  audioTracks: [{ id: 'a0', name: 'Türkçe Dublaj', language: 'tr', default: true }, { id: 'a1', name: 'Original', language: 'en' }], audioActive: 'a1', audioPick: { id: 'a1', why: 'playing' },
  options: [{ id: 'v1080', label: '1080p · MP4 · H.264', size: '~820 MB', recommended: true, audio: 'merged', height: 1080 }, { id: 'v720', label: '720p · MP4 · H.264', size: '~410 MB', recommended: true, audio: 'merged', height: 720 }, { id: 'v360', label: '360p · MP4', size: '~120 MB', recommended: true, audio: 'merged', height: 360 }, { id: 'v240', label: '240p · MP4', size: '~60 MB', recommended: false, audio: 'merged', height: 240 }],
  files: [], look });
const hasPick = fs.existsSync(path.join(built, 'pick.js'));
const page = (look, lang) => `<!doctype html><meta charset="utf-8"><body style="margin:0;background:${look.theme === 'dark' ? '#1b2124' : '#e9ecef'};font:14px sans-serif">
<div style="position:absolute;left:100px;top:140px;width:640px;height:360px;background:#345"><video id="v" controls style="width:640px;height:360px"></video></div>
<script>window.browser = { runtime: { onMessage: { addListener() {} }, sendMessage: async m => m.type === 'hypernab:float' && m.action === 'inspect' ? ${JSON.stringify(result(look))} : { ok: true } } };</script>
<script src="/strings.js"></script>${lang === 'ar' ? '<script src="/lang-ar.js"></script>' : ''}<script src="/ds.js"></script><script src="/panel-css.js"></script>${hasPick ? '<script src="/pick.js"></script>' : ''}
<script>HypernabText.setLanguage(${JSON.stringify(lang)});</script><script src="/content.js"></script>
<script>setTimeout(() => document.getElementById('v').dispatchEvent(new Event('playing')), 300);</script>`;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  const file = { '/strings.js': 'strings.js', '/ds.js': 'ds.js', '/panel-css.js': 'panel-css.js', '/pick.js': 'pick.js', '/content.js': 'content.js', '/lang-ar.js': 'lang/ar.js' }[url.pathname];
  if (file) { res.setHeader('content-type', 'text/javascript'); res.end(fs.readFileSync(path.join(built, file))); return; }
  const [theme, accent] = (url.searchParams.get('look') || 'dark-green').split('-');
  res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(page({ theme, accent }, url.searchParams.get('lang') || 'tr'));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}/`;

// Where our (closed) shadow content is on screen: the box of everything that answers elementFromPoint with the host.
const scan = (x0, y0, x1, y1, step) => `(() => { const hosts = [...document.body.children].filter(e => e.style.zIndex === '2147483647'); if (!hosts.length) return null; let box = null;
  for (let y = ${y0}; y < ${y1}; y += ${step}) for (let x = ${x0}; x < ${x1}; x += ${step}) { if (document.elementFromPoint(x, y) !== hosts[0]) continue; box = box ? { l: Math.min(box.l, x), r: Math.max(box.r, x), t: Math.min(box.t, y), b: Math.max(box.b, y) } : { l: x, r: x, t: y, b: y }; } return box; })()`;

async function run(name, launch, scales) {
  let browser;
  try {
    browser = await launch();
    for (const lang of ['tr', 'ar']) for (const [theme, accent] of [['dark', 'green'], ['light', 'violet']]) for (const scale of scales) {
      const stem = `ext-${tag}-${name}-${lang}-${theme}-${Math.round(scale * 100)}`;
      const tab = await browser.create(`${origin}?look=${theme}-${accent}&lang=${lang}`);
      if (scale !== 1 && browser.cdp) await browser.cdp(tab, 'Emulation.setDeviceMetricsOverride', { width: 900, height: 640, deviceScaleFactor: scale, mobile: false });
      else if (browser.viewport) await browser.viewport(tab, 900, 640);
      await sleep(1500);
      const bar = await browser.eval(tab, scan(300, 40, 900, 200, 2));
      if (!bar) { console.log(`HATA [${name}] ${stem}: button not found`); process.exitCode = 1; await browser.closeTab(tab); continue; }
      const dsf = scale;
      const closedShot = path.join(out, `${stem}-pill-full.png`);
      await browser.screenshot(tab, closedShot);
      cropZoom(closedShot, { x: (bar.l - 12) * dsf, y: (bar.t - 10) * dsf, w: (bar.r - bar.l + 28) * dsf, h: (bar.b - bar.t + 22) * dsf }, 6, path.join(out, `${stem}-pill-zoom.png`));
      await browser.click(tab, Math.round((bar.l + bar.r) / 2) - 10, Math.round((bar.t + bar.b) / 2)); await sleep(900);
      const shot = path.join(out, `${stem}-menu-full.png`);
      await browser.screenshot(tab, shot);
      const panel = await browser.eval(tab, scan(300, 40, 900, 640, 3));
      if (panel) cropZoom(shot, { x: (panel.l - 10) * dsf, y: (panel.t - 10) * dsf, w: (panel.r - panel.l + 24) * dsf, h: (panel.b - panel.t + 24) * dsf }, 3, path.join(out, `${stem}-menu-zoom.png`));
      console.log(`OK   [${name}] ${stem} button ${bar.r - bar.l + 1}x${bar.b - bar.t + 1}${panel ? ` menu ${panel.r - panel.l + 1}x${panel.b - panel.t + 1}` : ''}`);
      await browser.closeTab(tab);
    }
  } catch (error) { console.log(`HATA [${name}] ${error.message}`); process.exitCode = 1; }
  finally { await browser?.close(); }
}
if (wanted.includes('chrome')) await run('chrome', () => chromiumBrowser(tools.chrome, path.join(dir, 'profile-chrome'), []), [1, 1.25, 1.5]);
if (wanted.includes('firefox')) await run('firefox', () => firefoxBrowser('C:/Program Files/Mozilla Firefox/firefox.exe', tools.geckodriver, path.join(dir, 'profile-firefox'), zipFolder(builds.firefox, path.join(dir, 'hypernab.xpi'))), [1]);
server.close();
try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* temp */ }
console.log(`Ekran görüntüleri: ${out}`);
