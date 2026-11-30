// Pure helpers for the download list: search, visual sort and column layout. None of them touch real queue order.
import { T, LOCALE } from './t.js';
export const COLUMNS = [
  { id: 'name', label: T('app.col.name'), min: 110, max: 1600, auto: 360, hideable: false },
  { id: 'size', label: T('app.col.progress'), min: 200, max: 480, auto: 160, hideable: true },
  { id: 'speed', label: T('app.col.speed'), min: 70, max: 220, auto: 90, hideable: true },
  { id: 'eta', label: T('app.col.remaining'), min: 70, max: 220, auto: 100, hideable: true },
  { id: 'state', label: T('app.col.status'), min: 128, max: 260, auto: 130, hideable: true }
];
// Fixed slots (px): grip, tick, status ring, the three action slots. Header and every row share ONE grid template, so a column starts at the
// same x in every row and in every state. The name takes what is left (it shrinks first); the other columns have the width the user dragged
// them to, or their default. Dense and Compact (one-line rows) have a 28 px ring box, Normal 36 px.
export const FIXED = { handle: 28, select: 28, ring: 36, ringSmall: 28, actions: 96, name: 160, nameNarrow: 80 }, GAP = 8, PAD = 24; // PAD: the row's 12 px on both sides
export const WIDTHS = { size: 320, speed: 96, eta: 96, state: 144 };
const ringWidth = () => { const look = globalThis.document?.documentElement?.dataset?.appearance; return look === 'dense' || look === 'compact' ? FIXED.ringSmall : FIXED.ring; };
// The status badge column never gets narrower than the longest ordinary status of the language (measured by the window, see app.js).
let statusMin = 0;
export const setStatusMin = px => { statusMin = Number.isFinite(px) ? Math.round(px) : 0; };
export const columnMin = id => Math.max(COLUMNS.find(c => c.id === id).min, id === 'state' ? statusMin : 0);
export const clampWidth = (id, width) => Math.max(columnMin(id), Math.min(COLUMNS.find(c => c.id === id).max, Math.round(width)));
export const columnWidth = (layout, id) => clampWidth(id, layout.widths?.[id] ?? WIDTHS[id]);
export const DEFAULT_LAYOUT = Object.freeze({ widths: {}, hidden: [], focus: false });
export const sortLabels = { queue: T('app.sort.queue'), name: T('app.col.name'), size: T('app.col.size'), status: T('app.col.status'), date: T('app.col.added') };

// one fold for every language: the Turkish dotted/dotless i and the plain i all match each other
const fold = text => String(text ?? '').replace(/[İIı]/g, 'i').toLowerCase();
export function matchesSearch(job, query) {
  const words = fold(query).split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const haystack = fold([job.title, job.host, job.file, job.formatLabel].filter(Boolean).join(' '));
  return words.every(word => haystack.includes(word));
}
export const searchJobs = (jobs, query) => query.trim() ? jobs.filter(job => matchesSearch(job, query)) : jobs;

const statusRank = { running: 0, queued: 1, held: 2, paused: 3, interrupted: 4, failed: 5, cancelled: 6, completed: 7 };
const sizeOf = job => { const n = job.progress?.total ?? job.total; return Number.isFinite(n) && n > 0 ? n : null; };
// Stable: equal values keep queue order, so rows do not jump around on every progress update. Unknown sizes always go last.
export function sortJobs(jobs, key, direction = 'asc') {
  if (key === 'queue') return jobs;
  const sign = direction === 'desc' ? -1 : 1;
  const value = {
    name: job => fold(job.title === 'video' ? job.host : job.title),
    size: sizeOf,
    status: job => statusRank[job.status] ?? 99,
    date: job => Date.parse(job.createdAt) || null
  }[key];
  if (!value) return jobs;
  return jobs.map((job, index) => ({ job, index, v: value(job) })).sort((a, b) => {
    if (a.v === null || b.v === null) return a.v === b.v ? a.index - b.index : a.v === null ? 1 : -1;
    const order = typeof a.v === 'string' ? a.v.localeCompare(b.v, LOCALE()) : a.v - b.v;
    return order * sign || a.index - b.index;
  }).map(item => item.job);
}

export function normalizeLayout(value) {
  const ids = COLUMNS.map(c => c.id), hideable = COLUMNS.filter(c => c.hideable).map(c => c.id);
  const widths = {};
  for (const [id, width] of Object.entries(value?.widths || {})) if (ids.includes(id) && Number.isInteger(width) && width >= 48 && width <= 1600) widths[id] = width;
  const hidden = [...new Set(Array.isArray(value?.hidden) ? value.hidden.filter(id => hideable.includes(id)) : [])];
  return { widths, hidden, focus: value?.focus === true };
}
export const sameLayout = (a, b) => JSON.stringify(normalizeLayout(a)) === JSON.stringify(normalizeLayout(b));

export const visibleColumns = layout => COLUMNS.filter(c => !layout.hidden.includes(c.id));
export const isAuto = layout => !Object.keys(layout.widths).length;
// With every other column folded away (a very narrow window or a big zoom) the name may shrink to 80 px (its tooltip has the whole name);
// otherwise it keeps 160.
const nameMin = layout => ['size', 'speed', 'eta', 'state'].every(id => layout.hidden.includes(id)) ? FIXED.nameNarrow : FIXED.name;
export function minimumWidth(layout) {
  const columns = visibleColumns(layout);
  const sum = FIXED.handle + FIXED.select + ringWidth() + FIXED.actions + columns.reduce((n, c) => n + (c.id === 'name' ? nameMin(layout) : columnWidth(layout, c.id)), 0);
  return sum + GAP * (columns.length + 3) + PAD;
}
// Not enough room: the name shrinks first; only then Remaining, Speed, Size, Status fold into the line under the name — for every row at once
// (it depends on the list width, never on a row; nothing is dropped, and the columns come back at the user's widths when the window grows).
export function effectiveLayout(layout, listWidth) {
  if (!Number.isFinite(listWidth) || listWidth <= 0) return layout;
  const hidden = [...layout.hidden];
  for (const id of ['eta', 'speed', 'size', 'state']) if (minimumWidth({ ...layout, hidden }) > listWidth && !hidden.includes(id)) hidden.push(id);
  return { ...layout, hidden };
}
export function gridTemplate(layout) {
  const parts = [`${FIXED.handle}px`, `${FIXED.select}px`, `${ringWidth()}px`];
  for (const column of visibleColumns(layout)) parts.push(column.id === 'name' ? `minmax(${nameMin(layout)}px,1fr)` : `${columnWidth(layout, column.id)}px`);
  parts.push(`${FIXED.actions}px`);
  return parts.join(' ');
}
