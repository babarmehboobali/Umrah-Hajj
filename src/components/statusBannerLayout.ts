/**
 * QA 2026-12-01 (Wayfinder): tab screens opened as modals (Wayfinder, Toolkit, Fiqh guide) float a round back button
 * at the top start corner, exactly where the StatusBanner chip starts, so it covered the chip text ("learby chat on").
 * GuideModalShell now tells the banner (through this context) to keep that corner free. Physical left/right are used
 * because the root layout is LTR and RTL is mirrored in JS.
 */
import { createContext } from 'react';

/** Size of the floating back button (>= 48 dp touch target). */
export const FLOATING_BACK_SIZE = 48;
/** Distance of the floating back button from the screen edge. */
export const FLOATING_BACK_EDGE = 8;
/** Normal horizontal padding of the StatusBanner row. */
export const BANNER_SIDE_PAD = 16;
/** Gap between the floating back button and the banner chip. */
const BACK_GAP = 8;

/** True inside GuideModalShell: a floating back button sits over the banner's start corner. */
export const FloatingBackContext = createContext(false);

export function statusBannerSidePadding(reserveBack: boolean, rtl: boolean): { paddingLeft: number; paddingRight: number } {
  const start = reserveBack ? FLOATING_BACK_EDGE + FLOATING_BACK_SIZE + BACK_GAP : BANNER_SIDE_PAD;
  return rtl ? { paddingLeft: BANNER_SIDE_PAD, paddingRight: start } : { paddingLeft: start, paddingRight: BANNER_SIDE_PAD };
}
