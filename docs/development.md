# Development

## Setup (once)

1. Windows 10/11 x64, Node.js 22.13+ (the installer bundles the Node you build with), Git.
2. `npm install`
3. Media tools into `tools/` (not in git; yt-dlp is the official one-folder build in `tools\yt-dlp\`): `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\setup\install-ytdlp.ps1 -Version 2026.08.19` and `...\install-ffmpeg.ps1`, then `npm run verify-tools`. Always pass the pinned yt-dlp version shown in [tools/README.md](../tools/README.md); without `-Version` the script installs the latest release, which may be slower (see decisions.md).
4. For real-browser tests: `npm run test:browsers:prepare` (downloads Chrome for Testing, Firefox and geckodriver into `%LOCALAPPDATA%\Temp\opencode\hypernab-browser-tools`; run it again if that temp folder was cleaned).
5. Privacy terms: the privacy check refuses to run without a local `.privacy-terms` file in the repository root (git-ignored, never published). One case-insensitive regular expression per line, `#` for comments: real names, personal e-mail ids, private site names. Keep the terms of every previous maintainer in it as well, so their names can never slip into a release. Then `node scripts/release/privacy-check.js --install-hook` installs the git pre-push gate. The check also flags the current Windows user name automatically.

## Fresh machine / after reinstall

Use this after a Windows reinstall, on a new PC, or when a different agent takes over from a backup of the folder.

1. **Get the sources.** Either clone `https://github.com/dubreuil0/hypernab` or copy the backed-up project folder back. A copy may contain local-only items. `node_modules`, `dist` and `tools` can be rebuilt (below). `handover/` (private history and notes) and `.privacy-terms` cannot be rebuilt, so keep them in any backup; a fresh clone does not have them. Check `git status --short` and `git log origin/main..HEAD`: commits that were never pushed exist only in the copy, so push them (with the owner's approval) before discarding anything.
2. **Install Node.js 22.13 or newer and Git**, open a new terminal (so PATH is reloaded), run `node -v`.
3. **`npm install`** in the project root. In Windows PowerShell, if it says "running scripts is disabled", use `npm.cmd` instead (or set `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`).
4. **Restore `tools/`** (git-ignored, about 230 MB): run the two helper scripts of step 3 above, then `npm run verify-tools`. Pinned yt-dlp: `2026.08.19` (folder build). If the backup still has `tools/`, just copy it back and run `npm run verify-tools`.
5. **Privacy terms file `.privacy-terms`** (project root, git-ignored, never published). It is the private deny-list of `scripts/release/privacy-check.js`: one case-insensitive regular expression per line, `#` starts a comment. It lists words that must never reach the repository or a release: the owner's real name and personal e-mail ids, private site names, every earlier maintainer's names. The file is not in git, so after a reinstall it is only there if it was backed up; if it is lost, **ask the owner for the terms** and recreate it (never guess, never copy terms into a tracked file). The check refuses to run without it. The current Windows user name is also flagged automatically.
6. **Install the pre-push gate:** `node scripts/release/privacy-check.js --install-hook`, then run `node scripts/release/privacy-check.js --repo` once; it must be clean.
7. **Git identity and GitHub login.** Commits use the project's GitHub no-reply identity: `git config user.name <github user>` and `git config user.email <id+user@users.noreply.github.com>` (take the exact values from the owner or from `git log -1 --format=%an,%ae` of an existing commit). `gh auth login` (GitHub CLI) is needed only to publish a release or read the release list; the owner does it.
8. **Check:** `npm test` (about 770 tests, about a minute), `npm run check`. For real-browser tests also `npm run test:browsers:prepare`; for the installer `npm run dist` (needs `tools/`).
9. **Not in the project folder, owner-only:** the installed app's data (`%APPDATA%\Hypernab\data`, the owner's real download list; never touch it, see "Protect the owner's data" below), the Chrome Web Store and Firefox Add-ons accounts, any code-signing certificate (none yet).

## Protect the owner's data

The owner's download list (running and failed rows) and half-written files are precious. Before any work that could affect them, copy `%APPDATA%\Hypernab\data` to a folder outside the repository (for example `Documents\Hypernab-backup\list-<timestamp>`, never committed) and verify the job count. Test engine changes on copies of a job and its partial file in a temp folder, never on real download files. Dev runs use `./data` or `HYPERNAB_DATA_DIR`, not the installed app's data.

## Running

| Command | What runs |
|---|---|
| `npm start` | Engine only; open `http://127.0.0.1:17846` in a browser. Data in `./data`, downloads in `./downloads`. |
| `npm run desktop` | Electron shell on the source tree (same `./data`). |
| `npm run build:extensions` | `build/extensions/{chromium,firefox}`. Load unpacked: Chromium → extensions page, Developer mode, *Load unpacked*; Firefox → `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on* → `manifest.json`. |
| `npm run install:native` | Lets the dev extension reach the dev engine (registers the native host for the current user). `npm run uninstall:native` removes it. |
| `npm run dist` | Installer in `dist/`. |

Do not run development builds against the installed app's data: the dev engine uses `./data` unless `HYPERNAB_DATA_DIR` says otherwise, and every test script uses its own temp folders and port.

## Where to change what

| Change | Files | Also update |
|---|---|---|
| A user-facing text | `public/strings.js` (en + tr), `public/lang/*.js` | extension texts: `extension/lang/*.js`; run `scripts/e2e/ui-language-check.js` |
| A setting | `src/downloads.js` (defaults, validation), `public/advanced.js` / `index.html` (UI) | `test/settings*.test.js`; "Reset to defaults" reads the engine's `defaults` |
| A new API route | `src/server.js` | if the extension uses it: `src/native-protocol.js` (allowed commands) |
| Download behaviour | `src/downloads.js`, `transfer.js`, `hls-download.js`, `recovery.js` | `test/` has one file per area; run `scripts/smoke/recovery-smoke.js` |
| Page capture | `extension/content.js`, `float.js`, `background.js` | `scripts/e2e/float-e2e.js`, `capture-e2e.js`, `overlay-real-browser.js` |
| Look of a control | `public/ds.css`, `ds.js` | `docs/design-system.md`, `scripts/e2e/ds-check.js` |
| Tray / window / updater | `desktop/*.cjs` | `scripts/e2e/desktop-smoke.js` after `npm run dist` |

## Conventions

- Code comments and docs in English; user texts only through `strings.js` keys.
- ES modules in `src/`, `public/`, `scripts/`; CommonJS (`.cjs`) in `desktop/` (Electron main).
- No new runtime dependency without a strong reason (the only one is `electron-updater`).
- Comments explain *why*; match the density of the surrounding code.

## Shell notes (Windows PowerShell)

- If `npm` fails in PowerShell with "running scripts is disabled" (`npm.ps1` blocked by the execution policy), use `npm.cmd`, or set the policy once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. A freshly installed tool (Git, Node) may not be on PATH in an already open shell: open a new one or reload PATH from the Machine and User environment.
- Run the unit tests with `npm test` (= `node --import ./test/setup-locale.js --test`). A bare `node --test` misses the locale pin and some Turkish-text assertions fail.
- Native tools write warnings to stderr, which PowerShell shows as red error records even when the exit code is 0; redirect to a file and read it, or check `$LASTEXITCODE`.
- Write commit message files without a BOM: `[IO.File]::WriteAllText(path, text, (New-Object Text.UTF8Encoding $false))`. `Set-Content -Encoding utf8` in PowerShell 5 adds one (it broke a version bump once).
- While `scripts/e2e/desktop-smoke.js` runs the `dist\win-unpacked` copy, Windows re-points the installed app's Start-menu shortcut (`%APPDATA%\Microsoft\Windows\Start Menu\Programs\Hypernab.lnk`) to that copy. This happens 1–2 s after the first test download finishes.
  - Ruled out: the notification and the AppUserModelID.
  - The smoke test now saves the shortcut and puts it back at the end, and prints a NOTE line about it.
  - If an older run or another script ran the copy, deleting `dist\win-unpacked` leaves a shortcut that says "the item has been changed or moved". In that case point the shortcut back to `%LOCALAPPDATA%\Programs\Hypernab\Hypernab.exe`.
  - Only a PC that also has a second copy of the app is affected.
