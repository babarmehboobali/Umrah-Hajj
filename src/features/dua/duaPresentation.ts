import type { ContentChannel } from '@/content/contentChannel';
import { ENGLISH_FALLBACK_LABEL } from '@/content/reviewText';
import type { DuaCategory, RitualDua } from '@/data/ritualDuas';

/** A deep link into an unavailable category must not hide an otherwise available approved catalog. */
export function availableDuaCategory(
  duas: readonly Pick<RitualDua, 'phase'>[],
  requested: string | undefined,
): DuaCategory | 'all' {
  return duas.some((dua) => dua.phase === requested) ? requested as DuaCategory : 'all';
}

/** Display status for text already returned by the content gate. This never selects or approves text. */
export function duaDisplayStatus(
  duas: readonly Pick<RitualDua, 'translationEn'>[],
  channel: ContentChannel,
): { awaitingReview: boolean; meaningFallback: boolean } {
  return {
    awaitingReview: channel === 'internal-review' && duas.length > 0,
    // Locale alone cannot tell whether its own meaning was approved, omitted, or replaced by English.
    meaningFallback: duas.some((dua) => dua.translationEn.startsWith(`${ENGLISH_FALLBACK_LABEL} `)),
  };
}

/** The selected Urdu meaning already occupies the main meaning field; render a second line only if distinct. */
export function secondaryUrduMeaning(
  dua: Pick<RitualDua, 'translationEn' | 'translationUr'>,
  language: string,
): string | null {
  return language === 'ur' && dua.translationUr && dua.translationUr !== dua.translationEn
    ? dua.translationUr
    : null;
}
