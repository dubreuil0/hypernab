// A single-page site switches videos without reloading (history.pushState + a new source in the same <video>): the requests the page made for
// the PREVIOUS video must not be offered for the new one. REAL extension in REAL Firefox/Chrome (temporary profiles), REAL app on its own port
// (native launch, temporary folders), a LOCAL page server; the two videos are public test assets:
//   A: a public HLS master list (fetched by the page) with a small MP4 as the picture; B: a different public file (flower.webm) the player loads directly (through a redirect of the local server).
// The old HLS list would outrank B's file in the candidate order, so a leftover A shows up as A's list/title in the panel.
// Case 1: pushState to /b and the player switches to B -> the look-up must answer for B (not A).
// Case 2: pushState only (the address is rewritten, the SAME video keeps playing) -> the panel still offers A.
// Usage: node scripts/e2e/spa-switch-e2e.js [firefox] [chrome]
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { createHash } from 'node:crypto';
import { setTimeout as wait } from 'node:timers/promises';
import { buildExtensions } from '../release/build-extensions.js';
import { chromiumBrowser, firefoxBrowser, browserUntil, freePort } from './browser-driver.js';
import { installNative, uninstallNative } from '../setup/install-native.js';
import { zipFolder } from '../release/zip-store.js';

const base = path.join(process.env.LOCALAPPDATA, 'Temp/opencode');
const tools = JSON.parse(fs.readFileSync(path.join(base, 'hypernab-browser-tools', 'browsers.json'), 'utf8'));
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ['firefox', 'chrome'];
const dir = fs.mkdtempSync(path.join(base, 'hypernab-spa-'));
const HLS = process.env.HD_SPA_HLS || 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8';
const VIDEO_A = 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.mp4';
const VIDEO_B = process.env.HD_SPA_B || 'https://interactive-examples.mdn.mozilla.net/media/cc0-videos/flower.webm';
const results = [];
const check = (browser, name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'OK  ' : 'HATA'} [${browser}] ${name} ${detail}`); };

const port = await freePort(), origin = `http://127.0.0.1:${port}`, nativeHost = `com.hypernab.spa_${Date.now()}`;
const registration = installNative({ directory: path.join(dir, 'native'), host: nativeHost, port, dataDirectory: path.join(dir, 'data'), downloadDirectory: path.join(dir, 'downloads') });
// Any path serves the same player page (the address is changed by the page itself); a blob-backed picture needs no decoder of the stream.
// B is served through a redirect: the player's own address (local, which the app refuses) differs from the file the network really delivered, so B is NOT the "playing file" that always wins;
// the old HLS list of A would outrank it in the candidate order. That is the situation this check needs.
const page = http.createServer((req, res) => {
  res.setHeader('content-type', 'text/html; charset=utf-8');
  if (req.url === '/media/b.webm') { res.statusCode = 302; res.setHeader('location', VIDEO_B); res.end(); return; }
  res.end(`<!doctype html><meta charset="utf-8"><title>Spa</title><body style="margin:0;height:2000px"><div style="height:140px"></div><video id="v" width="640" height="360" muted autoplay loop style="display:block;margin-left:100px"></video><script>
    window.playBlob = url => fetch(url, { cache: 'no-store' }).then(r => r.blob()).then(b => { v.src = URL.createObjectURL(b); return v.play().catch(() => {}); });
    fetch(${JSON.stringify(HLS)}, { cache: 'no-store' }).catch(() => {}).then(() => playBlob(${JSON.stringify(VIDEO_A)}));
  </script>`);
});
await new Promise(resolve => page.listen(0, '127.0.0.1', resolve));
const site = `http://127.0.0.1:${page.address().port}`;
const builds = buildExtensions(path.join(dir, 'extensions'), { nativeHost });
const chromiumKey = JSON.parse(fs.readFileSync(path.join(builds.chromium, 'manifest.json'), 'utf8')).key;
const chromiumId = createHash('sha256').update(Buffer.from(chromiumKey, 'base64')).digest('hex').slice(0, 32).replace(/[0-9a-f]/g, digit => String.fromCharCode(97 + parseInt(digit, 16)));
const barBox = `(() => {
  const hosts = [...document.body.children].filter(e => e.style.zIndex === '2147483647'); if (!hosts.length) return null;
  let box = null;
  for (let y = 0; y < document.documentElement.clientHeight; y += 3) for (let x = 0; x < document.documentElement.clientWidth; x += 3) {
    if (document.elementFromPoint(x, y) !== hosts[0]) continue;
    box = box ? { l: Math.min(box.l, x), r: Math.max(box.r, x), t: Math.min(box.t, y), b: Math.max(box.b, y) } : { l: x, r: x, t: y, b: y };
  }
  return box;
})()`;

async function run(name, open) {
  const browser = await open();
  try {
    const setup = browser.extensionUrl ? await browser.create(`${browser.extensionUrl}options.html`) : await browserUntil(async () => (await browser.targets()).find(target => target.type === 'service_worker' && target.url === `chrome-extension://${chromiumId}/background.js`)?.targetId);
    await wait(800);
    await browser.eval(setup, `(typeof browser !== 'undefined' ? browser : chrome).storage.local.set({ transport: 'native' }).then(() => true)`);
    // What the panel was built from: the extension keeps the last look-up of each tab (float:<tab>): address of the page, source, title, size.
    const floatState = pageSuffix => browser.eval(setup, `(async () => { const a = typeof browser !== 'undefined' ? browser : chrome; const t = (await a.tabs.query({})).find(t => t.url && t.url.startsWith(${JSON.stringify(site)}) && t.url.endsWith(${JSON.stringify(pageSuffix)}));
      if (!t) return null; const s = (await a.storage.session.get('float:' + t.id))['float:' + t.id]; if (!s || !String(s.pageUrl).endsWith(${JSON.stringify(pageSuffix)})) return null;
      return { url: s.sourceInput && s.sourceInput.url, title: s.info && s.info.title, options: (s.info && s.info.options || []).length, size: s.info && (s.info.filesize || s.info.size) || null, engine: s.sourceInput && s.sourceInput.engine }; })()`);
    const settled = async (suffix, accept = () => true, ms = 70000) => browserUntil(async () => { const s = await floatState(suffix); return s && accept(s) ? s : null; }, ms).catch(() => floatState(suffix));
    const openPanel = async tab => {
      const box = await browserUntil(async () => Boolean(await browser.eval(tab, barBox)) && await browser.eval(tab, barBox), 30000);
      await browser.click(tab, box.l + 18, Math.round((box.t + box.b) / 2));
      const grown = await browserUntil(async () => { const now = await browser.eval(tab, barBox); return now && now.b - now.t > 90 && now; }, 45000).catch(() => null);
      return grown ? grown.b - grown.t : 0;
    };
    const recorded = () => browser.eval(setup, `(async () => { const a = typeof browser !== 'undefined' ? browser : chrome; const t = (await a.tabs.query({})).find(t => t.url && t.url.startsWith(${JSON.stringify(site)}));
      const s = await a.storage.session.get(['tab:' + t.id, 'nav:' + t.id]); return { entries: (s['tab:' + t.id] || []).map(e => ({ kind: e.kind, address: e.pageAddress, at: e.detectedAt })), nav: s['nav:' + t.id] || null, now: Date.now() }; })()`);
    const short = s => s ? `${s.engine}:${String(s.url).split('/').pop()} "${s.title}" options=${s.options} size=${s.size}` : 'none';

    // ---- Case 1: the player switches to another video, in-page
    const tab = await browser.create(`${site}/a`);
    await browserUntil(async () => Boolean(await browser.eval(tab, barBox)), 30000);
    // The app is started by the user's own click (native launch): open the panel first, like a visitor.
    await openPanel(tab);
    const before = await settled('/a', s => s.url);
    await browser.key(tab, 'Escape'); await wait(400);
    check(name, 'video A: the look-up answers with the HLS list the page loaded', Boolean(before) && before.url === HLS, short(before));
    await browser.eval(tab, `(history.pushState({}, '', '/b'), (document.title = 'Video B'), (v.src = '/media/b.webm'), v.play().catch(() => {}), true)`);
    // the panel of B: whatever the extension showed before is replaced by the look-up for the new address
    const after = await settled('/b', s => s.url && s.url !== before?.url);
    check(name, 'video B after the in-page switch: the look-up answers for B (its own file and title), not with A\'s HLS list', Boolean(after) && after.url === VIDEO_B && after.engine === 'direct' && after.title === 'Video B', short(after));
    check(name, 'B is a different source and title than A', Boolean(after) && Boolean(before) && after.url !== before.url && after.title !== before.title, `(${before?.title} -> ${after?.title})`);
    const height = await openPanel(tab);
    check(name, 'the panel opens and shows B\'s content', height > 90, `(${height}px)`);
    await browser.screenshot(tab, path.join(dir, `spa-b-${name}.png`));
    await browser.key(tab, 'Escape'); await wait(400);

    // ---- Case 2: only the address is rewritten; the same video keeps playing, so its requests stay usable
    const same = await browser.create(`${site}/c`);
    await browserUntil(async () => Boolean(await browser.eval(same, barBox)), 30000);
    await openPanel(same);
    const first = await settled('/c', s => s.url);
    await browser.key(same, 'Escape'); await wait(400);
    await browser.eval(same, `(history.pushState({}, '', '/c2'), true)`);
    await wait(1500);
    const rewritten = await settled('/c2', s => s.url, 30000);
    // Firefox keeps the tab's requests on an address rewrite (no 'loading' update), so A's list stays. Chrome reports pushState as 'loading' and wipes the tab (as it always did, also for a back/forward-cache restore): there the page resolver's answer or no source is accepted.
    if (name === 'firefox') check(name, 'address rewritten, same video still playing: the panel still offers A (HLS list)', Boolean(first) && Boolean(rewritten) && rewritten.url === first.url && rewritten.url === HLS, ` -> `);
    else console.log(`NOT [${name}] address rewrite: Chrome wipes the tab's requests on any 'loading' update, so A's list is not guaranteed here (got: ${short(rewritten)})`);
    const height2 = await openPanel(same);
    check(name, 'the panel opens after the address rewrite', height2 > 90, `(${height2}px)`);

    // ---- Case 3: a real page load (new address, and the same address again) still clears everything captured before it
    await browser.navigate(tab, `${site}/d`);
    await browserUntil(async () => Boolean(await browser.eval(tab, barBox)), 30000); await wait(2500);
    const loaded = await recorded();
    check(name, 'full load of another page: only that page\'s own requests are recorded', loaded.entries.length > 0 && loaded.entries.every(e => e.address === `${site}/d`) , JSON.stringify(loaded.entries.map(e => `${e.kind}@${String(e.address).replace(site, '')}`)));
    const mark = Date.now();
    await browser.navigate(tab, `${site}/d`);
    await browserUntil(async () => Boolean(await browser.eval(tab, barBox)), 30000); await wait(2500);
    const reloaded = await recorded();
    check(name, 'reload of the same address: what was captured before the reload is gone', reloaded.entries.length > 0 && reloaded.entries.every(e => e.at >= mark), JSON.stringify(reloaded.entries.map(e => e.at - mark)));
  } finally { await browser.close(); }
}

try {
  await wait(3000);
  if (wanted.includes('firefox')) await run('firefox', () => firefoxBrowser('C:/Program Files/Mozilla Firefox/firefox.exe', tools.geckodriver, path.join(dir, 'profile-firefox'), zipFolder(builds.firefox, path.join(dir, 'hypernab.xpi'))));
  if (wanted.includes('chrome')) await run('chrome', () => chromiumBrowser(tools.chrome, path.join(dir, 'profile-chrome'), [builds.chromium]));
} catch (error) { console.log('BETİK HATASI ' + error.message); results.push(false); }
finally {
  try {
    const token = fs.readFileSync(path.join(dir, 'data', 'pairing-token'), 'utf8').trim();
    const headers = { Authorization: `Bearer ${token}`, 'content-type': 'application/json' };
    const status = await (await fetch(origin + '/api/status', { headers })).json();
    const jobs = await (await fetch(origin + '/api/jobs', { headers })).json();
    for (const job of jobs) await fetch(origin + `/api/jobs/${job.id}/cancel`, { method: 'POST', headers, body: '{}' });
    await fetch(origin + '/api/app/shutdown', { method: 'POST', headers, body: JSON.stringify({ confirm: true, instanceId: status.instanceId }) });
  } catch {}
  uninstallNative(registration.directory); page.close();
  console.log(results.length && results.every(Boolean) ? 'SONUÇ: hepsi geçti' : 'SONUÇ: başarısız var');
  console.log(`çıktı klasörü (ekran görüntüsü için, silinmedi): ${dir}`);
  process.exit(results.length && results.every(Boolean) ? 0 : 1);
}
