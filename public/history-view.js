const mediaFile = file => /\.(?:mp4|mkv|webm|mov|avi|m4v|mpeg|mpg|ts|m2ts|flv|wmv|mp3|m4a|aac|ogg|oga|opus|wav|flac|wma)$/i.test(file || '');
export const canPlayFile = job => job.status === 'completed' && mediaFile(job.file);

import { T, TN } from './t.js';

/** "28.11.2026 08:30" in the language of the window (Latin digits, so a right-to-left page keeps them readable); '' when there is no valid time. */
export function historyDate(time, locale = 'en') {
  if (!time || !Number.isFinite(Date.parse(time))) return '';
  const options = { dateStyle: 'short', timeStyle: 'short', ...(['ar', 'he', 'fa', 'ur'].includes(locale) ? { hourCycle: 'h23' } : {}) }; // no AM / PM word inside a right-to-left line
  let text;
  try { text = new Intl.DateTimeFormat(`${locale}-u-nu-latn`, options).format(new Date(time)); } catch { text = new Intl.DateTimeFormat('en', options).format(new Date(time)); }
  return text.replace(/[‎‏؜]/g, '').replace('،', ',');
}

/** What one history line shows: title, size, date, site, and the tooltips that carry the rest (file, folder, finished or only added). */
export function rowModel(entry, { fmt, locale, t = T }) {
  const time = entry.completedAt || entry.createdAt, date = historyDate(time, locale);
  return {
    title: entry.title, size: entry.total > 0 ? fmt(entry.total) : '', date, host: entry.host || '',
    dateTitle: date ? t(entry.completedAt ? 'app.history.finished' : 'app.history.added', { date }) : '',
    pathTitle: `${entry.title}\n${entry.directory}\\${entry.file}`,
  };
}

/** The search runs while you type, after a short pause (the engine reads the history outside its own thread, so every key must not start a read). */
export const SEARCH_DELAY = 250;

export function setupHistory({ api, el, icon, fmt }) {
  const $ = id => document.getElementById(id);
  let cursor = null, pages = [], page = 0, generation = 0, typing = null;
  const say = (text, error = false) => { $('history-status').textContent = text; $('history-status').className = error ? 'error' : 'hint'; };
  const button = (label, symbol, run) => {
    const node = el('button', 'btn icon-only ghost'); node.type = 'button'; node.title = label; node.setAttribute('aria-label', label); node.append(icon(symbol));
    node.onclick = async () => {
      node.disabled = true;
      try { await run(); } catch (error) { say(error.message, true); }
      finally { node.disabled = false; }
    };
    return node;
  };
  async function load(reset = false) {
    const request = ++generation;
    if (reset) { pages = [null]; page = 0; }
    cursor = null;
    $('history-prev').disabled = $('history-next').disabled = true;
    $('history-rows').setAttribute('aria-busy', 'true'); say(T('app.history.loading'));
    try {
      const query = new URLSearchParams({ search: $('history-search').value.trim() });
      if (pages[page]) query.set('cursor', pages[page]);
      const data = await api(`/api/history?${query}`);
      if (request !== generation || $('view-history').hidden) return;
      cursor = data.cursor;
      const locale = globalThis.HypernabText?.language() || 'en';
      const rows = data.entries.map(entry => {
        const model = rowModel(entry, { fmt, locale });
        const row = el('article', 'history-row'); row.dataset.historyId = entry.id;
        const name = el('strong', 'history-name', model.title); name.title = model.pathTitle;
        const date = el('span', 'history-date', model.date); if (model.dateTitle) date.title = model.dateTitle;
        const host = el('span', 'history-host', model.host); host.title = model.host;
        row.append(name, el('span', 'history-size', model.size), date, host);
        const actions = el('div', 'history-actions');
        if (globalThis.hypernabDesktop) {
          if (mediaFile(entry.file)) {
            const play = button(T('app.play'), 'play', () => globalThis.hypernabDesktop.action('history-play', entry.id)); play.dataset.historyPlay = entry.id; actions.append(play);
          }
          const folder = button(T('app.openLocation'), 'folder', () => globalThis.hypernabDesktop.action('history-location', entry.id)); folder.dataset.historyLocation = entry.id; actions.append(folder);
        }
        row.append(actions);
        return row;
      });
      $('history-rows').replaceChildren(...(rows.length ? rows : [el('p', 'hint', $('history-search').value.trim() ? T('app.history.noMatch') : T('app.history.empty'))]));
      say(`${TN('app.history.page', rows.length, { page: page + 1 })}${cursor ? ` · ${T('app.history.more')}` : ''}`);
    } catch (error) { if (request === generation) { cursor = null; $('history-rows').replaceChildren(); say(error.message, true); } }
    finally {
      if (request === generation) {
        $('history-rows').setAttribute('aria-busy', 'false');
        $('history-prev').disabled = page === 0; $('history-next').disabled = !cursor;
      }
    }
  }
  $('open-history').onclick = () => {
    $('view-downloads').hidden = $('view-settings').hidden = $('tabs').hidden = true;
    $('view-history').hidden = false; $('open-history').setAttribute('aria-pressed', 'true'); $('open-settings').setAttribute('aria-pressed', 'false');
    $('history-search').focus(); void load(true);
  };
  $('close-history').onclick = () => {
    ++generation; clearTimeout(typing); $('view-history').hidden = true; $('view-downloads').hidden = $('tabs').hidden = false;
    $('open-history').setAttribute('aria-pressed', 'false'); $('open-history').focus();
  };
  $('history-form').onsubmit = event => { event.preventDefault(); clearTimeout(typing); void load(true); };
  $('history-search').addEventListener('input', () => { clearTimeout(typing); typing = setTimeout(() => { void load(true); }, SEARCH_DELAY); });
  $('history-search').addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault(); event.stopPropagation();
    if ($('history-search').value) { $('history-search').value = ''; clearTimeout(typing); void load(true); } else $('history-search').blur();
  });
  $('history-refresh').onclick = () => { void load(true); };
  $('history-prev').onclick = () => { if (page > 0) { page--; void load(); } };
  $('history-next').onclick = () => { if (cursor) { pages[++page] = cursor; void load(); } };
  document.addEventListener('keydown', event => {
    if (!$('view-history').hidden && (event.ctrlKey || event.metaKey) && !event.altKey && event.key.toLowerCase() === 'f') { event.preventDefault(); $('history-search').focus(); $('history-search').select(); }
  });
}
