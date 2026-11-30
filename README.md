# Hypernab

[Türkçe](README.tr.md)

**Hypernab is a free Windows app and browser extension that catches videos on web pages and downloads them.** Your files stay on your PC: no account, no cloud, no tracking.

**Version:** app 0.22.8 · extension 0.12.4 · Windows 10/11 (x64)

## What it does

- **Catches the video you are playing.** Play a video in your browser, click the **Download** button that appears and choose the quality. If the video has several sounds or subtitles, you choose those too.
- **Right-click any link → Download with Hypernab.** Works for any file.
- **Many links at once.** Paste up to 100 links, or add the episodes you want from a playlist.
- **A list you control.** Choose how many downloads run at the same time, pause and resume, schedule downloads for later, put them in your own order and search your history.
- **Your language, your look.** English, Turkish, Spanish, German, French, Russian, Portuguese and Arabic; light and dark theme.

## Get started

1. **Download the installer** from the [latest release](../../releases/latest) (`Hypernab-Setup-<version>.exe`).
2. **Run it.** The installer is not code-signed yet, so Windows may warn about an “unknown publisher”: click **More info → Run anyway**.
3. **Add the browser extension:**
   - Chrome, Edge, Brave, Opera and other Chromium browsers: [Chrome Web Store](https://chromewebstore.google.com/detail/decnigdaajpbapbcaieefjnjapeombpb)
   - Firefox: [Firefox Add-ons](https://addons.mozilla.org/en-US/firefox/addon/hypernab-video-catcher/)

   On a first start the app offers to open the right store page for you. The browser always asks you to press its own “Add” button.

**Using it:** play a video, click the **Download** button next to it and choose a quality. Or right-click a link and choose **Download with Hypernab**. Click the Hypernab icon in the browser toolbar to turn catching on or off.

## Privacy in short

- Everything runs on your computer. The app listens only on `127.0.0.1`.
- No account, no telemetry. Nothing is sent anywhere except the downloads you ask for (and a check for new versions on GitHub, which you can turn off).
- Browser cookies are read only when you click, only for that one address, kept in memory and never saved.
- DRM-protected content is not bypassed.

Full policy: [PRIVACY.md](PRIVACY.md).

## Requirements

Windows 10 or 11 (64-bit). Everything else (yt-dlp, FFmpeg, ffprobe) comes with the installer.

## Good to know

- It does not work on every site; sites change. The extension's settings page has a button that copies a report you can share when something fails (it contains no cookies).
- Subtitles that a page only draws over the video cannot be caught.
- The translations have not been checked by native speakers yet.

<details>
<summary><b>More about the features</b></summary>

- **Download list.** One line per download by default; Compact and Normal layouts are in Settings → General → Layout. You can limit how many downloads run at the same time (1–20). Pausing keeps everything. Cancelling deletes only that download's unfinished files. Removing entries from the list never deletes your files and can be undone for a short while. “Add for later” adds a download without starting it. You can also start everything at a time you choose, and retry all failed downloads in one click.
- **Settings.** One page with a description for every setting, a search box, automatic saving and a “Reset to defaults” button for each section. You can also set a speed limit.
- **If something goes wrong.** Short errors are retried by themselves. Downloads that were running or waiting start again the next time the app opens. Paused downloads stay paused. If the address of a captured video has expired, the app gets a new one and carries on.
- **A clean folder.** Unfinished files are kept out of sight in your download folder, and a file appears only when it is finished. Existing files are never overwritten.
- **Sound and subtitles.** The sound playing in the player is preselected, and you can choose a sound language. Subtitles are put inside the video by default; you can also get a separate subtitle file, both, or none. Optionally the video is saved as MKV so VLC shows the default subtitle by itself.
- **Several links.** The button next to the link box takes up to 100 links, one per line. Optionally (Settings → Desktop, off by default) the app offers to add links it finds in the clipboard.
- **Folders and names.** File names are always safe for Windows, in any alphabet. One switch sorts new downloads into Video, Music, Images, Documents, Archives, Programs and Other folders. Files you already have are never moved.
- **Tray.** A small panel with the total speed, the “at the same time” setting and one line per download. Pause or resume one or all.
- **Light on your PC.** No heavy effects, and the main window is only built when you open it.
- **Streams.** Videos that come in separate picture and sound parts are joined and checked automatically, and Windows' “downloaded from the internet” mark is added.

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
