import type { FiqhRuling, SupportedLanguage } from '@/types';
import { FIQH_RULINGS_DATA } from '@/content/internalReview';
import { getContentChannel, type ContentChannel } from '@/content/contentChannel';
import { CONTENT_APPROVALS, type ContentApproval } from '@/content/contentApprovals';
import { reviewedFiqhViews } from '@/content/reviewedFiqh';

/**
 * ISL fix r1 (D3): the ruling text lives in the internal review module (src/content/internalReview). Release builds
 * resolve that module to an empty stub (metro.config.js), so FIQH_RULINGS is empty there and no ruling text is in
 * the bundle. Jest and the internal review build see the full data. Raw data for tests and review tooling only: no
 * screen or engine may show it (ISL fix r8; __tests__/islFixR8ContentScreens.test.ts checks the imports).
 */
export const FIQH_RULINGS: FiqhRuling[] = FIQH_RULINGS_DATA;

/**
 * ISL fix r8 (review r7 C-R7-D1 / R7-5): kept for older callers and tests, now a thin wrapper over the one per-language
 * reviewed projection (src/content/reviewedFiqh.ts). Before r8 this returned the shared English ruling JSON, which a
 * screen then showed unlabelled in every language whichever single language was approved. It is now the English view:
 * the approved English text only (internal review: every ruling). Screens use `reviewedFiqhViews(language)`.
 * @deprecated use reviewedFiqhViews from '@/content/reviewedFiqh'.
 */
export function visibleFiqhRulings(
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): FiqhRuling[] {
  return reviewedFiqhViews('en', channel, approvals);
}

/**
 * ISL fix r8: the per-language reviewed projection (own approved text, else approved English marked "[English]", else
 * nothing). @deprecated use reviewedFiqhViews from '@/content/reviewedFiqh'.
 */
export function getLocalizedFiqhRulings(
  lang: SupportedLanguage,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): FiqhRuling[] {
  return reviewedFiqhViews(lang, channel, approvals);
}
