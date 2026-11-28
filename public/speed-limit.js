// The speed limit box of Settings: a number and a unit (KB/s or MB/s). The saved setting stays `speedLimitKiB` (whole KiB, 0 = unlimited,
// at most 1048576); these functions only turn what you type into that number and back. Pure, so they are tested without a browser.
export const MAX_KIB = 1048576;
export const UNITS = { kb: 1, mb: 1024 };

/** What you typed as KiB, or null when it is not a number from 0 up to the largest limit. A comma works as the decimal sign. */
export function parseSpeed(text, unit) {
  const cleaned = String(text ?? '').trim().replace(',', '.');
  if (!/^\d*\.?\d+$|^\d+\.$/.test(cleaned)) return null;
  const kib = Math.round(Number(cleaned) * (UNITS[unit] ?? 1));
  return Number.isFinite(kib) && kib >= 0 && kib <= MAX_KIB ? kib : null;
}

/** The number to show for `kib` in `unit` (at most two decimals, no trailing zeros). */
export function showSpeed(kib, unit) {
  const value = kib / (UNITS[unit] ?? 1);
  return String(Math.round(value * 100) / 100);
}

/** The unit that reads best for a saved value: MB/s for whole megabytes (and for no limit), otherwise KB/s. */
export function pickUnit(kib) { return kib === 0 || (kib >= 1024 && kib % 1024 === 0) ? 'mb' : 'kb'; }

/** One press of - or +: 0.5 MB/s or 100 KB/s. Never below 0 or above the largest limit; returns KiB. */
export function stepSpeed(kib, unit, direction) {
  const step = unit === 'mb' ? 512 : 100;
  return Math.min(MAX_KIB, Math.max(0, kib + direction * step));
}
