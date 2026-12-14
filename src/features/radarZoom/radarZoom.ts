/**
 * v11.2.0 radar zoom — PURE range/scale maths (unit-tested).
 * The radar shows "me" in the centre; `rangeM` is the distance from the centre to the outer ring.
 */
export const ZOOM_PRESETS_M = [10, 25, 50, 100, 250] as const;
export const MIN_RANGE_M = 5;
export const MAX_RANGE_M = 500;
export const DEFAULT_RANGE_M = 25;

export function clampRange(m: number): number {
  if (!Number.isFinite(m)) return DEFAULT_RANGE_M;
  return Math.min(MAX_RANGE_M, Math.max(MIN_RANGE_M, m));
}

/** Smallest preset that shows every member with 15 % margin (members beyond 250 m → 250 m). */
export function autoFitRange(distancesM: number[]): number {
  const valid = distancesM.filter((d) => Number.isFinite(d) && d >= 0);
  if (valid.length === 0) return DEFAULT_RANGE_M;
  const need = Math.max(...valid) * 1.15;
  for (const p of ZOOM_PRESETS_M) if (p >= need) return p;
  return ZOOM_PRESETS_M[ZOOM_PRESETS_M.length - 1]!;
}

/** Pinch: fingers apart (scale > 1) zooms IN, i.e. a smaller range. */
export function rangeFromPinch(startRangeM: number, scale: number): number {
  if (!Number.isFinite(scale) || scale <= 0) return clampRange(startRangeM);
  return clampRange(startRangeM / scale);
}

/** +/- buttons jump to the next preset (from any in-between pinch value). */
export function stepZoom(rangeM: number, dir: 'in' | 'out'): number {
  if (dir === 'in') {
    for (let i = ZOOM_PRESETS_M.length - 1; i >= 0; i--) if (ZOOM_PRESETS_M[i]! < rangeM - 0.5) return ZOOM_PRESETS_M[i]!;
    return ZOOM_PRESETS_M[0];
  }
  for (const p of ZOOM_PRESETS_M) if (p > rangeM + 0.5) return p;
  return ZOOM_PRESETS_M[ZOOM_PRESETS_M.length - 1]!;
}

/** Pixels from the centre for a member `distanceM` away; beyond range they sit on the edge (`clipped`). */
export function metersToPx(distanceM: number, rangeM: number, radiusPx: number): { r: number; clipped: boolean } {
  const range = clampRange(rangeM);
  const d = Math.max(0, Number.isFinite(distanceM) ? distanceM : 0);
  if (d >= range) return { r: radiusPx, clipped: d > range };
  return { r: (d / range) * radiusPx, clipped: false };
}

const NICE = [1, 2, 2.5, 5];
function niceStep(raw: number): number {
  const pow = Math.pow(10, Math.floor(Math.log10(raw)));
  for (const n of NICE) if (n * pow >= raw) return n * pow;
  return 10 * pow;
}

/** Inner ring distances (2–3 rings) that relabel with the range, e.g. 25 m → [10, 20]; 100 m → [50]. */
export function ringStepsFor(rangeM: number): number[] {
  const range = clampRange(rangeM);
  const step = niceStep(range / 3);
  const out: number[] = [];
  for (let d = step; d < range - step * 0.25 && out.length < 3; d += step) out.push(Math.round(d * 10) / 10);
  return out;
}

export function formatRange(m: number): string {
  if (m >= 1000) return `${(m / 1000).toFixed(m % 1000 === 0 ? 0 : 1)} km`;
  return `${Math.round(m)} m`;
}

/** Ease-out tween value for smooth +/- animation (t in 0..1). */
export function tweenRange(from: number, to: number, t: number): number {
  const k = 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
  return from + (to - from) * k;
}
