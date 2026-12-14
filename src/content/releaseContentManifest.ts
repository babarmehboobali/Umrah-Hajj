/**
 * ISL-OD-1 (owner decision 2026-12-08): release content manifest. Every religious item in the app has a review status
 * (default AWAITING RELIGIOUS REVIEW) and a licence status (content/PROVENANCE-REGISTER.md). `manifestForChannel`
 * gives what a build of that channel contains; the internal review channel keeps every item, so nothing is deleted.
 *
 * Fix r1, owner policy (a): an item's review status is APPROVED only when src/content/contentApprovals.ts holds a
 * valid approval for its id (reviewer name and review date, copied onto the item). Every religious text item needs
 * that to reach a release build.
 */
import { ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { COMMON_MISTAKE_IDS, FIQH_RULING_IDS, RITUAL_DUA_IDS, RITUAL_NOTE_IDS, STANDALONE_DUA_ARABIC_IDS } from './reviewItemIds';
import { CONTENT_ACCEPTANCES, validApprovalsByItem, type ContentApproval } from './contentApprovals';
import type { ContentChannel } from './contentChannel';
import {
  DEFAULT_REVIEW_STATUS,
  isIncludedInChannel,
  meaningTranslationStatus,
  type ContentItem,
} from './contentPolicy';

export { isIncludedInChannel } from './contentPolicy';
export type { ContentItem, ReviewStatus, LicenceStatus, TranslationStatus, ContentKind } from './contentPolicy';

/** The three bundled Husary recordings (everyayah.com): EXCLUDED until written permission exists. */
export const EXCLUDED_RECITATION_ASSETS: readonly string[] = ['quran_002125.mp3', 'quran_002158.mp3', 'quran_002201.mp3'];

function buildBaseItems(): ContentItem[] {
  const items: ContentItem[] = [];
  // Ids only (ISL fix r1, D3): the ruling text is an empty stub in release builds, but the manifest still lists it.
  for (const id of FIQH_RULING_IDS) {
    items.push({
      id: `fiqh:${id}`,
      kind: 'fiqh_ruling',
      reviewStatus: DEFAULT_REVIEW_STATUS,
      licenceStatus: 'OWN-TEXT',
      note: 'Per-madhhab ruling; general references only; needs a qualified comparative-fiqh reviewer.',
    });
  }
  // ISL fix r1 (D2): the Common Mistakes notes are instructional rulings (several state what is valid or what to do
  // when in doubt), so each is a fiqh_ruling item with the same gate.
  for (const id of COMMON_MISTAKE_IDS) {
    items.push({
      id: `mistake:${id}`,
      kind: 'fiqh_ruling',
      reviewStatus: DEFAULT_REVIEW_STATUS,
      licenceStatus: 'OWN-TEXT',
      note: 'Common Mistakes note (general guidance); machine translated in 23 locales; needs a qualified reviewer.',
    });
  }
  for (const duaId of RITUAL_DUA_IDS) {
    const d = { id: duaId };
    items.push({ id: `dua-arabic:${d.id}`, kind: 'dua_arabic', reviewStatus: DEFAULT_REVIEW_STATUS, licenceStatus: 'PRIMARY-SOURCE', translationStatus: 'SOURCE', locale: 'ar' });
    for (const locale of ALL_SUPPORTED_LANGUAGES) {
      if (locale === 'ar') continue;
      items.push({
        id: `dua-meaning:${d.id}:${locale}`,
        kind: 'dua_meaning',
        reviewStatus: DEFAULT_REVIEW_STATUS,
        licenceStatus: 'OWN-TEXT',
        translationStatus: meaningTranslationStatus(locale),
        locale,
      });
    }
  }
  // ISL fix r2 (R2-3): du'a Arabic shown outside the du'a list (keepsake card), Arabic only, no meaning item.
  for (const id of STANDALONE_DUA_ARABIC_IDS) {
    items.push({ id: `dua-arabic:${id}`, kind: 'dua_arabic', reviewStatus: DEFAULT_REVIEW_STATUS, licenceStatus: 'PRIMARY-SOURCE', translationStatus: 'SOURCE', locale: 'ar', note: 'Keepsake card line, also in the shared image.' });
  }
  // Fix r1, owner policy (a): ritual instruction notes (Umrah step tips, Raml / Sa'i notes, counter ritual notes).
  for (const id of RITUAL_NOTE_IDS) {
    items.push({
      id: `ritual-note:${id}`,
      kind: 'ritual_note',
      reviewStatus: DEFAULT_REVIEW_STATUS,
      licenceStatus: 'OWN-TEXT',
      note: 'Ritual instruction note; en hand-written, ar/ur AI drafts (some notes in 26 machine-translated locales).',
    });
  }
  for (const file of EXCLUDED_RECITATION_ASSETS) {
    items.push({
      id: `recitation:${file}`,
      kind: 'recitation_audio',
      reviewStatus: DEFAULT_REVIEW_STATUS,
      licenceStatus: 'EXCLUDED',
      asset: `assets/audio/${file}`,
      note: 'Mahmoud Khalil Al-Husary via everyayah.com; no licence published; excluded until written permission.',
    });
  }
  items.push({
    id: 'quran-translation:quranenc',
    kind: 'quran_translation',
    reviewStatus: DEFAULT_REVIEW_STATUS,
    licenceStatus: 'OWNER-DECISION',
    note: 'QuranEnc.com translations: not bundled until compliance (attribution, version, updates, no change, ads) is documented.',
  });
  items.push({
    id: 'quran-translation:planned-pack:dua-translations-26',
    kind: 'quran_translation',
    reviewStatus: DEFAULT_REVIEW_STATUS,
    licenceStatus: 'EXCLUDED',
    note: 'Planned pack text names Tanzil translations, which are non-commercial only.',
  });
  return items;
}

/**
 * The manifest with the approvals of `approvals` applied. ISL fix r6: an item is APPROVED when it has at least one valid
 * approval; `approvedLocales` lists the languages approved (each for one reviewed text version, by SHA-256). The text
 * itself publishes per language only (src/content/reviewText.ts); the reviewer and date of the first approval are
 * copied onto the item.
 */
export function buildContentManifest(approvals: readonly ContentApproval[] = CONTENT_ACCEPTANCES): ContentItem[] {
  const byItem = validApprovalsByItem(approvals);
  return buildBaseItems().map((item) => {
    const list = byItem.get(item.id);
    const a = list?.[0];
    if (!list || !a) return item;
    if (a.basis === 'source_verified_quotation') {
      return {
        ...item,
        reviewStatus: 'SOURCE VERIFIED',
        acceptanceBasis: a.basis,
        verifiedBy: a.verifiedBy,
        verifiedOn: a.verifiedOn,
        sourceRefs: a.sourceRefs,
        approvedLocales: list.map((entry) => entry.locale).sort(),
        ...(item.kind === 'dua_meaning' ? { translationStatus: 'SOURCE_CHECKED' as const } : {}),
      };
    }
    return {
      ...item,
      reviewStatus: 'APPROVED',
      reviewer: a.reviewer,
      reviewedOn: a.reviewedOn,
      approvedLocales: list.map((x) => x.locale).sort(),
      // The reviewer checked this translation against the Arabic.
      ...(item.kind === 'dua_meaning' ? { translationStatus: 'REVIEWED' as const } : {}),
    };
  });
}

export const CONTENT_MANIFEST: readonly ContentItem[] = buildContentManifest();

export function manifestForChannel(channel: ContentChannel): ContentItem[] {
  return CONTENT_MANIFEST.filter((i) => isIncludedInChannel(i, channel));
}
