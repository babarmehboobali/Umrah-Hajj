/** Native direction follows the persisted app language. Root layouts establish an explicit LTR
 * baseline because screens already mirror their rows/text in JS; disable automatic physical
 * left/right swapping to avoid double mirroring, including bearing-based radar/compass layouts.
 */
import { isRtlLanguage } from '@/i18n/translations';
import type { SupportedLanguage } from '@/types';

export interface DirectionPlan {
  /** Right-to-left for this language (applied in JS by each screen). */
  wantRTL: boolean;
  /** The native layout is still right-to-left (older build / phone locale): clear it and restart once. */
  mustRestart: boolean;
}

export function planDirection(language: SupportedLanguage, nativeIsRTL: boolean): DirectionPlan {
  return { wantRTL: isRtlLanguage(language), mustRestart: nativeIsRTL !== isRtlLanguage(language) };
}

export interface I18nLike {
  isRTL: boolean;
  allowRTL(v: boolean): void;
  forceRTL(v: boolean): void;
  swapLeftAndRightInRTL?(v: boolean): void;
}

/** Apply the saved language and restart if native direction differs. */
export function applyDirection(i18n: I18nLike, language: SupportedLanguage): boolean {
  const plan = planDirection(language, i18n.isRTL);
  i18n.allowRTL(plan.wantRTL);
  i18n.forceRTL(plan.wantRTL);
  i18n.swapLeftAndRightInRTL?.(false);
  return plan.mustRestart;
}

/** What a screen should render for the language: the only direction flag the UI uses. */
export function uiIsRTL(language: SupportedLanguage): boolean {
  return isRtlLanguage(language);
}
