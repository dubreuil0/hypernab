# Hypernab

[Türkçe](README.tr.md)

**Hypernab downloads the video you are watching in your browser, in the quality you pick, with one click.** A browser extension finds the video; a free Windows app fetches it fast and picks up where it stopped if interrupted. Your files stay on your PC: no account, no cloud, no tracking.

**Version:** app 0.22.6 · extension 0.12.3 · Windows 10/11 (x64)

## What it does

- **Fast downloads that resume.** A file is downloaded in several pieces at once, and carries on from where it stopped after a pause or a lost connection.
- **Catches the video you are playing.** Play a video in your browser, click the **Download** button that appears, and choose the quality. If the video has several sounds or subtitles, you choose those too.
- **Right-click any link → Download with Hypernab.** Works for any file, in every supported browser.
- **Many links at once.** Paste up to 100 links, or add the episodes you want from a playlist.
- **A list you control.** Choose how many downloads run at the same time, schedule them to start later, drag them into your own order, and search your history.
- **Recovers by itself.** Temporary errors are retried, downloads continue after a crash, an update or a power cut, and servers that limit connections are handled by slowing down instead of failing.
- **Keeps your download folder clean.** Unfinished parts stay in a hidden work folder, and the file appears only when it is finished and checked. Leftovers from older versions are removed.
- **Your language, your look.** English, Turkish, Spanish, German, French, Russian, Portuguese and Arabic; light and dark theme.

## Get started

1. **Download the installer** from the [latest release](../../releases/latest) (`Hypernab-Setup-<version>.exe`).
2. **Run it.** The installer is not code-signed yet, so Windows may warn about an “unknown publisher”: click **More info → Run anyway**.
3. **Add the browser extension:**
   - Chrome, Edge, Brave, Opera and other Chromium browsers: [Chrome Web Store](https://chromewebstore.google.com/detail/decnigdaajpbapbcaieefjnjapeombpb)
   - Firefox: [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/hypernab-video-catcher/)

   On a first start the app offers to open the right store page for you. The browser always asks you to press its own “Add” button.

**Using it:** play a video, click the **Download** pill next to it and choose a quality. Or right-click a link and choose **Download with Hypernab**. Click the Hypernab icon in the browser toolbar to turn capture on or off.

## Privacy in short

- Everything runs on your computer. The app listens only on `127.0.0.1`.
- No account, no telemetry. Nothing is sent anywhere except the downloads you ask for (and a check for new versions on GitHub, which you can turn off).
- Browser cookies are read only when you click, only for that one address, kept in memory and never saved.
- DRM-protected content is not bypassed.

Full policy: [PRIVACY.md](PRIVACY.md).

## Requirements

Windows 10 or 11 (64-bit). Everything else (yt-dlp, FFmpeg, ffprobe) comes with the installer.

## Good to know

- It does not work on every site; sites change. The extension's settings page has a button that copies a diagnostic report (without cookies or query strings).
- Subtitles that a page only draws over the video cannot be captured.
- The translations have not been reviewed by native speakers yet.

<details>
<summary><b>More about the features</b></summary>

- **Download list.** The default layout is **Dense** (one line per download); Compact and Normal are in Settings → General → Layout. “At most [N] downloads at once” is a tick box and a number (1–20); unticked, every download starts. A pause keeps everything. Cancelling deletes only that download's half-written files. Removing entries from the list never deletes files and can be undone for a short while. “Add for later” adds a download that simply does not start yet; Resume starts it. The scheduler resumes everything at a chosen time. **Retry failed** restarts every failed download.
- **Settings.** One column with every setting's description in view, a search box, automatic saving, and a "Reset to defaults" button per section.
- **Segments and limits.** The number of connections adapts; a speed limit applies to a running download at once. When a server answers “too many connections” (HTTP 429/503), that download uses fewer connections, waits as the server asks and keeps every finished part.
- **Automatic recovery.** Limited, cancellable retries after temporary errors; only the damaged part is downloaded again. Downloads that were running or waiting continue at the next start, however the app was closed (updated, crashed, power loss). Paused downloads stay paused. If the download address of a captured video has expired, the app fetches a fresh one from the video's page and continues from the saved part when the file is the same.
- **A clean folder.** Unfinished parts (`.part`, `.ranges.json`, stream pieces) live in a hidden `.hypernab-work` folder inside the download folder. Old `.previous-…` leftovers are removed at the first start of a new version and the freed space is shown once. The engine that downloads is watched and restarted within seconds if it stops.
- **Streams and checks.** HLS and separate picture/sound streams are merged with FFmpeg and verified with ffprobe. Files are saved under their real name and checked for size and structure; Windows' “downloaded from the internet” mark is added. Existing files are never overwritten.
- **Sound and subtitles.** The sound playing in the player is preselected; you can also choose a sound language. Subtitles are embedded in the video by default; you can also write a side `.srt`, both, or none. Optionally the video is saved as mkv so VLC opens the default subtitle by itself.
- **Several links.** The button next to the link box takes up to 100 links, one per line. Optionally (Settings → Desktop, off by default) the app offers to add links it finds in the clipboard when its window gets focus.
- **Folders and names.** Safe Windows file names in any alphabet. One switch sorts new downloads into Video, Music, Images, Documents, Archives, Programs and Other folders (files already downloaded are never moved).
- **Tray.** A quick panel with total speed, the “at the same time” setting and one line per download; pause or resume one or all.
- **Light on resources.** No blur, big shadows or endless animation; the main window is only built when shown.

</details>

<details>
<summary><b>Using the extension</b></summary>

- There is no pop-up. **Clicking** the toolbar icon turns capture on or off (when off, the icon is grey with a red slash, no button appears on pages and nothing is captured). **Right-clicking** it opens a menu: *Open Hypernab*, *Inspect this page*, *Capture videos*, *Settings and diagnostics*.
- The **Download** button next to a playing video lists qualities with their sizes: a filled button downloads now, a framed button adds it for later. The page's **Refresh** button scans the video again. Hypernab never silently falls back to a quality you did not choose.
- **Download with Hypernab** on a link: nothing is paused, held or watched in the browser. A link to a web page (not a file) is refused with a reason. The result shows on the toolbar icon for a moment (“OK”, “=” already in the list, or “!” with the reason as a tooltip). If the app is closed it is started.
- The extension asks for no `downloads` permission. The row at the top of the app's **Settings** shows whether the extension has reached the app and offers a repair if not.
- For development: `npm run build:extensions` builds the Chromium and Firefox packages in `build/extensions`. Load the Chromium one with *Load unpacked*, the Firefox one at `about:debugging#/runtime/this-firefox` → *Load Temporary Add-on*.

</details>

<details>
<summary><b>Updates and stored data</b></summary>

- **Updates.** A minute after it starts, the app checks once for a new version (Settings → Desktop → Updates → “Check at start”, on by default; “Check now” and the tray menu also work). A new version is **never downloaded without your approval**; it downloads in the background. The restart to install is offered **only when no download is active**; the engine is stopped safely first, and your list and settings are kept. The package comes from the release page and is verified with its SHA-512 digest.
- **Stored data.** The download list (`queue.json` in `%APPDATA%\Hypernab\data`) keeps for each job its file name, state, folder, source address, the page address (without query) and the User-Agent; the history keeps title, file name, folder, site, size and times. **Cookies and other request headers are never saved.** For the media engine (yt-dlp), cookies go to a short-lived temporary file for that one run, deleted when it ends. The data folder stays when you uninstall; delete it to remove everything.

</details>

<details>
<summary><b>For developers</b></summary>

Requirement: Node.js 22.13 or newer.

```
npm install
npm test                  # unit tests
npm run check             # syntax check
npm run build:extensions  # extension packages
npm run dist              # Windows installer (dist/)
node scripts/e2e/desktop-smoke.js   # end-to-end check of the packaged app
```

Texts live in `public/strings.js` (English and Turkish) and `public/lang/`; new text is never written into the code. Before a release, `node scripts/release/privacy-check.js --repo --package --history` is run.

Developer guide: [AGENTS.md](AGENTS.md) (overview, repository map, rules) and [docs/](docs/README.md).

</details>

## More

[Changelog](CHANGELOG.md) · [Privacy policy](PRIVACY.md) · [Third-party notices](THIRD_PARTY_NOTICES.md)

## License

All rights reserved. The installer contains Electron, Node.js, yt-dlp and FFmpeg unchanged; see [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) for their licences.
