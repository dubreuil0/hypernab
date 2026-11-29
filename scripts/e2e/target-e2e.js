// Which video gets the on-page button, in REAL browsers with the REAL extension (temporary profiles, no app needed: the button is drawn
// by the content script alone). A synthetic page: a small silent looping preview plays first, the real player starts later; the preview is
// removed or hidden; the pointer rests on the button; the real player sits in an iframe. The two clips are made with tools/ffmpeg.exe
// (VP8) into a temporary folder; nothing is written to the repository.
// Usage: node scripts/e2e/target-e2e.js [firefox] [chrome]
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { setTimeout as wait } from 'node:timers/promises';
import { buildExtensions } from '../release/build-extensions.js';
import { chromiumBrowser, firefoxBrowser, browserUntil } from './browser-driver.js';
import { zipFolder } from '../release/zip-store.js';

const root = path.resolve(import.meta.dirname, '../..');
const base = path.join(process.env.LOCALAPPDATA, 'Temp/opencode');
const tools = JSON.parse(fs.readFileSync(path.join(base, 'hypernab-browser-tools', 'browsers.json'), 'utf8'));
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ['firefox', 'chrome'];
const dir = fs.mkdtempSync(path.join(base, 'hypernab-target-'));
const ffmpeg = path.join(root, 'tools', 'ffmpeg.exe');
if (!fs.existsSync(ffmpeg)) { console.log('ffmpeg.exe yok (tools/): bu denetim atlandi'); process.exit(0); }
const make = (name, source, seconds) => { const r = spawnSync(ffmpeg, ['-hide_banner', '-loglevel', 'error', '-y', '-f', 'lavfi', '-i', `${source}=size=640x360:rate=10`, '-t', String(seconds), '-c:v', 'libvpx', '-b:v', '200k', '-deadline', 'realtime', '-an', path.join(dir, name)], { windowsHide: true }); if (r.status !== 0) throw new Error(`ffmpeg: ${r.stderr}`); };
make('clip.webm', 'testsrc', 60); make('preview.webm', 'testsrc2', 8);
const results = [];
const check = (browser, name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'OK  ' : 'HATA'} [${browser}] ${name} ${detail}`); };

const PREVIEW = 'position:absolute;left:800px;top:120px;width:320px;height:180px';
const MAIN = 'position:absolute;left:60px;top:160px;width:640px;height:360px';
const pageHtml = scenario => `<!doctype html><meta charset="utf-8"><title>Hedef denemesi</title><body style="margin:0;height:3000px;background:#223">
<video id="side" src="/preview.webm" muted loop autoplay playsinline style="${PREVIEW}"></video>
<script>
window.addMain = () => { const v = document.createElement('video'); v.id = 'main'; v.src = '/clip.webm'; v.controls = true; v.style.cssText = '${MAIN}'; document.body.append(v); return v.play().then(() => true, () => { v.muted = true; return v.play().then(() => 'muted', () => false); }); };
window.addFrame = () => { const f = document.createElement('iframe'); f.id = 'frame'; f.src = '/frame'; f.style.cssText = '${MAIN};border:0'; document.body.append(f); return new Promise(done => f.addEventListener('load', () => setTimeout(() => { const v = f.contentDocument.querySelector('video'); v.play().then(() => done(true), () => { v.muted = true; v.play().then(() => done('muted'), () => done(false)); }); }, 300))); };
window.removePreview = () => { document.getElementById('side').remove(); return true; };
window.hidePreview = () => { document.getElementById('side').style.display = 'none'; return true; };
</script>`;
const frameHtml = `<!doctype html><meta charset="utf-8"><body style="margin:0;background:#000"><video src="/clip.webm" controls style="width:640px;height:360px;display:block"></video>`;
const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  if (/\.webm$/.test(url.pathname)) {
    const file = path.join(dir, url.pathname.slice(1)), size = fs.statSync(file).size, range = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
    const start = range && range[1] ? Number(range[1]) : 0, end = range && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    res.writeHead(range ? 206 : 200, { 'content-type': 'video/webm', 'accept-ranges': 'bytes', 'content-length': end - start + 1, ...(range ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) });
    fs.createReadStream(file, { start, end }).pipe(res); return;
  }
  res.setHeader('content-type', 'text/html; charset=utf-8'); res.end(url.pathname === '/frame' ? frameHtml : pageHtml(url.searchParams.get('s')));
});
await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
const origin = `http://127.0.0.1:${server.address().port}/`;
const builds = buildExtensions(path.join(dir, 'extensions'));

// Every button of the page: the box of the points where our (closed) shadow content answers elementFromPoint.
const buttons = `(() => { const hosts = [...document.body.children].filter(e => e.style.zIndex === '2147483647'); const boxes = hosts.map(() => null);
  for (let y = 30; y < 260; y += 3) for (let x = 0; x < innerWidth; x += 3) { const hit = document.elementFromPoint(x, y), i = hosts.indexOf(hit); if (i < 0) continue; const b = boxes[i]; boxes[i] = b ? { l: Math.min(b.l, x), r: Math.max(b.r, x), t: Math.min(b.t, y), b: Math.max(b.b, y) } : { l: x, r: x, t: y, b: y }; }
  return { hosts: hosts.length, boxes: boxes.filter(Boolean) }; })()`;
const near = (box, right) => Boolean(box) && Math.abs(box.r - right) <= 6;
const PREVIEW_RIGHT = 1120, MAIN_RIGHT = 700;

async function run(name, open) {
  const browser = await open();
  try {
    await wait(3000); // the extension's first-install tab opens (and takes the front) a moment after start
    const scene = async () => { const tab = await browser.create(origin); if (browser.front) await browser.front(tab); if (browser.viewport) await browser.viewport(tab, 1150, 700); await browserUntil(async () => (await browser.eval(tab, 'innerWidth')) >= 1100, 5000).catch(() => {}); return tab; };
    const state = tab => browser.eval(tab, buttons);
    const onlyAt = (tab, right, ms = 12000) => browserUntil(async () => { const s = await state(tab); return s.boxes.length === 1 && s.hosts === 1 && near(s.boxes[0], right) && s.boxes[0]; }, ms).catch(() => null);

    // A. the preview plays first, the player starts later: the same button moves to the player; removing the preview does not take it away
    let tab = await scene();
    const first = await onlyAt(tab, PREVIEW_RIGHT);
    check(name, 'A1 yalniz onizleme oynarken dugme onda', Boolean(first), JSON.stringify(first) + (first ? '' : ' ' + await browser.eval(tab, `(() => { const v = document.getElementById('side'); return JSON.stringify({ paused: v.paused, ready: v.readyState, net: v.networkState, error: v.error && v.error.code, hosts: document.body.children.length, w: innerWidth }); })()`)));
    await browser.eval(tab, 'addMain()');
    const moved = await onlyAt(tab, MAIN_RIGHT, 15000);
    check(name, 'A2 asil video baslayinca dugme ona tasinir (tek dugme)', Boolean(moved), JSON.stringify(await state(tab)));
    await browser.eval(tab, 'removePreview()'); await wait(5000);
    check(name, 'A3 onizleme silinince dugme asil videoda kalir', near((await state(tab)).boxes[0], MAIN_RIGHT) && (await state(tab)).hosts === 1);
    await browser.screenshot(tab, path.join(dir, `target-a-${name}.png`)); await browser.closeTab(tab);

    // B. the preview is hidden (not removed) and the player starts a moment later: nothing invisible is left in the way
    tab = await scene();
    await onlyAt(tab, PREVIEW_RIGHT);
    await browser.eval(tab, 'hidePreview()'); await wait(1200); await browser.eval(tab, 'addMain()');
    const after = await onlyAt(tab, MAIN_RIGHT, 15000);
    check(name, 'B gizlenen onizlemeden sonra asil videoda tek, gorunur dugme (eklentiyi kapat-ac gerekmez)', Boolean(after), JSON.stringify(await state(tab)));
    await browser.closeTab(tab);

    // C. the pointer rests on the button while its video disappears: it stays; it goes only after the pointer left and the wait
    tab = await scene();
    const at = await onlyAt(tab, PREVIEW_RIGHT);
    if (at) {
      await browser.hover(tab, Math.round((at.l + at.r) / 2), Math.round((at.t + at.b) / 2)); await wait(500);
      await browser.eval(tab, 'removePreview()'); await wait(6000);
      const held = await state(tab);
      check(name, 'C1 fare dugmenin ustundeyken video yok olsa da dugme kalir (6 sn)', held.boxes.length === 1 && near(held.boxes[0], PREVIEW_RIGHT), JSON.stringify(held));
      await browser.hover(tab, 20, 650);
      const gone = await browserUntil(async () => (await state(tab)).hosts === 0, 12000).then(() => true, () => false);
      check(name, 'C2 fare ayrilip bekleme bitince, baska video yoksa dugme kalkar', gone);
      await browser.eval(tab, 'addMain()');
      const back = await onlyAt(tab, MAIN_RIGHT, 15000);
      check(name, 'C3 sonradan baslayan asil video yeniden dugme alir', Boolean(back), JSON.stringify(await state(tab)));
    } else check(name, 'C dugme yok', false);
    await browser.closeTab(tab);

    // D. the player is inside an iframe, a preview sits in the top page: the button ends on the framed player and stays when the preview goes
    tab = await scene();
    await onlyAt(tab, PREVIEW_RIGHT);
    await browser.eval(tab, 'addFrame()');
    const framed = await onlyAt(tab, MAIN_RIGHT, 20000);
    check(name, 'D1 iframe icindeki asil videoda tek dugme (onizleme geri cekilir)', Boolean(framed), JSON.stringify(await state(tab)));
    await browser.eval(tab, 'removePreview()'); await wait(5000);
    const kept = await state(tab);
    check(name, 'D2 onizleme silinince cerceve videosunun dugmesi kalir', kept.hosts === 1 && near(kept.boxes[0], MAIN_RIGHT), JSON.stringify(kept));
    await browser.screenshot(tab, path.join(dir, `target-d-${name}.png`)); await browser.closeTab(tab);
  } catch (error) { check(name, 'betik hatasi', false, error.message); }
  finally { await browser.close(); }
}
try {
  if (wanted.includes('firefox')) await run('firefox', () => firefoxBrowser('C:/Program Files/Mozilla Firefox/firefox.exe', tools.geckodriver, path.join(dir, 'profile-firefox'), zipFolder(builds.firefox, path.join(dir, 'hypernab.xpi'))));
  if (wanted.includes('chrome')) await run('chrome', () => chromiumBrowser(tools.chrome, path.join(dir, 'profile-chrome'), [builds.chromium]));
} finally {
  server.close();
  console.log(results.length && results.every(Boolean) ? 'SONUÇ: hepsi geçti' : 'SONUÇ: başarısız var');
  console.log(`çıktı klasörü (ekran görüntüleri, silinmedi): ${dir}`);
  process.exitCode = results.length && results.every(Boolean) ? 0 : 1;
}
