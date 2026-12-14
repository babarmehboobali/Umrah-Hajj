/**
 * ISL fix r6 test helpers: approvals in the per item / per language / per reviewed version shape
 * ({ itemId, locale, textSha256, reviewer, reviewedOn }). Test data only; the real register stays empty.
 *
 * The hash is computed from the REAL internal review fixtures (jest.requireActual), so a test that replaces
 * src/content/internalReview with the release stub still gets the hash a reviewer would have recorded.
 */
import { localesForItem, type ContentApproval } from '@/content/contentApprovals';
import { internalReviewPayload, reviewedTextSha256, type ReviewFixtures } from '@/content/reviewText';

const ZERO_HASH = '0'.repeat(64);

function realFixtures(): ReviewFixtures {
  return jest.requireActual('../../src/content/internalReview') as ReviewFixtures;
}

/** The hash a reviewer's approval of `itemId` in `locale` carries for the text as it is now (null: no text). */
export function currentHash(itemId: string, locale: string): string | null {
  return reviewedTextSha256(itemId, locale, internalReviewPayload(itemId, realFixtures()));
}

/** One approval of `itemId` in `locale` for the text as it is now (fields overridable). */
export function approval(itemId: string, locale?: string, extra: Partial<ContentApproval> = {}): ContentApproval {
  const loc = locale ?? localesForItem(itemId)[0] ?? 'en';
  const textSha256 = currentHash(itemId, loc) ?? ZERO_HASH;
  return { itemId, locale: loc, textSha256, reviewer: 'Shaykh Example Reviewer', reviewedOn: '2026-11-30', ...extra };
}

/** Approvals of `itemId` in every language that has text now (what "approve the whole item" means after r6). */
export function approveItem(itemId: string, reviewer = 'Shaykh Example Reviewer', reviewedOn = '2026-11-30', locales?: readonly string[]): ContentApproval[] {
  const out: ContentApproval[] = [];
  for (const locale of locales ?? localesForItem(itemId)) {
    const textSha256 = currentHash(itemId, locale);
    if (textSha256) out.push({ itemId, locale, textSha256, reviewer, reviewedOn });
  }
  return out;
}
