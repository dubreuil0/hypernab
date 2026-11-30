// What the main window's download list costs the page: 200 rows (8 of them running, their numbers changing at every poll) in real Chromium.
// Reports the renderer's main-thread time (script, style, layout) over a quiet window and while scrolling, plus the frame times of the scroll.
// Meant for before / after comparisons: run it on two copies of the app (`node scripts/perf/list-render-cost.js [folder-of-the-app]`).
// Isolated engine, data, profile; the installed app and its downloads are never touched.
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromiumBrowser, freePort, browserUntil } from '../e2e/browser-driver.js';

const root = path.resolve(process.argv[2] || path.join(import.meta.dirname, '../..'));
const base = path.join(process.env.LOCALAPPDATA, 'Temp/opencode');
const tools = JSON.parse(fs.readFileSync(path.join(base, 'hypernab-browser-tools', 'browsers.json'), 'utf8'));
const dir = fs.mkdtempSync(path.join(base, 'hypernab-listcost-'));
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const port = await freePort(), origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['src/server.js'], { cwd: root, windowsHide: true, stdio: 'ignore', env: { ...process.env, HYPERNAB_PORT: String(port), HYPERNAB_DATA_DIR: path.join(dir, 'data'), HYPERNAB_DOWNLOAD_DIR: path.join(dir, 'downloads') } });
for (let n = 0; n < 60; n++) { try { if ((await fetch(origin + '/ds.js')).ok) break; } catch { /* starting */ } await sleep(200); }

// the window's own job list answered with 200 jobs; the running ones advance at every poll (the same shape as scripts/perf/app-perf.js)
const BOOT = `
  window.hypernabDesktop = { action: async () => ({}), settings: async () => ({ startup: false, packaged: false, version: '0.0.0' }), onClipboard() {}, on() {}, invoke: async () => ({}) };
  const realFetch = window.fetch.bind(window); let tick = 0;
  window.fetch = (input, init) => { const url = typeof input === 'string' ? input : input.url;
    if (/\\/api\\/jobs$/.test(url) && (!init || !init.method || init.method === 'GET')) { tick++;
      const many = Array.from({ length: 200 }, (_, i) => { const running = i < 8, total = 500e6, done = running ? Math.min(total, (tick * 3e6 + i * 1e7) % total) : (i % 3 ? total : total / 2);
        return { id: 'perf-' + String(i).padStart(4, '0'), title: 'Video file number ' + i, host: 'video.example.org', engine: 'direct', directory: 'C:/x', file: 'file-' + i + '.mp4', createdAt: '2026-11-30T10:00:00Z', canClear: !running && i % 3 !== 0,
          status: running ? 'running' : (i % 3 ? 'completed' : 'paused'), received: done, total, progress: { phase: running ? 'downloading' : (i % 3 ? 'completed' : 'paused'), received: done, total, percent: Math.round(done / total * 1000) / 10, speed: running ? 2e6 + i * 1e5 : 0, etaSeconds: running ? 120 : null } }; });
      return Promise.resolve(new Response(JSON.stringify(many), { status: 200, headers: { 'Content-Type': 'application/json' } })); }
    return realFetch(input, init); };`;
const SCROLL = `new Promise(resolve => { const box = document.querySelector('#job-list'); const scroller = box.scrollHeight > box.clientHeight + 1 ? box : document.scrollingElement; const frames = []; let last = performance.now(), start = last, dir = 1;
  const step = now => { frames.push(now - last); last = now; scroller.scrollTop += 40 * dir; if (scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 2) dir = -1; if (scroller.scrollTop <= 0) dir = 1;
    if (now - start < 6000) requestAnimationFrame(step); else { frames.shift(); frames.sort((a, b) => a - b); const avg = frames.reduce((s, f) => s + f, 0) / frames.length;
      resolve({ frames: frames.length, fps: +(1000 / avg).toFixed(1), p95ms: +frames[Math.floor(frames.length * 0.95)].toFixed(1), worstMs: +frames.at(-1).toFixed(1), scrolled: scroller === box ? 'list' : 'page' }); } };
  requestAnimationFrame(step); })`;

let browser;
try {
  browser = await chromiumBrowser(tools.chrome, path.join(dir, 'profile'), []);
  const tab = await browser.create('about:blank');
  await browser.cdp(tab, 'Page.enable'); await browser.cdp(tab, 'Performance.enable');
  await browser.cdp(tab, 'Page.addScriptToEvaluateOnNewDocument', { source: BOOT });
  await browser.cdp(tab, 'Emulation.setDeviceMetricsOverride', { width: 1366, height: 768, deviceScaleFactor: 1, mobile: false });
  const started = Date.now();
  await browser.navigate(tab, origin + '/');
  await browserUntil(() => browser.eval(tab, `document.querySelectorAll('#jobs .job').length >= 200`), 30000);
  const firstPaintMs = Date.now() - started;
  const metrics = async () => Object.fromEntries((await browser.cdp(tab, 'Performance.getMetrics')).metrics.map(m => [m.name, m.value]));
  const delta = (a, b) => ({ scriptMs: Math.round((b.ScriptDuration - a.ScriptDuration) * 1000), styleMs: Math.round((b.RecalcStyleDuration - a.RecalcStyleDuration) * 1000), layoutMs: Math.round((b.LayoutDuration - a.LayoutDuration) * 1000), taskMs: Math.round((b.TaskDuration - a.TaskDuration) * 1000) });
  const out = { app: root.replace(/^.*[\\/]/, ''), firstPaintMs, rows: await browser.eval(tab, `document.querySelectorAll('#jobs *').length`) };
  await sleep(3000);
  const a = await metrics(); await sleep(12000); const b = await metrics();
  out.quietWindow12s = delta(a, b);
  const c = await metrics(); out.scroll = await browser.eval(tab, SCROLL); const d = await metrics(); out.scrollWindow6s = delta(c, d);
  console.log(JSON.stringify(out));
} finally { await browser?.close(); server.kill(); await sleep(500); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* temp */ } }
