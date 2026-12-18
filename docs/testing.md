# Testing

Three layers, from cheap to expensive. Run the first two before every commit; run the matching real-browser checks when you touch the extension, the UI or the desktop shell; run all of them before a release.

## 1. Unit tests (offline, ~770 tests, about a minute)

```powershell
npm test          # node --import ./test/setup-locale.js --test   (test/*.test.js)
npm run check     # node --check on the main files
```

- One file per area (`downloads.test.js`, `transfer.test.js`, `float.test.js`, `native.test.js`, ...). Name new files `<area>.test.js`.
- `test/setup-locale.js` pins the locale so text-dependent assertions are stable; `test/content-scripts.js` loads the real content scripts for tests.
- `protection-*.test.js` are adversarial tests (request-order shuffles, failing servers, foreign senders, cookie isolation); see [protection-tests.md](protection-tests.md). `node scripts/smoke/protection-check.js [--full]` runs them and proves no source file changed during the run.
- Some tests are guards that a removed feature stays removed (automatic file takeover, the old popup, the queue, the old extension wizard). Do not delete them as "dead references".
- `privacy-source.test.js` and `store-package.test.js` check that packages contain only what they should.
- Error reports (0.22.9): `report-redact.test.js` (everything private is removed), `failure-record.test.js` (one table of failure kinds: DNS, TCP refused, reset before and after data, TLS, timeout, 403/404/410, disk full, merge, yt-dlp, each through the real network layer or the real HLS / parallel-HTTP / yt-dlp path with fake servers and programs), `job-report.test.js` (report text and size cap, capture context and the extension summary, last attempts, the connection test and its 4 s budget, the engine routes on a free port), `job-report-save.test.js` (the save command, the Report button rules, the window markup); `float.test.js` has the extension-side summary tests. Real browser: `node scripts/e2e/report-check.js chrome` (Report window on a failed row and on a failed quality look-up, tr/en/ar, dark/light, 1920x1080 and 1366x768, screenshots in `ds-shots`).

## 2. Smoke checks (real tools/network, no browser)

`scripts/smoke/`: `recovery-smoke.js` (local sockets + FFmpeg, no internet), `network-smoke.js`, `automatic-smoke.js`, `hls-smoke.js` (internet), `subtitle-scripts-check.js`, `vlc-subtitle-check.mjs` (needs VLC). See [scripts/README.md](../scripts/README.md).

## 3. Real browsers and the packaged app

Prepare once per machine (and again when the temp folder is cleaned): `npm run test:browsers:prepare`.

| After changing | Run |
|---|---|
| anything in `desktop/` or before a release | `npm run dist` then `node scripts/e2e/desktop-smoke.js`: 19 OK lines and a NOTE that the Start-menu shortcut was put back.<br>Known flaky step: the tray-panel double-click. The main process sometimes stops answering for 15 s (`Runtime.evaluate timeout ... tray.html`). On 28 Nov 2026 this happened in 3 of 9 runs with unchanged desktop code. Rerun it; it is not a reason to ship a change. The cause is not investigated; see the hardware-acceleration row in `decisions.md`. |
| page capture / panel | `node scripts/e2e/float-e2e.js`, `capture-e2e.js`, `overlay-real-browser.js` |
| the owner's flow timings (pill, list, CPU) | `node scripts/perf/capture-timing.js --browser chrome --urls <file>` (see scripts/README.md) |
| which video gets the button (previews, re-targeting, the 3 s wait, iframes) | `node scripts/e2e/target-e2e.js` (real extension, synthetic page, VP8 clips made with `tools/ffmpeg.exe` into a temp folder; no app needed). Unit side: `pick.test.js`, `content-target.test.js` |
| button / menu look (before-after screenshots, 100/125/150% scale, zoomed crops) | `node scripts/e2e/ext-shots.js --root <repo or worktree> --tag old|new --out <folder>` (Chrome; saves PNGs only) |
| link menu | `node scripts/e2e/link-e2e.js` |
| subtitles | `node scripts/e2e/subtitle-e2e.js` |
| extension settings / capture switch | `node scripts/e2e/switch-e2e.js` |
| list UI | `list-actions-check.js`, `list-browser-smoke.js`, `bulk-add-check.js`, `history-browser-smoke.js` |
| texts / languages | `ui-language-check.js`, `language-settings-check.js`, `language-packs-check.js` |
| design system / theme | `ds-check.js`, `appearance-browser-smoke.js`, `visual-matrix.js` (its list-area part, `layout-audit.js`: overlaps, clipped typing, text < 12 px, targets < 28 px, gaps < 6 px, column alignment with 0 shifts; ~4 minutes, Chromium only; `HD_LAYOUT_ONLY=1` / `HD_LAYOUT_QUICK=1` / `HD_LAYOUT_VERBOSE=1` / `HD_LAYOUT_SHOTS=<folder>`) |

Most accept `firefox` / `chrome` arguments; the default is both. Browsers run headless; `HD_HEADED=1` shows them. Keep the screen on and do not use the mouse during desktop or headed runs.

### Test hooks (environment variables)

| Variable | Used by |
|---|---|
| `HD_HEADED` | browser-driver: show the browser windows |
| `HD_DEBUG` | `subtitle-e2e.js`: extra logging |
| `HD_FLOAT_NOISE`, `HD_FLOAT_MEDIA` | `float-e2e.js` (and `subtitle-e2e.js` for media): noisy page / custom media |
| `HD_PAGE_URL` | `float-e2e.js`: also try a real page |
| `HD_LINK_URL` | `link-e2e.js`: also try a real link |
| `HD_PLAYLIST` | `playlist-browser-smoke.js` (required) |
| `HD_DESKTOP_TEST=1`, `HD_DESKTOP_PROFILE`, `HD_WINDOW_DROP_MS` | read by `desktop/main.cjs` only in test mode (set by `desktop-smoke.js`, `app-perf.js`): own profile folder, no real store page opened, shorter "destroy hidden window" delay |

| `HYPERNAB_LOCALE` | force a Windows locale (language tests) |

`site-diagnose.js` takes the page as an argument: `node scripts/e2e/site-diagnose.js <url> [firefox|chrome]`.

### Checking the extension-to-app bridge without a browser

Start the app, then spawn `%LOCALAPPDATA%\Hypernab\NativeMessaging\HypernabNative-<hash>.exe` and write to its stdin one native-messaging frame: a 4-byte little-endian length followed by JSON `{"id":"<uuid>","version":1,"action":"request","method":"GET","route":"/api/status"}`. The launcher checks its arguments exactly as a browser passes them, so copy them: Chromium passes the origin `chrome-extension://decnigdaajpbapbcaieefjnjapeombpb/`; Firefox passes two arguments, the manifest path (`firefox.json`) and then the extension id `{ff631763-ed2a-4f74-ab15-ad73b115a8ee}`. With only the id the launcher rightly refuses ("invalid identity or installation"). Verified on app 0.20.0.

### Visual matrix: when

`visual-matrix.js` is slow. Do not run the whole matrix every round of a UI change; use `HD_LAYOUT_ONLY=1` / `HD_LAYOUT_QUICK=1` while working and run the full matrix once before a release. Before calling UI work done, also look at real screenshots at several sizes, scales and languages (see "Main window list: rules and layout" in [design-system.md](design-system.md)).

## Known quirks

- `list-actions-check.js` prints the word "failed" inside some OK lines; exit code 0 means pass.
- Headless Chrome 157+: the extension's first-install options tab takes the front; the driver calls `front()`. Viewport emulation makes full-screen requests answer "not granted", so the driver sets a real window size.
- `float-e2e.js` last step "Hepsini sürdür: sonra eklenen iş indi" used to expect `started.limit === 'all'`; since 0.21.0 a fresh install limits to 6, so it now accepts 'all' or a number ≥ 1 (fixed 30 Nov 2026).
- With the extension loaded, headless Chrome's first-install tab takes the front a moment after start; a media element in a background tab never loads. `target-e2e.js` waits 3 s and calls `front()`.
- `float-e2e.js` on Firefox has shown a rare "Browser wait timeout" at the very end; a rerun passes.
- Two real-browser checks must not share one engine: every script starts its own on a free port.
- If the privacy check flags a fake Windows path in a test, use a neutral one such as `D:\LocalData`.
- `plateau.test.js` "contended … peak" expects ≥5 connections from a timed fake server; under a heavily loaded full run it was seen at 4 (2 of 8 runs, 29 Nov 2026). Alone and with 6 copies in parallel it passed 120/120 on both 0.22.4 and 0.22.5, so treat a single failure as timing and rerun before suspecting the window logic.
