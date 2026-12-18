# Architecture

## The pieces

```
 Browser                                   Windows (the user's PC)
 ┌──────────────────────────┐              ┌──────────────────────────────────────────────┐
 │ extension/               │  native      │ HypernabNative-<hash>.exe  (launcher,        │
 │  content.js  (page)      │  messaging   │   compiled from src/windows-native-launcher.cs)│
 │  background: core.js,    │ ───────────► │        │ stdio                               │
 │  float.js, native.js,    │ com.hypernab │        ▼                                     │
 │  control.js,             │ .app         │ node src/native-host.js  ──HTTP + token──┐   │
 │  link-download.js        │              │                                          ▼   │
 │  options.html            │              │ desktop/main.cjs (Electron) ─spawns─► node src/server.js
 └──────────────────────────┘              │   window, tray, tray panel, updater   127.0.0.1:17846
                                           │                                      ├─ serves public/ (UI)
                                           │                                      ├─ /api/* (JSON)
                                           │                                      └─ runs tools/yt-dlp, ffmpeg, ffprobe
                                           └──────────────────────────────────────────────┘
```

### Engine (`src/`)

`server.js` is a plain `node:http` server bound to `127.0.0.1` (port `HYPERNAB_PORT`, default 17846). It serves `public/` and a JSON API under `/api/*`. Every API call needs `Authorization: Bearer <pairing token>`; the token is random, stored in `<data>/pairing-token`, and the UI gets it from `/api/bootstrap` (same origin only). Requests with an `Origin` other than the engine itself or a `chrome-extension://` / `moz-extension://` origin are refused.

**Set-aside parts (0.22.2, `src/leftovers.js`).** When a resume cannot be trusted (one byte differs) the half file is not reused: `setAside()` renames it into the hidden work folder `<download folder>\.hypernab-work\` (Windows hidden attribute; same volume, so a cheap rename; same name `<jobId>-<name>.parallel.part.previous-<uuid>`, also `.ranges.json` and `.merge.part.*`) and the download restarts. The program removes them, the user never manages them: (1) `dropSetAsideParts(job)` after a job completed and verified, (2) `discardPartial` on cancel, (3) `clearFinished` for an unfinished job that can leave the list (failed with nothing on disk, cancelled); all by exact job id. (4) `sweepLeftovers()` 4 s after every engine start: parts whose job id is in the finished history or is a `completed` queue job (and not any other queue state), in the download folder, in every queue-job and history folder, and in each `.hypernab-work`; parts of a job in neither queue nor history only after 24 h without change (mtime/ctime). Non-recursive, exact name, plain files only (lstat), unchanged between listing and unlink; an unreadable history deletes nothing. Only the one-time migration case (finished downloads' old files next to the downloads) produces a notice: `queueInfo().cleanup = { id, bytes }` in `/api/status`, shown once by the window and confirmed with `POST /api/cleanup-notice/ack { id }` (window only: 403 for the extension, not in native messaging). Reasons: [decisions.md](decisions.md).

**Work folder and file lifecycle (0.22.5).** The download folder shows finished videos only. Everything a download makes before its final file exists lives in `<job folder>\.hypernab-work\` (hidden attribute, same volume, so finishing is a rename): the direct parallel engine's `<id>-<name>.parallel.part` + `.ranges.json` (`downloadParallel({ workDirectory })`), the single-connection `.part`, finished stream files `<id>.stream-N.<ext>` and `<id>-<name>.merge.part.<ext>` for separate video and sound, the HLS folder `hls-<id>` (pieces, `*.part`, playlists, `output.mp4`), the yt-dlp stage `<id>.native-stage` (yt-dlp is given `-o <stage>\payload.%(ext)s`, so every intermediate it makes is inside the stage), and the subtitle-embedding temp `<id>-<video>.subtitles.part.<ext>`. Lifecycle: `placeWork(directory, names)` (`src/leftovers.js`) makes + hides the folder and renames files an older version left next to the download into it (all or none), answering the folder to use, or the job folder itself when anything fails (today's place); the attempt downloads, verifies the file in the work folder, then `publishFile` links it into the download folder (`finalizeName` then gives the video's own name) and the job's work files are removed (`dropSetAsideParts`: set-aside copies + everything of that exact id; the empty folder is removed unless another running job uses the same folder). Cancel and removal of an unfinished job do the same by exact id (`discardPartial`, `clearFinished`), including the old place. `moveLegacyWork()` runs once at engine start before the sweep. The sweep also deletes work-folder orphans after 7 days (see [decisions.md](decisions.md)). `list()`/`canClear` look in both places. Not in the work folder: the yt-dlp cookie file and sniffer profile (`%TEMP%`), subtitle inputs (`<data>\subtitle-work`), and the `.srt` side files the user asked for.

**Error reports (0.22.9).** One "Report" button wherever an error is shown (a failed or retrying row, a failed quality look-up, added links, Settings > Failed attempts) opens one window with the text of that one error. The text is built by the engine from records written when the error happened, never guessed later: `network.js`, `security.js`, `hls-download.js`, `media.js` and `downloads.js` tag the error object (`hnStep` dns/tcp/tls/read/write/merge/resolve/download, host, address family, whether data arrived, a program's stderr tail and exit code) and `launch()` writes `job.failure` (`failure.js`); a failure that never became a download goes to a memory-only log of the last 5 attempts (`DownloadQueue.noteAttempt`, id returned in the 400 answer as `attemptId`). `POST /api/report` is instant (no network, no disk), `POST /api/report/probe` runs the connection test (DNS, TCP, TLS and one 1 KB ranged request per host, at most 3 hosts in parallel, every step has its own limit, 4 s in all) and the window appends it. Everything passes `report-redact.js` (an address becomes its host, folders become `[folder]`, no cookie, key, e-mail, IP, user or computer name). The extension may not call these routes (403). `job.context` (`handoff-context.js`) keeps the browser name and version, the page host, the media kind and, from extension 0.12.5, the extension's own redacted summary (`context` in the hand-over body, rebuilt field by field and capped at 1.8 KB); it lives and dies with the job and is not part of the list the window gets or of the history. A finished download drops `job.failure` and keeps at most 6 recovery events. Save as file is `desktop/report-save.cjs` (command `save-report` of `desktop:action`; the system save dialog, UTF-8 without BOM, CRLF); in a browser the window downloads a Blob with the same name.

Main modules:

| Area | Files |
|---|---|
| Download list, scheduling, states, settings | `downloads.js` (the `DownloadQueue`, biggest file), `job-progress.js`, `automation.js` (scheduled resume) |
| Plain files (non-video) | `file-download.js`, `transfer.js` (segmented ranges), `connection-budget.js`, `rate-limit.js`, `verification.js` |
| Video sources | `media.js` (yt-dlp), `source-plan.js`, `quality.js`, `hls.js` + `hls-download.js` + `hls-size.js` (own HLS reader), `playlist.js`, `playlist-probe.js`, `sniffer.js` (throw-away browser for pages yt-dlp cannot resolve) |
| Recovery | `recovery.js`, `network.js` (stall detection, retries), `process.js` (kills whole tool process trees) |
| Error reports (0.22.9) | `failure.js` (the record written when an error happens, tags set by the network layer, the last 5 failed attempts), `report-redact.js` (the one privacy filter), `job-report.js` (report text and the bounded connection test), `handoff-context.js` (what is known about how a capture reached the app) |
| Subtitles and languages | `subtitles.js`, `text-decode.js`, `language-detect.js`, `language.js` |
| Browser bridge | `native-host.js`, `native-protocol.js`, `session.js` (cookies of one chosen video, memory only), `submissions.js` |
| Safety | `security.js` (URL/host checks, no private-network targets), `file-layout.js` (safe Windows names) |
| History | `history.js` (SQLite through `node:sqlite`, searched off the main thread) |
| Texts | `messages.js` reads keys from `public/strings.js` |

### App window (`public/`)

Plain ES modules and classic scripts, no framework, no build step. `index.html` + `app.js` is the main window; `tray.html` + `tray.js` is the small tray panel. Texts come from `strings.js` (en + tr) and `lang/<code>.js` (loaded only for the chosen language, `lang-load.js`, `ui-language.js`). Shared look: `ds.css`/`ds.js` (design system, see `design-system.md`), `theme.css`, `rtl.css` (Arabic only). `appearance.js` runs before first paint so the theme never flashes. The list renders rows by key (`rowKey`/`buildRow` in `app.js`): only rows whose data changed are rebuilt.

### Desktop shell (`desktop/`)

`main.cjs` is the Electron main process. It starts the engine with the bundled Node (`resources/runtime/node.exe` when packaged), points it at the data and download folders, and loads `http://127.0.0.1:<port>` in a window. The window is built only when it is shown and destroyed a minute after it is closed to the tray (memory). Other files: `tray-panel.cjs` (tray quick panel), `updater.cjs` (electron-updater; never downloads or installs without a click, never during a transfer), `browsers.cjs` (which browsers are installed, open the right store page), `clipboard-links.cjs` (optional, off by default), `job-location.cjs`, `texts.cjs` (reads `public/strings.js`).

### Extension (`extension/`)

Built by `scripts/release/build-extensions.js` into `build/extensions/chromium` and `build/extensions/firefox` (shared `ds.css`, `ds.js`, `strings.js` and language packs are copied in).

| File | Role |
|---|---|
| `manifest.json` | Source manifest; the build script writes the Chromium (service worker) and Firefox (event page, gecko id) variants. Permissions: `webRequest`, `storage`, `nativeMessaging`, `cookies`, `contextMenus`. |
| `core.js` | Shared background logic and the native-messaging client (`Client.request` reopens a closed channel). |
| `native.js` | The native port; closes itself after 60 s without pending requests (`IDLE_MS`). |
| `background.js` | Watches media requests (URLs and metadata only, session storage). |
| `float.js` | Backend of the on-page download panel: inspects the tab, asks the app for qualities, runs a page resolver in parallel when a candidate is slow (`PAGE_HEDGE_MS`). |
| `content.js` | Runs in the page's isolated world: finds videos incrementally (MutationObserver + shadow roots), draws the download button and panel, hides in full screen. |
| `control.js` | Toolbar icon = capture on/off, right-click menu (kept in English on purpose). |
| `link-download.js` | "Download with Hypernab" on a link. |
| `options.html/.js/.css` | Settings and diagnostics page. |
| `chromium-key.json` | Public key that pins the Chromium extension id (not a secret). |

Cookies are read only in `float.js`/`link-download.js` after the user's click, for that one address, and handed to the app; never stored.

### Native messaging

`scripts/setup/install-native.js` (also run by the packaged app at start) writes host manifests under `%LOCALAPPDATA%\Hypernab\NativeMessaging`, registers them in `HKCU` for Firefox, Chrome, Chrome for Testing, Edge and Brave, and compiles `src/windows-native-launcher.cs` with the .NET Framework `csc.exe` into `HypernabNative-<hash>.exe` (a new launcher version gets a new file name because the browser keeps the old exe open). The launcher starts `node src/native-host.js`, which forwards requests to the engine over HTTP with the pairing token, and can start the app (`--launch-server`, `--show-app`) when it is not running.

## Data on disk

| Where | What |
|---|---|
| `%APPDATA%\Hypernab\data` (packaged) or `./data` (dev, `HYPERNAB_DATA_DIR`) | `queue.json` (jobs; never cookies. A job keeps its source address, the page address and the browser's User-Agent/Referer so an expired captured address can be renewed from its page; `list()` leaves all of them out of API responses), `queue.json.settings.json`, `queue.json.history.sqlite`, `automation.json`, `pairing-token`, `window-state.json`, yt-dlp cache |
| `%USERPROFILE%\Downloads` (packaged; no sub-folder of its own, only the folder in use is created) or `./downloads` (dev, `HYPERNAB_DOWNLOAD_DIR`) | Downloaded files |
| Windows temp folder | Short-lived cookie file for one yt-dlp run (deleted at the end; leftovers swept at start) |

Environment variables read by the engine/shell: `HYPERNAB_PORT`, `HYPERNAB_DATA_DIR`, `HYPERNAB_DOWNLOAD_DIR`, `HYPERNAB_LOCALE` (force a Windows locale, used by tests), `HYPERNAB_NODE` (dev: which node.exe the shell starts). Test-only hooks start with `HD_` (see `testing.md`).

## Packaging

`npm run dist` runs `scripts/release/prepare-desktop.js` (copies `src/`, `public/`, the native installer, manifest, README and notices into `build/engine`, the running `node.exe` into `build/runtime`, the tools into `build/engine/tools`, and builds the extensions), then electron-builder makes `dist/Hypernab-Setup-<version>.exe` (NSIS, per-user, not code-signed). The `build` section of `package.json` holds the electron-builder config, including the GitHub publish target used by the updater.
