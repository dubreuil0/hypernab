// Layout audit of the app window's list area, used by visual-matrix.js (real Chromium, isolated server). Pure browser-side code kept as strings,
// so the check runs against the real page. The list is filled with made-up downloads in every state (nothing is downloaded, no personal data).
//
// What it fails on: overlapping elements, typed text that does not fit its input, text under 12 px, click targets under 28 px, neighbours closer
// than 6 px, a start/pause control far from the name, bulk buttons without a word, and ALIGNMENT: every column's left edge must be identical
// in every row, in every state, on hover and with a selection (shifts = 0).

// Fake downloads for GET /api/jobs. A running one has live numbers; the others the fields the list reads.
export const fakeJobs = directory => {
  const base = { engine: 'extractor', host: 'video.example.org', directory, createdAt: '2026-11-30T10:00:00Z', canClear: false };
  const progress = (phase, received, total, speed, eta) => ({ phase, received, total, speed, etaSeconds: eta, percent: total ? Math.round(received / total * 1000) / 10 : null });
  return [
    { ...base, id: 'j1', title: 'Belgesel - Dünyanın en uzun nehirleri ve çevresindeki yaşam (4K, ses ve altyazı) bölüm 1', status: 'running', formatLabel: '1080p', progress: progress('downloading', 482e6, 1.2e9, 8.4e6, 85) },
    { ...base, id: 'j2', title: 'Kısa video', status: 'running', formatLabel: '720p', progress: progress('downloading', 3e6, 40e6, 600e3, 62) },
    { ...base, id: 'j3', title: 'Ders kaydı 12 - dalgalar', status: 'paused', formatLabel: '1080p', progress: progress('paused', 210e6, 640e6, 0, null) },
    { ...base, id: 'j4', title: 'Sırada bekleyen müzik videosu', status: 'queued', formatLabel: '480p', progress: progress('queued', 0, 0, 0, null) },
    { ...base, id: 'j5', title: 'Daha sonra için eklenen konser', status: 'held', formatLabel: '1080p', progress: progress('held', 0, 0, 0, null) },
    { ...base, id: 'j6', title: 'Tamamlanan klip', status: 'completed', canClear: true, file: 'klip.mp4', formatLabel: '1080p', received: 90e6, total: 90e6, progress: progress('completed', 90e6, 90e6, 0, 0) },
    { ...base, id: 'j7', title: 'Hata veren indirme', status: 'failed', error: 'Sunucu bağlantıyı reddetti (HTTP 403).', formatLabel: '720p', progress: progress('failed', 12e6, 80e6, 0, null) },
    { ...base, id: 'j8', title: 'Tamamlanan belge arşivi', status: 'completed', canClear: true, file: 'arsiv.zip', engine: 'direct', received: 2.4e9, total: 2.4e9, progress: progress('completed', 2.4e9, 2.4e9, 0, 0) },
    { ...base, id: 'j9', title: 'Adı olmayan akış', status: 'running', formatLabel: '', progress: progress('downloading', 5e6, 0, 120e3, null) }
  ];
};

// Runs before the page's own scripts (Page.addScriptToEvaluateOnNewDocument): pretends to be the desktop app (folder / play buttons exist) and
// answers the job list from window.__fake, which the check changes to show other states.
export const bootScript = jobs => `
  window.__fake = ${JSON.stringify(jobs)};
  window.hypernabDesktop = { action: async () => ({}), settings: async () => ({ startup: false, packaged: false, version: '0.0.0' }), onClipboard() {}, on() {}, invoke: async () => ({}) };
  const realFetch = window.fetch.bind(window);
  window.fetch = (input, init) => { const url = typeof input === 'string' ? input : input.url; if (/\\/api\\/jobs$/.test(url) && (!init || !init.method || init.method === 'GET')) return Promise.resolve(new Response(JSON.stringify(window.__fake), { status: 200, headers: { 'Content-Type': 'application/json' } })); return realFetch(input, init); };
`;

// Positions of every column's element in every row (and of the toolbar items): { x: left edge, w, h }.
export const MEASURE = `(() => {
  const rtl = document.documentElement.dir === 'rtl';
  const box = (e, start) => { if (!e) return null; const r = e.getBoundingClientRect(); return r.width || r.height ? { x: Math.round((start && rtl ? -r.right : r.left) * 10) / 10, w: start ? 0 : Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 } : null; };
  const cols = { grip: '.reorder-handle', select: '.job-select', ring: '.job-ring', name: '.job-title', bar: '.job-sub .job-bar', size: '.compact-size', speed: '.compact-speed', eta: '.compact-eta', state: '.job-state' };
  const rows = [...document.querySelectorAll('#jobs .job')].map(row => {
    const keys = {};
    for (const [key, sel] of Object.entries(cols)) keys[key] = box(row.querySelector(sel), key === 'state');
    const slots = [...row.querySelectorAll('.job-actions > .slot')]; const acts = slots.length ? slots : [...row.querySelectorAll('.job-actions > *')];
    acts.forEach((a, i) => { keys['act' + i] = box(a); });
    keys.row = box(row); return { id: row.dataset.jobId, keys };
  });
  const tool = {}; for (const [k, s] of Object.entries({ all: '#select-all', menu: '#select-menu', pause: '#act-pause', resume: '#act-resume', cancel: '#act-cancel', clear: '#act-clear', search: '#list-search', sort: '#list-sort', columns: '#layout-menu', limit: '.queue-limit-field', stats: '.queue-stats', count: '#queue-count', paste: '.url-row', tabs: '#tabs', head: '#job-columns' })) tool[k] = box(document.querySelector(s));
  const head = {}; for (const h of document.querySelectorAll('#job-columns .col-head')) head[h.dataset.col] = box(h, h.dataset.col === 'state');
  return { rows, tool, head };
})()`;

// Compare two measurements (or the rows of one) and say what moved.
export const compareMeasures = (a, b, label) => {
  const out = [];
  const same = (p, q) => Math.abs(p.x - q.x) <= 0.6 && Math.abs(p.w - q.w) <= 0.6;
  for (const row of a.rows) {
    const other = b.rows.find(r => r.id === row.id); if (!other) continue;
    for (const [key, v] of Object.entries(row.keys)) { const w = other.keys[key]; if (v && w && key !== 'row' && !same(v, w)) out.push(`${label}: ${row.id}/${key} moved ${v.x}->${w.x}`); }
  }
  for (const [key, v] of Object.entries(a.tool)) { const w = b.tool[key]; if (v && w && Math.abs(v.x - w.x) > 0.6) out.push(`${label}: toolbar ${key} moved ${v.x}->${w.x}`); }
  return out;
};
// One state: every row's element must start at the same x as the same element in every other row (and as the header, when it has that column).
export const alignment = measure => {
  const out = [], seen = {};
  for (const row of measure.rows) for (const [key, v] of Object.entries(row.keys)) {
    if (!v || key === 'row') continue; (seen[key] ||= []).push({ id: row.id, ...v });
  }
  for (const [key, list] of Object.entries(seen)) {
    const xs = [...new Set(list.map(i => Math.round(i.x * 2) / 2))];
    if (xs.length > 1) out.push(`column ${key}: left edges differ between rows (${xs.slice(0, 4).join(', ')})`);
    const ws = [...new Set(list.map(i => Math.round(i.w)))];
    if (['select', 'ring', 'size', 'speed', 'eta', 'name', 'act0', 'act1', 'act2'].includes(key) && ws.length > 1) out.push(`column ${key}: widths differ between rows (${ws.slice(0, 4).join(', ')})`);
  }
  const heights = [...new Set(measure.rows.map(r => Math.round(r.keys.row.h)))];
  if (heights.length > 1) out.push(`row heights differ (${heights.join(', ')})`);
  for (const [name, h] of Object.entries(measure.head)) { const sample = measure.rows.find(r => r.keys[{ name: 'name', size: 'size', speed: 'speed', eta: 'eta', state: 'state' }[name]]); const cell = sample?.keys[{ name: 'name', size: 'size', speed: 'speed', eta: 'eta', state: 'state' }[name]]; if (h && cell && Math.abs(h.x - cell.x) > 1) out.push(`header ${name} starts at ${h.x}, its cells at ${cell.x}`); }
  return out;
};

// Static audit of the main window as it is now. Returns a list of problem texts (empty = clean).
export const AUDIT = `(() => {
  const out = [];
  const root = document.querySelector('.shell');
  const skip = e => e.closest('dialog, #row-menu, .hd-pop, .sprite, .sr-only, [hidden], svg, #undo-toast, #queue-message, .hd-native-input, [aria-hidden="true"]');
  const shown = e => { if (skip(e)) return false; const r = e.getBoundingClientRect(); if (r.width < 1 || r.height < 1) return false; for (let p = e; p && p !== document.body; p = p.parentElement) { const s = getComputedStyle(p); if (s.display === 'none' || s.visibility === 'hidden') return false; const d = p.parentElement; if (d && d.tagName === 'DETAILS' && !d.open && p.tagName !== 'SUMMARY') return false; } return true; };
  const name = e => e.tagName.toLowerCase() + (e.id ? '#' + e.id : '') + ([...e.classList].slice(0, 2).map(c => '.' + c).join(''));
  const textRect = e => { const rg = document.createRange(); rg.selectNodeContents(e); const r = rg.getBoundingClientRect(), box = e.getBoundingClientRect(); if (!r.width) return box; const left = Math.max(r.left, box.left), right = Math.min(r.right, box.right); return { left, right, top: r.top, bottom: r.bottom, width: right - left, height: r.height }; };
  const view = document.querySelector('#view-downloads'), top = document.querySelector('.topbar');
  const inScope = e => view.contains(e) || top.contains(e);

  // 1. text under 12 px
  const small = new Set();
  for (const e of root.querySelectorAll('*')) {
    if (!inScope(e) || !shown(e)) continue;
    const own = [...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    const field = e.matches('input:not([type=checkbox]), textarea');
    if (!own && !field) continue;
    const px = parseFloat(getComputedStyle(e).fontSize); if (px < 11.95) small.add(name(e) + ' ' + px.toFixed(1) + 'px');
  }
  for (const s of small) out.push('text under 12px: ' + s);

  // 2. click targets under 28 px
  const targets = [...root.querySelectorAll('button, summary, a[href], .seg, label:has(> input[type=checkbox]), input:not([type=checkbox]):not([type=hidden])')].filter(e => inScope(e) && shown(e));
  const tiny = new Set();
  for (const e of targets) { const r = e.getBoundingClientRect(); if (Math.min(r.width, r.height) < 27.5) tiny.add(name(e) + ' ' + Math.round(r.width) + 'x' + Math.round(r.height) + ' "' + e.textContent.trim().slice(0, 12) + '"'); }
  for (const s of tiny) out.push('click target under 28px: ' + s);
  for (const grip of root.querySelectorAll('.col-resize')) { if (!shown(grip)) continue; const r = grip.getBoundingClientRect(); if (r.height < 27.5 || r.width < 10) out.push('column divider too small: ' + Math.round(r.width) + 'x' + Math.round(r.height)); }
  // one-line layouts keep the old row heights (Dense 28 px, Compact 41 px; +2 px at most) while nothing is folded
  const look = document.documentElement.dataset.appearance, folded = document.querySelector('#job-list').classList.contains('folded'), limit = { dense: 30, compact: 43 }[look];
  if (limit && !folded) for (const row of document.querySelectorAll('#jobs .job')) { const h = row.getBoundingClientRect().height; if (h > limit) { out.push(look + ' rows are ' + Math.round(h) + 'px tall (old: ' + (look === 'dense' ? 28 : 41) + 'px, limit ' + limit + ')'); break; } }

  // 3. overlaps and neighbours closer than 6 px (text cells are measured by their text, buttons and fields by their box)
  const items = [...root.querySelectorAll('button, summary, a[href], .seg, input:not([type=checkbox]):not([type=hidden]), label:has(> input[type=checkbox]), .list-search, .stat, h2, .brand, .url-row, .job-title, .compact-cell, .job-state, .col-sort, .job-select, .job-ring, .job-bar, .slot, #queue-count, .queue-limit-unit, .conn, .hd-select-btn')].filter(e => inScope(e) && shown(e));
  const rects = items.map(e => ({ e, r: (e.matches('.job-title, .compact-cell, .col-sort, .stat, h2, .conn') ? textRect(e) : e.getBoundingClientRect()) }));
  const seenPairs = new Set();
  for (let i = 0; i < rects.length; i++) for (let j = i + 1; j < rects.length; j++) {
    const a = rects[i], b = rects[j]; if (a.e.contains(b.e) || b.e.contains(a.e)) continue;
    const ox = Math.min(a.r.right, b.r.right) - Math.max(a.r.left, b.r.left), oy = Math.min(a.r.bottom, b.r.bottom) - Math.max(a.r.top, b.r.top);
    let problem = null;
    if (ox > 1 && oy > 1) problem = 'overlap';
    else if (oy > 1 && ox <= 0 && -ox < 6) problem = 'gap ' + Math.round(-ox) + 'px sideways';
    else if (ox > 1 && oy <= 0 && -oy < 6 && !(a.e.closest('.job') && b.e.closest('.job') && a.e.closest('.job') !== b.e.closest('.job')) && !a.e.matches('.job-bar') && !b.e.matches('.job-bar')) problem = 'gap ' + Math.round(-oy) + 'px vertical';
    if (problem) { const key = problem.split(' ')[0] + ' ' + name(a.e) + ' | ' + name(b.e); if (!seenPairs.has(key)) { seenPairs.add(key); out.push(problem + ': ' + name(a.e) + ' and ' + name(b.e)); } }
  }

  // 4. cells whose text does not fit (the status badge and the numbers must show in full)
  for (const e of root.querySelectorAll('.job-state, .compact-cell, .stat, .seg, .col-sort')) { if (!shown(e)) continue; if (e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).overflow !== 'visible') out.push('text cut off: ' + name(e) + ' "' + e.textContent.trim().slice(0, 24) + '"'); }

  // 4b. the status badge has one width: the longest wording of every state, in this language, must fit it
  const badge = [...document.querySelectorAll('#jobs .job-state')].find(shown);
  if (badge && window.HypernabText) {
    const cs = getComputedStyle(badge), canvas = document.createElement('canvas').getContext('2d'); canvas.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    const column = document.querySelector('#job-columns .col-head[data-col="state"]'), room = (column ? column.getBoundingClientRect().width - 8 : badge.clientWidth) - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight); // the badge hugs its text; the COLUMN must hold the longest ordinary status
    // the states a user sees most fit in full; the short-lived technical steps (resolving, merging, deep check...) may end in an ellipsis, the whole word is the tooltip
    for (const phase of ['queued', 'held', 'downloading', 'pausing', 'paused', 'completed', 'failed', 'cancelled', 'interrupted']) {
      const text = window.HypernabText.t('app.phase.' + phase), need = canvas.measureText(text).width;
      if (need > room + 0.5) out.push('status badge too narrow for "' + phase + '" (' + Math.round(need) + 'px > ' + Math.round(room) + 'px)');
    }
  }

  // 4c. row content sits on the row's middle line; no text box is shorter than its letters (descenders / tops would be cut)
  for (const row of document.querySelectorAll('#jobs .job')) {
    const top = row.querySelector('.job-top').getBoundingClientRect(), mid = (top.top + top.bottom) / 2, one = top.height <= 44;
    for (const e of row.querySelectorAll('.job-ring, .job-state, .compact-cell, .job-select, .slot .btn' + (one ? ', .job-title' : ''))) { if (!shown(e) || !e.textContent.trim() && e.matches('.compact-cell, .job-state')) continue; const r = e.getBoundingClientRect(), d = Math.abs((r.top + r.bottom) / 2 - mid); if (d > 2.5) { out.push('not vertically centred in its row: ' + name(e) + ' off by ' + Math.round(d) + 'px'); break; } }
  }
  const clipped = new Set();
  for (const e of root.querySelectorAll('*')) {
    if (!inScope(e) || !shown(e) || ![...e.childNodes].some(n => n.nodeType === 3 && n.textContent.trim())) continue;
    const cs = getComputedStyle(e); if (cs.overflow === 'visible' && cs.overflowY === 'visible') continue;
    if (e.clientHeight > 0 && e.clientHeight < parseFloat(cs.fontSize) * 1.15 - 0.5) clipped.add(name(e) + ' ' + e.clientHeight + 'px for ' + cs.fontSize + ' text');
  }
  for (const c of clipped) out.push('text box shorter than its letters: ' + c);

  // 5. typed text must fit and be readable: a realistic search and a realistic link
  const lum = c => { const f = v => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(c[0]) + 0.7152 * f(c[1]) + 0.0722 * f(c[2]); };
  const rgb = v => (v.match(/[\\d.]+/g) || []).map(Number);
  const bgOf = e => { for (let p = e; p; p = p.parentElement) { const c = rgb(getComputedStyle(p).backgroundColor); if (c.length >= 3 && (c[3] ?? 1) > 0.95) return c; } return [255, 255, 255]; };
  const narrow = innerWidth < 500; // a window this small (the narrowest one at 200 % zoom) shows the start of a long link, the rest scrolls with the caret
  const probe = (selector, typed, label) => {
    const input = document.querySelector(selector); if (!input || !shown(input)) { out.push('missing field: ' + label); return; }
    const old = input.value; input.value = typed;
    const cs = getComputedStyle(input), canvas = document.createElement('canvas').getContext('2d'); canvas.font = cs.fontStyle + ' ' + cs.fontWeight + ' ' + cs.fontSize + ' ' + cs.fontFamily;
    const room = input.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
    const need = canvas.measureText(typed).width;
    const shownPart = narrow ? typed.slice(0, 20) : typed; if (canvas.measureText(shownPart).width > room + 0.5) out.push(label + ': typed text "' + typed + '" needs ' + Math.round(need) + 'px but the field shows ' + Math.round(room) + 'px');
    const fg = rgb(cs.color), bg = bgOf(input), ratio = (Math.max(lum(fg), lum(bg)) + 0.05) / (Math.min(lum(fg), lum(bg)) + 0.05);
    if (ratio < 4.5) out.push(label + ': typed text contrast ' + ratio.toFixed(2));
    input.value = old;
    const ph = input.getAttribute('placeholder') || ''; if (ph && !narrow && parseFloat(getComputedStyle(document.documentElement).fontSize) <= 14) { const wide = canvas.measureText(ph).width; if (wide > room + 0.5) out.push(label + ': placeholder "' + ph + '" is cut (' + Math.round(wide) + 'px > ' + Math.round(room) + 'px)'); }
  };
  probe('#list-search', 'Belgesel 4K yaşam', 'search field');
  probe('#url', 'https://example.org/v/abc123XYZ', 'link field');
  const search = document.querySelector('#list-search'); if (search && shown(search)) { const w = search.closest('label')?.getBoundingClientRect().width || search.getBoundingClientRect().width; if (w < 239) out.push('search box only ' + Math.round(w) + 'px wide (needs 240)'); }

  // 6. bulk buttons: always visible, with a word and an icon
  for (const id of ['act-pause', 'act-resume', 'act-clear']) { const b = document.getElementById(id); if (!b || !shown(b)) { out.push('bulk button ' + id + ' not visible'); continue; } const s = b.querySelector('span'); if (!s || s.getBoundingClientRect().width < 4) out.push('bulk button ' + id + ' shows no word'); if (!b.querySelector('svg')) out.push('bulk button ' + id + ' has no icon'); }

  // 7. start / pause close to the name
  for (const row of document.querySelectorAll('#jobs .job')) {
    const stateNode = row.querySelector('.job-state'), status = stateNode ? [...stateNode.classList].find(c => !['job-state', 'flagged'].includes(c)) : ''; if (!['running', 'paused', 'queued', 'held', 'failed'].includes(status)) continue;
    const title = row.querySelector('.job-title'), primary = row.querySelector('.job-ring') || row.querySelector('[data-job-action$="-pause"], [data-job-action$="-resume"], [data-job-action$="-retry"]');
    if (!title || !primary || !shown(primary)) { out.push('row ' + row.dataset.jobId + ' (' + status + ') has no start/pause control'); continue; }
    const p = primary.getBoundingClientRect(), t = title.getBoundingClientRect(), d = Math.max(0, p.left - t.right, t.left - p.right); if (d > 120) { out.push('start/pause control is ' + Math.round(d) + 'px from the name (row ' + row.dataset.jobId + ')'); break; }
  }

  // 8. nothing sticks out sideways
  const list = document.querySelector('#job-list'); if (list.scrollWidth > list.clientWidth + 1) out.push('the list scrolls sideways (' + list.scrollWidth + ' > ' + list.clientWidth + '; ' + [...list.querySelectorAll('*')].filter(e => shown(e) && e.getBoundingClientRect().right > list.getBoundingClientRect().left + list.clientWidth + 1).slice(0, 3).map(e => name(e) + ' ends at ' + Math.round(e.getBoundingClientRect().right)).join(', ') + ')');
  if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) out.push('the page scrolls sideways (' + [...root.querySelectorAll('*')].filter(e => shown(e) && e.getBoundingClientRect().right > document.documentElement.clientWidth + 1 && !e.closest('#job-list, .hd-pop, .segmented')).slice(0, 3).map(e => name(e) + ' ends at ' + Math.round(e.getBoundingClientRect().right)).join(', ') + ')');
  return out;
})()`;
