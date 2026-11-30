// Quality bar of the app's own screens (main window, Settings, History, the bulk-add dialog, the quality picker, the tray panel), used by
// visual-matrix.js in real Chromium. Two families of checks:
//  1. Controls: a switch shows exactly ONE knob and never a tick glyph; a checkbox shows exactly one tick when checked, none when not, in every
//     state (off / on / indeterminate / disabled), dark and light, all four accents. Crops of every state are saved to the screenshots folder.
//  2. Texts, in all 8 languages: no raw string keys, no undefined / null / NaN / [object, no {placeholder} left, no English where the language
//     has its own text for the key, no label cut off without an ellipsis + tooltip, no text running under its icon.
import fs from 'node:fs';
import path from 'node:path';
import { bootScript, fakeJobs } from './layout-audit.js';

// ---- in the page
export const CONTROLS = `(() => {
  const out = [], found = []; let hidden = 0; const modal = document.querySelector('dialog[open]');
  for (const d of document.querySelectorAll('details')) if (d.closest('#view-settings, dialog[open]')) d.open = true; // collapsed sections are opened first
  const vis = e => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && getComputedStyle(e).visibility !== 'hidden'; };
  const glyphs = e => ['::before', '::after'].map(p => getComputedStyle(e, p).content).filter(c => c && c !== 'none' && c !== 'normal');
  let n = window.__q || 0; // numbers stay unique across screens: a crop must never photograph another screen's control
  for (const input of document.querySelectorAll('input[type=checkbox]')) {
    if (modal && !modal.contains(input)) continue; // behind an open dialog: nobody can reach it
    if (input.closest('dialog:not([open]), [hidden]') || getComputedStyle(input).display === 'none' || [...(function* () { for (let p = input.parentElement; p; p = p.parentElement) yield p; })()].some(p => getComputedStyle(p).display === 'none')) { hidden++; continue; } // not shown at all (a row that is off by design)
    input.scrollIntoView({ block: 'center', inline: 'nearest' });
    { const b = input.getBoundingClientRect(); if (b.width < 8 || b.height < 8 || getComputedStyle(input).visibility === 'hidden' || b.bottom <= 0 || b.top >= innerHeight || b.right <= 0 || b.left >= innerWidth) { out.push((input.id || input.className || 'checkbox') + ': the control is on the page but not visible (' + Math.round(b.width) + 'x' + Math.round(b.height) + ' at ' + Math.round(b.left) + ',' + Math.round(b.top) + ')'); continue; } }
    const isSwitch = input.classList.contains('hd-switch'), custom = getComputedStyle(input).appearance === 'none', was = { c: input.checked, i: input.indeterminate, d: input.disabled };
    const states = isSwitch ? [['off', false, false, false], ['on', true, false, false], ['off-disabled', false, false, true], ['on-disabled', true, false, true]]
      : [['unchecked', false, false, false], ['checked', true, false, false], ['indeterminate', false, true, false], ['checked-disabled', true, false, true]];
    const where = (input.closest('[id^="view-"], dialog, .tray, body') || document.body); const label = (where.id || where.tagName.toLowerCase()) + '/' + (input.id || input.dataset.col || input.dataset.jobSelect || input.className.split(' ')[0] || 'checkbox');
    for (const [state, checked, indeterminate, disabled] of states) {
      input.checked = checked; input.indeterminate = indeterminate; input.disabled = disabled;
      const g = glyphs(input);
      if (isSwitch) {
        if (g.length !== 1) out.push(label + ' (switch ' + state + '): ' + g.length + ' glyph boxes, expected exactly one knob');
        if (g.some(c => !/^["']{2}$/.test(c))) out.push(label + ' (switch ' + state + '): a tick glyph ' + g.join(' ') + ' instead of a plain knob');
      } else if (custom) {
        const want = checked ? 1 : 0; // the dash of the indeterminate box may be drawn by one box too
        if (indeterminate ? g.length > 1 : g.length !== want) out.push(label + ' (checkbox ' + state + '): ' + g.length + ' tick boxes, expected ' + (indeterminate ? 'at most 1' : want));
      } else if (g.length) out.push(label + ' (native checkbox ' + state + '): draws its own glyph on top of the native tick');
    }
    input.checked = was.c; input.indeterminate = was.i; input.disabled = was.d;
    input.dataset.q = String(n); found.push({ q: n, kind: isSwitch ? 'switch' : 'check', label, states: states.map(s => s[0]) }); n++;
  }
  window.__q = n; return { out, found, hidden };
})()`;

// state of control q, then its box (the control with a little around it) for a crop
export const SET_STATE = (q, kind, state) => `(() => { const i = document.querySelector('[data-q="${q}"]'); if (!i) return null;
  i.scrollIntoView({ block: 'center', inline: 'nearest' });
  const s = ${JSON.stringify(state)}; i.checked = /^(on|checked)/.test(s); i.indeterminate = s === 'indeterminate'; i.disabled = /disabled$/.test(s);
  const r = i.getBoundingClientRect(); if (r.width < 8 || r.height < 8 || r.bottom <= 0 || r.top >= innerHeight) return { bad: true, w: r.width, h: r.height, top: r.top };
  return { x: Math.max(0, r.left + scrollX - 8), y: Math.max(0, r.top + scrollY - 8), width: r.width + 16, height: r.height + 16 }; })()`;
export const RESTORE_STATE = q => `(() => { const i = document.querySelector('[data-q="${q}"]'); if (i) { i.disabled = false; } return 1; })()`;

export const TEXTS = `((scopeSelector, skipSelector) => {
  const out = [], T = window.HypernabText, cur = T.language(), en = T.TEXTS.en || {}, own = T.TEXTS[cur] || {};
  const scope = document.querySelector(scopeSelector); if (!scope) return ['scope ' + scopeSelector + ' not found'];
  const english = new Map(), kept = new Set(); // an English text is a leftover only if EVERY key with that text has its own wording in this language
  if (cur !== 'en') { for (const [k, v] of Object.entries(en)) if (typeof v === 'string' && own[k] === v) kept.add(v.trim()); for (const [k, v] of Object.entries(en)) if (typeof v === 'string' && v.trim().length > 3 && own[k] && own[k] !== v && !kept.has(v.trim())) english.set(v.trim(), k); }
  const visible = e => { for (let p = e; p && p !== document.documentElement; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || s.visibility === 'hidden') return false; if (p.hidden) return false; } return true; };
  const skip = e => e.closest('script, style, svg, .sprite, .sr-only') || (skipSelector && e.closest(skipSelector));
  const problems = new Set();
  const judge = (text, where) => {
    const t = text.replace(/\\s+/g, ' ').trim(); if (!t) return;
    for (const token of t.split(' ')) { const clean = token.replace(/^[^\\w]+|[^\\w]+$/g, ''); if (clean.includes('.') && en[clean] !== undefined) problems.add('raw text key "' + clean + '" in ' + where); }
    if (/undefined|\\bnull\\b|\\bNaN\\b|\\[object/.test(t)) problems.add('"' + t.slice(0, 40) + '" shows a programming value (' + where + ')');
    if (/\\{[A-Za-z]+\\}/.test(t)) problems.add('unfilled placeholder in "' + t.slice(0, 50) + '" (' + where + ')');
    if (english.has(t)) problems.add('English left in ' + cur + ': "' + t.slice(0, 40) + '" (' + english.get(t) + ', ' + where + ')');
  };
  const walker = document.createTreeWalker(scope, NodeFilter.SHOW_TEXT);
  for (let n = walker.nextNode(); n; n = walker.nextNode()) { const e = n.parentElement; if (!e || skip(e) || !visible(e)) continue; judge(n.textContent, e.tagName.toLowerCase() + (e.id ? '#' + e.id : '')); }
  for (const e of scope.querySelectorAll('[title], [aria-label], [placeholder]')) { if (skip(e) || !visible(e)) continue; for (const a of ['title', 'aria-label', 'placeholder']) { const v = e.getAttribute(a); if (v) judge(v, a + ' of ' + e.tagName.toLowerCase() + (e.id ? '#' + e.id : '')); } }
  // cut off labels (an ellipsis is fine when the whole text is a tooltip) and text under its icon
  for (const e of scope.querySelectorAll('*')) {
    if (skip(e) || !visible(e) || e.closest('select, option')) continue;
    const cs = getComputedStyle(e), own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (own && e.scrollWidth > e.clientWidth + 1 && /hidden|clip/.test(cs.overflowX) && !(cs.textOverflow === 'ellipsis' && (e.title || e.closest('[title]') || e.getAttribute('aria-label')))) problems.add('label cut off without ellipsis + tooltip: ' + e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' "' + e.textContent.trim().slice(0, 30) + '"');
    if (e.matches('button, summary, label, a, .seg, .hd-select-btn, .btn')) {
      for (const svg of e.querySelectorAll(':scope > svg')) {
        const a = svg.getBoundingClientRect(); if (!a.width) continue;
        for (const node of e.childNodes) { if (node.nodeType !== 3 || !node.textContent.trim()) continue; const range = document.createRange(); range.selectNodeContents(node); const b = range.getBoundingClientRect(); if (Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) problems.add('text runs under its icon: ' + e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' "' + node.textContent.trim().slice(0, 24) + '"'); }
        for (const span of e.querySelectorAll(':scope > span')) { if (getComputedStyle(span).display === 'none') continue; const b = span.getBoundingClientRect(); if (b.width && Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1) problems.add('text runs under its icon: ' + e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ' "' + span.textContent.trim().slice(0, 24) + '"'); }
      }
    }
  }
  return [...problems, ...out];
})`;

// the tray panel in a browser tab: the bridge the desktop app provides, with two downloads
export const TRAY_BOOT = `window.hypernabTray = { command: async () => ({}), subscribe(paint) { paint({ connected: true, speed: 2400000, active: 1, queued: 1, paused: 1, more: 0, queue: { queueLimit: 6, queueLimitCount: 6 }, rows: [
  { id: 'a', title: 'Belgesel - uzun bir ad', status: 'running', percent: 42, speed: 2400000, canPause: true, canResume: false },
  { id: 'b', title: 'Kısa video', status: 'paused', percent: 7, speed: 0, canPause: false, canResume: true },
  { id: 'c', title: 'Sıradaki', status: 'queued', percent: null, speed: 0, canPause: true, canResume: false }] }); } };`;

// a crop with fewer than 3 distinct colours or almost no variance shows nothing of the control
export const PIXELS = b64 => `(async () => { const img = await createImageBitmap(await (await fetch('data:image/png;base64,${b64}')).blob()); const c = document.createElement('canvas'); c.width = img.width; c.height = img.height; const g = c.getContext('2d'); g.drawImage(img, 0, 0);
  const d = g.getImageData(0, 0, c.width, c.height).data, seen = new Set(); let sum = 0, sum2 = 0; const n = d.length / 4;
  for (let i = 0; i < d.length; i += 4) { seen.add(((d[i] >> 3) << 10) | ((d[i + 1] >> 3) << 5) | (d[i + 2] >> 3)); const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; sum += l; sum2 += l * l; }
  const mean = sum / n; return { colors: seen.size, sd: Math.sqrt(Math.max(0, sum2 / n - mean * mean)), w: img.width, h: img.height }; })()`;

const ACCENTS = ['green', 'blue', 'violet', 'orange'];

export async function qualityChecks({ browser, origin, save, shotsDir, report, sleep, languages, view }) {
  const tab = await browser.create('about:blank');
  const lab = await browser.create('about:blank'); // an empty page that only looks at pixels
  await browser.cdp(tab, 'Page.enable');
  await browser.front(tab); // the page that is photographed must be the one in front (a background tab never paints)
  await browser.cdp(tab, 'Page.addScriptToEvaluateOnNewDocument', { source: bootScript(fakeJobs('C:/x')) }); // pretend to be the desktop app: its settings (startup, tray, clipboard...) are shown too
  const ev = expr => browser.eval(tab, expr);
  const nav = async url => { await browser.navigate(tab, url); await sleep(900); };
  const crop = async (clip, file, problems, what) => { // saves the crop and FAILS when it is empty
    const r = await browser.cdp(tab, 'Page.captureScreenshot', { format: 'png', clip: { ...clip, scale: 3 } }); fs.writeFileSync(file, Buffer.from(r.data, 'base64'));
    const p = await browser.eval(lab, PIXELS(r.data)); if (p.colors < 3 || p.sd < 6) problems.push(what + ': the crop is blank (' + p.colors + ' colours, sd ' + p.sd.toFixed(1) + ')');
  };
  const cropDir = shotsDir && path.join(shotsDir, 'controls'); if (cropDir) fs.mkdirSync(cropDir, { recursive: true });
  const wait = async () => { await sleep(400); };
  const surfaces = async fn => { // main window, Settings, History, the bulk dialog, the quality picker
    await ev(`localStorage.setItem('hypernab-language', document.documentElement.lang)`);
    await fn('main', async () => {});
    await fn('settings', async () => { await ev(`document.getElementById('open-settings').click()`); await wait(); });
    await fn('history', async () => { await ev(`document.getElementById('open-history').click()`); await wait(); });
    await fn('bulk', async () => { await ev(`document.getElementById('open-bulk').click()`); await wait(); });
    await fn('picker', async () => { await ev(`(() => { const p = document.getElementById('preview'); p.hidden = false; document.getElementById('quality-picker').hidden = false; document.getElementById('preview-title').textContent = 'Örnek video'; document.getElementById('preview-facts').textContent = '3:25 · 1080p'; const s = document.getElementById('format'); s.replaceChildren(...['1080p · 120 MB', '720p · 60 MB', '480p · 30 MB'].map((t, i) => { const o = document.createElement('option'); o.value = i; o.textContent = t; return o; })); return 1; })()`); await wait(); });
  };
  const reopen = async lang => { await nav(origin + '/'); await ev(`localStorage.setItem('hypernab-language', ${JSON.stringify(lang)})`); await nav(origin + '/'); await sleep(500); };
  const scopes = { main: '.shell', settings: '#view-settings', history: '#view-history', bulk: '#bulk-dialog', picker: '#preview' };
  const reset = () => ev(`(() => { for (const d of document.querySelectorAll('dialog[open]')) d.close(); document.getElementById('preview').hidden = true; document.getElementById('close-settings')?.click(); document.getElementById('close-history')?.click(); return 1; })()`);

  // ---- 1. controls: both themes, four accents
  await view(1366, 768, 1);
  for (const theme of ['dark', 'light']) for (const accent of ACCENTS) {
    await save({ theme, accent, appearance: 'dense', textSize: 'normal', interfaceLanguage: 'en', extensionPromptDone: true });
    await reopen('en');
    const problems = [];
    await surfaces(async (name, open) => {
      await open(); const r = await ev(CONTROLS); problems.push(...r.out.map(p => name + ': ' + p));
      const need = { main: 3, settings: 10 }[name]; if (need && r.found.length < need) problems.push(name + ': only ' + r.found.length + ' controls found, expected at least ' + need + ' (are sections still collapsed?)');
      const pick = [...r.found.filter(c => c.kind === 'switch').slice(0, 2), ...r.found.filter(c => c.kind === 'check').slice(0, 2)];
      if (cropDir && (accent === 'green' || accent === 'violet')) for (const c of pick) for (const state of c.states) {
        const clip = await ev(SET_STATE(c.q, c.kind, state)); if (!clip || clip.bad) { problems.push(name + '/' + c.label + ' (' + state + '): control not on screen for the crop ' + JSON.stringify(clip)); continue; } await sleep(80);
        await crop(clip, path.join(cropDir, `${theme}-${accent}-${name}-${c.label.replace(/[^\w-]+/g, '_')}-${state}.png`), problems, name + '/' + c.label + ' (' + state + ')');
      }
      await reset(); await wait();
    });
    report(`controls ${theme}/${accent}`, problems);
  }
  // the tray panel
  for (const theme of ['dark', 'light']) {
    await save({ theme, accent: 'green', interfaceLanguage: 'en' });
    await browser.cdp(tab, 'Page.addScriptToEvaluateOnNewDocument', { source: TRAY_BOOT });
    await nav(origin + '/tray.html'); await view(360, 480, 1); await sleep(400);
    const r = await ev(CONTROLS); const problems = r.out.map(p => 'tray: ' + p); if (!r.found.length) problems.push('tray: no checkbox found');
    if (cropDir) for (const c of r.found.slice(0, 2)) for (const state of c.states) { const clip = await ev(SET_STATE(c.q, c.kind, state)); if (!clip || clip.bad) { problems.push('tray/' + c.label + ': control not on screen for the crop'); continue; } await sleep(60); await crop(clip, path.join(cropDir, `${theme}-green-tray-${c.label.replace(/[^\w-]+/g, '_')}-${state}.png`), problems, 'tray/' + c.label + ' (' + state + ')'); }
    report(`controls tray ${theme}`, problems); if (shotsDir) { await ev(`document.querySelectorAll('[data-q]').forEach(i => { i.checked = true; i.disabled = false; })`); }
  }

  // ---- 2. texts in every language, and screenshots of every screen (1366x768, dark Turkish and light English)
  await view(1366, 768, 1);
  for (const lang of languages) for (const theme of lang === 'en' ? ['light'] : lang === 'tr' ? ['dark'] : ['dark']) {
    await save({ theme, accent: 'green', appearance: 'dense', textSize: 'normal', interfaceLanguage: lang, extensionPromptDone: true });
    await reopen(lang);
    const problems = [];
    await surfaces(async (name, open) => {
      await open();
      const found = await ev(`${TEXTS}(${JSON.stringify(scopes[name])}, '#jobs .job-title, #jobs .job-details, #jobs .compact-source')`);
      problems.push(...found.map(p => name + ': ' + p));
      if (shotsDir && ((lang === 'tr' && theme === 'dark') || (lang === 'en' && theme === 'light'))) { fs.mkdirSync(path.join(shotsDir, 'screens'), { recursive: true }); await browser.screenshot(tab, path.join(shotsDir, 'screens', `${name}-${lang}-${theme}-1366x768.png`)); }
      await reset(); await wait();
    });
    // the tray panel in this language
    await nav(origin + '/tray.html'); await view(360, 480, 1); await sleep(400);
    const tray = await ev(`${TEXTS}('body', null)`); problems.push(...tray.map(p => 'tray: ' + p));
    if (shotsDir && ((lang === 'tr' && theme === 'dark') || (lang === 'en' && theme === 'light'))) { fs.mkdirSync(path.join(shotsDir, 'screens'), { recursive: true }); await browser.screenshot(tab, path.join(shotsDir, 'screens', `tray-${lang}-${theme}-360x480.png`)); }
    await view(1366, 768, 1);
    report(`texts ${lang}/${theme}`, problems);
  }
  await browser.closeTab(lab); await browser.closeTab(tab);
}
