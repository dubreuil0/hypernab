# Changelog

[Türkçe](CHANGELOG.tr.md) · [README](README.md)

All released versions, newest first. Each version links to its release page. “Extension” is the browser extension, which is versioned separately and updates through the Chrome Web Store and Firefox Add-ons.

## [0.22.9](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.9) · 2026-12-18 · extension 0.12.5
- A failed download or look-up now has a **Report** button. It makes a plain-text report of that one error on your computer, shows it to you first, and you copy it or save it as a file. Nothing is sent by itself, and addresses, folders and user names are left out.
- A network that keeps cutting the connection is waited out: pieces are retried up to 8 times with a growing wait, and the connection count comes back by itself. When the network cuts a server before any data arrives, you now get a clear sentence instead of "read ECONNRESET"; other network errors also show a plain sentence in your language.
- Extension 0.12.5 sends a small summary of what it saw for the video (browser, page host, the candidates it found and which one it chose), so the report shows it too. Download speed, CPU and memory stay the same as 0.22.8 (measured). The new texts are not yet reviewed by native speakers.

## [0.22.8](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.8) · 2026-12-01 · extension 0.12.4
- A tidier main window: every download has a pause/resume button at the start of its row, the buttons above the list have words, and the search box is wide enough to read.
- Columns stay lined up whatever a download is doing; column widths can be dragged again and are remembered.
- Smaller status labels; the dense list stays one line per download.

## [0.22.7](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.7) · 2026-11-30 · extension 0.12.4
- The quality list in the extension's panel appears faster (about twice as fast in our test on a large video site), and the app uses less CPU while looking a video up.
- The Download button on a video now always opens its panel on the first click.
- When a site switches to another video without reloading the page, the previous video is never offered.

## [0.22.6](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.6) · 2026-11-29 · extension 0.12.3
- The extension picks the main video instead of a small preview, and its Download button no longer disappears.
- A simpler Download button and menu, with one row per quality.
- Sharper icons on larger display scaling.

## [0.22.5](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.5) · 2026-11-29 · extension 0.12.2
- Downloads from sites that limit connections no longer fail; they just slow down and carry on.

## [0.22.4](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.4) · 2026-11-29 · extension 0.12.2
- Your download folder now shows only finished files.
- Downloads carry on by themselves the next time the app opens. Paused downloads stay paused.
- Cancelling a download cleans up its unfinished files.

## [0.22.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.3) · 2026-11-28 · extension 0.12.2
- Fixed switches in Settings that looked wrong.

## [0.22.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.2) · 2026-11-28 · extension 0.12.2
- Leftover files from older versions are removed, and the freed space is shown once.
- New leftovers no longer pile up.

## [0.22.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.1) · 2026-11-28 · extension 0.12.2
- The app recovers by itself if its download part stops.
- Downloads that were running or waiting continue after an update or restart.
- A tidier list.

## [0.22.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.0) · 2026-11-28 · extension 0.12.2
- Redesigned Settings: one page, a search box and automatic saving.
- A new tray panel and a simpler history window.

## [0.21.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.21.0) · 2026-11-28 · extension 0.12.2
- A new, denser list layout (now the default): about three times as many downloads fit on screen.
- Choose how many downloads run at the same time (1–20).

## [0.20.5](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.5) · 2026-11-28 · extension 0.12.2
- Fixes and small improvements for downloads that come from several servers or run many at once.

## [0.20.4](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.4) · 2026-11-28 · extension 0.12.2
- Several downloads at once now reach a higher total speed.

## [0.20.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.3) · 2026-11-27 · extension 0.12.2
- The extension's download panel opens at once, even while other downloads are running.
- New update settings: “Check at start” and “Check now”.

## [0.20.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.2) · 2026-11-27 · extension 0.12.2
- Videos whose address has expired are renewed by themselves and the download carries on.
- New “Retry failed” button.

## [0.20.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.1) · 2026-11-16 · extension 0.12.2
- Downloads go straight into your Downloads folder.

## [0.20.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.0) · 2026-11-08 · extension 0.12.2
- Lighter on your computer: less memory used, with the same download speed.

## [0.19.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.19.0) · 2026-11-06 · extension 0.11.1
- One action bar for the list (select, pause, resume, cancel, remove), with Undo for removing.
- “Add for later” now simply means “do not start yet”.

## [0.18.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.18.0) · 2026-11-06 · extension 0.11.1
- Adding the browser extension is one click: the app opens the right store page for your browser.

## [0.17.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.17.1) · 2026-11-04 · extension 0.11.1
- Arabic joins the app languages, with a right-to-left layout.

## [0.17.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.17.0) · 2026-11-04 · extension 0.11.1
- Spanish, German, French, Russian and Portuguese join the app languages.

## [0.16.5](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.5) · 2026-11-03 · extension 0.11.1
- The speed limit is easier to find, and each Settings section has its own “Reset to defaults”.

## [0.16.4](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.4) · 2026-11-03 · extension 0.11.1
- A shorter Settings page, with rarely needed options under “More settings”.

## [0.16.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.3) · 2026-11-03 · extension 0.11.1
- More downloads carry on from where they stopped.
- Cancelling deletes the unfinished files.
- Subtitles are put inside the video by default.

## [0.16.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.2) · 2026-11-02 · extension 0.11.1
- The app recognises the extension from the Chrome Web Store.

## [0.16.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.1) · 2026-11-02 · extension 0.11.1
- The extension keeps no trace of the pages you visit and asks for fewer permissions.
- The privacy text now says exactly what is stored.

## [0.16.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.0) · 2026-11-02 · extension 0.11.0
- New: right-click a link and choose “Download with Hypernab”.
- The extension no longer takes over the browser's own downloads, and needs fewer permissions.
- A privacy policy was added.

## [0.15.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.15.0) · 2026-11-02 · extension 0.10.0
- Add up to 100 links at once.
- Optional: add links found in the clipboard, and sort new downloads into folders by type (both off by default).

## [0.14.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.14.0) · 2026-11-02 · extension 0.9.0
- The app and the extension come in English and Turkish, following the language of Windows.
- Subtitle languages are recognised more reliably.

## [0.13.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.13.1) · 2026-11-01 · extension 0.8.1
- The toolbar icon turns grey with a red slash when catching is off.
- The capture window opens in the middle of the browser window you are looking at.

## [0.13.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.13.0) · 2026-11-01 · extension 0.8.0
- No more pop-up: click the toolbar icon to turn catching on or off, and right-click it for a menu.
- New extension settings page.

## [0.12.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.12.2) · 2026-11-01 · extension 0.7.0
- Optional “Save as MKV” for videos with subtitles, so VLC shows the default subtitle by itself.

## [0.12.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.12.1) · 2026-10-31 · extension 0.7.0
- A better choice of default subtitle.

## [0.12.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.12.0) · 2026-10-31 · extension 0.7.0
- Choose your default subtitle language and sound language.
- A redesigned download panel on the page that follows the dark or light theme.

## [0.11.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.11.3) · 2026-10-31 · extension 0.6.2
- Subtitles are recognised better, and the full-length one becomes the default.

## [0.11.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.11.2) · 2026-10-31 · extension 0.6.2
- Choose the sound when a video has several (for example dubbed and original), and a Refresh button to scan the video again.
- A speed limit now applies to running downloads at once.

## [0.11.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.11.0) · 2026-10-30 · extension 0.6.0
- Browser file downloads could be handed to Hypernab (replaced by the right-click item in 0.16.0).

## [0.10.25](https://github.com/dubreuil0/hypernab/releases/tag/v0.10.25) · 2026-10-30
- A release to test updating. No change in behaviour.

## [0.10.24](https://github.com/dubreuil0/hypernab/releases/tag/v0.10.24) · 2026-10-30
- The app can now update itself: new versions are checked and verified before they are installed.
