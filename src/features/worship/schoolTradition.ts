/**
 * Owner decision 2026-12-08 §6 / ISL-OD-5: Ja'fari (Shia) is approved as an optional, clearly identified
 * school-specific experience, built only from properly sourced material with qualified Ja'fari review. No such
 * material exists in the app yet, so the option is a disabled placeholder. Sunni rulings are never shown under it,
 * and nothing else in the app depends on it.
 */
import type { ReviewStatus } from '@/content/contentPolicy';

export type SchoolTradition = 'sunni_four' | 'jafari';

export interface TraditionEntry {
  id: SchoolTradition;
  enabled: boolean;
  reviewStatus: ReviewStatus | 'NOT APPLICABLE';
}

export const SCHOOL_TRADITIONS: readonly TraditionEntry[] = [
  { id: 'sunni_four', enabled: true, reviewStatus: 'NOT APPLICABLE' },
  // Enable only when sourced Ja'fari content exists and an owner-appointed Ja'fari reviewer has approved it.
  { id: 'jafari', enabled: false, reviewStatus: 'AWAITING RELIGIOUS REVIEW' },
];

export function isTraditionEnabled(id: SchoolTradition): boolean {
  return SCHOOL_TRADITIONS.some((t) => t.id === id && t.enabled);
}

export function selectableTradition(requested: SchoolTradition): SchoolTradition {
  return isTraditionEnabled(requested) ? requested : 'sunni_four';
}

/** Sunni (four-school) rulings belong only to 'sunni_four'. The Ja'fari list stays empty until its own content exists. */
export function rulingsForTradition<T>(tradition: SchoolTradition, sunniRulings: readonly T[]): readonly T[] {
  return tradition === 'sunni_four' ? sunniRulings : [];
}
