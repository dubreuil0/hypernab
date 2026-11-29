# Changelog

[Türkçe](CHANGELOG.tr.md) · [README](README.md)

All released versions, newest first. Each version links to its release page. “Extension” is the browser extension, which is versioned separately and updates through the Chrome Web Store and Firefox Add-ons.

## [0.22.6](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.6) · 2026-11-29 · extension 0.12.3
- The extension now picks the main video instead of a small auto-playing preview, and its button no longer disappears when you reach for it.
- A simpler Download button and menu: one slim pill, one row per quality with a “download now” and an “add for later” button.
- Sharper icons at 125% and 150% display scaling.

## [0.22.5](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.5) · 2026-11-29 · extension 0.12.2
- Servers that limit connections (HTTP 429/503) no longer make a download fail: it uses fewer connections, waits as the server asks and keeps every finished part.
- Downloads from servers without such limits are unchanged.

## [0.22.4](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.4) · 2026-11-29 · extension 0.12.2
- Unfinished parts now stay in a hidden work folder inside your download folder, so only finished files show up.
- Downloads continue by themselves after any shutdown: closing, an update, a crash or a power cut. Paused downloads stay paused.
- Cancelling a stream download also removes its temporary pieces.

## [0.22.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.3) · 2026-11-28 · extension 0.12.2
- Fixed switches in Settings that showed a slanted mark instead of their round knob.

## [0.22.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.2) · 2026-11-28 · extension 0.12.2
- Old leftover parts (`.previous-…` files) are removed at the first start, and the freed space is shown once.
- New leftovers no longer pile up: they are deleted when their download finishes, is cancelled or is removed.

## [0.22.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.1) · 2026-11-28 · extension 0.12.2
- The download engine is watched and restarted within seconds if it stops or fails to start.
- Downloads that were running or waiting continue after an update or restart.
- Tidier list: aligned progress bars and “At most [N] downloads at once” as a sentence.

## [0.22.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.22.0) · 2026-11-28 · extension 0.12.2
- Redesigned Settings: one column, a search box, automatic saving, a clearer scheduler and a speed limit with − / +.
- New tray panel and a one-line-per-download history window.

## [0.21.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.21.0) · 2026-11-28 · extension 0.12.2
- New Dense list layout (now the default): one line per download, about three times as many visible at once.
- “At the same time” is now a tick box and a number (1–20); new installs start at 6.

## [0.20.5](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.5) · 2026-11-28 · extension 0.12.2
- The same file coming from another server no longer fails or restarts from zero: the bytes are compared and the download continues if they match.
- Many downloads at once no longer fail while waiting for a free connection.

## [0.20.4](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.4) · 2026-11-28 · extension 0.12.2
- Several downloads at once share more connections, so the total speed is higher (about 60% in a test against a site that limits each file).

## [0.20.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.3) · 2026-11-27 · extension 0.12.2
- The extension's download panel opens at once even while other downloads are running, and connections are shared fairly.
- New update settings: “Check at start” and “Check now”.

## [0.20.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.2) · 2026-11-27 · extension 0.12.2
- Expired video addresses are renewed by themselves, and the download continues from the part already saved.
- New “Retry failed” button.

## [0.20.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.1) · 2026-11-16 · extension 0.12.2
- Downloads go straight into your Downloads folder, without a “Hypernab” folder of their own.

## [0.20.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.20.0) · 2026-11-08 · extension 0.12.2
- Lighter on your computer: less memory in the tray, a cheaper long list and a quieter extension. Download speed is unchanged.

## [0.19.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.19.0) · 2026-11-06 · extension 0.11.1
- One action bar for the list (select, pause, resume, cancel, remove), with Undo for removing from the list.
- The queue is gone: “Add for later” simply means “do not start yet”.

## [0.18.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.18.0) · 2026-11-06 · extension 0.11.1
- Adding the browser extension is one click: the app opens the right store page for your browser.
- The old manual setup was removed.

## [0.17.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.17.1) · 2026-11-04 · extension 0.11.1
- Arabic joins the app languages, with a fully mirrored right-to-left layout.

## [0.17.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.17.0) · 2026-11-04 · extension 0.11.1
- Spanish, German, French, Russian and Portuguese join the app languages.

## [0.16.5](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.5) · 2026-11-03 · extension 0.11.1
- The speed limit is back in the open, and each Settings section has its own “Reset to defaults”.

## [0.16.4](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.4) · 2026-11-03 · extension 0.11.1
- A Settings page about half as tall, with rarely needed options under “More settings”.

## [0.16.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.3) · 2026-11-03 · extension 0.11.1
- Downloads made by the media engine carry on from where they stopped.
- Cancelling deletes the half-written files.
- Subtitles are embedded in the video by default, with no extra `.srt` next to it.

## [0.16.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.2) · 2026-11-02 · extension 0.11.1
- The app now recognises the extension from the Chrome Web Store.

## [0.16.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.1) · 2026-11-02 · extension 0.11.1
- Privacy clean-up: no trace of visited pages kept in the browser, and the privacy text now says exactly what is stored.
- The extension asks for fewer permissions.

## [0.16.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.16.0) · 2026-11-02 · extension 0.11.0
- New: right-click a link and choose “Download with Hypernab”.
- Removed the automatic takeover of the browser's own file downloads; the extension needs fewer permissions.
- A privacy policy was added.

## [0.15.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.15.0) · 2026-11-02 · extension 0.10.0
- Add up to 100 links at once.
- Optional clipboard offer and optional sorting of new downloads into folders by type (both off by default).

## [0.14.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.14.0) · 2026-11-02 · extension 0.9.0
- The app and the extension come in English and Turkish, following the language of Windows.
- Subtitle languages are recognised in 30 languages and old text encodings are read correctly.

## [0.13.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.13.1) · 2026-11-01 · extension 0.8.1
- The toolbar icon turns grey with a red slash when capture is off.
- The file-capture window opens centred on the browser window you are looking at.

## [0.13.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.13.0) · 2026-11-01 · extension 0.8.0
- No more pop-up: clicking the toolbar icon turns capture on or off, and a right-click opens a menu.
- New extension settings page.

## [0.12.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.12.2) · 2026-11-01 · extension 0.7.0
- Optional “Save as mkv” for videos with subtitles, so VLC opens the default subtitle by itself.

## [0.12.1](https://github.com/dubreuil0/hypernab/releases/tag/v0.12.1) · 2026-10-31 · extension 0.7.0
- Better default-subtitle choice: a short “foreign sentences only” track is no longer the default.

## [0.12.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.12.0) · 2026-10-31 · extension 0.7.0
- Choose your default subtitle language and sound language; the sound playing in the player is preselected.
- Redesigned download panel on the page that follows the dark/light theme.

## [0.11.3](https://github.com/dubreuil0/hypernab/releases/tag/v0.11.3) · 2026-10-31 · extension 0.6.2
- Subtitle files without a name are recognised by their words; the full-length track becomes the default; the default subtitle can also be written as a side `.srt`.

## [0.11.2](https://github.com/dubreuil0/hypernab/releases/tag/v0.11.2) · 2026-10-31 · extension 0.6.2
- Choose the sound when a video has several (for example dubbed and original), and a Refresh button to scan the video again.
- A speed limit now applies to running downloads at once, and HLS downloads keep finished segments after a pause.

## [0.11.0](https://github.com/dubreuil0/hypernab/releases/tag/v0.11.0) · 2026-10-30 · extension 0.6.0
- Browser file downloads could be handed to Hypernab (this was replaced by the right-click item in 0.16.0).

## [0.10.25](https://github.com/dubreuil0/hypernab/releases/tag/v0.10.25) · 2026-10-30
- A release to test the update flow. No change in behaviour.

## [0.10.24](https://github.com/dubreuil0/hypernab/releases/tag/v0.10.24) · 2026-10-30
- Update support: new versions are checked from the release page and verified with a SHA-512 digest.
