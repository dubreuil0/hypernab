// Step-9 verification in real Firefox and Chrome (isolated server on its own port, temporary data and profiles): the app window in dark and
// light theme, compact and normal layout, small and large text, left-to-right and right-to-left. For each combination it checks that nothing
// overflows sideways, that text keeps readable contrast, that the keyboard alone reaches and drives the lists, and that the right-to-left view
// mirrors; it also scans every stylesheet for what slows a low-end PC down. Screenshots go to the shots folder for a look.
// Usage: node scripts/e2e/visual-matrix.js [firefox] [chrome]
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { buildExtensions } from '../release/build-extensions.js';
import { chromiumBrowser, firefoxBrowser, freePort, browserUntil } from './browser-driver.js';
import { qualityChecks } from './quality-check.js';
import { fakeJobs, bootScript, MEASURE, AUDIT, alignment, compareMeasures } from './layout-audit.js';
import { zipFolder } from '../release/zip-store.js';

const root = path.resolve(import.meta.dirname, '../..');
const base = path.join(process.env.LOCALAPPDATA, 'Temp/opencode');
const tools = JSON.parse(fs.readFileSync(path.join(base, 'hypernab-browser-tools', 'browsers.json'), 'utf8'));
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ['firefox', 'chrome'];
const dir = fs.mkdtempSync(path.join(base, 'hypernab-matrix-'));
const shots = path.join(base, 'ds-shots'); fs.mkdirSync(shots, { recursive: true });
const results = [];
const check = (browser, name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'OK  ' : 'HATA'} [${browser}] ${name} ${detail}`); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

const port = await freePort(), origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['src/server.js'], { cwd: root, windowsHide: true, stdio: 'ignore',
  env: { ...process.env, HYPERNAB_PORT: String(port), HYPERNAB_DATA_DIR: path.join(dir, 'data'), HYPERNAB_DOWNLOAD_DIR: path.join(dir, 'downloads') } });
for (let n = 0; n < 50; n++) { try { if ((await fetch(origin + '/ds.js')).ok) break; } catch { /* starting */ } await sleep(200); }

// Contrast of the text of an element against the first opaque background above it (WCAG ratio).
const CONTRAST = `(selector => {
  const parse = value => { const m = value.match(/rgba?\\(([^)]+)\\)/); if (!m) return null; const p = m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number); return { r: p[0], g: p[1], b: p[2], a: p[3] ?? 1 }; };
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c.r) + 0.7152 * f(c.g) + 0.0722 * f(c.b); };
  const node = document.querySelector(selector); if (!node) return null;
  const fg = parse(getComputedStyle(node).color); let bg = null;
  for (let e = node; e && !bg; e = e.parentElement) { const c = parse(getComputedStyle(e).backgroundColor); if (c && c.a > 0.95) bg = c; }
  bg ||= { r: 255, g: 255, b: 255, a: 1 };
  const a = lum(fg), b = lum(bg); return Math.round(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)) * 100) / 100;
})`;

// ---- list-area layout matrix (see layout-audit.js). HD_LAYOUT_ONLY=1 runs only this part; HD_LAYOUT_QUICK=1 uses three languages and dark only.
const LANGS = ['en', 'tr', 'es', 'de', 'fr', 'ru', 'pt', 'ar'];
const SIZES = [[1366, 768, 1], [1920, 1080, 1], [1536, 864, 1.25], [1280, 720, 1.5], [1093, 614, 1.25], [720, 800, 1], [360, 700, 2]]; // CSS pixels: 1920 at 125 % / 150 %, 1366 at 125 %, the narrowest window (720) and that window at 200 % zoom
const PICK = `(() => { for (const id of ['j1', 'j3']) { const box = document.querySelector('[data-job-select="' + id + '"]'); if (box && !box.checked) box.click(); } return 1; })()`;
const kinds = new Map(); // problem kind -> count, for the summary
const kindOf = text => text.replace(/\d+(\.\d+)?/g, 'N').replace(/"[^"]*"/g, '"…"').replace(/\bj\d\b/g, 'jN').slice(0, 110);
async function layoutMatrix(name, browser) {
  // settings go straight to the isolated engine, not through a page that reloads itself when the language changes
  const save = async body => { const token = fs.readFileSync(path.join(dir, 'data', 'pairing-token'), 'utf8').trim(); const r = await fetch(origin + '/api/settings', { method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); if (!r.ok) throw new Error('settings refused: ' + r.status); };
  const quick = process.env.HD_LAYOUT_QUICK === '1';
  const langs = quick ? ['en', 'tr', 'ar'] : LANGS, themes = process.env.HD_LAYOUT_THEMES ? process.env.HD_LAYOUT_THEMES.split(',') : quick ? ['dark'] : ['dark', 'light'];
  const sizes = process.env.HD_LAYOUT_SIZES ? SIZES.filter(([w, h]) => process.env.HD_LAYOUT_SIZES.split(',').includes(`${w}x${h}`)) : SIZES; // e.g. HD_LAYOUT_SIZES=1920x1080,1366x768
  const shotsDir = process.env.HD_LAYOUT_SHOTS; if (shotsDir) fs.mkdirSync(shotsDir, { recursive: true });
  const tab = await browser.create('about:blank');
  await browser.cdp(tab, 'Page.enable');
  await browser.cdp(tab, 'Page.addScriptToEvaluateOnNewDocument', { source: bootScript(fakeJobs(path.join(dir, 'downloads'))) });
  const ev = expr => browser.eval(tab, expr);
  const view = async (w, h, scale) => { await browser.cdp(tab, 'Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: scale, mobile: false }); await sleep(250); };
  const poll = async () => { await ev(`document.dispatchEvent(new Event('visibilitychange'))`); await sleep(350); };
  const report = (label, problems) => { if (process.env.HD_LAYOUT_VERBOSE === '1' && problems.length) console.log(`  ${label}: ${problems.join(' | ')}`); for (const p of problems) kinds.set(kindOf(p), (kinds.get(kindOf(p)) || 0) + 1); check(name, `layout ${label}`, problems.length === 0, [...new Set(problems.map(kindOf))].slice(0, 4).join(' ; ')); };
  const rowCenter = async index => ev(`(() => { const r = document.querySelectorAll('#jobs .job')[${index}].getBoundingClientRect(); return { x: r.left + r.width * 0.45, y: r.top + r.height / 2 }; })()`);
  const layouts = process.env.HD_LAYOUT_APPEARANCE ? process.env.HD_LAYOUT_APPEARANCE.split(',') : quick ? ['dense'] : ['dense', 'compact', 'normal'];
  for (const appearance of layouts) for (const theme of themes) for (const lang of langs) {
    if (appearance !== 'dense' && !process.env.HD_LAYOUT_APPEARANCE && (lang !== 'tr' && lang !== 'ar')) continue; // the other two layouts: one left-to-right and the right-to-left language
    await save({ theme, appearance, textSize: process.env.HD_LAYOUT_TEXT || 'normal', interfaceLanguage: lang, extensionPromptDone: true });
    await browser.navigate(tab, origin + '/');
    await ev(`localStorage.setItem('hypernab-language', ${JSON.stringify(lang)})`);
    await browser.navigate(tab, origin + '/');
    try { await browserUntil(() => ev(`document.querySelectorAll('#jobs .job').length >= 9 && document.documentElement.lang === ${JSON.stringify(lang)}`)); }
    catch (error) { throw new Error(`${error.message} ${await ev(`JSON.stringify({ rows: document.querySelectorAll('#jobs .job').length, lang: document.documentElement.lang, fake: typeof window.__fake, hidden: document.hidden, note: document.querySelector('#message')?.textContent })`)}`); }
    await sleep(300);
    for (const [index, [w, h, scale]] of sizes.entries()) {
      const label = `${appearance}/${theme}/${lang}/${w}x${h}@${Math.round(scale * 100)}%`;
      await view(w, h, scale);
      const problems = await ev(AUDIT);
      const base = await ev(MEASURE);
      problems.push(...alignment(base));
      if (index < 2) { // the moving parts, at the two main window sizes: hover, selection, state changes
        const at = await rowCenter(2); await browser.hover(tab, at.x, at.y); await sleep(120);
        const hovered = await ev(MEASURE); problems.push(...compareMeasures(base, hovered, 'hover'));
        await ev(PICK); await sleep(150);
        const picked = await ev(MEASURE); problems.push(...compareMeasures(base, picked, 'selected'), ...alignment(picked));
        await ev(`document.getElementById('deselect-all')?.click()`); await sleep(100);
        // one row walks through every state: nothing may move
        const original = await ev(`window.__fake.map(j => ({ ...j }))`);
        for (const donor of ['j3', 'j4', 'j7', 'j6', 'j2']) {
          await ev(`(() => { const d = window.__fake.find(j => j.id === '${donor}'), o = ${JSON.stringify(original[0])}; window.__fake[0] = { ...d, id: o.id, title: o.title }; })()`);
          await poll();
          problems.push(...compareMeasures(base, await ev(MEASURE), `state ${donor}`));
        }
        await ev(`window.__fake[0] = ${JSON.stringify(original[0])}`); await poll();
        await browser.hover(tab, 2, 2);
      }
      report(label, problems);
      if (shotsDir && lang === 'tr' && theme === 'dark' && w === 720) await browser.screenshot(tab, path.join(shotsDir, `main-${appearance}-tr-dark-720x800.png`)); // the narrowest window
      if (shotsDir && appearance !== 'dense' && lang === 'tr' && theme === 'dark' && w === 1920) await browser.screenshot(tab, path.join(shotsDir, `main-${appearance}-tr-dark-1920x1080.png`)); // the other two layouts, for comparison
      if (shotsDir && (index < 2) && ['tr', 'en', 'ar'].includes(lang) && appearance === 'dense') {
        const tag = `${lang}-${theme}-${w}x${h}`;
        if ((lang === 'tr' && theme === 'dark') || (lang === 'en' && theme === 'light') || lang === 'ar') {
          await browser.screenshot(tab, path.join(shotsDir, `main-${tag}.png`));
          if (lang === 'tr' && theme === 'dark') {
            const at = await rowCenter(2); await browser.hover(tab, at.x, at.y); await sleep(150); await browser.screenshot(tab, path.join(shotsDir, `main-${tag}-hover-paused.png`));
            await ev(PICK); await browser.hover(tab, 2, 2); await sleep(150);
            await browser.screenshot(tab, path.join(shotsDir, `main-${tag}-2-selected.png`)); await ev(`document.getElementById('deselect-all')?.click()`);
          }
        }
      }
    }
  }
  // ---- dragging dividers: alignment, widths kept through shrinking and growing, persisted, reset
  const token = () => fs.readFileSync(path.join(dir, 'data', 'pairing-token'), 'utf8').trim();
  const saved = async () => (await (await fetch(origin + '/api/settings', { headers: { Authorization: 'Bearer ' + token() } })).json()).listLayout;
  const heads = m => Object.fromEntries(Object.entries(m.head).map(([k, v]) => [k, v.w]));
  for (const appearance of layouts) {
    const label = `resize ${appearance}/tr`, problems = [];
    await save({ theme: 'dark', appearance, textSize: 'normal', interfaceLanguage: 'tr', extensionPromptDone: true, listLayout: { widths: {}, hidden: [], focus: false } });
    await browser.navigate(tab, origin + '/'); await ev(`localStorage.setItem('hypernab-language', 'tr')`); await browser.navigate(tab, origin + '/');
    await browserUntil(() => ev(`document.querySelectorAll('#jobs .job').length >= 9 && document.documentElement.lang === 'tr'`)); await sleep(300);
    await view(1920, 1080, 1);
    const before = heads(await ev(MEASURE));
    const gripAt = id => ev(`(() => { const r = document.querySelector('.col-resize[data-col="${id}"]').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()`);
    const g = await gripAt('size'); // a real mouse drag: 60 px toward the name widens the column
    await browser.mouse(tab, 'mouseMoved', g.x, g.y); await browser.mouse(tab, 'mousePressed', g.x, g.y);
    const drag = appearance === 'normal' ? 20 : 60, presses = appearance === 'normal' ? 1 : 3; // Normal is a 1120 px page: little room to give
    for (const d of [drag / 3, drag * 2 / 3, drag]) await browser.mouse(tab, 'mouseMoved', g.x - d, g.y);
    await browser.mouse(tab, 'mouseReleased', g.x - drag, g.y);
    await ev(`document.querySelector('.col-resize[data-col="speed"]').focus()`); for (let i = 0; i < presses; i++) await browser.key(tab, 'ArrowLeft'); await sleep(200);
    const after = await ev(MEASURE), widths = heads(after);
    if (Math.abs(widths.size - before.size - drag) > 3) problems.push('mouse drag widened size by ' + (widths.size - before.size) + ', not ' + drag);
    if (Math.abs(widths.speed - before.speed - presses * 10) > 3) problems.push('keyboard widened speed by ' + (widths.speed - before.speed) + ', not ' + presses * 10);
    problems.push(...alignment(after));
    const cell = await ev(`document.querySelector('#jobs .job .compact-size').getBoundingClientRect().width`); if (Math.abs(cell - widths.size) > 1) problems.push('rows do not follow the header (' + cell + ' vs ' + widths.size + ')');
    await browserUntil(async () => { const l = await saved(); return l.widths.size && l.widths.speed; });
    for (const [w, h] of [[1366, 768], [720, 800], [1366, 768], [1920, 1080]]) {
      await view(w, h, 1);
      const m = await ev(MEASURE); problems.push(...alignment(m).map(p => w + 'px: ' + p));
      const flow = await ev(`document.documentElement.scrollWidth - document.documentElement.clientWidth`); if (flow > 0) problems.push(w + 'px: page scrolls sideways');
      const list = await ev(`(() => { const l = document.querySelector('#job-list'); return l.scrollWidth - l.clientWidth; })()`); if (list > 1) problems.push(w + 'px: list scrolls sideways (' + list + ')');
      if (w === 720) { const folded = await ev(`['size','speed','eta','state'].filter(c => document.querySelector('#job-list').classList.contains('fold-' + c))`); if (!folded.length) problems.push('720px: nothing folded although the user widths need the room'); if (await ev(`!!document.querySelector('#jobs .sub-speed') && [...document.querySelectorAll('#jobs .job')].every(r => !r.querySelector('.sub-speed, .sub-all'))`)) problems.push('720px: folded data not in the line under the name'); }
    }
    const back = heads(await ev(MEASURE));
    for (const id of ['size', 'speed']) if (back[id] !== widths[id]) problems.push(`after shrinking and growing ${id} is ${back[id]}, was ${widths[id]}`);
    await browser.navigate(tab, origin + '/'); await browserUntil(() => ev(`document.querySelectorAll('#jobs .job').length >= 9`)); await sleep(500);
    const reloaded = heads(await ev(MEASURE)); for (const id of ['size', 'speed']) if (reloaded[id] !== widths[id]) problems.push(`after a reload ${id} is ${reloaded[id]}, was ${widths[id]}`);
    if (shotsDir) await browser.screenshot(tab, path.join(shotsDir, `resized-${appearance}-tr-dark-1920x1080.png`));
    await view(1366, 768, 1); await sleep(200); if (shotsDir) await browser.screenshot(tab, path.join(shotsDir, `resized-${appearance}-tr-dark-1366x768.png`)); await view(1920, 1080, 1);
    await ev(`document.querySelector('.col-resize[data-col="size"]').dispatchEvent(new MouseEvent('dblclick', { bubbles: true }))`); await sleep(200);
    if (heads(await ev(MEASURE)).size !== before.size) problems.push('double-click did not reset the size column');
    await ev(`(() => { document.getElementById('layout-menu').open = true; document.getElementById('layout-fit').click(); return 1; })()`); await sleep(300);
    if (heads(await ev(MEASURE)).speed !== before.speed) problems.push('"Reset column widths" did not reset');
    await browserUntil(async () => !Object.keys((await saved()).widths).length);
    report(label, problems);
  }
  await qualityChecks({ browser, origin, save, shotsDir, report, sleep, languages: langs, view }); // controls (switch / checkbox states), texts in every language, every screen
  await browser.closeTab(tab);
  await save({ theme: 'dark', appearance: 'dense', textSize: 'normal', interfaceLanguage: 'auto' }); // leave the isolated server as it was found
  if (kinds.size) console.log('\nProblem kinds found in the list area:\n' + [...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `  ${String(n).padStart(4)}  ${k}`).join('\n'));
}

async function run(name, launch) {
  let browser;
  try {
    browser = await launch();
    const tab = await browser.create(origin + '/');
    await browser.navigate(tab, origin + '/');
    if (browser.viewport) await browser.viewport(tab, 1280, 900);
    const ev = expr => browser.eval(tab, expr);
    const save = body => ev(`fetch('/api/bootstrap').then(r => r.json()).then(b => fetch('/api/settings', { method: 'POST', headers: { Authorization: 'Bearer ' + b.token, 'Content-Type': 'application/json' }, body: JSON.stringify(${JSON.stringify(body)}) }))`);
    const open = async view => { await browser.navigate(tab, origin + '/'); await sleep(900); if (view === 'settings') { await ev(`document.getElementById('open-settings').click()`); await sleep(400); } };
    const overflow = () => ev(`Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth)`);
    if (process.env.HD_LAYOUT_ONLY === '1') { if (browser.cdp) await layoutMatrix(name, browser); return; }

    // ---- the matrix: theme x layout x text size, both views
    for (const theme of ['dark', 'light']) for (const appearance of ['dense', 'compact', 'normal']) for (const textSize of ['small', 'large']) {
      await save({ theme, appearance, textSize });
      for (const view of ['downloads', 'settings']) {
        await open(view);
        const label = `${theme}/${appearance}/${textSize}/${view}`;
        const wide = await overflow();
        check(name, `no sideways overflow ${label}`, wide === 0, wide ? `${wide}px` : '');
        if (view === 'settings') {
          const samples = { 'title': '.setting strong', 'hint': '.setting .hint', 'list button': '.hd-select-btn', 'primary': '.hd-btn.primary', 'chip': '.hd-chip' };
          for (const [what, selector] of Object.entries(samples)) {
            const ratio = await ev(`${CONTRAST}(${JSON.stringify(selector)})`);
            if (ratio !== null) check(name, `contrast of ${what} ${label}`, ratio >= (what === 'hint' ? 4.0 : 4.5), String(ratio));
          }
        }
        if (textSize === 'large' && appearance === 'normal') await browser.screenshot(tab, path.join(shots, `matrix-${name}-${theme}-${view}.png`));
      }
    }

    // ---- keyboard only (light theme, settings): Tab reaches the lists with a visible ring, arrows + Enter choose, Escape closes without choosing
    await save({ theme: 'light', appearance: 'compact', textSize: 'normal' });
    await open('settings');
    await ev(`document.querySelector('#set-theme').parentElement.nextElementSibling.querySelector('.hd-select-btn').focus()`);
    await browser.key(tab, 'Tab'); await sleep(100);
    const moved = await ev(`(() => { const a = document.activeElement; const cs = getComputedStyle(a); return { tag: a.tagName, cls: a.className, ring: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) >= 2 }; })()`);
    check(name, 'Tab moves to the next control and it shows a focus ring', moved.tag !== 'BODY' && moved.ring, JSON.stringify(moved));
    await ev(`document.querySelector('#set-theme').parentElement.nextElementSibling.querySelector('.hd-select-btn').focus()`);
    const before = await ev(`document.querySelector('#set-theme').value`);
    await browser.key(tab, 'Enter'); await sleep(120);
    check(name, 'Enter opens the list', await ev(`document.querySelector('.hd-select[data-open="true"]') !== null`));
    await browser.key(tab, 'Escape'); await sleep(120);
    check(name, 'Escape closes it without changing the value', (await ev(`document.querySelector('.hd-select[data-open="true"]') === null`)) && (await ev(`document.querySelector('#set-theme').value`)) === before);
    await browser.key(tab, 'Enter'); await sleep(100); await browser.key(tab, 'ArrowUp'); await browser.key(tab, 'Enter'); await sleep(700);
    check(name, 'Enter, ArrowUp, Enter chooses another theme and applies it', (await ev(`document.querySelector('#set-theme').value`)) !== before, await ev(`document.querySelector('#set-theme').value`));
    const keyboardFocus = await ev(`document.activeElement.classList.contains('hd-select-btn')`);
    check(name, 'focus is back on the list button after choosing', keyboardFocus);

    // ---- right-to-left: the whole window mirrored, lists open from the right edge, nothing overflows
    await save({ theme: 'dark', appearance: 'compact', textSize: 'normal' });
    await open('settings');
    await ev(`(() => { document.documentElement.dir = 'rtl'; document.documentElement.lang = 'ar'; })()`); await sleep(300);
    const rtl = await ev(`(() => { const btn = document.querySelector('#language-settings .hd-select-btn'); btn.click(); const pop = btn.parentElement.querySelector('.hd-pop'); const b = btn.getBoundingClientRect(), p = pop.getBoundingClientRect(); const row = document.querySelector('.setting'); const copy = row.firstElementChild.getBoundingClientRect(), control = row.querySelector('.setting-control').getBoundingClientRect(); return { open: !pop.hidden, popStartsAtButtonEnd: Math.abs(p.right - b.right) < 3, textOnRight: copy.left > control.left, overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth }; })()`);
    check(name, 'right-to-left: the list opens flush with the button and the label sits on the right of its control', rtl.open && rtl.popStartsAtButtonEnd && rtl.textOnRight, JSON.stringify(rtl));
    check(name, 'right-to-left: no sideways overflow', rtl.overflow <= 0, String(rtl.overflow));
    await browser.screenshot(tab, path.join(shots, `matrix-${name}-rtl-settings.png`));
    await ev(`document.documentElement.dir = 'ltr'`);

    // ---- what makes a low-end PC slow: scan every stylesheet the app serves
    const css = await ev(`Promise.all([...document.styleSheets].map(s => s.href ? fetch(s.href).then(r => r.text()) : '')).then(list => list.join('\\n'))`);
    const bare = css.replace(/\/\*[\s\S]*?\*\//g, '');
    check(name, 'no blur or backdrop filters in the app\'s styles', !/backdrop-filter|blur\(/.test(bare));
    const loops = (bare.match(/animation(?:-iteration-count)?\s*:[^;}]*infinite/g) || []);
    check(name, 'no endless animation', loops.length === 0, loops.join(' | ').slice(0, 160));
    const bigShadows = (bare.match(/box-shadow\s*:[^;}]*/g) || []).filter(value => { const blur = value.match(/(-?\d+(?:\.\d+)?)px\s+(-?\d+(?:\.\d+)?)px\s+(\d+(?:\.\d+)?)px/); return blur && Number(blur[3]) > 24; });
    check(name, 'no big shadows (blur above 24px)', bigShadows.length === 0, bigShadows.join(' | ').slice(0, 160));
    check(name, 'reduced motion is honoured', /prefers-reduced-motion\s*:\s*reduce/.test(bare));

    // ---- the list area (Chromium only: it needs window sizes and display scales): overlaps, clipped typing, small text and targets, tight gaps,
    // alignment of every column in every row and state (0 shifts), 8 languages, dark + light, three layouts. See layout-audit.js.
    if (browser.cdp) await layoutMatrix(name, browser);
  } catch (error) { check(name, 'run', false, error.message); }
  finally { await browser?.close(); }
}

const builds = buildExtensions(path.join(dir, 'ext'));
if (wanted.includes('chrome')) await run('chrome', () => chromiumBrowser(tools.chrome, path.join(dir, 'profile-chrome'), []));
if (wanted.includes('firefox')) await run('firefox', () => firefoxBrowser('C:/Program Files/Mozilla Firefox/firefox.exe', tools.geckodriver, path.join(dir, 'profile-firefox'), zipFolder(builds.firefox, path.join(dir, 'hypernab.xpi'))));
server.kill();
await sleep(500);
try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* temp */ }
console.log(`\n${results.filter(Boolean).length}/${results.length} geçti`);
process.exit(results.every(Boolean) ? 0 : 1);
