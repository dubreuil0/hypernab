import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { fold, matches, filterSections } from '../public/settings-search.js';
import { parseSpeed, showSpeed, pickUnit, stepSpeed, MAX_KIB } from '../public/speed-limit.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const context = vm.createContext({ globalThis: null });
context.globalThis = context;
vm.runInContext(read('../public/ds.js'), context);
const DS = context.HypernabDS, DT = DS.dateTime;
const at = (y, mo, d, h, mi) => new Date(y, mo - 1, d, h, mi).getTime();
const types = locale => [...DT.layout(locale).parts].filter(p => p.type !== 'literal').map(p => p.type);
const shown = (locale, f) => { const layout = DT.layout(locale); return [...layout.parts].map(p => p.type === 'literal' ? p.text : DT.text(f, p.type, layout.hour12, layout.periods)).join(''); };
const DASH = '–';

// ---- the date and time field: language, typing, arrow keys, validation ----
test('date + time layout follows the language: Turkish 28.11.2026 23:30, English month first with AM/PM, German and Arabic', () => {
  const f = DT.fromMs(at(2026, 11, 28, 23, 30));
  assert.equal(shown('tr', f), '28.11.2026 23:30');
  assert.equal(shown('de', f), '28.11.2026, 23:30');
  assert.match(shown('en', f), /^11\/28\/2026, 11:30 PM$/);
  assert.deepEqual(types('tr'), ['day', 'month', 'year', 'hour', 'minute']);
  assert.deepEqual(types('en'), ['month', 'day', 'year', 'hour', 'minute', 'dayPeriod']);
  assert.equal(DT.layout('tr').hour12, false); assert.equal(DT.layout('en').hour12, true);
  const arTypes = types('ar'), arText = shown('ar', f);
  assert.ok(['day', 'month', 'year', 'hour', 'minute'].every(type => arTypes.includes(type)), 'Arabic has every part');
  assert.doesNotMatch(arText, /[٠-٩‎‏؜]/, 'Latin digits and no hidden direction marks in the field');
  assert.ok(types('xx-invalid-locale-!').length >= 5, 'an unknown language still gives a field');
});

test('empty parts show dashes, the 12-hour clock shows 12 for noon and midnight', () => {
  const empty = DT.fromMs(NaN), d = DASH;
  assert.equal(shown('tr', empty), `${d}${d}.${d}${d}.${d}${d}${d}${d} ${d}${d}:${d}${d}`);
  assert.equal(shown('en', DT.fromMs(at(2026, 12, 1, 0, 5))), '12/01/2026, 12:05 AM');
  assert.equal(shown('en', DT.fromMs(at(2026, 12, 1, 12, 5))), '12/01/2026, 12:05 PM');
});

test('toMs and fromMs round-trip; a date that does not exist is refused', () => {
  const ms = at(2026, 11, 28, 23, 30);
  assert.equal(DT.toMs(DT.fromMs(ms)), ms);
  assert.ok(Number.isNaN(DT.toMs({ year: 2026, month: 2, day: 31, hour: 10, minute: 0 })), '31 February');
  assert.ok(Number.isNaN(DT.toMs({ year: 2026, month: 13, day: 1, hour: 10, minute: 0 })));
  assert.ok(Number.isNaN(DT.toMs({ year: 2026, month: 1, day: 1, hour: 24, minute: 0 })));
  assert.ok(Number.isNaN(DT.toMs({ year: 2026, month: 1, day: 1, hour: 1, minute: null })));
  assert.ok(Number.isFinite(DT.toMs({ year: 2028, month: 2, day: 29, hour: 1, minute: 0 })), 'a leap day');
});

test('check: incomplete, invalid, past and ok (a time that is not later than now is refused)', () => {
  const now = at(2026, 11, 28, 12, 0), f = (h, mi) => ({ year: 2026, month: 11, day: 28, hour: h, minute: mi });
  assert.equal(DT.check({ ...f(13, 0), minute: null }, now), 'incomplete');
  assert.equal(DT.check({ year: 2026, month: 2, day: 30, hour: 1, minute: 1 }, now), 'invalid');
  assert.equal(DT.check(f(11, 59), now), 'past');
  assert.equal(DT.check(f(12, 0), now), 'past', 'now itself is not later than now');
  assert.equal(DT.check(f(12, 1), now), 'ok');
});

test('arrow keys: wrap month, day (by the length of the month), hour and minute; an empty part starts from the current time', () => {
  const ref = DT.fromMs(at(2026, 11, 28, 9, 15));
  const base = { year: 2026, month: 11, day: 30, hour: 23, minute: 59 };
  assert.equal(DT.adjust(base, 'day', 1, ref).day, 1, '30 November + 1 = 1');
  assert.equal(DT.adjust({ ...base, day: 1 }, 'day', -1, ref).day, 30);
  assert.equal(DT.adjust(base, 'minute', 1, ref).minute, 0);
  assert.equal(DT.adjust({ ...base, minute: 0 }, 'minute', -1, ref).minute, 59);
  assert.equal(DT.adjust(base, 'hour', 1, ref).hour, 0);
  assert.equal(DT.adjust({ ...base, month: 12 }, 'month', 1, ref).month, 1);
  assert.equal(DT.adjust({ ...base, day: 31, month: 12 }, 'month', 1, ref).day, 31, 'December 31 to January 31');
  assert.equal(DT.adjust({ ...base, day: 31, month: 1 }, 'month', 1, ref).day, 28, 'January 31 to February 28 (the day is cut to the month)');
  assert.equal(DT.adjust({ ...base, year: 9999 }, 'year', 1, ref).year, 9999, 'the year stops at the end');
  assert.equal(DT.adjust({ ...base, year: null }, 'year', 1, ref).year, 2026, 'the first press on an empty part shows the current value');
  assert.equal(DT.adjust({ ...base, hour: null }, 'hour', 1, ref).hour, 9);
});

test('typing digits: a part moves on when it cannot take another digit; 0 waits; too big restarts the part', () => {
  const ref = DT.fromMs(at(2026, 11, 28, 9, 15)), empty = DT.fromMs(NaN);
  let r = DT.type(empty, 'month', '', '2', false, ref); assert.deepEqual([r.fields.month, r.advance], [2, true], '2 cannot start a month 10-12');
  r = DT.type(empty, 'month', '', '1', false, ref); assert.deepEqual([r.fields.month, r.advance, r.buffer], [1, false, '1']);
  r = DT.type(r.fields, 'month', r.buffer, '2', false, ref); assert.deepEqual([r.fields.month, r.advance], [12, true]);
  r = DT.type(empty, 'month', '', '0', false, ref); assert.equal(r.fields.month, null, '0 alone is not a month'); assert.equal(r.buffer, '0');
  r = DT.type(r.fields, 'month', r.buffer, '7', false, ref); assert.deepEqual([r.fields.month, r.advance], [7, true]);
  r = DT.type({ ...empty, month: 11, year: 2026 }, 'day', '3', '5', false, ref); assert.equal(r.fields.day, 5, '35 is no day: starts again with 5');
  r = DT.type({ ...empty, month: 2, year: 2026 }, 'day', '', '3', false, ref); assert.deepEqual([r.fields.day, r.advance], [3, true], 'February has no day 30-39');
  r = DT.type(empty, 'hour', '', '2', false, ref); assert.deepEqual([r.fields.hour, r.advance], [2, false]);
  r = DT.type(r.fields, 'hour', r.buffer, '3', false, ref); assert.deepEqual([r.fields.hour, r.advance], [23, true]);
  r = DT.type(empty, 'minute', '', '0', false, ref); assert.deepEqual([r.fields.minute, r.advance], [0, false], 'minute 0 is a value');
  r = DT.type(r.fields, 'minute', r.buffer, '5', false, ref); assert.deepEqual([r.fields.minute, r.advance], [5, true]);
  r = DT.type(empty, 'minute', '', '7', false, ref); assert.deepEqual([r.fields.minute, r.advance], [7, true], '7 cannot start a minute');
  r = DT.type(empty, 'year', '', '2', false, ref); r = DT.type(r.fields, 'year', r.buffer, '0', false, ref); r = DT.type(r.fields, 'year', r.buffer, '2', false, ref); r = DT.type(r.fields, 'year', r.buffer, '7', false, ref);
  assert.deepEqual([r.fields.year, r.advance], [2027, true]);
  assert.equal(DT.type(empty, 'day', '', 'x', false, ref).advance, false, 'a letter does nothing');
});

test('12-hour clock: typing 12 gives midnight in the morning and noon in the afternoon; AM/PM moves the hour by 12', () => {
  const ref = DT.fromMs(at(2026, 11, 28, 9, 15)), am = { ...DT.fromMs(NaN), hour: 3 }, pm = { ...DT.fromMs(NaN), hour: 15 };
  let r = DT.type(am, 'hour', '1', '2', true, ref); assert.equal(r.fields.hour, 0, '12 AM');
  r = DT.type(pm, 'hour', '1', '2', true, ref); assert.equal(r.fields.hour, 12, '12 PM');
  r = DT.type(pm, 'hour', '', '5', true, ref); assert.equal(r.fields.hour, 17, '5 PM');
  assert.equal(DT.period({ hour: 3 }, true).hour, 15); assert.equal(DT.period({ hour: 15 }, false).hour, 3); assert.equal(DT.period({ hour: null }, true).hour, 12);
});

// A very small DOM: enough for the field to be built, typed into and read back.
class Node {
  constructor(tag) { this.tag = tag; this.children = []; this.attrs = {}; this.listeners = {}; this.dataset = {}; this.className = ''; this.textContent = ''; this.tabIndex = -1; }
  append(...nodes) { for (const n of nodes) { n.parent = this; this.children.push(n); } }
  replaceChildren() { this.children = []; }
  setAttribute(k, v) { this.attrs[k] = String(v); }
  removeAttribute(k) { delete this.attrs[k]; }
  toggleAttribute(k, force) { if (force === undefined ? !(k in this.attrs) : force) this.attrs[k] = ''; else delete this.attrs[k]; }
  addEventListener(type, fn) { (this.listeners[type] ||= []).push(fn); }
  contains(node) { return node === this || this.children.some(c => c.contains(node)); }
  focus() { this.doc.active = this; }
  fire(type, init = {}) { const e = { currentTarget: this, target: this, preventDefault() { this.prevented = true; }, stopPropagation() {}, ...init }; for (const fn of this.listeners[type] || []) fn(e); return e; }
}
const fakeDoc = () => { const doc = { active: null, createElement: tag => { const n = new Node(tag); n.doc = doc; return n; } }; return doc; };
const field = (options = {}) => {
  const doc = fakeDoc(), changes = [], rejects = [];
  const part = DS.datetime(doc, { locale: 'tr', min: () => at(2026, 11, 28, 12, 0), onChange: ms => changes.push(ms), onReject: reason => rejects.push(reason), ...options });
  const seg = type => part.el.children.find(c => c.dataset.type === type);
  const key = (type, k) => seg(type).fire('keydown', { key: k });
  const text = () => part.el.children.map(c => c.textContent).join('');
  return { part, doc, seg, key, text, changes, rejects, leave: () => part.el.fire('focusout', { relatedTarget: null }) };
};

test('the field: typing a time fills the parts left to right, Enter saves it, onChange gets the milliseconds', () => {
  const f = field();
  assert.equal(f.text(), `${DASH}${DASH}.${DASH}${DASH}.${DASH}${DASH}${DASH}${DASH} ${DASH}${DASH}:${DASH}${DASH}`);
  for (const [type, digits] of [['day', '29'], ['month', '11'], ['year', '2026'], ['hour', '23'], ['minute', '30']]) for (const d of digits) f.key(type, d);
  assert.equal(f.text(), '29.11.2026 23:30');
  assert.equal(f.doc.active, f.seg('minute'), 'completing a part moves on; the last one has nowhere to go');
  f.key('minute', 'Enter');
  assert.deepEqual(f.changes, [at(2026, 11, 29, 23, 30)]);
  assert.equal(f.part.getValue(), at(2026, 11, 29, 23, 30));
});

test('the field: arrows change the focused part, Left/Right move between parts, Backspace empties, Escape undoes', () => {
  const f = field({ value: at(2026, 11, 28, 23, 30) });
  f.key('day', 'ArrowUp'); assert.equal(f.text(), '29.11.2026 23:30');
  f.key('day', 'ArrowDown'); f.key('day', 'ArrowDown'); assert.equal(f.text(), '27.11.2026 23:30');
  f.key('minute', 'ArrowUp'); assert.equal(f.text(), '27.11.2026 23:31');
  f.key('minute', 'PageDown'); assert.equal(f.text(), '27.11.2026 23:21', 'Page Down is ten minutes');
  f.key('hour', 'ArrowUp'); assert.equal(f.text(), '27.11.2026 00:21', 'the hour wraps without touching the day');
  f.key('day', 'ArrowRight'); assert.equal(f.doc.active, f.seg('month'));
  f.key('month', 'ArrowLeft'); assert.equal(f.doc.active, f.seg('day'));
  f.key('year', 'Backspace'); assert.equal(f.text(), `27.11.${DASH}${DASH}${DASH}${DASH} 00:21`);
  const e = f.key('year', 'Escape'); assert.equal(f.text(), '28.11.2026 23:30', 'Escape goes back to the saved time'); assert.ok(e.prevented);
  assert.deepEqual(f.changes, [], 'nothing was saved');
});

test('the field: a time in the past or with an empty part is refused with a reason and the saved time comes back; a later time is saved when the focus leaves', () => {
  const g = field({ value: at(2026, 12, 5, 8, 0) }); // "now" of the field is 28 November 2026, 12:00
  for (const d of '27') g.key('day', d); for (const d of '11') g.key('month', d); // 27 November, 08:00: earlier than now
  g.leave();
  assert.deepEqual(g.rejects, ['past']); assert.equal(g.text(), '05.12.2026 08:00', 'back to the saved time'); assert.equal(g.changes.length, 0);
  assert.equal(g.part.el.attrs['aria-invalid'], 'true');
  const h = field({ value: at(2026, 12, 5, 8, 0) });
  h.key('minute', 'Backspace'); h.leave(); assert.deepEqual(h.rejects, ['incomplete']);
  const i = field({ value: at(2026, 12, 5, 8, 0) });
  for (const d of '31') i.key('day', d); for (const d of '2028') i.key('year', d); for (const d of '02') i.key('month', d); i.key('month', 'Enter');
  assert.deepEqual(i.changes, [at(2028, 2, 29, 8, 0)], 'typing cannot make 31 February: the day is cut to the month');
  const j = field({ value: at(2026, 12, 5, 8, 0) });
  for (const d of '06') j.key('day', d); j.leave(); assert.equal(j.rejects.length, 0); assert.deepEqual(j.changes, [at(2026, 12, 6, 8, 0)]);
  j.leave(); assert.equal(j.changes.length, 1, 'leaving again with nothing new saves nothing again');
  const k = field({ value: at(2026, 12, 5, 8, 0) });
  for (const p of ['day', 'month', 'year', 'hour', 'minute']) k.key(p, 'Backspace'); k.leave(); assert.deepEqual(k.changes, [null], 'emptying every part clears the value');
});

test('the field in English: month first, A / P and the arrows set AM / PM, another language rebuilds the field', () => {
  const f = field({ locale: 'en', value: at(2026, 12, 5, 8, 0) });
  assert.equal(f.text(), '12/05/2026, 08:00 AM');
  f.key('dayPeriod', 'p'); assert.equal(f.text(), '12/05/2026, 08:00 PM');
  f.key('dayPeriod', 'ArrowDown'); assert.equal(f.text(), '12/05/2026, 08:00 AM');
  f.key('dayPeriod', 'x'); assert.equal(f.text(), '12/05/2026, 08:00 AM', 'an unknown letter does nothing');
  f.part.setLocale('tr'); assert.equal(f.text(), '05.12.2026 08:00');
});

test('design system sheet and notes: the field part is drawn without raw browser controls and is documented', () => {
  const css = read('../public/ds.css'), doc = read('../docs/design-system.md');
  for (const name of ['.hd-datetime', '.hd-dt-seg', '.hd-dt-lit']) assert.ok(css.includes(name), name);
  assert.match(doc, /HypernabDS\.datetime/);
  const code = read('../public/ds.js');
  assert.doesNotMatch(code.slice(code.indexOf('function datetime'), code.indexOf('Theme tokens')), /innerHTML|<input|type\s*=\s*['"]datetime/);
});

// ---- settings search ----
test('search folding: case, accents, the Turkish dotted and dotless i do not matter', () => {
  assert.equal(fold('İNDİRME', 'tr'), 'indirme'); assert.equal(fold('Işık', 'tr'), 'isik'); assert.equal(fold('Über', 'de'), 'uber'); assert.equal(fold('Café  au Lait'), 'cafe au lait');
  assert.ok(matches('İndirme klasörü', 'indir', 'tr')); assert.ok(matches('İndirme klasörü', 'KLASOR', 'tr'));
  assert.ok(matches('Speed limit per download. 0 = unlimited.', 'limit unlimited', 'en'), 'every word, in any order');
  assert.ok(!matches('Speed limit', 'limit theme', 'en'));
  assert.ok(matches('anything', '   ', 'en') && matches('anything', '', 'en'), 'an empty search matches everything');
  assert.ok(matches('الخط والحجم', 'الخط', 'ar'));
});

test('filtering: rows that do not match are hidden, a matching heading shows its section, no match gives count 0', () => {
  const sections = [
    { title: 'Download', rows: ['Download folder New downloads are saved here', 'Speed limit per download 0 = unlimited', 'Smart file name Clean names'] },
    { title: 'Schedule', rows: ['Start at a set time The computer must be on', 'When downloads finish Shut down'] },
    { title: 'Updates', rows: ['Check at start', 'Check now'] },
  ];
  let r = filterSections(sections, 'speed', 'en');
  assert.deepEqual(r.sections.map(s => s.show), [true, false, false]); assert.deepEqual(r.sections[0].rows, [false, true, false]); assert.equal(r.count, 1);
  r = filterSections(sections, 'schedule', 'en');
  assert.deepEqual(r.sections[1].rows, [true, true], 'the heading matches: the whole section'); assert.equal(r.count, 2);
  r = filterSections(sections, 'DOWNLOAD', 'en');
  assert.equal(r.sections[0].rows.every(Boolean), true); assert.equal(r.sections[1].rows[1], true, '"When downloads finish" mentions download');
  r = filterSections(sections, 'xyz', 'en'); assert.equal(r.count, 0); assert.ok(r.sections.every(s => !s.show));
  r = filterSections(sections, '', 'en'); assert.equal(r.count, 7);
});

test('every text of the Settings markup exists in every language (so the search finds it in the language of the window)', () => {
  const html = read('../public/index.html'), settings = html.slice(html.indexOf('id="view-settings"'), html.indexOf('id="toasts"'));
  const keys = new Set([...settings.matchAll(/data-i18n(?:-title|-aria|-placeholder)?="([^"]+)"/g)].map(m => m[1]));
  const g = {}; vm.runInContext(read('../public/strings.js'), vm.createContext({ globalThis: g }));
  const T = g.HypernabText;
  for (const code of ['es', 'de', 'fr', 'ru', 'pt', 'ar']) vm.runInContext(read(`../public/lang/${code}.js`), vm.createContext({ globalThis: g }));
  for (const key of keys) for (const code of ['en', 'tr', 'es', 'de', 'fr', 'ru', 'pt', 'ar']) assert.ok(T.TEXTS[code]?.[key], `${code}: ${key}`);
});

// ---- speed limit ----
test('speed limit: numbers become KiB, bad input is refused, the unit follows the value', () => {
  assert.equal(parseSpeed('0.5', 'mb'), 512); assert.equal(parseSpeed('0,5', 'mb'), 512, 'a comma works'); assert.equal(parseSpeed('1', 'mb'), 1024);
  assert.equal(parseSpeed('500', 'kb'), 500); assert.equal(parseSpeed('0', 'kb'), 0); assert.equal(parseSpeed(' 2 ', 'mb'), 2048);
  assert.equal(parseSpeed('1024', 'mb'), MAX_KIB); assert.equal(parseSpeed('1025', 'mb'), null, 'above the largest limit');
  for (const bad of ['', 'abc', '-1', '1e3', '1.2.3', '5 MB', null, undefined]) assert.equal(parseSpeed(bad, 'mb'), null, String(bad));
  assert.equal(showSpeed(512, 'mb'), '0.5'); assert.equal(showSpeed(1024, 'mb'), '1'); assert.equal(showSpeed(500, 'kb'), '500'); assert.equal(showSpeed(0, 'mb'), '0'); assert.equal(showSpeed(500, 'mb'), '0.49');
  assert.equal(pickUnit(0), 'mb'); assert.equal(pickUnit(2048), 'mb'); assert.equal(pickUnit(512), 'kb'); assert.equal(pickUnit(1500), 'kb');
  assert.equal(stepSpeed(0, 'mb', -1), 0, 'never below 0'); assert.equal(stepSpeed(0, 'mb', 1), 512); assert.equal(stepSpeed(100, 'kb', 1), 200); assert.equal(stepSpeed(MAX_KIB, 'mb', 1), MAX_KIB);
});

// ---- the page itself ----
test('Settings markup: no raw date control, no Save / Apply buttons, the hooks the end-to-end checks use are still there', () => {
  const html = read('../public/index.html');
  assert.doesNotMatch(html, /datetime-local/); assert.doesNotMatch(html, /id="(save-speed|save-schedule|cancel-schedule|arm-power|speed-limit-mb|more-settings)"/);
  for (const id of ['open-settings', 'close-settings', 'settings-saved', 'settings-search', 'settings-empty', 'set-maxConnections', 'set-maxQuality', 'set-appearance', 'set-textSize', 'set-watchClipboard', 'schedule-at', 'schedule-on', 'power-action', 'power-confirm', 'speed-limit-value', 'speed-limit-unit', 'speed-limit-down', 'speed-limit-up', 'dir-current', 'dir-change', 'dir-reset', 'open-downloads', 'check-update', 'set-checkUpdatesOnStart', 'desktop-startup']) assert.ok(html.includes(`id="${id}"`), id);
  const nav = [...html.matchAll(/<a href="#(s-[\w-]+)"[^>]*><svg class="ic"><use href="#(i-[\w-]+)"/g)].map(m => [m[1], m[2]]);
  assert.deepEqual(nav.map(n => n[0]), ['s-extension', 's-appearance', 's-download', 's-subtitles', 's-schedule', 's-desktop', 's-updates', 's-about']);
  assert.equal(new Set(nav.map(n => n[1])).size, nav.length, 'every section has its own icon');
  for (const [section, icon] of nav) { assert.ok(html.includes(`id="${section}"`), section); assert.ok(html.includes(`<symbol id="${icon}"`), icon); }
  const body = html.slice(html.indexOf('class="settings-body"')), order = nav.map(n => body.indexOf(`id="${n[0]}"`));
  assert.deepEqual([...order], [...order].sort((a, b) => a - b), 'the sections come in the order of the side list');
  for (const reset of ['general', 'download', 'subtitles', 'desktop', 'updates']) assert.ok(html.includes(`data-reset="${reset}"`), reset);
  assert.doesNotMatch(html.slice(html.indexOf('id="view-settings"')), /class="switch"/, 'every switch is the design system one');
});
