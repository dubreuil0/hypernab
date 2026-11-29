import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const pub = file => fs.readFileSync(path.join(import.meta.dirname, '..', 'public', file), 'utf8');

test('Dense size column: text | bar | % are three fixed slots anchored at the end, empty slots keep rows without progress aligned', () => {
  const css = pub('compact.css');
  assert.match(css, /\.compact-size \{ display:grid;grid-template-columns:minmax\(0,1fr\) auto 2\.7em;/, 'text takes the rest, the bar and the % have fixed slots');
  assert.match(css, /\.dn-bar \{ grid-column:2;width:5em;/);
  assert.match(css, /\.dn-pct \{ grid-column:3;text-align:end;/);
  assert.match(css, /\.dn-text \{ grid-column:1;[^}]*text-align:end;/, 'the size text is end-aligned against the bar');
  assert.match(css, /@container \(max-width:\d+(\.\d+)?em\) \{ html\[data-appearance="dense"\] \.dn-bar \{ display:none; \} \}/, 'a narrow column drops the bar');
  const js = pub('app.js');
  assert.match(js, /dn-bar blank/, 'rows without progress still render the (empty) bar and % slots');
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
  // The main window carries a short wording too ("Max [6] at once"), swapped in by fitActionBar() when the dense bar would wrap.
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
