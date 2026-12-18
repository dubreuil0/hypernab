import { canPause, canResume, canRetry, canCancel, visibleJobs, selectionState, moveVisible } from './queue-state.js';
import { progressView, durationText } from './progress-view.js';
import { setupAdvanced } from './advanced.js';
import { setupHistory, canPlayFile } from './history-view.js';
import { setupQueueLimit } from './queue-limit.js';
import { setupReport, reportable } from './report.js';
import { COLUMNS, effectiveLayout, searchJobs, sortJobs, normalizeLayout, sameLayout, gridTemplate, minimumWidth, visibleColumns, sortLabels, clampWidth, columnWidth, columnMin, setStatusMin } from './list-tools.js';

const T = (key, vars) => globalThis.HypernabText.t(key, vars), TN = (key, count, vars) => globalThis.HypernabText.tn(key, count, vars), LOCALE = () => globalThis.HypernabText.language();
let token = '', jobs = [], filter = 'all', pending = null, inspected = null, autoTitle = '';
// Search and sort change only what is shown. The real queue order (and what runs) never depends on them.
let search = '', sortKey = 'queue', sortDir = 'asc';
let layout = normalizeLayout(null), layoutPending = false, layoutTimer = null;
const selected = new Set();
let lastPicked = null; // the row whose checkbox was used last (Shift + click selects a range from it)
const expandedJobs = new Set();
let queueBusy = false, pendingQueueCommand = null;
const $ = id => document.getElementById(id);
let dragging = null;
const advanced = setupAdvanced(api, status);
const fmt = value => {
  if (!Number.isFinite(value) || value <= 0) return '0 B';
  const i = Math.min(Math.floor(Math.log(value) / Math.log(1024)), 3);
  return `${(value / 1024 ** i).toLocaleString(LOCALE(), { maximumFractionDigits: i ? 1 : 0 })} ${['B', 'KB', 'MB', 'GB'][i]}`;
};
setupHistory({ api, el, icon, fmt });
const report = setupReport({ api, T, el, icon }); // the one error-report window, opened by a "Report" button wherever an error is shown
// Status lines are small notifications at the bottom of the window: they clear themselves (an error stays longer).
const toastTimers = new Map();
function toast(id, text, error, action = null) {
  const node = $(id); node.textContent = text; node.className = error ? 'error' : ''; if (action && text) node.append(action);
  clearTimeout(toastTimers.get(id)); if (text) toastTimers.set(id, setTimeout(() => { node.textContent = ''; node.className = ''; }, error ? 15000 : 8000));
}
function message(text, error = false, action = null) { toast('message', text, error, action); }
// An error that came with the id of its failed attempt gets the Report button in the same notice.
const reportAction = error => (error?.attemptId ? report.button({ attemptId: error.attemptId }) : null);
async function api(route, options = {}) {
  const response = await fetch(route, { ...options, headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...options.headers } });
  const data = await response.json();
  if (!response.ok) throw Object.assign(new Error(data.error || T('app.err.request')), data.attemptId ? { attemptId: data.attemptId } : {});
  return data;
}
function el(tag, className, text) {
  const node = document.createElement(tag); if (className) node.className = className;
  if (text !== undefined) node.textContent = text; return node;
}
function icon(name) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'ic'); svg.setAttribute('aria-hidden', 'true');
  const use = document.createElementNS(svg.namespaceURI, 'use'); use.setAttribute('href', `#i-${name}`); svg.append(use); return svg;
}
// Every action uses the shared SVG sprite, including text buttons in settings and confirmation dialogs.
const buttonIcons = { 'add-button': 'download', 'close-preview': 'x', 'deselect-all': 'x', 'cancel-power': 'x', 'open-downloads': 'folder', 'dir-reset': 'reset', 'reset-confirms': 'reset', 'queue-confirm-cancel': 'x', 'queue-confirm-accept': 'check', 'reset-confirm-cancel': 'x', 'reset-confirm-accept': 'check' };
for (const button of document.querySelectorAll('button.btn')) {
  const text = button.textContent.trim();
  if (text && !button.getAttribute('aria-label')) button.setAttribute('aria-label', text);
  if (text && !button.title) button.title = text;
  if (!button.querySelector('svg') && buttonIcons[button.id]) button.replaceChildren(icon(buttonIcons[button.id]), el('span', '', text));
}
// --- what is shown: filter tab -> search -> visual sort. Selection and bulk actions only ever use what is shown.
const shownJobs = () => sortJobs(searchJobs(visibleJobs(jobs, filter), search), sortKey, sortDir);
const reorderAllowed = () => sortKey === 'queue' && !search.trim();
const selectedShown = () => { const ids = new Set(shownJobs().map(job => job.id)); return new Set([...selected].filter(id => ids.has(id))); };
// Rows are rebuilt only when something they show has changed: an idle list costs almost nothing, even with hundreds of downloads.
let lastPaint = '', layoutFor = '';
// phaseSeconds is an internal stopwatch that ticks for finished jobs too and is never shown.
const paintKey = () => JSON.stringify([jobs, filter, search, sortKey, sortDir, queueBusy, [...selected], [...expandedJobs], layout.hidden, effective.hidden, document.documentElement.dataset.appearance], (name, value) => name === 'phaseSeconds' ? undefined : value);
// ...and then only the rows whose own download changed are built again: one running download in a list of hundreds rebuilds one row,
// the others stay as they are (and only move when their place changes).
const rows = new Map(); let rowsFor = '';
const rowKey = job => JSON.stringify([job, selected.has(job.id), expandedJobs.has(job.id)], (name, value) => name === 'phaseSeconds' ? undefined : value);
function render(force = false) {
  if (dragging) return; // polling keeps receiving data, but must not replace the captured handle
  const key = paintKey();
  if (!force && key === lastPaint && document.getElementById('jobs').childElementCount) return;
  lastPaint = key;
  const look = document.documentElement.dataset.appearance; // the column widths depend on the layout (Dense has a narrower grip column)
  if (look !== layoutFor) { layoutFor = look; applyLayout(); }
  const focusedJob = document.activeElement?.dataset?.jobSelect;
  const focusedMove = document.activeElement?.dataset?.jobMove;
  const focusedLocation = document.activeElement?.dataset?.jobLocation;
  const focusedAction = document.activeElement?.dataset?.jobAction;
  $('stat-active').textContent = String(jobs.filter(j => j.status === 'running').length);
  const speed = fmt(jobs.reduce((n, j) => n + (j.status === 'running' ? j.speed || 0 : 0), 0)).split(' ');
  $('stat-speed').replaceChildren(document.createTextNode(`${speed[0]} `), el('small', '', T('app.speedPer', { size: speed[1] })));
  $('stat-complete').textContent = jobs.filter(j => j.status === 'completed').length;
  $('nav-count').textContent = jobs.length;
  const visible = shownJobs();
  const total = visibleJobs(jobs, filter).length;
  $('queue-count').textContent = search.trim() ? `${visible.length} / ${total}` : visible.length;
  renderListNotice(visible.length, total);
  const box = $('jobs');
  if (!visible.length) {
    const empty = el('div', 'empty');
    const tile = el('div', 'empty-icon'); tile.append(icon(search.trim() ? 'search' : 'download'));
    if (search.trim() && total) empty.append(tile, el('strong', '', T('app.empty.searchTitle')), el('p', '', T('app.empty.searchHint')));
    else empty.append(tile, el('strong', '', filter === 'all' ? T('app.empty.ready') : T('app.empty.view')), el('p', '', T('app.empty.hint')));
    box.replaceChildren(empty); rows.clear();
  } else {
    // Something every row shows changed (lock, sorting allowed, look, language, columns): every row is built again.
    const everyRow = JSON.stringify([queueBusy, reorderAllowed(), document.documentElement.dataset.appearance, LOCALE(), layout.hidden, effective.hidden, Boolean(globalThis.hypernabDesktop)]);
    if (force || everyRow !== rowsFor) { rows.clear(); rowsFor = everyRow; }
    const wanted = [], shownIds = new Set();
    for (const job of visible) {
      shownIds.add(job.id);
      const key = rowKey(job); let row = rows.get(job.id);
      if (!row || row.key !== key) { row = { key, card: buildRow(job) }; rows.set(job.id, row); }
      wanted.push(row.card);
    }
    for (const id of rows.keys()) if (!shownIds.has(id)) rows.delete(id);
    // Rows that stay are only moved when their place changed; nothing else is touched.
    const keep = new Set(wanted);
    for (const child of [...box.children]) if (!keep.has(child)) child.remove();
    wanted.forEach((card, index) => { if (box.children[index] !== card) box.insertBefore(card, box.children[index] || null); });
  }
  renderSelection();
  if (focusedJob) $('jobs').querySelector(`[data-job-select="${focusedJob}"]`)?.focus({ preventScroll: true });
  if (focusedMove) $('jobs').querySelector(`[data-job-move="${focusedMove}"]`)?.focus({ preventScroll: true });
  if (focusedLocation) $('jobs').querySelector(`[data-job-location="${focusedLocation}"]`)?.focus({ preventScroll: true });
  if (focusedAction) $('jobs').querySelector(`[data-job-action="${focusedAction}"]`)?.focus({ preventScroll: true });
}
// The status ring: the same size and place in every state. It shows the progress as one SVG stroke (set when the row is built, which happens
// only when this download changed) and does the one thing that makes sense: pause, resume or retry. A finished or cancelled row keeps the
// ring as a quiet mark, so the column never changes.
const RING_LENGTH = +(2 * Math.PI * 15).toFixed(2);
function ringNode(job, view, run) {
  const action = canPause(job) ? 'pause' : canResume(job) ? 'resume' : canRetry(job) ? 'retry' : null;
  const node = el(action ? 'button' : 'span', `job-ring ${job.status}`);
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('class', 'ring'); svg.setAttribute('viewBox', '0 0 36 36'); svg.setAttribute('aria-hidden', 'true');
  const track = document.createElementNS(svg.namespaceURI, 'circle');
  for (const [name, value] of [['cx', 18], ['cy', 18], ['r', 15], ['class', 'ring-track']]) track.setAttribute(name, String(value));
  svg.append(track);
  const percent = job.status === 'completed' ? 100 : Math.max(0, Math.min(100, view.percent ?? 0));
  if (percent > 0) {
    const arc = document.createElementNS(svg.namespaceURI, 'circle');
    for (const [name, value] of [['cx', 18], ['cy', 18], ['r', 15], ['class', 'ring-arc'], ['stroke-dasharray', `${(RING_LENGTH * percent / 100).toFixed(2)} ${RING_LENGTH}`], ['transform', 'rotate(-90 18 18)']]) arc.setAttribute(name, String(value));
    svg.append(arc);
  }
  const glyph = action ? { pause: 'pause', resume: 'play', retry: 'reset' }[action] : job.status === 'completed' ? 'check' : job.status === 'failed' ? 'alert' : 'x';
  node.append(svg, icon(glyph));
  if (action) {
    const text = { pause: T('app.pause'), resume: T('app.resume'), retry: T('app.retryNow') }[action];
    node.type = 'button'; node.title = text; node.setAttribute('aria-label', `${text}: ${job.title === 'video' ? job.host : job.title}`);
    node.dataset.jobAction = `${job.id}-${action}`; node.disabled = queueBusy;
    node.addEventListener('click', () => run(action));
  } else { node.setAttribute('role', 'img'); node.setAttribute('aria-label', view.stage); node.title = view.stage; }
  return node;
}
// One row of the list, built from scratch (render() decides when a row needs it).
function buildRow(job) {
  {
    const view = progressView(job, fmt);
    const card = el('article', 'job'), top = el('div', 'job-top'), info = el('div', 'job-info');
    card.dataset.jobId = job.id; card.dataset.status = job.status;
    card.classList.toggle('job-selected', selected.has(job.id));
    card.classList.toggle('details-open', expandedJobs.has(job.id));
    const details = el('div', 'job-details'); details.id = `details-${job.id}`;
    // A row is one fixed-height block (name + thin bar). What used to be a second line (error, failed check, kept partial file, subtitle result
    // "none") lives in the row's details and shows in the Status badge as a small info mark; its full text is the tooltip.
    const dense = true, flags = [];
    const put = node => { details.append(node); flags.push(node.textContent); };
    const selectLabel = el('label', 'job-select'), checkbox = el('input');
    checkbox.type = 'checkbox'; checkbox.checked = selected.has(job.id); checkbox.disabled = queueBusy;
    checkbox.dataset.jobSelect = job.id; checkbox.setAttribute('aria-label', T('app.select.job', { name: job.title || job.host }));
    checkbox.addEventListener('click', event => {
      if (event.shiftKey && lastPicked && lastPicked !== job.id) { // the range between the last pick and this one, in the order shown
        const order = shownJobs().map(item => item.id), from = order.indexOf(lastPicked), to = order.indexOf(job.id);
        if (from >= 0 && to >= 0) for (const id of order.slice(Math.min(from, to), Math.max(from, to) + 1)) { if (checkbox.checked) selected.add(id); else selected.delete(id); }
        render(true);
      }
      lastPicked = job.id;
    });
    checkbox.addEventListener('change', () => {
      if (checkbox.checked) selected.add(job.id); else selected.delete(job.id);
      card.classList.toggle('job-selected', checkbox.checked); renderSelection();
    });
    selectLabel.append(checkbox);
    const handle = el('button', 'btn icon-only ghost reorder-handle');
    handle.type = 'button'; handle.dataset.jobMove = job.id; handle.append(icon('grip'));
    handle.title = reorderAllowed() ? T('app.drag.hint') : T('app.drag.blocked'); handle.setAttribute('aria-label', T('app.drag.aria', { name: job.title || job.host })); handle.disabled = queueBusy;
    handle.classList.toggle('reorder-off', !reorderAllowed());
    bindReorder(handle, job.id);
    const title = job.title === 'video' ? job.host : job.title;
    const sourceText = `${job.host} · ${job.engine === 'direct' ? T('app.kind.file') : T('app.kind.stream')}${job.formatLabel || job.media?.height ? ` · ${job.formatLabel || `${job.media.height}p`}` : ''}`;
    const titleNode = el('div', 'job-title', title); titleNode.dir = 'auto'; titleNode.title = `${title}\n${sourceText}`;
    const eta = job.progress?.etaSeconds;
    const etaText = Number.isFinite(eta) && eta > 0 ? `~${durationText(eta)}` : view.remaining ? job.progress?.etaReason === 'stalled' ? T('app.eta.waitingData') : job.progress?.etaReason === 'unknown-size' || job.progress?.etaReason === 'estimate-exceeded' ? T('app.eta.unknown') : T('app.eta.calculating') : '';
    // Under the name: the thin bar, the percentage and (in a narrow window, for every row at once) the speed and the time left.
    const sub = el('div', 'job-sub'), bar = el('span', 'job-bar');
    const showBar = view.percent !== null && job.status !== 'completed';
    if (showBar) {
      const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', '100%'); svg.setAttribute('height', '4'); svg.setAttribute('aria-hidden', 'true');
      const rect = document.createElementNS(svg.namespaceURI, 'rect'); rect.setAttribute('width', `${Math.max(0, Math.min(100, view.percent))}%`); rect.setAttribute('height', '4'); svg.append(rect); bar.append(svg);
    } else bar.classList.add('blank');
    // Only what the current layout shows is built (a row is rebuilt whenever the layout or a fold changes): one-line rows need the bar alone,
    // two-line rows (Normal, or any folded column) add the percentage, and folded columns bring their data under the name.
    const folds = effective.hidden.filter(id => !layout.hidden.includes(id)), twoLine = document.documentElement.dataset.appearance === 'normal' || folds.length > 0;
    sub.append(bar);
    if (twoLine) {
      sub.append(el('span', 'job-pct', showBar ? `${Math.floor(Math.max(0, Math.min(100, view.percent)))}%` : ''));
      if (folds.length) {
        const subSpeed = el('span', 'sub-speed', view.speed || ''), subEta = el('span', 'sub-eta', etaText), subAll = el('span', 'sub-all', [view.stage, view.size, view.speed, etaText].filter(Boolean).join(' · '));
        subSpeed.title = T('app.desc.speed', { value: view.speed || T('app.desc.noTransfer') }); subEta.title = view.remaining || view.stage; subAll.title = subAll.textContent;
        sub.append(subSpeed, subEta, subAll);
      }
    }
    info.append(titleNode); if (twoLine) info.append(sub); // one-line rows keep their progress in the size cell
    details.append(el('div', 'job-meta compact-source', `${title} · ${sourceText}`));
    const stage = view.stage;
    const stageNode = el('span', `job-state ${job.status}`, stage); stageNode.title = stage;
    const cells = [];
    for (const [name, text, description] of [['size', view.size, T('app.desc.size', { value: view.size })], ['speed', view.speed || '', T('app.desc.speed', { value: view.speed || T('app.desc.noTransfer') })], ['eta', etaText, view.remaining || stage]]) {
      const cell = el('span', `compact-cell compact-${name}`, text); if (name === 'size' && !twoLine) { // one-line rows: size text | small bar with its track | percentage, three fixed slots (empty slots keep rows without progress aligned)
        const dn = el('span', showBar ? 'dn-bar' : 'dn-bar blank');
        if (showBar) { const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg'); svg.setAttribute('width', '100%'); svg.setAttribute('height', '4'); svg.setAttribute('aria-hidden', 'true'); const rect = document.createElementNS(svg.namespaceURI, 'rect'); rect.setAttribute('width', `${Math.max(0, Math.min(100, view.percent))}%`); rect.setAttribute('height', '4'); svg.append(rect); dn.append(svg); }
        cell.replaceChildren(el('span', 'dn-text', text), dn, el('span', 'dn-pct', showBar ? `${Math.floor(Math.max(0, Math.min(100, view.percent)))}%` : ''));
      } cell.title = description; cell.setAttribute('aria-label', description); cells.push(cell);
    }
    const run = action => action === 'cancel' ? askCancel([job.id]) : runQueueCommand({ type: 'single', action, id: job.id });
    const ring = ringNode(job, view, run);
    // Three fixed action slots; a slot with nothing in it keeps its place. 1: the one action that fits the state, 2: the folder, 3: more.
    const actions = el('div', 'job-actions'), slots = [1, 2, 3].map(n => { const slot = el('span', 'slot'); slot.dataset.slot = String(n); actions.append(slot); return slot; });
    const slotButton = (slot, name, text, key, onClick, disabled = false) => {
      const button = el('button', 'btn icon-only ghost'); button.type = 'button'; button.title = text; button.setAttribute('aria-label', text); button.append(icon(name)); button.disabled = disabled;
      button.dataset.jobAction = `${job.id}-${key}`; button.addEventListener('click', onClick); slot.append(button); return button;
    };
    const openFile = async button => { button.disabled = true; try { await globalThis.hypernabDesktop.action('job-play', job.id); } catch (error) { queueMessage(error.message, true); } finally { button.disabled = false; } };
    if (job.status === 'failed') slotButton(slots[0], 'reset', T('app.retryNow'), 'retry-slot', () => run('retry'), queueBusy);
    else if (canCancel(job)) slotButton(slots[0], 'x', T('app.cancel'), 'cancel', () => run('cancel'), queueBusy);
    else if (globalThis.hypernabDesktop && canPlayFile(job)) { const play = slotButton(slots[0], 'play', T('app.play'), 'play', () => openFile(play)); }
    if (globalThis.hypernabDesktop) {
      const folder = slotButton(slots[1], 'folder', T('app.openLocation'), 'location', async () => {
        folder.disabled = true;
        try { await globalThis.hypernabDesktop.action('job-location', job.id); }
        catch { queueMessage(T('app.openLocation.failed'), true); }
        finally { folder.disabled = false; }
      });
      folder.dataset.jobLocation = job.id; delete folder.dataset.jobAction;
    }
    const toggleDetails = () => { if (expandedJobs.has(job.id)) expandedJobs.delete(job.id); else expandedJobs.add(job.id); card.classList.toggle('details-open', expandedJobs.has(job.id)); stageNode.setAttribute('aria-expanded', String(expandedJobs.has(job.id))); };
    const moreButton = slotButton(slots[2], 'more', T('app.more'), 'more', () => { const r = moreButton.getBoundingClientRect(); openRowMenu(job.id, r.right, r.bottom, moreButton); });
    moreButton.setAttribute('aria-haspopup', 'menu');
    card.addEventListener('contextmenu', event => {
      event.preventDefault();
      const from = event.target.closest?.('button') || null, r = from?.getBoundingClientRect();
      if (event.clientX === 0 && event.clientY === 0 && r) openRowMenu(job.id, r.left, r.bottom, from); else openRowMenu(job.id, event.clientX, event.clientY, from || moreButton);
    });
    top.append(handle, selectLabel, ring, info, ...cells, stageNode, actions);
    card.append(top);
    if (job.error) put(el('div', 'job-error', job.error));
    // Notes that are not errors (a different engine was used, a check was limited...) are a quiet info icon with a tooltip, not a line of
    // warning text under the row; the same text is in the row's details. Real errors stay as visible text.
    const notes = [job.notice, job.transfer?.resumeReason].filter(Boolean);
    const addNote = text => notes.push(text);
    if (job.verification) {
      const v = job.verification;
      const description = v.status === 'passed' ? `${v.level === 'format' ? T(v.sizeCompared ? 'app.verify.formatSize' : 'app.verify.format', { format: v.format }) : v.level === 'bytes' ? v.sizeCompared ? T('app.verify.size') : T('app.verify.output') : v.sizeCompared ? T('app.verify.sizeMedia') : T('app.verify.media')}${v.deep ? ` · ${T('app.verify.deep')}` : ''}${v.sha256 ? ` · ${T('app.verify.sha')}` : ''}`
        : v.status === 'limited' ? T('app.verify.limited') : v.status === 'failed' ? T('app.verify.failed') : v.status === 'paused' ? T('app.verify.paused') : T('app.verify.running');
      if (v.status === 'limited') addNote(description);
      else if (v.status === 'failed') put(el('div', `job-verification ${v.status}`, description));
      else details.append(el('div', `job-verification ${v.status}`, description));
    }
    if (job.status === 'cancelled') details.append(el('div', 'job-file', job.settling ? T('app.cancelled.settling') : T('app.cancelled.hint')));
    else if (['failed', 'interrupted'].includes(job.status) && !job.canClear) put(el('div', 'job-file', T('app.partial.kept')));
    if (job.status === 'paused' && (job.transfer?.method === 'single-http' || job.transfer?.resumeSupported === false)) addNote(T('app.paused.restart'));
    if (notes.length) {
      const text = notes.join(' ');
      flags.push(text); details.append(el('div', 'job-file', text)); // shown as the info mark in the status badge
    }
    if (['parallel-http', 'parallel-streams'].includes(job.transfer?.method) && job.transfer.connections) {
      const transferFacts = [`${TN(job.status === 'completed' ? 'app.transfer.connectionsMax' : 'app.transfer.connections', job.transfer.connections)} · ${T(job.transfer.method === 'parallel-streams' ? 'app.transfer.parallel' : 'app.transfer.http')}`];
      if (job.status === 'running' && job.transfer.targetConnections) transferFacts.push(`Hedef ${job.transfer.targetConnections}/${job.transfer.maxConnections || 8}`);
      if (job.transfer.resumedBytes) transferFacts.push(T('app.transfer.resumed', { size: fmt(job.transfer.resumedBytes) }));
      if (job.transfer.splits) transferFacts.push(TN('app.transfer.splits', job.transfer.splits));
      if (job.transfer.reductions) transferFacts.push(TN('app.transfer.reductions', job.transfer.reductions));
      if (job.status === 'completed' && job.transfer.averageSpeed) transferFacts.push(T('app.transfer.average', { speed: fmt(job.transfer.averageSpeed), seconds: Math.round(job.transfer.attemptElapsedSeconds ?? job.transfer.elapsedSeconds) }));
      if (job.transfer.reusedExisting) transferFacts.push(T('app.transfer.reused'));
      if (job.media) transferFacts.push(T(job.media.height ? (job.media.audio ? 'app.media.v.pa' : 'app.media.v.p') : (job.media.audio ? 'app.media.v.ma' : 'app.media.v.m'), { height: job.media.height }));
      details.append(el('div', 'job-file', transferFacts.join(' · ')));
    }
    if (reportable(job)) { const slot = el('div', 'report-slot'); slot.dataset.reportSlot = job.id; slot.append(report.button({ jobId: job.id })); details.append(slot); } // fixed place above the log lines: the same button for every failed or retrying row
    if (job.recovery?.length && expandedJobs.has(job.id)) {
      const eventNames = { resolve: T('app.ev.resolve'), 'source-refresh': T('app.ev.refresh'), 'probe-retry': T('app.ev.probe'), 'fast-selected': T('app.ev.fast'), 'hls-selected': T('app.ev.hls'), 'hls-retry': T('app.ev.hlsRetry'), 'native-selected': T('app.ev.native'), 'automatic-retry': T('app.ev.auto'), 'transfer-observed': T('app.ev.observed'), 'connection-limit': T('app.ev.limit') };
      const reasonNames = { network: T('app.why.network'), http: T('app.why.http'), incomplete: T('app.why.incomplete'), range: T('app.why.range'), 'source-refused': T('app.why.refused'), protocol: T('app.why.protocol') };
      for (const item of job.recovery.slice(-6)) {
        if (!eventNames[item.event]) continue;
        const facts = [eventNames[item.event], reasonNames[item.reason], item.status ? `HTTP ${item.status}` : null, item.delayMs ? T('app.ev.wait', { seconds: (item.delayMs / 1000).toLocaleString(LOCALE()) }) : null, item.event === 'transfer-observed' && Number.isFinite(item.elapsedMs) ? T('app.ev.after', { seconds: (item.elapsedMs / 1000).toLocaleString(LOCALE()) }) : null];
        details.append(el('div', 'job-file', facts.filter(Boolean).join(' · ')));
      }
    }
    if (job.subtitleResult) {
      const s = job.subtitleResult;
      const DS = globalThis.HypernabDS;
      let line;
      if (s.mode === 'none') line = el('div', 'job-file job-error', s.note);
      else {
        // Subtitles as language chips (code + name; the default one in the accent), then where they went: inside the video and/or next to it.
        line = el('div', 'job-file job-subs'); line.append(DS.icon(document, 'subtitle'), el('span', '', T('job.sub.title')));
        for (const track of s.tracks || []) { const base = String(track.lang || '').toLowerCase(); line.append(DS.chip(document, { code: /^[a-z]{2,3}$/.test(base) ? base : undefined, text: track.name, tone: track.default ? 'accent' : undefined })); }
        if (s.mode === 'embedded' || s.mode === 'embedded+sidecar') line.append(DS.badge(document, T('job.sub.embedded')));
        if (s.mode === 'sidecar' || s.mode === 'embedded+sidecar') { const side = DS.badge(document, T('job.sub.sidecar')); side.title = (s.files || []).join(', '); line.append(side); }
        if (s.note) line.append(el('span', '', s.note));
        if (s.encodingNote) line.append(el('span', '', T('job.sub.encoding')));
      }
      // The result of a download is worth seeing in the row itself, not only in the details.
      if (s.mode === 'none') put(line); else details.append(line);
    }
    if (job.file) details.append(el('div', 'job-file', job.directory ? `${job.directory}\\${job.file}` : job.file));
    if (flags.length) {
      const full = `${stage}: ${flags.join(' · ')}`;
      stageNode.classList.add('flagged'); stageNode.title = full; stageNode.tabIndex = 0; stageNode.setAttribute('role', 'button'); stageNode.setAttribute('aria-label', full); stageNode.setAttribute('aria-expanded', String(expandedJobs.has(job.id)));
      stageNode.append(icon('info'));
      stageNode.addEventListener('click', toggleDetails);
      stageNode.addEventListener('keydown', event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); toggleDetails(); } });
    }
    card.append(details);
    return card;
  }
}

async function commitOrder(ids, focusId) {
  if (queueBusy) return;
  queueBusy = true; render();
  try {
    await api('/api/queue/reorder', { method: 'POST', body: JSON.stringify({ ids }) });
    await Promise.all([refresh(), status()]);
    queueMessage(T('app.order.saved'));
  } catch (error) { queueMessage(error.message, true); }
  finally {
    queueBusy = false; render();
    $('jobs').querySelector(`[data-job-move="${focusId}"]`)?.focus({ preventScroll: true });
  }
}
function clearDropMarks() { $('jobs').querySelectorAll('.drop-before,.drop-after').forEach(row => row.classList.remove('drop-before', 'drop-after')); }
function updateDragTarget() {
  const drag = dragging;
  if (!drag?.moved) return;
  clearDropMarks(); drag.target = null;
  const rows = [...$('jobs').querySelectorAll('.job')].filter(row => row.dataset.jobId !== drag.id);
  if (!rows.length) return;
  const row = rows.find(row => drag.y < row.getBoundingClientRect().bottom) || rows.at(-1);
  const rect = row.getBoundingClientRect();
  drag.target = row.dataset.jobId; drag.before = drag.y < rect.top + rect.height / 2;
  row.classList.add(drag.before ? 'drop-before' : 'drop-after');
}
function finishDrag(cancelled = false) {
  const drag = dragging; if (!drag) return;
  dragging = null; cancelAnimationFrame(drag.frame); clearDropMarks();
  document.body.classList.remove('reordering');
  drag.handle.closest('.job')?.classList.remove('dragging');
  if (drag.handle.hasPointerCapture(drag.pointerId)) drag.handle.releasePointerCapture(drag.pointerId);
  if (!cancelled && drag.moved && drag.target) void commitOrder(moveVisible(jobs, filter, drag.id, drag.target, drag.before), drag.id);
  else render();
}
function bindReorder(handle, id) {
  handle.addEventListener('keydown', event => {
    if (!['ArrowUp', 'ArrowDown'].includes(event.key) || queueBusy || dragging) return;
    event.preventDefault();
    if (!reorderAllowed()) return queueMessage(T('app.order.blocked'), true);
    const visible = visibleJobs(jobs, filter), at = visible.findIndex(job => job.id === id), delta = event.key === 'ArrowUp' ? -1 : 1;
    const target = visible[at + delta];
    if (target) void commitOrder(moveVisible(jobs, filter, id, target.id, delta < 0), id);
  });
  handle.addEventListener('pointerdown', event => {
    if (event.button !== 0 || queueBusy || dragging) return;
    event.preventDefault(); handle.focus({ preventScroll: true });
    if (!reorderAllowed()) return queueMessage(T('app.order.blocked'), true);
    dragging = { id, handle, pointerId: event.pointerId, startY: event.clientY, y: event.clientY, moved: false, target: null, frame: null };
    handle.setPointerCapture(event.pointerId);
    const tick = () => {
      const drag = dragging; if (!drag) return;
      if (drag.moved) {
        // The list scrolls inside itself in the full-window layout; otherwise the page does.
        const list = $('job-list'), inner = list.scrollHeight > list.clientHeight + 1 && getComputedStyle(list).overflowY !== 'visible';
        const box = inner ? list.getBoundingClientRect() : { top: 0, bottom: window.innerHeight }, edge = 72;
        const delta = drag.y < box.top + edge ? -Math.min(16, (box.top + edge - drag.y) / 4) : drag.y > box.bottom - edge ? Math.min(16, (drag.y - box.bottom + edge) / 4) : 0;
        if (delta) { if (inner) list.scrollBy(0, delta); else window.scrollBy(0, delta); }
        updateDragTarget();
      }
      drag.frame = requestAnimationFrame(tick);
    };
    dragging.frame = requestAnimationFrame(tick);
  });
  handle.addEventListener('pointermove', event => {
    if (dragging?.handle !== handle || dragging.pointerId !== event.pointerId) return;
    dragging.y = event.clientY;
    if (!dragging.moved && Math.abs(event.clientY - dragging.startY) > 5) {
      dragging.moved = true; document.body.classList.add('reordering'); handle.closest('.job').classList.add('dragging');
    }
    updateDragTarget();
  });
  handle.addEventListener('pointerup', () => { if (dragging?.handle === handle) finishDrag(); });
  for (const event of ['pointercancel', 'lostpointercapture']) handle.addEventListener(event, () => { if (dragging?.handle === handle) finishDrag(true); });
}
document.addEventListener('keydown', event => { if (event.key === 'Escape' && dragging) { event.preventDefault(); finishDrag(true); } });
function queueMessage(text, error = false) { toast('queue-message', text, error); }
// One action bar for the whole list. With a selection its buttons act on the selection (the label says how many); without one they act on every
// download ("Pause all", "Remove finished"). A button that cannot do anything right now is dimmed.
function renderSelection() {
  const visible = shownJobs(), scope = selectedShown(), state = selectionState(jobs, visible, scope);
  $('select-all').checked = state.all; $('select-all').indeterminate = state.mixed;
  $('select-all').disabled = queueBusy || !visible.length;
  const hiddenSelected = selected.size - scope.size;
  $('selected-count').textContent = state.count ? `${T('app.selected.count', { n: state.count })}${hiddenSelected ? ` · ${T('app.selected.hidden', { n: hiddenSelected })}` : ''}` : '';
  $('deselect-all').disabled = queueBusy || !state.count; $('deselect-all').classList.toggle('idle', !state.count); // stays in its place
  const some = Boolean(state.count);
  // The words on the buttons never change (so nothing beside them moves): the count sits in a slot of its own and the full sentence
  // ("Pause all", "Pause (2)") is the accessible name. Without a selection the buttons act on every download and look quieter.
  $('list-buttons').dataset.selection = some ? 'some' : 'none';
  const set = (id, label, text, enabled, hint, n) => {
    const button = $(id); $(`${id}-label`).textContent = label; button.disabled = queueBusy || !enabled; button.title = hint || text; button.setAttribute('aria-label', text);
    button.querySelector('.cnt').textContent = n > 0 ? String(n) : '';
  };
  const counted = (key, n) => `${T(key)} (${n})`;
  set('act-pause', T('app.pause'), some ? (state.pause ? counted('app.pause', state.pause) : T('app.pause')) : T('app.pauseAll'), some ? state.pause > 0 : jobs.some(canPause), T('app.pauseAll.title'), some ? state.pause : 0);
  set('act-resume', T('app.resume'), some ? (state.resume ? counted('app.resume', state.resume) : T('app.resume')) : T('app.resumeAll'), some ? state.resume > 0 : jobs.some(canResume), T('app.resumeAll.title'), some ? state.resume : 0);
  // Always in its place; dimmed while there is nothing failed to try again (in the selection, or anywhere when nothing is selected).
  const retryable = some ? state.retry : jobs.filter(canRetry).length;
  const retryText = some ? counted('app.retryNow', state.retry) : counted('app.retryFailed', retryable);
  set('act-retry', T('app.retryNow'), retryText, retryable > 0, `${retryText}: ${T('app.retryFailed.title')}`, retryable);
  set('act-cancel', T('app.cancel'), some && state.cancel ? `${counted('app.cancel', state.cancel)}…` : T('app.cancel'), some && state.cancel > 0, some ? T('app.cancel') : T('app.act.cancelNeedsSelection'), some ? state.cancel : 0);
  set('act-clear', T('app.act.remove'), some ? (state.clear ? counted('app.act.remove', state.clear) : T('app.act.remove')) : T('app.act.removeFinished'), some ? state.clear > 0 : jobs.some(job => job.canClear), T('app.clear.title'), some ? state.clear : 0);
}
async function runQueueCommand(command) {
  if (queueBusy) return;
  queueBusy = true; render();
  try {
    let result;
    if (command.type === 'clear') result = await api('/api/queue/clear', { method: 'POST', body: JSON.stringify({ ids: command.ids }) });
    else if (command.type === 'single') result = await api(`/api/jobs/${command.id}/${command.action}`, { method: 'POST', body: '{}' });
    else result = await api('/api/queue/bulk', { method: 'POST', body: JSON.stringify({ action: command.action, ...(command.all ? { all: true } : { ids: command.ids }) }) });
    const nothing = { pause: T('app.none.pause'), resume: T('app.none.resume'), cancel: T('app.none.cancel'), retry: T('app.none.retry') };
    if (command.type === 'bulk' && command.all && !result.changed) queueMessage(nothing[command.action]);
    else if (command.type === 'clear') { for (const id of result.removedIds || []) selected.delete(id); offerUndo(result); }
    else queueMessage(command.action === 'retry' && command.type === 'single' ? T('app.retry.queued') : `${TN(`app.done.${command.action}`, result.changed ?? 1)}${result.skipped ? ` ${TN('app.done.skipped', result.skipped)}` : ''}`);
    await Promise.all([refresh(), status()]);
  } catch (error) { queueMessage(error.message, true); }
  finally { queueBusy = false; render(); }
}
// "Don't ask again": remembered per kind of action in this browser only; it never applies to cancelling several downloads at once.
const confirmKind = command => command.type === 'clear' ? 'clear' : 'cancel';
const skipKey = kind => `hypernab-skip-confirm-${kind}`;
const skipping = kind => { try { return localStorage.getItem(skipKey(kind)) === '1'; } catch { return false; } };
// One-time carry-over of the choice saved under the product's former name (HyperDown).
try { for (const kind of ['cancel', 'clear']) { const old = `hyperdown-skip-confirm-${kind}`; if (localStorage.getItem(old) === '1' && localStorage.getItem(skipKey(kind)) === null) localStorage.setItem(skipKey(kind), '1'); localStorage.removeItem(old); } } catch { /* storage unavailable */ }
function showResetConfirms() { const any = skipping('cancel') || skipping('clear'); $('reset-confirms').hidden = !any; $('reset-confirms').closest('.setting').hidden = !any; } // nothing to ask again: the whole row goes
const setLabel = (id, text) => { const button = $(id); (button.querySelector('span') || button).textContent = text; };
// options.always: the window is never skipped (several downloads); options.accept / options.back: the two buttons' words
function confirmQueue(command, title, text, options = {}) {
  if (queueBusy || $('queue-confirm').open) return;
  if (!options.always && skipping(confirmKind(command))) { runQueueCommand(command); return; }
  pendingQueueCommand = command;
  $('queue-confirm-title').textContent = title; $('queue-confirm-text').textContent = text; $('queue-confirm-skip').checked = false;
  $('queue-confirm-skip').closest('label').hidden = Boolean(options.always);
  setLabel('queue-confirm-accept', options.accept || T('app.confirm')); setLabel('queue-confirm-cancel', options.back || T('app.dismiss'));
  $('queue-confirm-accept').classList.toggle('danger', Boolean(options.danger)); $('queue-confirm-accept').classList.toggle('primary', !options.danger);
  $('queue-confirm-accept').querySelector('use')?.setAttribute('href', options.danger ? '#i-x' : '#i-check'); // a cancelling answer does not wear a tick
  $('queue-confirm').showModal(); $('queue-confirm-cancel').focus(); // the safe answer is the one that has the focus
}
$('queue-confirm-cancel').addEventListener('click', () => $('queue-confirm').close());
$('queue-confirm').addEventListener('close', () => { pendingQueueCommand = null; });
$('queue-confirm-accept').addEventListener('click', () => {
  const command = pendingQueueCommand; pendingQueueCommand = null; $('queue-confirm').close();
  if (command && $('queue-confirm-skip').checked && !$('queue-confirm-skip').closest('label').hidden) { try { localStorage.setItem(skipKey(confirmKind(command)), '1'); } catch { /* storage unavailable: just ask again next time */ } showResetConfirms(); }
  if (command) runQueueCommand(command);
});
$('reset-confirms').addEventListener('click', () => { try { localStorage.removeItem(skipKey('cancel')); localStorage.removeItem(skipKey('clear')); } catch { /* nothing stored */ } showResetConfirms(); });
showResetConfirms();
// Cancelling deletes half-written files, so it always asks; with several downloads it says how many and how much, and never offers "don't ask again".
function askCancel(ids) {
  const targets = jobs.filter(job => ids.includes(job.id) && canCancel(job));
  if (!targets.length) return;
  const n = targets.length;
  if (n === 1) { confirmQueue({ type: 'bulk', action: 'cancel', ids: [targets[0].id] }, T('app.confirm.cancel.title'), T('app.confirm.cancel.text'), { accept: T('app.confirm.cancelYes.one'), back: T('app.confirm.back'), danger: true }); return; }
  const bytes = targets.reduce((sum, job) => sum + (job.status === 'completed' ? 0 : Number(job.received) || 0), 0);
  confirmQueue({ type: 'bulk', action: 'cancel', ids: targets.map(job => job.id) }, T('app.confirm.cancelMany.title', { n }),
    bytes > 0 ? T('app.confirm.cancelMany.text', { n, size: fmt(bytes) }) : T('app.confirm.cancelMany.textNone', { n }),
    { always: true, accept: T('app.confirm.cancelYes.other', { n }), back: T('app.confirm.back'), danger: true });
}
// "Remove from the list" deletes nothing, so there is no question: a small notification offers "Undo" for a while (the engine keeps the records).
let undoTimer = null;
function hideUndo() { clearTimeout(undoTimer); $('undo-toast').hidden = true; $('undo-button').dataset.token = ''; }
function offerUndo(result) {
  if (!result.removed || !result.undoToken) { queueMessage(TN('app.cleared', result.removed)); return; }
  $('undo-text').textContent = TN('app.removed', result.removed); $('undo-button').dataset.token = result.undoToken; $('undo-toast').hidden = false;
  clearTimeout(undoTimer); undoTimer = setTimeout(hideUndo, 8000);
}
$('undo-button').addEventListener('click', async () => {
  const token = $('undo-button').dataset.token; if (!token || queueBusy) return;
  hideUndo();
  try { const result = await api('/api/queue/restore', { method: 'POST', body: JSON.stringify({ token }) }); queueMessage(TN('app.undo.done', result.restored)); await Promise.all([refresh(), status()]); }
  catch (error) { queueMessage(error.message, true); }
});
$('select-all').addEventListener('change', event => {
  for (const job of shownJobs()) { if (event.target.checked) selected.add(job.id); else selected.delete(job.id); }
  render();
});
$('deselect-all').addEventListener('click', () => { selected.clear(); render(); });
// the actions of the bar: on the selection when there is one, else on every download
const barIds = () => [...selectedShown()];
for (const action of ['pause', 'resume', 'retry']) $(`act-${action}`).addEventListener('click', () => runQueueCommand(selectedShown().size ? { type: 'bulk', action, ids: barIds() } : { type: 'bulk', action, all: true }));
$('act-cancel').addEventListener('click', () => askCancel(barIds()));
$('act-clear').addEventListener('click', () => {
  const scope = selectedShown(), ids = jobs.filter(job => job.canClear && (scope.size ? scope.has(job.id) : true)).map(job => job.id);
  if (ids.length) runQueueCommand({ type: 'clear', ids });
});
// "Select..." menu: replaces the selection with what matches (in the list as it is shown)
const SELECTORS = { all: () => true, none: () => false, completed: job => job.status === 'completed', failed: job => job.status === 'failed', paused: job => ['paused', 'interrupted'].includes(job.status), running: job => job.status === 'running' };
for (const button of document.querySelectorAll('[data-select]')) button.addEventListener('click', () => {
  selected.clear(); for (const job of shownJobs()) if (SELECTORS[button.dataset.select](job)) selected.add(job.id);
  $('select-menu').open = false; render(true);
});
document.addEventListener('click', event => { if ($('select-menu').open && !$('select-menu').contains(event.target)) $('select-menu').open = false; });
// keyboard: Ctrl+A selects what is shown, Escape clears the selection (never while typing or while a window is open)
document.addEventListener('keydown', event => {
  if (dragging || document.querySelector('dialog[open]') || $('view-downloads').hidden) return;
  const typing = event.target.closest?.('input:not([type=checkbox]), textarea, select, [contenteditable]');
  if ((event.ctrlKey || event.metaKey) && !event.shiftKey && !event.altKey && event.key.toLowerCase() === 'a' && !typing) {
    event.preventDefault(); for (const job of shownJobs()) selected.add(job.id); render(true);
  } else if (event.key === 'Escape' && !typing && selected.size) { selected.clear(); render(true); }
});
// ---------- Column layout: header, resize handles, visibility, focus view (saved in app settings) ----------
const sortableBy = { name: 'name', size: 'size', state: 'status' };
const defaultDir = { name: 'asc', size: 'desc', status: 'asc', date: 'desc', queue: 'asc' };
function buildHeader() {
  const head = $('job-columns'); head.replaceChildren(el('span'), el('span'), el('span'));
  for (const column of visibleColumns(effective)) {
    const cell = el('div', 'col-head'); cell.dataset.col = column.id; cell.setAttribute('role', 'columnheader');
    const key = sortableBy[column.id];
    if (key) {
      const button = el('button', 'col-sort'); button.type = 'button'; button.append(el('span', '', column.label));
      if (sortKey === key) { button.append(icon('sort')); button.lastChild.classList.add('sm', sortDir === 'asc' ? 'asc' : 'desc'); cell.setAttribute('aria-sort', sortDir === 'asc' ? 'ascending' : 'descending'); }
      button.title = T('app.col.sortBy', { name: column.label });
      // First click: natural direction; second: reverse; third: back to the real queue order.
      button.addEventListener('click', () => {
        if (sortKey !== key) setSort(key, defaultDir[key]);
        else if (sortDir === defaultDir[key]) setSort(key, sortDir === 'asc' ? 'desc' : 'asc');
        else setSort('queue', 'asc');
      });
      cell.append(button);
    } else cell.append(el('span', 'col-sort static', column.label));
    if (column.id !== 'name') { // the divider on the side that faces the name: dragging it toward the name widens the column
      const grip = el('span', 'col-resize'); grip.tabIndex = 0; grip.dataset.col = column.id;
      grip.setAttribute('role', 'separator'); grip.setAttribute('aria-orientation', 'vertical'); grip.setAttribute('aria-label', T('app.col.width', { name: column.label })); grip.title = T('app.col.gripHint');
      bindResize(grip, column.id); cell.append(grip);
    }
    head.append(cell);
  }
  head.append(el('span', 'col-actions', T('app.col.actions')));
  head.setAttribute('aria-hidden', 'false');
}
// `layout` is what the user saved; `effective` also folds Remaining / Speed / Size / Status into the line under the name when even the name
// cannot shrink any more (for every row at once, by the list width only). Nothing is dropped and the saved widths come back with the room.
let effective = layout;
let statusKey = '';
function measureStatus() { // the longest ordinary status of this language and text size, so the badge column never clips it
  const root = parseFloat(getComputedStyle(document.documentElement).fontSize) || 13, key = `${LOCALE()}|${root}`;
  if (key === statusKey) return; statusKey = key;
  const context = document.createElement('canvas').getContext('2d'); context.font = `${Math.max(12, Math.round(root * 0.92 * 10) / 10)}px ${getComputedStyle(document.body).fontFamily}`;
  const widest = Math.max(...['queued', 'held', 'downloading', 'pausing', 'paused', 'completed', 'failed', 'cancelled', 'interrupted'].map(phase => context.measureText(T(`app.phase.${phase}`)).width));
  setStatusMin(Math.ceil(widest) + 18);
}
function applyLayout({ rebuild = true } = {}) {
  const list = $('job-list'), width = list.clientWidth;
  measureStatus();
  const next = effectiveLayout(layout, width), changed = next.hidden.join() !== effective.hidden.join();
  effective = next; rebuild = rebuild || changed;
  list.style.setProperty('--job-columns', gridTemplate(effective));
  list.style.setProperty('--job-min', `${minimumWidth(effective)}px`);
  let folded = false;
  for (const column of COLUMNS) {
    const fold = effective.hidden.includes(column.id) && !layout.hidden.includes(column.id); folded ||= fold;
    list.classList.toggle(`hide-${column.id}`, effective.hidden.includes(column.id));
    list.classList.toggle(`fold-${column.id}`, fold); // folded, not switched off by the user
  }
  list.classList.toggle('folded', folded);
  $('layout-mode').textContent = T('app.layout.auto');
  document.documentElement.dataset.focus = layout.focus ? 'on' : 'off';
  $('focus-toggle').setAttribute('aria-pressed', String(layout.focus));
  $('focus-toggle').title = layout.focus ? T('app.focus.exit') : T('app.focus.title');
  for (const box of document.querySelectorAll('[data-col]')) if (box.matches('input')) box.checked = !layout.hidden.includes(box.dataset.col);
  if (rebuild) buildHeader();
  if (changed && $('jobs').childElementCount) render(); // a fold started or ended: the rows are rebuilt for it now, not at the next poll
  for (const grip of $('job-columns').querySelectorAll('.col-resize')) {
    const id = grip.dataset.col, column = COLUMNS.find(c => c.id === id);
    grip.setAttribute('aria-valuemin', String(columnMin(id))); grip.setAttribute('aria-valuemax', String(column.max)); grip.setAttribute('aria-valuenow', String(columnWidth(layout, id)));
  }
}
async function saveLayout() {
  clearTimeout(layoutTimer); layoutTimer = null; layoutPending = true;
  try { await api('/api/settings', { method: 'POST', body: JSON.stringify({ listLayout: layout }) }); }
  catch (error) { queueMessage(error.message, true); }
  finally { layoutPending = false; }
}
const saveLayoutSoon = () => { clearTimeout(layoutTimer); layoutTimer = setTimeout(saveLayout, 400); };
const changeLayout = (next, save = true) => { layout = normalizeLayout(next); applyLayout({ rebuild: false }); if (save) void saveLayout(); };
// Other tabs / a restart: take the saved layout unless this window is in the middle of changing it.
globalThis.HypernabLayoutSync = value => {
  if (resizing || layoutPending || layoutTimer) return;
  const next = normalizeLayout(value);
  if (!sameLayout(next, layout)) { layout = next; applyLayout(); }
};
// ---- dragging a divider: one width for the header AND every row (one shared template); the name gives way, saved widths survive resizing
let resizing = null;
const rtl = () => document.documentElement.dir === 'rtl';
function setWidth(id, width, save, cap = Infinity) {
  const widths = { ...layout.widths, [id]: Math.min(clampWidth(id, width), Math.max(columnMin(id), cap)) };
  layout = normalizeLayout({ ...layout, widths }); applyLayout({ rebuild: false }); if (save) saveLayoutSoon();
}
// how much wider this column may get before the name would have to go below its minimum (the saved widths of the others are never touched)
const slackFor = id => Math.max(0, $('job-list').clientWidth - minimumWidth({ ...layout, hidden: effective.hidden })) + columnWidth(layout, id);
function resetWidth(id) { const widths = { ...layout.widths }; delete widths[id]; changeLayout({ ...layout, widths }); }
function bindResize(grip, id) {
  grip.addEventListener('pointerdown', event => {
    if (event.button !== 0 || resizing) return;
    event.preventDefault(); event.stopPropagation(); grip.focus({ preventScroll: true });
    resizing = { id, grip, pointerId: event.pointerId, startX: event.clientX, startWidth: columnWidth(layout, id), before: layout, cap: slackFor(id) };
    grip.setPointerCapture(event.pointerId); document.body.classList.add('col-resizing');
  });
  grip.addEventListener('pointermove', event => {
    if (resizing?.grip !== grip || resizing.pointerId !== event.pointerId) return;
    setWidth(id, resizing.startWidth + (rtl() ? 1 : -1) * (event.clientX - resizing.startX), false, resizing.cap);
  });
  const finish = cancelled => {
    if (resizing?.grip !== grip) return;
    const { before } = resizing; resizing = null; document.body.classList.remove('col-resizing');
    if (cancelled) { layout = before; applyLayout({ rebuild: false }); } else void saveLayout();
  };
  grip.addEventListener('pointerup', () => finish(false));
  for (const name of ['pointercancel', 'lostpointercapture']) grip.addEventListener(name, () => finish(true));
  grip.addEventListener('dblclick', event => { event.preventDefault(); resetWidth(id); });
  grip.addEventListener('keydown', event => {
    const step = event.shiftKey ? 40 : 10;
    if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') { event.preventDefault(); const toward = (event.key === 'ArrowLeft') === !rtl(); setWidth(id, columnWidth(layout, id) + (toward ? step : -step), true, slackFor(id)); }
    else if (event.key === 'Home' || event.key === 'Enter') { event.preventDefault(); resetWidth(id); }
  });
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && resizing) { event.preventDefault(); const { grip, before } = resizing; resizing = null; document.body.classList.remove('col-resizing'); layout = before; applyLayout({ rebuild: false }); grip.blur(); }
});
for (const box of document.querySelectorAll('input[data-col]')) box.addEventListener('change', () => {
  const hidden = box.checked ? layout.hidden.filter(id => id !== box.dataset.col) : [...layout.hidden, box.dataset.col];
  changeLayout({ ...layout, hidden }); buildHeader(); applyLayout({ rebuild: false });
});
// Fit to this window: automatic distribution (Name takes the room); hidden columns stay hidden.
$('layout-fit').addEventListener('click', () => { changeLayout({ ...layout, widths: {} }); applyLayout(); }); // "Reset column widths"
$('layout-reset').addEventListener('click', () => { changeLayout({ widths: {}, hidden: [], focus: layout.focus }); applyLayout(); });
$('focus-toggle').addEventListener('click', () => changeLayout({ ...layout, focus: !layout.focus }));
// ---------- Search (Ctrl+F) and visual sort ----------
function renderListNotice(shown, total) {
  const notes = [];
  if (search.trim()) notes.push(T('app.showing', { shown, total }));
  if (sortKey !== 'queue') notes.push(T('app.sortNote', { label: sortLabels[sortKey], direction: sortDir === 'asc' ? T('app.asc') : T('app.descending') }));
  if (notes.length) notes.push(T('app.viewOnly'));
  $('list-notice').textContent = notes.join(' · '); // the line keeps its place (empty) so nothing below it moves
}
function setSort(key, dir) {
  sortKey = key; sortDir = dir;
  $('list-sort').value = key; for (const id of ['sort-direction', 'sort-reset']) { $(id).classList.toggle('idle', key === 'queue'); $(id).disabled = key === 'queue'; } // always in place, quiet while the list is in its real order
  $('sort-direction').setAttribute('aria-label', T('app.sort.direction.label', { direction: dir === 'asc' ? T('app.asc') : T('app.descending') }));
  $('sort-direction').querySelector('svg').classList.toggle('flip', dir === 'asc');
  buildHeader(); applyLayout({ rebuild: false }); render();
}
$('list-sort').addEventListener('change', () => setSort($('list-sort').value, defaultDir[$('list-sort').value]));
$('sort-direction').addEventListener('click', () => setSort(sortKey, sortDir === 'asc' ? 'desc' : 'asc'));
$('sort-reset').addEventListener('click', () => { setSort('queue', 'asc'); queueMessage(T('app.sort.reset.done')); });
$('list-search').addEventListener('input', () => { search = $('list-search').value; render(); });
$('list-search').addEventListener('keydown', event => {
  if (event.key !== 'Escape') return;
  event.preventDefault(); event.stopPropagation();
  if ($('list-search').value) { $('list-search').value = ''; search = ''; render(); } else $('list-search').blur();
});
document.addEventListener('keydown', event => {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f') return;
  if ($('view-downloads').hidden || document.querySelector('dialog[open]')) return;
  event.preventDefault(); $('list-search').focus(); $('list-search').select();
});
// ---------- Row menu: right click, Shift+F10 / Menu key, or the ⋯ button ----------
let menuJob = null;
function closeRowMenu(restore = true) {
  const id = menuJob; menuJob = null; $('row-menu').hidden = true; $('row-menu').replaceChildren();
  if (restore && id) $('jobs').querySelector(`[data-job-action="${id}-more"]`)?.focus({ preventScroll: true });
}
async function copyText(text, what) {
  try { await navigator.clipboard.writeText(text); queueMessage(T(what)); }
  catch { queueMessage(T('app.clipboard.denied'), true); }
}
function openRowMenu(id, x, y) {
  const job = jobs.find(item => item.id === id); if (!job) return;
  closeRowMenu(false); menuJob = id;
  const menu = $('row-menu'), title = job.title === 'video' ? job.host : job.title;
  const item = (name, label, run, disabled = false) => {
    const button = el('button', 'menu-item'); button.type = 'button'; button.setAttribute('role', 'menuitem'); button.disabled = disabled;
    button.append(icon(name), el('span', '', label)); button.addEventListener('click', () => { closeRowMenu(); void run(); }); menu.append(button);
  };
  if (globalThis.hypernabDesktop) item('folder', T('app.openLocation'), async () => { try { await globalThis.hypernabDesktop.action('job-location', id); } catch { queueMessage(T('app.openLocation.failed'), true); } });
  if (globalThis.hypernabDesktop && canPlayFile(job)) item('play', T('app.play'), async () => { try { await globalThis.hypernabDesktop.action('job-play', id); } catch (error) { queueMessage(error.message, true); } });
  item('copy', T('app.copyName'), () => copyText(title, 'app.copied.name'));
  if (job.file) item('copy', T('app.copyPath'), () => copyText(job.directory ? `${job.directory}\\${job.file}` : job.file, 'app.copied.path'));
  if (canPause(job)) item('pause', T('app.pause'), () => runQueueCommand({ type: 'single', action: 'pause', id }), queueBusy);
  if (canResume(job)) item('play', T('app.resume'), () => runQueueCommand({ type: 'single', action: 'resume', id }), queueBusy);
  if (['failed', 'cancelled'].includes(job.status)) item('reset', T('app.retryNow'), () => runQueueCommand({ type: 'single', action: 'retry', id }), queueBusy);
  if (canCancel(job)) item('x', T('app.cancelIt'), () => askCancel([id]), queueBusy);
  item('chevron', expandedJobs.has(id) ? T('app.details.hide') : T('app.details.show'), () => { if (expandedJobs.has(id)) expandedJobs.delete(id); else expandedJobs.add(id); render(); });
  menu.hidden = false;
  const box = menu.getBoundingClientRect();
  menu.style.setProperty('left', `${Math.max(4, Math.min(x, window.innerWidth - box.width - 4))}px`);
  menu.style.setProperty('top', `${Math.max(4, Math.min(y, window.innerHeight - box.height - 4))}px`);
  menu.querySelector('button:not(:disabled)')?.focus();
}
$('row-menu').addEventListener('keydown', event => {
  const items = [...$('row-menu').querySelectorAll('button:not(:disabled)')], at = items.indexOf(document.activeElement);
  if (event.key === 'Escape') { event.preventDefault(); closeRowMenu(); }
  else if (event.key === 'Tab') closeRowMenu(false);
  else if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
    event.preventDefault();
    items[event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (at + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  }
});
document.addEventListener('pointerdown', event => { if (menuJob && !event.target.closest('#row-menu')) closeRowMenu(false); }, true);
$('job-list').addEventListener('scroll', () => { if (menuJob) closeRowMenu(false); });
window.addEventListener('resize', () => { if (menuJob) closeRowMenu(false); });
window.addEventListener('blur', () => { if (menuJob) closeRowMenu(false); });
// ---------- Possible duplicate: same source and same quality already in the list ----------
const duplicateStatus = { running: T('app.dupe.s.running'), queued: T('app.dupe.s.queued'), held: T('app.dupe.s.held'), paused: T('app.dupe.s.paused'), interrupted: T('app.dupe.s.interrupted'), completed: T('app.dupe.s.completed') };
let duplicateAsk = null;
function showDuplicate(duplicates, mode) {
  duplicateAsk = { ids: duplicates.map(item => item.id), mode };
  const lines = duplicates.slice(-3).map(item => `• ${item.title === 'video' ? T('app.untitled') : item.title}${item.formatLabel ? ` · ${item.formatLabel}` : ''} — ${duplicateStatus[item.status] || item.status}`);
  $('duplicate-text').textContent = T('app.dupe.text', { lines: lines.join('\n') });
  $('duplicate-dialog').showModal(); $('duplicate-show').focus();
}
$('duplicate-cancel').addEventListener('click', () => { duplicateAsk = null; $('duplicate-dialog').close(); });
$('duplicate-show').addEventListener('click', () => {
  const ids = duplicateAsk?.ids || []; duplicateAsk = null; $('duplicate-dialog').close();
  filter = 'all'; document.querySelectorAll('[data-filter]').forEach(item => item.classList.toggle('active', item.dataset.filter === 'all'));
  search = ''; $('list-search').value = ''; setSort('queue', 'asc');
  const row = $('jobs').querySelector(`[data-job-id="${ids.at(-1)}"]`);
  if (row) { row.scrollIntoView({ block: 'center' }); row.classList.add('job-new'); setTimeout(() => row.classList.remove('job-new'), 2500); }
});
$('duplicate-accept').addEventListener('click', () => { const mode = duplicateAsk?.mode; duplicateAsk = null; $('duplicate-dialog').close(); if (mode) void submitPending(mode, true); });
// ---- Several links at once (a dialog; the engine does the work and says what it added, skipped and could not add) ----
const MAX_LINKS = 100;
const linksIn = text => [...new Set((String(text).match(/https?:\/\/[^\s<>"'`]+/gi) || []).map(link => link.replace(/[),.;]+$/, '')))];
function bulkState() {
  const count = linksIn($('bulk-text').value).length, tooMany = count > MAX_LINKS;
  $('bulk-count').textContent = tooMany ? T('app.bulk.tooMany', { max: MAX_LINKS }) : count ? TN('app.bulk.count', count) : T('app.bulk.none');
  for (const id of ['bulk-now', 'bulk-later']) $(id).disabled = !count || tooMany;
}
function openBulk(text = '') { $('bulk-text').value = text; bulkState(); $('bulk-dialog').showModal(); $('bulk-text').focus(); }
$('open-bulk').addEventListener('click', () => openBulk());
$('bulk-text').addEventListener('input', bulkState);
$('bulk-cancel').addEventListener('click', () => $('bulk-dialog').close());
async function submitBulk(mode) {
  const urls = linksIn($('bulk-text').value); if (!urls.length || urls.length > MAX_LINKS) return;
  for (const id of ['bulk-now', 'bulk-later']) $(id).disabled = true;
  message(T('app.bulk.working')); $('bulk-dialog').close();
  try {
    const result = await api('/api/links/add', { method: 'POST', body: JSON.stringify({ urls, start: mode }), signal: AbortSignal.timeout(300000) });
    const parts = [result.added ? TN('app.bulk.added', result.added) : T('app.bulk.nothingAdded'), result.skipped ? T('app.playlist.skippedPart', { n: result.skipped }) : '', result.failed ? T('app.playlist.failedPart', { n: result.failed }) : '', result.full ? T('app.playlist.fullPart') : ''];
    message(`${parts.join('')}${result.added && mode === 'queue' ? T('app.playlist.afterAdd') : '.'}${result.errors?.[0] ? ` ${result.errors[0]}` : ''}`, result.full || (!result.added && result.failed > 0), result.failed && result.attemptId ? report.button({ attemptId: result.attemptId }) : null);
    await refresh();
  } catch (error) { message(error.message, true, reportAction(error)); }
}
// Links the desktop app found in the clipboard (only when the user turned that on): a quiet strip; "Add" opens the same dialog, filled in.
let clipLinks = [];
const hostOf = link => { try { return new URL(link).hostname.replace(/^www\./, ''); } catch { return ''; } };
function showClipboard(links) {
  if (!links.length || $('bulk-dialog').open) return;
  clipLinks = links; $('clip-text').textContent = TN('app.clip.found', links.length, { host: hostOf(links[0]) }); $('clip-banner').hidden = false;
}
globalThis.hypernabDesktop?.onClipboard?.(showClipboard);
$('clip-dismiss').addEventListener('click', () => { $('clip-banner').hidden = true; });
$('clip-add').addEventListener('click', () => { $('clip-banner').hidden = true; openBulk(clipLinks.join('\n')); });
$('bulk-now').addEventListener('click', () => void submitBulk('now'));
$('bulk-later').addEventListener('click', () => void submitBulk('queue'));
async function refresh() {
  jobs = await api('/api/jobs');
  const known = new Set(jobs.map(job => job.id));
  for (const id of selected) if (!known.has(id)) selected.delete(id);
  for (const id of expandedJobs) if (!known.has(id)) expandedJobs.delete(id);
  render();
  $('connection').textContent = T('app.connected');
}
// The engine removes unneeded set-aside parts of finished downloads by itself. What a clean-up freed is announced once, quietly (never for 0 bytes).
const shownCleanups = new Set();
function showCleanup(cleanup) {
  if (!cleanup?.id || !(cleanup.bytes > 0) || shownCleanups.has(cleanup.id)) return;
  shownCleanups.add(cleanup.id);
  message(T('app.cleanup.done', { size: fmt(cleanup.bytes) }));
  api('/api/cleanup-notice/ack', { method: 'POST', body: JSON.stringify({ id: cleanup.id }) }).catch(() => { shownCleanups.delete(cleanup.id); });
}
async function status() {
  const info = await api('/api/status');
  renderSelection();
  for (const [id, enabled] of [['ytdlp-state', info.ytDlp], ['ffmpeg-state', info.ffmpeg]]) {
    $(id).textContent = enabled ? T('app.ready') : T('app.notInstalled'); $(id).className = `badge${enabled ? ' ok' : ''}`;
  }
  $('dir-current').textContent = info.directory; $('dir-current').title = info.directory;
  if (document.activeElement !== $('dir-input')) $('dir-input').value = info.directory;
  renderLimit(info.queue);
  advanced.render(info.queue);
  showCleanup(info.queue?.cleanup);
  await advanced.poll();
}
$('download-form').addEventListener('submit', async event => {
  event.preventDefault(); $('add-button').disabled = true;
  try {
    pending = null; $('preview').hidden = true; message(T('app.preview.loading'));
    const input = { url: $('url').value.trim(), title: $('title').value, engine: $('engine').value };
    const info = await api('/api/inspect', { method: 'POST', body: JSON.stringify(input), signal: AbortSignal.timeout(135000) });
    // Ignore a stale response if the user changed URL/motor while inspecting.
    if (input.url !== $('url').value.trim() || input.engine !== $('engine').value) return message(T('app.link.changed'));
    // A page captured through the browser is downloaded from the media request the player made, with its referer.
    pending = info.resolved ? { ...input, ...info.resolved } : input; inspected = info;
    renderQuality(info);
    if (!$('title').value) { $('title').value = info.title; autoTitle = info.title; }
    $('preview-title').textContent = info.title;
    const duration = info.duration ? T('app.duration.ms', { m: Math.floor(info.duration / 60), s: Math.round(info.duration % 60) }) : T('app.duration.unknown');
    // With a quality list, format and size belong to the selected option below; the source's own default pick would contradict it.
    $('preview-facts').textContent = info.options?.length
      ? [duration, T('app.resolutions', { list: info.heights.map(n => `${n}p`).join(', ') })].join(' · ')
      : [info.extension?.toUpperCase() || T('app.format.unknown'), info.filesize ? (info.estimatedSize ? T('app.sizeApprox', { size: fmt(info.filesize) }) : fmt(info.filesize)) : T('app.size.unknown'), duration, info.heights?.length ? info.heights.map(n => `${n}p`).join(', ') : T('app.resolution.unknown'), info.etaSeconds > 0 ? T('app.eta.estimate', { time: durationText(info.etaSeconds) }) : T('app.eta.none')].join(' · ');
    $('preview-warning').textContent = info.warning || '';
    $('preview').hidden = false; message(info.options?.length ? T('app.preview.ready') : T('app.preview.check'));
  } catch (error) {
    // A series / playlist address: offer its videos instead of an error.
    if (/oynatma listesi/.test(error.message) && $('engine').value !== 'direct') { try { await showPlaylist(); } catch (inner) { message(inner.message, true); } }
    else message(error.message, true, reportAction(error));
  } finally { $('add-button').disabled = false; }
});
// A link dragged from the browser onto the window fills the address and starts the look-up (nothing downloads until the user chooses).
document.addEventListener('dragover', event => { if ([...(event.dataTransfer?.types || [])].some(type => ['text/uri-list', 'text/plain'].includes(type))) event.preventDefault(); });
document.addEventListener('drop', event => {
  const text = (event.dataTransfer?.getData('text/uri-list') || event.dataTransfer?.getData('text/plain') || '').split(/\r?\n/).find(line => /^https?:\/\/\S+$/i.test(line.trim()));
  if (!text || $('view-downloads').hidden) return;
  event.preventDefault(); $('url').value = text.trim(); $('url').dispatchEvent(new Event('input')); $('download-form').requestSubmit();
});
// ---- Series / playlist: choose videos, they join the waiting queue named "Dizi - S01E03 - Başlık" ----
let playlist = null;
function hidePlaylist() { playlist = null; $('playlist').hidden = true; $('playlist-items').replaceChildren(); }
function playlistCount() {
  const count = playlist ? [...$('playlist-items').querySelectorAll('input:checked')].length : 0;
  $('playlist-add').disabled = !count; $('playlist-add').querySelector('span').textContent = count ? TN('app.playlist.addCount', count) : T('app.addSelected');
  const boxes = [...$('playlist-items').querySelectorAll('input')]; $('playlist-all').checked = boxes.length > 0 && boxes.every(box => box.checked); $('playlist-all').indeterminate = count > 0 && !$('playlist-all').checked;
}
async function showPlaylist() {
  message(T('app.playlist.loading'));
  const url = $('url').value.trim();
  const list = await api('/api/playlist', { method: 'POST', body: JSON.stringify({ url }), signal: AbortSignal.timeout(100000) });
  if (url !== $('url').value.trim()) return message(T('app.link.changed'));
  if (!list.entries.length) throw new Error(T('app.playlist.none'));
  playlist = { url, ...list };
  $('playlist-title').textContent = list.title;
  $('playlist-facts').textContent = T('app.playlist.facts', { count: `${list.entries.length}${list.more ? '+' : ''}` });
  const rows = list.entries.map((entry, at) => {
    const row = el('label', 'playlist-row'), box = el('input'); box.type = 'checkbox'; box.checked = !entry.duplicate; box.dataset.at = String(at);
    box.addEventListener('change', playlistCount);
    const minutes = entry.duration ? ` · ${Math.max(1, Math.round(entry.duration / 60))} dk` : '';
    row.append(box, el('span', 'playlist-name', entry.name), el('span', 'muted-text', entry.duplicate ? 'zaten listede' : minutes.slice(3)));
    row.title = entry.title; return row;
  });
  $('playlist-items').replaceChildren(...rows); $('preview').hidden = true; $('playlist').hidden = false; playlistCount();
  message(T('app.playlist.found', { n: list.entries.length }));
}
$('playlist-all').addEventListener('change', () => { for (const box of $('playlist-items').querySelectorAll('input')) box.checked = $('playlist-all').checked; playlistCount(); });
$('playlist-close').addEventListener('click', hidePlaylist);
$('playlist-add').addEventListener('click', async () => {
  if (!playlist) return;
  const chosen = [...$('playlist-items').querySelectorAll('input:checked')].map(box => playlist.entries[Number(box.dataset.at)]);
  $('playlist-add').disabled = true;
  try {
    const result = await api('/api/playlist/add', { method: 'POST', body: JSON.stringify({ title: playlist.title, url: playlist.url, total: playlist.entries.length, entries: chosen.map(entry => ({ index: entry.index, title: entry.title, url: entry.url })), allowDuplicates: true }) });
    hidePlaylist(); $('url').value = '';
    message(`${TN('app.playlist.added', result.added)}${result.skipped ? T('app.playlist.skippedPart', { n: result.skipped }) : ''}${result.failed ? T('app.playlist.failedPart', { n: result.failed }) : ''}${result.full ? T('app.playlist.fullPart') : ''}${T('app.playlist.afterAdd')}`, result.full || (!result.added && result.failed));
    await Promise.all([refresh(), status()]);
  } catch (error) { message(error.message, true); playlistCount(); }
});
// Two explicit choices: download at once (no limit) or add to the waiting list (run later with "Kuyruğu başlat").
async function submitPending(mode, confirmedDuplicate = false) {
  if (!pending) return;
  $('confirm-download').disabled = $('queue-download').disabled = true;
  try {
    const chosen = inspected?.options?.length ? $('format').value : undefined;
    if (!confirmedDuplicate) {
      // A failed check must never block the download itself.
      const found = await api('/api/duplicates', { method: 'POST', body: JSON.stringify({ url: pending.url, formatId: chosen }) }).catch(() => ({ duplicates: [] }));
      if (found.duplicates?.length) return showDuplicate(found.duplicates, mode);
    }
    const added = await api('/api/jobs', { method: 'POST', body: JSON.stringify({ ...pending, title: $('title').value, quality: 'best', start: mode, formatId: chosen, deepVerify: $('deep-verify').checked, expectedSha256: $('expected-sha256').value.trim() || null }) });
    pending = null; inspected = null; autoTitle = ''; $('preview').hidden = true; $('url').value = ''; $('title').value = '';
    message(mode === 'queue' ? T('app.added.later') : T('app.started'));
    await Promise.all([refresh(), status()]);
    // New rows go to the bottom of the list: bring the new one into view and mark it for a moment.
    const row = $('jobs').querySelector(`[data-job-id="${added.id}"]`);
    if (row) { row.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); row.classList.add('job-new'); setTimeout(() => row.classList.remove('job-new'), 2500); }
  } catch (error) { message(error.message, true, reportAction(error)); } finally { $('confirm-download').disabled = $('queue-download').disabled = false; }
}
$('confirm-download').addEventListener('click', () => submitPending('now'));
$('queue-download').addEventListener('click', () => submitPending('queue'));
// How many downloads run at the same time: one model shared with the tray panel (queue-limit.js).
async function queueCall(route, body) {
  try { await api(route, { method: 'POST', body: JSON.stringify(body || {}) }); await Promise.all([refresh(), status()]); }
  catch (error) { queueMessage(error.message, true); status().catch(() => {}); }
}
const queueLimit = setupQueueLimit({ send: body => queueCall('/api/settings', body) });
const renderLimit = queueLimit.render;
const sizeText = option => option.filesize ? (option.sizeKind === 'exact' ? fmt(option.filesize) : T('app.sizeApprox', { size: fmt(option.filesize) })) : T('app.size.unknown');
const audioText = { included: T('app.audio.included'), merged: T('app.audio.merged'), none: T('app.audio.none') };
function renderQuality(info) {
  const options = info.options || [], select = $('format');
  select.replaceChildren();
  const main = options.filter(option => option.recommended !== false), more = options.filter(option => option.recommended === false);
  const fill = (parent, list) => {
    for (const option of list) {
      const item = document.createElement('option');
      item.value = option.id; item.textContent = `${option.label} · ${sizeText(option)}`; // textContent: never markup
      parent.append(item);
    }
  };
  fill(select, main);
  if (more.length) { const group = document.createElement('optgroup'); group.label = T('app.formats.other'); fill(group, more); select.append(group); }
  if (options.length) select.value = info.defaultOptionId;
  $('quality-picker').hidden = !options.length;
  $('quality-count').textContent = options.length ? `(${TN('app.options.count', main.length)}${more.length ? ` + ${T('app.options.extra', { n: more.length })}` : ''})` : '';
  const note = info.qualityNote || (options.length ? '' : T('app.options.none'));
  $('quality-note').textContent = note; $('quality-note').hidden = !note;
  renderFormatDetails();
}
function renderFormatDetails() {
  const option = inspected?.options?.find(item => item.id === $('format').value);
  $('format-details').textContent = option
     ? [audioText[option.audio], T('app.container', { ext: option.ext.toUpperCase() }), option.fps ? `${option.fps} FPS` : null, sizeText(option), option.etaSeconds > 0 ? T('app.eta.estimate', { time: durationText(option.etaSeconds) }) : T('app.eta.none'), option.id === inspected.defaultOptionId ? T('app.defaultChoice') : null].filter(Boolean).join(' · ')
    : '';
}
$('format').addEventListener('change', renderFormatDetails);
function clearPreview() {
  pending = null; inspected = null; $('preview').hidden = true;
  if ($('title').value === autoTitle) $('title').value = '';
  autoTitle = '';
}
$('close-preview').addEventListener('click', clearPreview);
$('url').addEventListener('input', clearPreview);
$('engine').addEventListener('change', clearPreview);
$('open-attempts').addEventListener('click', () => void report.openAttempts());
$('copy-token').addEventListener('click', async () => {
  try { await navigator.clipboard.writeText(token); $('copy-token').replaceChildren(icon('check'), el('span', '', T('app.key.copied'))); }
  catch { message(T('app.clipboard.denied'), true); }
});
document.querySelectorAll('[data-filter]').forEach(button => button.addEventListener('click', () => {
  filter = button.dataset.filter;
  document.querySelectorAll('[data-filter]').forEach(item => item.classList.toggle('active', item === button)); render();
}));
async function init() {
  try {
    const response = await fetch('/api/bootstrap'); if (!response.ok) throw new Error(T('app.err.connect'));
    ({ token } = await response.json()); await Promise.all([refresh(), status()]);
  } catch (error) { message(error.message, true); }
}
applyLayout();
new ResizeObserver(() => { if (!resizing) applyLayout({ rebuild: false }); }).observe($('job-list'));
// the ring column is 28 px in the one-line layouts and 36 px in Normal: a layout or text-size change re-reads the grid at once
new MutationObserver(() => applyLayout({ rebuild: false })).observe(document.documentElement, { attributes: true, attributeFilter: ['data-appearance', 'data-text-size'] });
await init();
let refreshing = false;
// A hidden window (minimised, tray) does not poll or redraw; it catches up the moment it is shown again.
const poll = async () => {
  if (refreshing || !token || document.hidden) return; refreshing = true;
  try { await Promise.all([refresh(), status()]); }
  catch { $('connection').textContent = T('app.disconnected'); }
  finally { refreshing = false; }
};
setInterval(poll, 1500);
document.addEventListener('visibilitychange', () => { if (!document.hidden) void poll(); });
