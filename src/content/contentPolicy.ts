/**
 * ISL-OD-1 (owner decision 2026-12-08): the release-content acceptance rules. Pure; no content imports, so the data
 * modules (fiqhDatabase, ritualDuas) can use it without an import cycle.
 *
 * Only an owner-appointed religious reviewer can move an item to APPROVED. The separate owner-authorized
 * source_verified_quotation basis uses SOURCE VERIFIED / SOURCE_CHECKED for a closed quotation set; it never
 * represents AI research as human scholarly review. All other unaccepted text remains AWAITING RELIGIOUS REVIEW.
 *
 * Fix r1, owner policy (a): every religious text item (du'a Arabic, du'a meanings, ritual instruction notes, fiqh
 * rulings) needs explicit acceptance to reach release. The later 2026-12-13 source exception applies only to the
 * closed quotation set; all rulings and ritual instructions still require the original human-review path.
 */
import type { ContentChannel } from './contentChannel';
import { approvedIdsWithPrefix } from './contentApprovals';

export type ReviewStatus = 'AWAITING RELIGIOUS REVIEW' | 'IN REVIEW' | 'APPROVED' | 'SOURCE VERIFIED' | 'CHANGES REQUESTED' | 'WITHDRAWN';
export const DEFAULT_REVIEW_STATUS: ReviewStatus = 'AWAITING RELIGIOUS REVIEW';

/** Verdicts of content/PROVENANCE-REGISTER.md, plus own text and Qur'an/hadith wording (not copyrightable). */
export type LicenceStatus =
  | 'ALLOWED'
  | 'ALLOWED-WITH-CONDITIONS'
  | 'OWNER-DECISION'
  | 'EXCLUDED'
  | 'OWN-TEXT'
  | 'PRIMARY-SOURCE';

/** SOURCE = original Arabic; DRAFT = hand-written, unreviewed; MACHINE = machine translated; REVIEWED = reviewer-checked. */
export type TranslationStatus = 'SOURCE' | 'DRAFT' | 'MACHINE' | 'REVIEWED' | 'SOURCE_CHECKED';

export type ContentKind =
  | 'fiqh_ruling'
  | 'dua_arabic'
  | 'dua_meaning'
  | 'ritual_note'
  | 'recitation_audio'
  | 'quran_translation';

export interface ContentItem {
  id: string;
  kind: ContentKind;
  reviewStatus: ReviewStatus;
  licenceStatus: LicenceStatus;
  translationStatus?: TranslationStatus;
  locale?: string;
  /** Repository path for bundled files. */
  asset?: string;
  note?: string;
  /** Set only for an APPROVED item: the owner-appointed reviewer and the review date (contentApprovals.ts). */
  reviewer?: string;
  reviewedOn?: string;
  /** Truthful source-research provenance, separate from a human religious review. */
  acceptanceBasis?: 'source_verified_quotation';
  verifiedBy?: string;
  verifiedOn?: string;
  sourceRefs?: readonly string[];
  /** ISL fix r6: the languages with a valid approval (each for one reviewed text version). */
  approvedLocales?: readonly string[];
}

/** Hand-entered meanings (not machine translated); every other locale's du'a meaning is machine translated. */
export const HAND_ENTERED_MEANING_LOCALES: readonly string[] = ['en', 'ur'];

export function meaningTranslationStatus(locale: string): TranslationStatus {
  return HAND_ENTERED_MEANING_LOCALES.includes(locale) ? 'DRAFT' : 'MACHINE';
}

function licenceAllowsRelease(l: LicenceStatus): boolean {
  return l === 'ALLOWED' || l === 'ALLOWED-WITH-CONDITIONS' || l === 'OWN-TEXT' || l === 'PRIMARY-SOURCE';
}

/** The gate. The internal review channel keeps everything (each item still shows its review label). */
export function isIncludedInChannel(item: ContentItem, channel: ContentChannel): boolean {
  if (channel === 'internal-review') return true;
  if (!licenceAllowsRelease(item.licenceStatus)) return false;
  switch (item.kind) {
    case 'fiqh_ruling':
      return item.reviewStatus === 'APPROVED';
    case 'dua_meaning':
      // Arabic–translation matching needs reviewer approval (owner item 4); a machine translation never ships.
      return (item.reviewStatus === 'APPROVED' ||
        (item.reviewStatus === 'SOURCE VERIFIED' && item.acceptanceBasis === 'source_verified_quotation' && item.translationStatus === 'SOURCE_CHECKED')) &&
        item.translationStatus !== 'MACHINE';
    case 'quran_translation':
      return item.reviewStatus === 'APPROVED';
    case 'recitation_audio':
      return item.reviewStatus === 'APPROVED';
    case 'dua_arabic':
      return item.reviewStatus === 'APPROVED' || (item.reviewStatus === 'SOURCE VERIFIED' && item.acceptanceBasis === 'source_verified_quotation');
    case 'ritual_note':
      return item.reviewStatus === 'APPROVED';
    default:
      return false;
  }
}

/** Runtime shortcut used by the du'a screens: may this locale's du'a meaning be shown? */
export function duaMeaningAllowed(locale: string, channel: ContentChannel): boolean {
  return channel === 'internal-review' || meaningTranslationStatus(locale) !== 'MACHINE';
}

/** Runtime shortcut used by the fiqh screens. `approvedIds` is empty until a reviewer approves rulings. */
export function fiqhRulingAllowed(id: string, channel: ContentChannel, approvedIds: ReadonlySet<string> = APPROVED_FIQH_IDS): boolean {
  return channel === 'internal-review' || approvedIds.has(id);
}

/** Rulings approved by an owner-appointed reviewer (contentApprovals.ts). Empty: no reviewer is appointed yet. */
export const APPROVED_FIQH_IDS: ReadonlySet<string> = approvedIdsWithPrefix('fiqh:');

/** Common Mistakes notes approved by an owner-appointed reviewer (by mistake id). Empty: no reviewer yet. */
export const APPROVED_MISTAKE_IDS: ReadonlySet<string> = approvedIdsWithPrefix('mistake:');

/** ISL fix r1 (D2): may this Common Mistakes note be shown? Same rule as a fiqh ruling. */
export function commonMistakeAllowed(id: string, channel: ContentChannel, approvedIds: ReadonlySet<string> = APPROVED_MISTAKE_IDS): boolean {
  return channel === 'internal-review' || approvedIds.has(id);
}
