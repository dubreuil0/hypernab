// The Hypernab mark: a capital "H" whose right stem ends in a download arrow. Flat, two colours, drawn on a 256 grid.
// Every size is rendered straight from the geometry (not scaled down from a big bitmap), so small icons stay crisp.
// Writes: desktop/icon.svg|png|ico, desktop/icon-32.png (tray), extension/icons/icon-*.png, public/icon.svg.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';

const TILE = [0xb6, 0xf3, 0x6b], MARK = [0x14, 0x20, 0x10]; // the app's accent and ink colours
// A capital "H" whose right stem ends in the download arrow.
const DX = -12, DY = -2; // optical centring of the whole mark
export const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 256"><rect x="8" y="8" width="240" height="240" rx="52" fill="#b6f36b"/>'
  + `<g fill="#142010" transform="translate(${DX} ${DY})"><rect x="70" y="58" width="30" height="140"/><rect x="100" y="113" width="56" height="30"/>`
  + '<rect x="156" y="58" width="30" height="92"/><path d="M131 148H211L171 202Z"/></g></svg>\n';

function inTile(x, y) {
  const r = 52, dx = Math.max(8 + r - x, x - (248 - r), 0), dy = Math.max(8 + r - y, y - (248 - r), 0);
  return x >= 8 && x <= 248 && y >= 8 && y <= 248 && dx * dx + dy * dy <= r * r;
}
function inMark(x, y) {
  x -= DX; y -= DY;
  if (x >= 70 && x <= 100 && y >= 58 && y <= 198) return true; // left stem
  if (x >= 100 && x <= 156 && y >= 113 && y <= 143) return true; // crossbar
  if (x >= 156 && x <= 186 && y >= 58 && y <= 150) return true; // right stem
  if (y >= 148 && y <= 202) { const half = 40 * (202 - y) / 54; return Math.abs(x - 171) <= half; } // arrow head
  return false;
}
export function render(size) {
  const n = size <= 48 ? 8 : 4, scale = 256 / size, row = size * 4 + 1, pixels = Buffer.alloc(row * size);
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let tile = 0, mark = 0;
    for (let sy = 0; sy < n; sy++) for (let sx = 0; sx < n; sx++) {
      const x = (px + (sx + 0.5) / n) * scale, y = (py + (sy + 0.5) / n) * scale;
      if (inTile(x, y)) { tile++; if (inMark(x, y)) mark++; }
    }
    const alpha = tile / (n * n), ink = tile ? mark / tile : 0;
    const colour = TILE.map((c, i) => Math.round(c + (MARK[i] - c) * ink));
    pixels.set([...colour, Math.round(alpha * 255)], py * row + 1 + px * 4);
  }
  return png(size, pixels);
}
// Toolbar (extension) icons: every size is drawn on its own pixel grid instead of being scaled down. The edges of the tile, the stems, the
// crossbar and the arrow's base snap to whole pixels (16 px gets two-pixel stems, not 1.9 blurred ones); only the arrow's slanted sides and the
// tile's corners are anti-aliased. off: the grey, faded variant with a red slash that shows the capture switch is off.
export function renderCrisp(size, { off = false } = {}) {
  const s = size / 256, snap = v => Math.round(v * s), m = snap(8), box = size - 2 * m, radius = (52 * box) / 240;
  const stem = Math.max(1, snap(30)), lx = snap(58), rx = snap(144), top = snap(56), leftBottom = snap(196), baseY = snap(146), tip = snap(200);
  const barY = snap(111), cx = rx + stem / 2, half = Math.max(2, snap(40));
  const inTile = (x, y) => {
    if (x < m || x > size - m || y < m || y > size - m) return false;
    const dx = Math.max(m + radius - x, x - (size - m - radius), 0), dy = Math.max(m + radius - y, y - (size - m - radius), 0);
    return dx * dx + dy * dy <= radius * radius;
  };
  const inMark = (x, y) => {
    if (x >= lx && x < lx + stem && y >= top && y < leftBottom) return true;               // left stem
    if (x >= lx + stem && x < rx && y >= barY && y < barY + stem) return true;             // crossbar
    if (x >= rx && x < rx + stem && y >= top && y < baseY + 1) return true;                // right stem
    if (y >= baseY && y <= tip) return Math.abs(x - cx) <= half * (tip - y) / (tip - baseY); // arrow head
    return false;
  };
  const a0 = size * 0.94, b0 = size * 0.06, core = Math.max(0.9, size * 0.04), halo = core + Math.max(0.7, size * 0.02); // the slash from top right to bottom left
  const distance = (x, y) => Math.abs(x + y - size) / Math.SQRT2; // the line x + y = size, i.e. top right to bottom left
  const along = (x, y) => { const u = (x - y) / Math.SQRT2, from = (a0 - b0) / Math.SQRT2; return Math.abs(u) <= from; }; // stays inside the corners
  const n = size <= 48 ? 8 : 4, row = size * 4 + 1, pixels = Buffer.alloc(row * size);
  const TILE_OFF = [0xd2, 0xd2, 0xd2], MARK_OFF = [0x1a, 0x1a, 0x1a];
  for (let py = 0; py < size; py++) for (let px = 0; px < size; px++) {
    let r = 0, g = 0, b = 0, a = 0;
    for (let sy = 0; sy < n; sy++) for (let sx = 0; sx < n; sx++) {
      const x = px + (sx + 0.5) / n, y = py + (sy + 0.5) / n;
      let cr = 0, cg = 0, cb = 0, ca = 0;
      if (inTile(x, y)) { const c = inMark(x, y) ? (off ? MARK_OFF : MARK) : (off ? TILE_OFF : TILE); [cr, cg, cb] = c; ca = off ? 0.45 : 1; }
      if (off && along(x, y)) {
        const d = distance(x, y);
        if (d <= core) { cr = 0xc8; cg = 0x28; cb = 0x28; ca = 1; }
        else if (d <= halo) { const k = 0.85; cr = 0xf3 * k + cr * ca * (1 - k); cg = 0xf3 * k + cg * ca * (1 - k); cb = 0xf3 * k + cb * ca * (1 - k); ca = k + ca * (1 - k); cr /= ca; cg /= ca; cb /= ca; }
      }
      r += cr * ca; g += cg * ca; b += cb * ca; a += ca;
    }
    const count = n * n, alpha = a / count;
    pixels.set(alpha ? [Math.round(r / a), Math.round(g / a), Math.round(b / a), Math.round(alpha * 255)] : [0, 0, 0, 0], py * row + 1 + px * 4);
  }
  return png(size, pixels);
}
function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]); let crc = 0xffffffff;
  for (const byte of body) { crc ^= byte; for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0); }
  const head = Buffer.alloc(4), tail = Buffer.alloc(4); head.writeUInt32BE(data.length); tail.writeUInt32BE((crc ^ 0xffffffff) >>> 0);
  return Buffer.concat([head, body, tail]);
}
function png(size, pixels) {
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(size); ihdr.writeUInt32BE(size, 4); ihdr[8] = 8; ihdr[9] = 6;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), chunk('IHDR', ihdr), chunk('IDAT', deflateSync(pixels, { level: 9 })), chunk('IEND', Buffer.alloc(0))]);
}
function ico(sizes) {
  const images = sizes.map(render), header = Buffer.alloc(6 + 16 * sizes.length);
  header.writeUInt16LE(1, 2); header.writeUInt16LE(sizes.length, 4);
  let offset = header.length;
  sizes.forEach((size, i) => {
    const at = 6 + 16 * i; header[at] = size >= 256 ? 0 : size; header[at + 1] = size >= 256 ? 0 : size;
    header.writeUInt16LE(1, at + 4); header.writeUInt16LE(32, at + 6); header.writeUInt32LE(images[i].length, at + 8); header.writeUInt32LE(offset, at + 12);
    offset += images[i].length;
  });
  return Buffer.concat([header, ...images]);
}
const out = name => new URL(`../../${name}`, import.meta.url);
export const EXTENSION_ICON_SIZES = [16, 20, 24, 32, 40, 48, 96, 128], OFF_ICON_SIZES = [16, 20, 24, 32, 40, 48];
// Usage: node scripts/release/desktop-icon.js            everything (app icons and extension icons)
//        node scripts/release/desktop-icon.js extension   only extension/icons (toolbar sizes drawn one by one)
if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  fs.mkdirSync(out('extension/icons'), { recursive: true });
  if (process.argv[2] !== 'extension') {
    fs.writeFileSync(out('desktop/icon.svg'), svg);
    fs.writeFileSync(out('public/icon.svg'), svg);
    fs.writeFileSync(out('desktop/icon.png'), render(256));
    fs.writeFileSync(out('desktop/icon-32.png'), render(32));
    fs.writeFileSync(out('desktop/icon.ico'), ico([16, 20, 24, 32, 40, 48, 64, 128, 256]));
  }
  for (const size of EXTENSION_ICON_SIZES) fs.writeFileSync(out(`extension/icons/icon-${size}.png`), renderCrisp(size));
  for (const size of OFF_ICON_SIZES) fs.writeFileSync(out(`extension/icons/icon-off-${size}.png`), renderCrisp(size, { off: true }));
}
