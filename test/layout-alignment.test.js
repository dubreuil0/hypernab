import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const pub = file => fs.readFileSync(path.join(import.meta.dirname, '..', 'public', file), 'utf8');

test('list rows: one grid for the header and every row, fixed slots, nothing that appears moves anything (rows.css)', () => {
  const css = pub('rows.css'), js = pub('app.js'), html = pub('index.html');
  assert.match(css, /#job-columns \{ display:grid;grid-template-columns:var\(--job-columns\)/, 'the header uses the same template as the rows');
  assert.match(css, /\.job-top \{ display:grid;grid-template-columns:var\(--job-columns\)/);
  assert.match(css, /\.job-actions \{ display:grid;grid-template-columns:repeat\(3,28px\);gap:6px/, 'three fixed action slots');
  assert.match(css, /\.job-ring \{[^}]*width:36px;height:36px/, 'the ring has one size');
  assert.match(css, /\.job-state \{ display:block;justify-self:start;max-width:100%;height:20px/, 'the status badge hugs its text at the start of its fixed column');
  assert.match(css, /\.stat-selected \{ display:inline-flex;align-items:center;gap:4px;width:13em/, 'the selection text is one fixed item of the stats line');
  assert.match(css, /\.idle \{ visibility:hidden; \}/, 'quiet controls keep their place');
  assert.doesNotMatch(css.replace(/\/\*[\s\S]*?\*\//g, ''), /blur\(|backdrop-filter|animation|transition|box-shadow/, 'flat and light');
  assert.match(js, /className = 'slot'|el\('span', 'slot'\)/, 'rows always build their three slots, filled or empty');
  assert.match(js, /job-bar blank|bar\.classList\.add\('blank'\)/, 'rows without progress still render the (empty) bar');
  for (const id of ['pause', 'resume', 'retry', 'cancel', 'clear']) assert.match(html, new RegExp(`id="act-${id}-label">[^<]*</span><span class="cnt"`), `${id}: the count has its own slot`);
  for (const id of ['act-retry', 'sort-direction', 'sort-reset', 'deselect-all']) assert.doesNotMatch(html.match(new RegExp(`<button[^>]*id="${id}"[^>]*>`))[0], /\shidden[\s>]/, `${id} is never hidden (it would move its neighbours)`);
});

test('the checkbox tick is centred by the box itself and out-ranks the old generic rule of app.css', () => {
  const ds = pub('ds.css');
  const rule = ds.match(/\.hd-check\.hd-check:checked::after \{([^}]*)\}/);
  assert.ok(rule, 'the doubled class beats `input[type=checkbox]:checked:after`');
  assert.match(rule[1], /inset:0;margin:auto;/);
  assert.doesNotMatch(rule[1], /inset-inline-start|inset-block-start/, 'no hand-placed offsets');
  assert.match(pub('app.css'), /input\[type=checkbox\]:not\(\.hd-switch\):not\(\.hd-check\):checked:after/, 'the old generic tick rule never reaches design-system parts');
});

test('"At the same time" reads as a sentence in every language: label before the number, unit after it', () => {
  const html = pub('index.html'), tray = pub('tray.html');
  assert.match(tray, /id="queue-limit-label" data-i18n="app\.concurrent"/);
  assert.match(tray, /<\/button><span class="queue-limit-unit" data-i18n="app\.concurrent\.unit">/, 'the unit follows the + button inside the number group');
  // The main window carries a short wording too ("Max [6] at once"), kept in the markup for the tray panel.
  assert.match(html, /id="queue-limit-label"><span class="ql-full" data-i18n="app\.concurrent">[^<]*<\/span><span class="ql-short" data-i18n="app\.concurrent\.short">/);
  assert.match(html, /<\/button><span class="queue-limit-unit"><span class="ql-full" data-i18n="app\.concurrent\.unit">[^<]*<\/span><span class="ql-short" data-i18n="app\.concurrent\.unit\.short">/, 'the unit follows the + button inside the number group');
  const strings = pub('strings.js');
  assert.match(strings, /'app\.concurrent': 'At most',\s*'app\.concurrent\.unit': 'downloads at once'/);
  assert.match(strings, /'app\.concurrent': 'Aynı anda en fazla',\s*'app\.concurrent\.unit': 'indirme'/);
  for (const code of ['es', 'de', 'fr', 'ru', 'pt', 'ar']) {
    const text = pub(`lang/${code}.js`);
    assert.match(text, /"app\.concurrent": "[^"]+"/, code);
    assert.match(text, /"app\.concurrent\.unit": "[^"]+"/, `${code} has the unit word`);
    assert.match(text, /"app\.concurrent\.short": "[^"]+"/, `${code} has the short label`);
    assert.match(text, /"app\.concurrent\.unit\.short": "[^"]+"/, `${code} has the short unit`);
  }
});
