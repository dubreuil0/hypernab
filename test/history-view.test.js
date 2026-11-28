import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { historyDate, rowModel, canPlayFile, SEARCH_DELAY } from '../public/history-view.js';

const read = file => fs.readFileSync(new URL(file, import.meta.url), 'utf8');
const when = new Date(2026, 10, 28, 8, 30).toISOString();

test('history date: the language of the window, Latin digits, no hidden direction marks, 24-hour in right-to-left languages', () => {
  assert.equal(historyDate(when, 'tr'), '28.11.2026 08:30');
  assert.equal(historyDate(when, 'de'), '28.11.26, 08:30');
  assert.match(historyDate(when, 'en'), /^11\/28\/26, 8:30\sAM$/);
  const ar = historyDate(when, 'ar');
  assert.equal(ar, '28/11/2026, 08:30'); assert.doesNotMatch(ar, /[\u200e\u200f\u061c\u060c\u0660-\u0669]/);
  for (const bad of [undefined, null, '', 'not a date']) assert.equal(historyDate(bad, 'tr'), '', String(bad));
  assert.match(historyDate(when, 'xx-invalid-!'), /2026|26/, 'an unknown language still gives a date');
});

test('history line: title, size, date, site; the tooltips carry finished / added and the whole path; nothing is invented', () => {
  const fmt = bytes => `${bytes} B`, t = (key, vars) => `${key}|${vars?.date ?? ''}`;
  const done = rowModel({ title: 'Film', total: 1234, completedAt: when, createdAt: '2026-01-01T00:00:00Z', host: 'cdn.example.org', directory: 'D:\\Videos', file: 'film.mp4' }, { fmt, locale: 'tr', t });
  assert.deepEqual(done, { title: 'Film', size: '1234 B', date: '28.11.2026 08:30', host: 'cdn.example.org', dateTitle: 'app.history.finished|28.11.2026 08:30', pathTitle: 'Film\nD:\\Videos\\film.mp4' });
  const added = rowModel({ title: 'Later', total: 0, createdAt: when, directory: 'D:\\V', file: 'a.mp4' }, { fmt, locale: 'tr', t });
  assert.equal(added.size, '', 'an unknown size shows nothing'); assert.equal(added.host, ''); assert.equal(added.dateTitle, 'app.history.added|28.11.2026 08:30');
  assert.equal(rowModel({ title: 'x', directory: 'd', file: 'f' }, { fmt, locale: 'tr', t }).dateTitle, '', 'no date, no tooltip');
});

test('history keeps its helpers: playable files are recognised, the search waits a moment while you type', () => {
  assert.equal(canPlayFile({ status: 'completed', file: 'a.MKV' }), true); assert.equal(canPlayFile({ status: 'completed', file: 'a.zip' }), false); assert.equal(canPlayFile({ status: 'failed', file: 'a.mp4' }), false);
  assert.ok(SEARCH_DELAY >= 150 && SEARCH_DELAY <= 500);
});

test('history markup: a search field of the design system that filters while typing, a header, one-line rows; the hooks the end-to-end checks use remain', () => {
  const html = read('../public/index.html'), view = html.slice(html.indexOf('id="view-history"'), html.indexOf('id="view-settings"'));
  for (const id of ['history-form', 'history-search', 'history-refresh', 'history-status', 'history-rows', 'history-prev', 'history-next', 'close-history']) assert.ok(view.includes(`id="${id}"`), id);
  assert.match(view, /<input class="hd-input" type="search" id="history-search"/); assert.doesNotMatch(view, /class="input"/);
  assert.doesNotMatch(view, /type="submit"/, 'no Search button: it filters as you type (Enter still searches at once)');
  for (const button of view.match(/<button[^>]*>.*?<\/button>/gs)) assert.ok(button.includes('<svg'), 'every button has an icon');
  const code = read('../public/history-view.js');
  assert.doesNotMatch(code, /Oynat|Bitti|Eklendi|tr-TR/, 'no Turkish text or fixed language in the code');
  assert.match(code, /data-history|historyPlay|historyLocation/);
  const g = {}; vm.runInContext(read('../public/strings.js'), vm.createContext({ globalThis: g }));
  for (const code2 of ['es', 'de', 'fr', 'ru', 'pt', 'ar']) vm.runInContext(read(`../public/lang/${code2}.js`), vm.createContext({ globalThis: g }));
  for (const key of ['app.history.col.date', 'app.history.col.site', 'app.history.finished', 'app.history.added', 'app.play']) for (const lang of ['en', 'tr', 'es', 'de', 'fr', 'ru', 'pt', 'ar']) assert.ok(g.HypernabText.TEXTS[lang][key], `${lang}: ${key}`);
});

test('tray markup: pause / resume / open / close are icon buttons with a tooltip and a name, "At the same time" uses the main window ids, no raw controls', () => {
  const html = read('../public/tray.html');
  for (const id of ['tray-pause', 'tray-resume', 'tray-open', 'tray-close', 'tray-refresh', 'tray-speed', 'tray-counts', 'tray-rows', 'tray-status', 'tray-extra', 'queue-limit-on', 'queue-limit-count', 'queue-limit-down', 'queue-limit-up', 'queue-limit-num']) assert.ok(html.includes(`id="${id}"`), id);
  for (const id of ['tray-pause', 'tray-resume', 'tray-open', 'tray-close', 'tray-refresh']) {
    const tag = new RegExp(`<button[^>]*id="${id}"[^>]*>`).exec(html)[0];
    assert.match(tag, /title="[^"]+"/, `${id} title`); assert.match(tag, /aria-label="[^"]+"/, `${id} name`); assert.match(tag, /data-i18n-title="app\./, `${id} translated`);
  }
  for (const button of html.match(/<button[^>]*>.*?<\/button>/gs)) assert.ok(button.includes('<svg'), 'every button has an icon');
  assert.doesNotMatch(html, /<select|<progress|type="range"/); assert.ok(html.includes('type="module" src="/tray.js"') && html.includes('/ds.css'));
  const css = read('../public/tray.css').replace(/\/\*[\s\S]*?\*\//g, ''); assert.doesNotMatch(css, /backdrop-filter|filter\s*:|blur\(|animation|@keyframes|box-shadow:\s*0/);
  assert.doesNotMatch(css, /margin-left|margin-right|padding-left|padding-right|(?<![\w-])left:|(?<![\w-])right:/, 'logical properties only');
});
