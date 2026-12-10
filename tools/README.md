# Media tools

The folder `yt-dlp\` (with `yt-dlp.exe` and `_internal\`), `ffmpeg.exe` and `ffprobe.exe` go into this folder. They are not in git (`.gitignore`); the installer bundles them. The app never runs a tool from the system PATH.

- yt-dlp: the official one-folder build `yt-dlp_win.zip` from https://github.com/yt-dlp/yt-dlp/releases (starts faster than the one-file `yt-dlp.exe`, which unpacks itself on every run). The app uses `tools\yt-dlp\yt-dlp.exe` and falls back to a one-file `tools\yt-dlp.exe` for development; the installer build requires the folder. Helper (checks SHA-256, never overwrites): `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\setup\install-ytdlp.ps1` (-Version <tag> installs a given release, default latest; on a fresh machine always run it with `-Version 2026.08.19`, the pinned one). The script refuses to run when `tools\yt-dlp\` already exists. The shipped yt-dlp version is chosen deliberately (currently 2026.08.19: 2026.11.23 was measurably slower for look-ups); measure any update with `scripts/perf/capture-timing.js` before it ships.
- FFmpeg / ffprobe (Windows builds): https://ffmpeg.org/download.html#build-windows — helper: `powershell -NoProfile -ExecutionPolicy Bypass -File scripts\setup\install-ffmpeg.ps1`. It uses the Gyan.dev build listed on the FFmpeg site and checks the archive's SHA-256 (build and licence details: https://www.gyan.dev/ffmpeg/builds/). Existing tools are never overwritten.

By hand: copy only `bin/ffmpeg.exe` and `bin/ffprobe.exe` from the FFmpeg archive here. The tools keep their own licences (see `THIRD_PARTY_NOTICES.md`). yt-dlp is a third-party program and connects to the target sites while downloading.

Check them with `npm run verify-tools`.
