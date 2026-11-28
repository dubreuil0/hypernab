// Settings search. Pure matching (tested without a browser) and the small piece that hides rows and sections while you type.
// A row matches when every word you typed is in its label or its description (in the language of the window); upper or lower case, accents
// and the Turkish dotted / dotless i do not matter. A heading that matches shows its whole section.

/** Lower case, no accents, Turkish ı = i: so "indir" finds "İndirme" and "uber" finds "Über". */
export function fold(text, locale) {
  let lower;
  try { lower = String(text ?? '').toLocaleLowerCase(locale || undefined); } catch { lower = String(text ?? '').toLowerCase(); }
  return lower.normalize('NFKD').replace(/[̀-ͯ‎‏؜ً-ٟ]/g, '').replace(/ı/g, 'i').replace(/\s+/g, ' ').trim();
}

/** True when every word of `query` is somewhere in `text`. An empty query matches everything. */
export function matches(text, query, locale) {
  const words = fold(query, locale).split(' ').filter(Boolean);
  if (!words.length) return true;
  const haystack = fold(text, locale);
  return words.every(word => haystack.includes(word));
}

/**
 * sections: [{ title, rows: [text, ...] }]. Returns [{ show, rows: [boolean] }] and the number of rows left, so the page can hide the rest
 * and say "No results" when nothing is left.
 */
export function filterSections(sections, query, locale) {
  let count = 0;
  const result = sections.map(section => {
    const wholeSection = matches(section.title, query, locale);
    const rows = section.rows.map(text => wholeSection || matches(text, query, locale));
    const shown = rows.filter(Boolean).length;
    count += shown;
    return { show: shown > 0, rows };
  });
  return { sections: result, count };
}

/** Wires the search box to the Settings page: hides rows (data-filtered), sections and their nav links, shows `empty` when nothing matches. */
export function setupSettingsSearch({ input, view, nav, empty, locale = () => 'en' }) {
  const sections = () => [...view.querySelectorAll('.settings-body > .group')];
  const rowsOf = section => [...section.querySelectorAll('.setting')];
  const textOf = row => `${row.querySelector('strong')?.textContent ?? ''} ${row.querySelector('.hint')?.textContent ?? ''}`;
  function apply() {
    const query = input.value, list = sections();
    const out = filterSections(list.map(section => ({ title: section.querySelector('h2')?.textContent ?? '', rows: rowsOf(section).map(textOf) })), query, locale());
    list.forEach((section, i) => {
      const { show, rows } = out.sections[i];
      section.toggleAttribute('data-filtered', Boolean(query.trim()) && !show);
      rowsOf(section).forEach((row, n) => {
        const hide = Boolean(query.trim()) && !rows[n];
        row.toggleAttribute('data-filtered', hide);
        if (query.trim() && !hide) for (let d = row.closest('details'); d; d = d.parentElement?.closest('details')) d.open = true; // a hit inside a closed block opens it
      });
      nav.querySelector(`a[href="#${section.id}"]`)?.toggleAttribute('data-filtered', Boolean(query.trim()) && !show);
    });
    empty.hidden = !query.trim() || out.count > 0;
  }
  input.addEventListener('input', apply);
  input.addEventListener('keydown', event => {
    if (event.key !== 'Escape') return;
    event.preventDefault(); event.stopPropagation();
    if (input.value) { input.value = ''; apply(); } else input.blur();
  });
  // Ctrl+F while Settings is open searches the settings (the list's own Ctrl+F is for the list and stays out of the way).
  document.addEventListener('keydown', event => {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.key.toLowerCase() !== 'f') return;
    if (view.hidden || document.querySelector('dialog[open]')) return;
    event.preventDefault(); input.focus(); input.select();
  });
  return { apply };
}
