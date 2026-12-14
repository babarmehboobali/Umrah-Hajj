function parseHexRgb(hex: string): [number, number, number] | null {
  const clean = hex.trim().replace(/^#/, '');
  if (!/^[0-9a-fA-F]{3}$|^[0-9a-fA-F]{6}$/.test(clean)) return null;
  const full =
    clean.length === 3
      ? clean
          .split('')
          .map((ch) => ch + ch)
          .join('')
      : clean;
  const num = parseInt(full, 16);
  return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
}

function channelToLinear(c8: number): number {
  const srgb = c8 / 255;
  return srgb <= 0.04045 ? srgb / 12.92 : Math.pow((srgb + 0.055) / 1.055, 2.4);
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHexRgb(hex);
  if (!rgb) return 0;
  const lin = rgb.map(channelToLinear);
  const r = lin[0] ?? 0;
  const g = lin[1] ?? 0;
  const b = lin[2] ?? 0;
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const lumA = relativeLuminance(hexA);
  const lumB = relativeLuminance(hexB);
  const lighter = Math.max(lumA, lumB);
  const darker = Math.min(lumA, lumB);
  return (lighter + 0.05) / (darker + 0.05);
}

export function meetsWcagAA(hexA: string, hexB: string, largeText = false): boolean {
  const threshold = largeText ? 3.0 : 4.5;
  return contrastRatio(hexA, hexB) >= threshold;
}

/**
 * QA 2026-12-01: the palette slot (among `candidates`) that reads best on a filled control, e.g. text on the amber
 * "Turn on" button: dark ink on the light amber of dark palettes, white on Daylight's deep amber. Non-hex candidates
 * are skipped; falls back to the first candidate.
 */
export function readableInk(fill: string, candidates: string[]): string {
  let best = candidates[0] ?? '#000000';
  let bestRatio = -1;
  for (const c of candidates) {
    if (!/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/.test(c.trim())) continue;
    const r = contrastRatio(fill, c);
    if (r > bestRatio) {
      best = c;
      bestRatio = r;
    }
  }
  return best;
}

function parseRgba(color: string): [number, number, number, number] | null {
  const m = color.trim().match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})\s*(?:,\s*([\d.]+)\s*)?\)$/i);
  if (!m) return null;
  const a = m[4] === undefined ? 1 : Number(m[4]);
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number.isFinite(a) ? Math.min(1, Math.max(0, a)) : 1];
}

const toHex2 = (n: number) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0');

/**
 * Flattens a theme colour that may be translucent (`rgba(...)`, as hexA produces for derived bubble / soft slots)
 * over an opaque hex backdrop, so contrastRatio can be measured on what is really drawn. Hex input is returned as is.
 */
export function compositeOver(color: string, backdropHex: string): string {
  if (parseHexRgb(color)) return color;
  const fg = parseRgba(color);
  const bg = parseHexRgb(backdropHex);
  if (!fg || !bg) return backdropHex;
  const [r, g, b, a] = fg;
  return `#${toHex2(r * a + bg[0] * (1 - a))}${toHex2(g * a + bg[1] * (1 - a))}${toHex2(b * a + bg[2] * (1 - a))}`;
}

/**
 * Colour-slot choice: the first candidate (theme slots, in order of preference) that reaches `min` contrast against
 * `bg`; when none does, the candidate with the highest contrast. Keeps text/icons on themed surfaces readable in all
 * palettes without hard-coding a colour per theme.
 */
export function pickReadable(candidates: readonly string[], bg: string, min = 4.5): string {
  let best = candidates[0] ?? '#000000';
  let bestRatio = -1;
  for (const c of candidates) {
    const r = contrastRatio(c, bg);
    if (r >= min) return c;
    if (r > bestRatio) {
      best = c;
      bestRatio = r;
    }
  }
  return best;
}
