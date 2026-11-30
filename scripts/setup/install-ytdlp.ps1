# Installs the official one-folder Windows build of yt-dlp (yt-dlp_win.zip) as tools\yt-dlp\yt-dlp.exe + tools\yt-dlp\_internal\.
# Optional -ToolsDirectory <folder>: install there instead of the repository's tools folder.
# Optional -Version <tag> (for example 2026.08.19): install that release instead of the latest one. The shipped version is chosen on purpose.
param([string]$ToolsDirectory, [string]$Version)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$tools = if ($ToolsDirectory) { $ToolsDirectory } else { Join-Path $root 'tools' }
$target = Join-Path $tools 'yt-dlp'
$staging = Join-Path $tools 'yt-dlp.download'
New-Item -ItemType Directory -Force -Path $tools | Out-Null
if (Test-Path $target) {
    throw 'tools\yt-dlp klasoru zaten var. Bu betik mevcut kurulumun uzerine yazmaz. Guncellemeyi elle yapabilirsiniz.'
}
if (Test-Path $staging) { Remove-Item -Path $staging -Recurse -Force }
try {
    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
    Write-Host 'Resmi yt-dlp surumu GitHub uzerinden kontrol ediliyor...'
    if ($Version -and $Version -notmatch '^[0-9][0-9A-Za-z._-]{2,30}$') { throw 'Gecersiz surum etiketi.' }
    $releaseUri = if ($Version) { "https://api.github.com/repos/yt-dlp/yt-dlp/releases/tags/$Version" } else { 'https://api.github.com/repos/yt-dlp/yt-dlp/releases/latest' }
    $release = Invoke-RestMethod -Uri $releaseUri -Headers @{ 'User-Agent' = 'Hypernab-Setup' }
    $binary = $release.assets | Where-Object { $_.name -eq 'yt-dlp_win.zip' } | Select-Object -First 1
    $checksums = $release.assets | Where-Object { $_.name -eq 'SHA2-256SUMS' } | Select-Object -First 1
    if (-not $binary -or -not $checksums) { throw 'Resmi surumde gerekli dosyalar bulunamadi.' }
    $sums = (Invoke-WebRequest -UseBasicParsing -Uri $checksums.browser_download_url).Content
    if ($sums -is [byte[]]) { $sums = [Text.Encoding]::UTF8.GetString($sums) }
    $match = [regex]::Match([string]$sums, '(?m)^([a-fA-F0-9]{64})\s+\*?yt-dlp_win\.zip\s*$')
    if (-not $match.Success) { throw 'SHA256 dogrulama degeri bulunamadi.' }
    New-Item -ItemType Directory -Force -Path $staging | Out-Null
    $zip = Join-Path $staging 'yt-dlp_win.zip'
    Invoke-WebRequest -UseBasicParsing -Uri $binary.browser_download_url -OutFile $zip
    $actual = (Get-FileHash -Algorithm SHA256 -Path $zip).Hash
    if ($actual -ne $match.Groups[1].Value) { throw 'SHA256 eslesmedi; kurulum durduruldu.' }
    $unpacked = Join-Path $staging 'unpacked'
    Expand-Archive -Path $zip -DestinationPath $unpacked
    if (-not (Test-Path (Join-Path $unpacked 'yt-dlp.exe')) -or -not (Test-Path (Join-Path $unpacked '_internal'))) { throw 'Arsiv beklenen yt-dlp.exe + _internal icerigini vermedi.' }
    Move-Item -Path $unpacked -Destination $target
    Write-Host "Kuruldu: $($release.tag_name) ($actual). SHA256 dogrulandi."
    Write-Host 'Birlestirme icin ffmpeg.exe ve ffprobe.exe dosyalarini tools klasorune ekleyin.'
} finally {
    if (Test-Path $staging) { Remove-Item -Path $staging -Recurse -Force }
}
