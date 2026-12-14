import { PixelRatio } from 'react-native';

export const MIN_TAP_STANDARD = 48;
export const MIN_TAP_PRIMARY = 56;

/**
 * Ensures interactive hit targets meet senior accessibility minimums
 * (48dp standard, 56dp for SOS / PTT / Undo) even under high font scaling.
 */
export function minTap(baseSize: number, isPrimaryEmergency = false): number {
  const floor = isPrimaryEmergency ? MIN_TAP_PRIMARY : MIN_TAP_STANDARD;
  return Math.max(baseSize, floor);
}

/**
 * Clamps effective font scale factor so labels stay legible up to 200%
 * without overflowing bounded containers.
 */
export function clampFontScale(scale: number, maxScale = 2.0): number {
  if (!Number.isFinite(scale) || scale <= 0) return 1.0;
  return Math.min(Math.max(scale, 0.85), maxScale);
}

/**
 * Computes scaled line height with generous breathing room for Arabic/Urdu diacritics
 * and 200% senior accessibility font scaling.
 */
export function accessibleLineHeight(fontSize: number, multiplier = 1.38): number {
  return Math.ceil(fontSize * multiplier);
}

/**
 * Returns current device font scale clamped safely to [0.85, 2.0].
 */
export function getSafeDeviceFontScale(): number {
  try {
    return clampFontScale(PixelRatio.getFontScale(), 2.0);
  } catch {
    return 1.0;
  }
}
