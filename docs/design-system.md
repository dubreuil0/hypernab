# Hypernab design system

One set of controls for the app window, the on-page panel and the small extension windows. Source: `public/ds.css` (look) and `public/ds.js` (behaviour). The extension build copies both next to the extension files.

## Rules

1. **No raw browser controls.** No bare `<select>`, checkbox, radio or unstyled `<button>` on screen. Use the parts below.
2. **Light on any PC.** Flat colours only: no blur or `backdrop-filter`, no big shadows (only the small list shadow), no animation, no transition. A test enforces this on `ds.css`.
3. **Theme variables only.** Colours come from the app theme (`theme.css`: dark, light, system, four accents). Fixed colours exist only as `var(--x, #fallback)`. Where there is no `theme.css` (the extension's shadow root and windows) use `HypernabDS.tokens(scheme, accent, selector)`; a test keeps it identical to `theme.css`.
4. **Sizes in `em`**, so each surface scales with its own text size. **Logical properties** (`inset-inline-start`, `padding-inline`) so right-to-left languages mirror.
5. **Keyboard and focus.** Every control is reachable by keyboard and shows the `:focus-visible` ring. Icon-only buttons need an `aria-label`.
6. **Text is set with `textContent`**, never as HTML. User-facing words come from translation keys, not literals in code.
7. **No flags** for languages. A language is not a country. Use the chip with an ISO code.

## Parts

| Part | Use |
|---|---|
| `.hd-btn` (`.primary`, `.quiet`, `.danger`) | Text buttons |
| `.hd-icon-btn` (`.filled`) + `HypernabDS.icon(doc, name)` | Small SVG icon button (`chevron check refresh close download queue sound subtitle globe search`) |
| `.hd-switch`, `.hd-check` (or `HypernabDS.toggle`) | A real `<input type=checkbox>` styled by CSS; keyboard, label click and form state work natively |
| `HypernabDS.select(doc, { options, value, label, onChange, search })` | Drop-down list. Options: `{ value, label, sub?, code?, badge?, disabled? }`. Arrow keys, Home/End, type-ahead, Esc, outside click, flips upward near the window edge, optional search (matches label, sub name and code) |
| `.hd-chip` + `.hd-code` (`HypernabDS.chip`) | Small label with an optional short code (`TR`, `EN`). Tones: `accent`, `warn` |
| `.hd-badge` (`HypernabDS.badge`) | State next to a name ("playing", "site default"). Tone `live` |
| `.hd-dot` (`HypernabDS.dot`) | Status dot. Tones `live`, `warn`, `off` |
| `.hd-input` | Text field |
| `HypernabDS.datetime(doc, { value, locale, label, labels, min, onChange, onReject, id })` + `.hd-datetime`, `.hd-dt-seg` | Date + time field (new in 0.22.0). Parts in the order and with the signs of the language (`Intl`: Turkish `28.11.2026 23:30`, English `11/28/2026, 11:30 PM`; always drawn left to right, also in Arabic). Each part is a focusable spin button: type digits (a full part moves on), Up/Down change it (wraps; Page Up/Down is 10 minutes), Left/Right move, Backspace empties, Esc undoes, `A`/`P` set AM/PM. Saved (`onChange(ms\|null)`) on Enter or when focus leaves the field; a time not later than `min()` (default now), an empty part or a missing date is refused with `onReject('past'\|'incomplete'\|'invalid')` and the saved time comes back. Returns `{ el, getValue, setValue, setLocale, setDisabled, focus, commit }`. The pure rules are `HypernabDS.dateTime` (`layout fromMs toMs adjust type period check text`), tested in `test/settings-ui.test.js` |

## App window layouts

`html[data-appearance]`: `dense` (default since 0.21.0), `compact`, `normal`; styles in `public/compact.css`.

- **Dense:** one-line rows (~27 px), progress bar and % in the Size / progress column, the old second line (error, failed check, partial kept) behind the Status badge (tooltip; click or Enter opens the row's details), drag grip only on hover/focus, icon-only list toolbar with counts (`data-count`). Narrow windows hide Remaining, then Speed, then Size.
- **Right-to-left:** numeric texts (size, speed, remaining, %) are isolated in `rtl.css` so they read left to right.
- **"At the same time":** reads as one sentence, `.hd-check` + "At most" (`app.concurrent`) + number field (1–20) with −/+ icon buttons + "downloads at once" (`app.concurrent.unit`, `.queue-limit-unit`); box off = all start, the number is remembered (`queueLimitCount`). The tick of every `.hd-check` is centred by the box itself (`.hd-check.hd-check:checked::after`; the doubled class out-ranks the old generic rule in `app.css`).
- **Size / progress column (Dense):** three slots anchored at the end of the column, `[text, end-aligned | bar 5 em | % 2.7 em]` (`.dn-text`, `.dn-bar`, `.dn-pct`), so every bar and % sits at the same x in every row; rows without progress keep empty slots (`.dn-bar.blank`). A column narrower than 19 em shrinks the bar, below 16 em it is dropped (container query); rows that stack (≤ 650 px) start the text at the left.

## Settings page (0.22.0)

One column (content about 52 em wide) with the search box and the section list on the left; the section being read is highlighted while you scroll (`.settings-nav a.active`). A row (`.setting`) is the name (`strong`) with its explanation (`.hint`, always visible; two lines and an "i" button when it is long) and a control of one fixed width (`--ctl`, 17.5 em) at the end. Under 720 px the name goes above the control. Every setting saves by itself ("Saved." in `#settings-saved`): there is no Save / Apply button. Speed limit: number + −/+ + KB/s or MB/s (`public/speed-limit.js`; the setting stays `speedLimitKiB`). Schedule: switch + `HypernabDS.datetime`. Search (`public/settings-search.js`): every word must be in the row's name or explanation in the window's language (case, accents and the Turkish dotted / dotless i ignored); a matching heading shows its section; Esc clears; Ctrl+F while Settings is open focuses it. Filtered rows carry `data-filtered`.

## Tray panel and History (0.22.0)

- **Tray panel** (`tray.html`, 360 × 480): compact header with Pause all / Resume all / Open / Close as icon buttons (tooltip + `aria-label`), total speed and counts, **"At the same time"** with the same ids and the same model as the main window (`public/queue-limit.js`, shared by `app.js` and `tray.js`; settings `queueLimit` `'all' | n` and `queueLimitCount`), and at most five one-line rows: name, thin bar + %, speed (or the state), pause / resume. The panel has no API access: the number goes through the bridge command `queue-limit` (only `queueLimit` or `queueLimitCount`, validated in `desktop/tray-panel.cjs`), and the snapshot carries `queue` and each row's `percent`.
- **History** (`history-view.js`): one line per entry (name, size, date, site, play / folder icon buttons) under a small header; the search box is `.hd-input`, filters while you type (250 ms pause), Enter searches at once, Esc clears. Date: `Intl` in the window's language, Latin digits, 24-hour in right-to-left languages; the tooltip says finished or only added and the whole file path. Narrow windows hide the site, then the date. The history data and API are unchanged.

## Crisp icons (extension 0.12.3)

- `.hd-ic` and `.hd-icon-btn` boxes are rounded to whole pixels where the engine has `round()` (`@supports` in `ds.css`; layout moves by half a pixel at most). In the page panel (`extension/panel.css`) icons are 16 px with a 1.5 px non-scaling stroke (`vector-effect`), buttons are 24 / 26 px, text 11–13 px; the button, panel, toast and hint positions are rounded to whole pixels in `content.js`.
- The page button is one pill: accent dot with the arrow, the word, and a faint X (clear on hover/focus). The menu is one list: title (one line) + length + refresh icon, rows with quality and size, a framed filled "download now" and a framed outlined "add for later" button per row, one footer line with "+N formats" and "Details".
- Toolbar icons: `extension/icons/icon-{16,20,24,32,40,48}.png` (+ `icon-off-*`), 96 and 128 for the stores; made by `node scripts/release/desktop-icon.js extension`, every size drawn on its own pixel grid. They are the only binary files the privacy check lets through besides the app icons.

## Using it

App: add `<link rel="stylesheet" href="/ds.css">` and `<script src="/ds.js"></script>`; `theme.css` already provides the variables.

Page panel (shadow root): put `HypernabDS.tokens('auto', accent)` plus the contents of `ds.css` in the shadow stylesheet, then create controls with the shadow root's document.

Extension window: link `ds.css`, add `<style>` with `HypernabDS.tokens('auto', accent, ':root')` (or its own theme file), load `ds.js`.

## Checking a change

- `node --test test/design-system.test.js` — palette parity, stylesheet hygiene, list keyboard logic.
- `node scripts/e2e/visual-matrix.js firefox chrome` — the app window in dark/light, compact/normal, small/large text, and right-to-left: sideways overflow, text contrast, keyboard-only use of the lists, and a scan of every stylesheet for blur, endless animation and big shadows.
- `node scripts/e2e/panel-visual.js chrome` — the on-page panel in the real browser (dark, light, accents) with the sound list open; screenshots only.
- `node scripts/e2e/language-settings-check.js firefox chrome` — the Settings lists, language choices and the subtitle chips of a job.
- `node scripts/e2e/ds-check.js firefox chrome` — draws every part in dark, light, four accents, right-to-left and inside a shadow root, drives the list with real mouse and keyboard, and saves screenshots to look at.
