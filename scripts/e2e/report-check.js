// Real-browser check of the error report window (public/report.js): the Report button in a failed row, in the failed quality look-up toast and in
// Settings, the text shown at once, the live connection test added later, Copy / Save, and that nothing shifts, overflows or leaks in every
// language (tr, en, ar), theme (dark, light) and window size. The engine is isolated (own port, temporary folders); the queue is seeded with made-up
// jobs before it starts. Screenshots go to %LOCALAPPDATA%\Temp\opencode\ds-shots only. Usage: node scripts/e2e/report-check.js [chrome]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { chromiumBrowser, freePort } from './browser-driver.js';

const root = path.resolve(import.meta.dirname, '../..');
const base = path.join(process.env.LOCALAPPDATA, 'Temp/opencode');
const tools = JSON.parse(fs.readFileSync(path.join(base, 'hypernab-browser-tools', 'browsers.json'), 'utf8'));
const wanted = process.argv.slice(2).length ? process.argv.slice(2) : ['chrome'];
const dir = fs.mkdtempSync(path.join(base, 'hypernab-report-'));
const shots = path.join(base, 'ds-shots'); fs.mkdirSync(shots, { recursive: true });
const results = [];
const check = (browser, name, ok, detail = '') => { results.push(ok); console.log(`${ok ? 'OK  ' : 'HATA'} [${browser}] ${name} ${detail}`); };
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const userName = os.userInfo().username;

// ---------- the seeded queue: a failed HLS download with a full record, a completed one and a paused one (none of them is started by the engine)
const FAILED = '00000000-0000-4000-8000-0000000000f1', DONE = '00000000-0000-4000-8000-0000000000c1', PAUSED = '00000000-0000-4000-8000-0000000000a1';
const now = Date.now();
const common = { engine: 'extractor', nativeHls: true, host: 'media.example.org', pageHost: 'video.example.org', directory: path.join(dir, 'downloads'), quality: 'best', formatLabel: '1080p', createdAt: new Date(now - 60000).toISOString(), startedAt: new Date(now - 50000).toISOString(), speed: 0, progress: 0 };
// What a real failed download of this kind shows: the plain network-cut message the engine itself writes (Turkish here, the owner's language), and the waits of the real back-off (0.5 s doubling to 4 s, connections halving)
import { m, setMessageLanguage } from '../../src/messages.js';
setMessageLanguage('tr');
const CUT = m('e.connection-cut-by-network');
const seed = [
  { ...common, id: DONE, url: 'https://media.example.org/done.m3u8', title: 'Finished clip', status: 'completed', received: 0, total: null, error: null, completedAt: new Date(now - 30000).toISOString() },
  { ...common, id: PAUSED, url: 'https://media.example.org/paused.m3u8', title: 'Paused clip', status: 'paused', received: 0, total: null, error: null },
  { ...common, id: FAILED, url: 'https://media.example.org/index.m3u8', pageUrl: 'https://video.example.org/watch', title: 'Failed clip', status: 'failed', received: 0, total: null, error: CUT,
    failure: { at: now - 41000, step: 'read', code: 'ECONNRESET', message: CUT, host: 'media.example.org', family: 4, http: '1.1', sawData: false, kind: 'hls', bytes: 0, attempt: 2, connections: 1, elapsedMs: 9000 },
    recovery: Array.from({ length: 8 }, (_, n) => ({ event: 'hls-retry', at: now - 49000 + n * 1000, reason: 'network', code: 'ECONNRESET', delayMs: Math.min(4000, 500 * 2 ** n), attempt: n + 1, connections: Math.max(1, 8 >> (n + 1)) })),
    context: { client: 'extension', at: now - 55000, browser: 'Chrome 143', page: 'video.example.org', media: 'media.example.org', kind: 'HLS', quality: '1080p',
      extension: { v: 1, ext: '0.12.5', browser: 'Chrome 143', page: 'video.example.org', seen: 3, candidates: [{ kind: 'HLS', host: 'media.example.org' }], chosen: { kind: 'HLS', host: 'media.example.org', index: 0 }, lookups: [{ kind: 'HLS', host: 'media.example.org', ms: 420, ok: true }] } } }
];
fs.mkdirSync(path.join(dir, 'data'), { recursive: true });
fs.writeFileSync(path.join(dir, 'data', 'queue.json'), JSON.stringify(seed));
fs.writeFileSync(path.join(dir, 'data', 'queue.json.meta.json'), JSON.stringify({ order: 2 })); // the saved order is already the current one

const port = await freePort(), origin = `http://127.0.0.1:${port}`;
const server = spawn(process.execPath, ['src/server.js'], { cwd: root, windowsHide: true, stdio: 'ignore',
  env: { ...process.env, HYPERNAB_LOCALE: 'en-US', HYPERNAB_PORT: String(port), HYPERNAB_DATA_DIR: path.join(dir, 'data'), HYPERNAB_DOWNLOAD_DIR: path.join(dir, 'downloads') } });
for (let n = 0; n < 50; n++) { try { if ((await fetch(origin + '/ds.js')).ok) break; } catch { /* starting */ } await sleep(200); }
const token = () => fs.readFileSync(path.join(dir, 'data', 'pairing-token'), 'utf8').trim();
const api = (route, body) => fetch(origin + route, { method: body ? 'POST' : 'GET', headers: { Authorization: `Bearer ${token()}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined }).then(r => r.json());

// In the page: every .job rectangle and every list column rectangle, to compare "nothing shifted".
const RECTS = `(() => { const r = n => { const b = n.getBoundingClientRect(); return [Math.round(b.x * 10) / 10, Math.round(b.y * 10) / 10, Math.round(b.width * 10) / 10, Math.round(b.height * 10) / 10]; };
  return JSON.stringify([...document.querySelectorAll('#jobs .job')].map(j => [j.dataset.id || '', r(j), [...j.querySelectorAll(':scope > *')].map(r)]).concat([[...document.querySelectorAll('.job-columns, .job-columns > *')].map(r)])); })()`;

const ROW = `document.querySelector('[data-job-action="${FAILED}-more"]').closest('.job')`;

async function run(name, launch) {
  let browser;
  try {
    browser = await launch();
    const tab = await browser.create(origin + '/');
    const ev = expr => browser.eval(tab, expr);
    const act = code => browser.eval(tab, `(() => { ${code} })()`);
    try { await browser.cdp(tab, 'Browser.grantPermissions', { permissions: ['clipboardReadWrite', 'clipboardSanitizedWrite'], origin }); } catch { /* the copy time is read from the button anyway */ }
    for (const lang of ['tr', 'en', 'ar']) for (const theme of ['dark', 'light']) for (const [w, h] of [[1920, 1080], [1366, 768]]) {
      const tag = `${lang}-${theme}-${w}x${h}`, label = `${lang}/${theme}/${w}x${h}`;
      await api('/api/settings', { interfaceLanguage: lang, theme });
      await browser.viewport(tab, w, h);
      await browser.navigate(tab, origin + '/'); await sleep(2200);
      // ---- the failed row with its details open and the Report button above the log lines
      const hasRow = await ev(`Boolean([...document.querySelectorAll('#jobs .job')].find(j => j.querySelector('.job-state.failed')))`);
      check(name, `${label}: the failed row is listed`, hasRow);
      if (!hasRow) continue;
      // details open through the row's "more" menu (the last item is "Show details"); when they are already shown by this look the menu is not needed
      await act(`const row = ${ROW}; if (getComputedStyle(row.querySelector('.job-details')).display === 'none') { row.querySelector('[data-job-action$="-more"]').click(); }`); await sleep(300);
      await act(`const items = [...document.querySelectorAll('#row-menu .menu-item')]; if (!document.getElementById('row-menu').hidden && items.length) items.at(-1).click();`); await sleep(600);
      const slot = await ev(`(() => { const row = ${ROW}, s = row.querySelector('.report-slot'); if (!s) return null; const b = s.querySelector('button[data-report-button]'), lines = [...row.querySelectorAll('.job-details .job-file, .job-details .job-recovery, .job-details .job-meta')], r = s.getBoundingClientRect();
        return { button: Boolean(b), visible: b ? b.getClientRects().length > 0 : false, svg: b ? Boolean(b.querySelector('svg')) : false, above: lines.filter(l => s.compareDocumentPosition(l) & Node.DOCUMENT_POSITION_FOLLOWING).length >= 6 /* the six newest retry lines come after the slot */, lines: lines.length, h: r.height }; })()`);
      check(name, `${label}: Report button is in the details slot, visible, with an icon, above the log lines`, Boolean(slot && slot.button && slot.visible && slot.svg && slot.above), JSON.stringify(slot));
      await browser.screenshot(tab, path.join(shots, `report-row-${tag}.png`));
      const before = await ev(RECTS);
      // ---- install the observers, then click Report
      await act(`window.__rep = { heights: new Set(), texts: [] }; const st = document.getElementById('report-status'); const note = () => { window.__rep.heights.add(Math.round(st.getBoundingClientRect().height * 10) / 10); window.__rep.texts.push(st.textContent); };
        new MutationObserver(note).observe(st, { childList: true, characterData: true, subtree: true });
        window.__blobs = []; const create = URL.createObjectURL.bind(URL); URL.createObjectURL = blob => { window.__blobs.push(blob); return create(blob); };
        window.__downloads = []; const click = HTMLAnchorElement.prototype.click; HTMLAnchorElement.prototype.click = function () { if (this.download) { window.__downloads.push(this.download); return; } return click.call(this); };
        const ta = document.getElementById('report-text'); window.__t0 = performance.now(); window.__first = null; window.__probe = null;
        const tick = () => { if (window.__first === null && ta.value) window.__first = performance.now() - window.__t0; if (window.__probe === null && ta.value.includes('== Connection test')) window.__probe = performance.now() - window.__t0; if (window.__probe === null) requestAnimationFrame(tick); };
        ${ROW}.querySelector('button[data-report-button]').click(); note(); tick();`); // note() right after the click: the dialog is open, the line is still empty
      for (let n = 0; n < 60 && !(await ev(`window.__probe !== null`)); n++) await sleep(100);
      const timing = await ev(`({ first: window.__first, probe: window.__probe })`);
      check(name, `${label}: the report text appears quickly (< 1000 ms) and the connection test is added within 4.5 s`, timing.first !== null && timing.first < 1000 && timing.probe !== null && timing.probe < 4500, JSON.stringify(timing));
      await sleep(300);
      const dlg = await ev(`(() => { const d = document.getElementById('report-dialog'), t = document.getElementById('report-text'), s = document.getElementById('report-status'), c = document.getElementById('report-copy'), cs = getComputedStyle(t), r = d.getBoundingClientRect();
        const buttons = [...d.querySelectorAll('.row-actions button')].map(b => { const q = b.getBoundingClientRect(); return { id: b.id, inView: q.left >= 0 && q.right <= innerWidth && q.top >= 0 && q.bottom <= innerHeight && q.width > 0 }; });
        const leaves = [...d.querySelectorAll('*')].filter(n => !n.children.length && n.textContent.trim()).map(n => n.textContent.trim());
        return { open: d.open, text: t.value, status: s.textContent, copyLabel: c.querySelector('span').textContent, fits: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight, sideways: d.scrollWidth - d.clientWidth, pageSideways: document.documentElement.scrollWidth - document.documentElement.clientWidth,
          buttons, dir: t.dir, direction: cs.direction, font: cs.fontFamily, size: parseFloat(cs.fontSize), htmlDir: document.documentElement.dir, dialogDir: getComputedStyle(d).direction, svgs: [...d.querySelectorAll('button.btn')].map(b => Boolean(b.querySelector('svg'))), rawKeys: leaves.filter(x => /^rep\\./.test(x)),
          order: [...d.querySelectorAll('.row-actions button')].map(b => Math.round(b.getBoundingClientRect().x)), heights: [...window.__rep.heights], texts: window.__rep.texts.map(x => x.slice(0, 24)) }; })()`);
      check(name, `${label}: the dialog is open and the text has the report, step read, ECONNRESET, the extension version, the connection test`, dlg.open && /Hypernab report/.test(dlg.text) && /step read/.test(dlg.text) && /ECONNRESET/.test(dlg.text) && /extension 0\.12\.5/.test(dlg.text) && /== Connection test/.test(dlg.text), dlg.text.slice(0, 120));
      check(name, `${label}: no SECRET, no Windows user name, no user folder path in the text`, !/SECRET/.test(dlg.text) && !(userName && dlg.text.toLowerCase().includes(userName.toLowerCase())) && !new RegExp(`${'C:'}\\\\${'Users'}`, 'i').test(dlg.text));
      check(name, `${label}: the status line keeps one height while its text changes`, dlg.heights.length === 1 && new Set(dlg.texts).size >= 3, JSON.stringify({ heights: dlg.heights, texts: [...new Set(dlg.texts)] }));
      check(name, `${label}: the copy button label changed after the test`, dlg.copyLabel.length > 0 && !/^rep\./.test(dlg.copyLabel) && dlg.status.length > 0, `${dlg.copyLabel} | ${dlg.status}`);
      check(name, `${label}: dialog fits the window, no sideways scroll, all three buttons visible`, dlg.fits && dlg.sideways <= 1 && dlg.pageSideways <= 1 && dlg.buttons.length === 3 && dlg.buttons.every(b => b.inView), JSON.stringify({ fits: dlg.fits, s: dlg.sideways, p: dlg.pageSideways, b: dlg.buttons }));
      check(name, `${label}: the text stays left to right in a monospace font, size >= 12 px`, dlg.dir === 'ltr' && dlg.direction === 'ltr' && /mono|consolas|courier/i.test(dlg.font) && dlg.size >= 12, `${dlg.dir} ${dlg.direction} ${dlg.font} ${dlg.size}`);
      if (lang === 'ar') check(name, `${label}: Arabic is right to left (page and dialog) and the buttons mirror`, dlg.htmlDir === 'rtl' && dlg.dialogDir === 'rtl' && dlg.order[0] > dlg.order[2], JSON.stringify({ h: dlg.htmlDir, d: dlg.dialogDir, order: dlg.order }));
      else check(name, `${label}: left to right (page and dialog) and the buttons are not mirrored`, dlg.htmlDir !== 'rtl' && dlg.order[0] < dlg.order[2], JSON.stringify({ h: dlg.htmlDir, order: dlg.order }));
      check(name, `${label}: every button has an svg icon`, dlg.svgs.length === 3 && dlg.svgs.every(Boolean), JSON.stringify(dlg.svgs));
      check(name, `${label}: no raw translation key is visible in the dialog`, dlg.rawKeys.length === 0, JSON.stringify(dlg.rawKeys));
      await browser.screenshot(tab, path.join(shots, `report-failed-${tag}.png`));
      // ---- Copy: instant
      await ev(`document.getElementById('report-copy').click()`); await sleep(500);
      const copyMs = Number(await ev(`document.getElementById('report-copy').dataset.copyMs`));
      check(name, `${label}: Copy takes < 200 ms`, Number.isFinite(copyMs) && copyMs < 200, String(copyMs));
      // ---- Save in a browser: an ordinary download of a Blob, CRLF text, the dated name
      await ev(`document.getElementById('report-save').click()`); await sleep(500);
      const saved = await ev(`(async () => ({ names: window.__downloads, body: window.__blobs.length ? await window.__blobs.at(-1).text() : null, text: document.getElementById('report-text').value }))()`);
      check(name, `${label}: Save gives a Blob download named hypernab-rapor-YYYYMMDD-HHMM.txt with the text in CRLF`, saved.names.length === 1 && /^hypernab-rapor-\d{8}-\d{4}\.txt$/.test(saved.names[0]) && saved.body === saved.text.replace(/\n/g, '\r\n'), JSON.stringify({ names: saved.names, same: saved.body === saved.text.replace(/\n/g, '\r\n') }));
      await ev(`document.getElementById('report-close').click()`); await sleep(400);
      const after = await ev(RECTS);
      check(name, `${label}: no row or column moved while the dialog was opened and closed`, before === after, before === after ? '' : `${before.slice(0, 300)} <> ${after.slice(0, 300)}`);

      // ---- a failed quality look-up: error toast with a Report button
      await act(`const more = document.querySelector('.more summary'); if (more && !more.parentElement.open) more.click();`); await sleep(300);
      await act(`const e = document.getElementById('engine'); e.value = 'direct'; e.dispatchEvent(new Event('change', { bubbles: true })); const u = document.getElementById('url'); u.value = 'https://hypernab-no-such-name.invalid/x'; u.dispatchEvent(new Event('input', { bubbles: true })); document.getElementById('add-button').click();`);
      let toast = null;
      for (let n = 0; n < 60 && !toast; n++) { await sleep(150); toast = await ev(`(() => { const m = document.getElementById('message'), b = m && m.querySelector('button[data-report-button]'); if (!m || !m.classList.contains('error') || !b) return null; const a = m.getBoundingClientRect(), c = b.getBoundingClientRect(); return { svg: Boolean(b.querySelector('svg')), inside: c.left >= a.left - 0.5 && c.right <= a.right + 0.5 && c.top >= a.top - 0.5 && c.bottom <= a.bottom + 0.5, over: m.scrollWidth - m.clientWidth, id: b.dataset.reportButton }; })()`); }
      check(name, `${label}: the failed look-up shows an error toast with a Report button (icon, inside the toast)`, Boolean(toast && toast.svg && toast.inside && toast.over <= 1), JSON.stringify(toast));
      if (!toast) continue;
      await browser.screenshot(tab, path.join(shots, `report-qualities-toast-${tag}.png`));
      await act(`window.__probe = null; const ta = document.getElementById('report-text'); window.__t0 = performance.now(); const tick = () => { if (ta.value.includes('== Connection test')) window.__probe = performance.now() - window.__t0; else requestAnimationFrame(tick); }; document.querySelector('#message button[data-report-button]').click(); tick();`);
      for (let n = 0; n < 60 && !(await ev(`window.__probe !== null`)); n++) await sleep(100);
      await sleep(300);
      const q = await ev(`(() => { const d = document.getElementById('report-dialog'), t = document.getElementById('report-text').value; return { open: d.open, text: t, rawKeys: [...d.querySelectorAll('*')].filter(n => !n.children.length && /^rep\\./.test(n.textContent.trim())).length, svgs: [...d.querySelectorAll('button.btn')].every(b => b.querySelector('svg')), fits: d.getBoundingClientRect().bottom <= innerHeight && d.getBoundingClientRect().right <= innerWidth }; })()`);
      check(name, `${label}: the look-up report names step dns and the host, and has no /x path`, q.open && /step dns/.test(q.text) && /hypernab-no-such-name\.invalid/.test(q.text) && !/\/x\b/.test(q.text.replace(/https?:\/\/\S*/g, m => m)) && !/SECRET/.test(q.text), q.text.slice(0, 160));
      check(name, `${label}: the look-up report dialog fits, has icons and no raw keys`, q.fits && q.svgs && q.rawKeys === 0, JSON.stringify(q));
      await browser.screenshot(tab, path.join(shots, `report-qualities-${tag}.png`));

      // ---- Settings > Engines and about: the attempt picker (once)
      if (tag === 'en-dark-1366x768') {
        await ev(`document.getElementById('report-close').click()`); await sleep(300);
        await ev(`document.getElementById('open-settings').click()`); await sleep(600);
        await act(`document.getElementById('open-attempts').scrollIntoView({ block: 'center' }); document.getElementById('open-attempts').click();`); await sleep(1200);
        const at = await ev(`(() => { const d = document.getElementById('report-dialog'), p = document.getElementById('report-picker'), s = document.getElementById('report-attempt'); return { open: d.open, picker: !p.hidden && p.getClientRects().length > 0, options: [...s.options].map(o => o.textContent), text: document.getElementById('report-text').value.length }; })()`);
        check(name, `${label}: Settings "Report" opens the dialog with the attempt picker and the failed look-up listed`, at.open && at.picker && at.options.some(o => /hypernab-no-such-name\.invalid/.test(o)) && at.text > 0, JSON.stringify(at));
        await sleep(1000);
        await browser.screenshot(tab, path.join(shots, 'report-attempts-en-dark-1366x768.png'));
        await ev(`document.getElementById('report-close').click()`); await sleep(300);
        await ev(`document.getElementById('close-settings').click()`); await sleep(300);
      } else { await ev(`document.getElementById('report-close').click()`); await sleep(300); }
    }
    await api('/api/settings', { interfaceLanguage: 'auto', theme: 'auto' });
  } catch (error) { check(name, 'finished without an exception', false, String(error.stack || error).slice(0, 400)); }
  finally { await browser?.close(); }
}

try {
  if (wanted.includes('chrome')) await run('chrome', () => chromiumBrowser(tools.chrome, path.join(dir, 'chrome-profile'), []));
} finally { server.kill(); await sleep(300); fs.rmSync(dir, { recursive: true, force: true }); }
console.log(results.every(Boolean) ? 'SONUÇ: hepsi geçti' : 'SONUÇ: hata var');
process.exitCode = results.every(Boolean) ? 0 : 1;
