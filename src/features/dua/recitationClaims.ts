/**
 * ISL fix r4 (CR-1): the lines that say Quran recitation / du'a audio is included, or credit everyayah.com for it, are
 * shown only when the recordings are actually bundled (the same test as the Tawaf screen's footer:
 * recitationFooterKey(RECITATION_SLOT_DUA_IDS, hasDuaAudio) === 'bundled'). Their text is an internal review fixture
 * (moved unchanged from the locales), so a release bundle does not contain it; otherwise the screen shows the existing
 * text without the claim: the `<key>Neutral` locale value, or, for the Offline content tile, haramMapSubOffline.
 */
import { internalReviewRecitationClaim } from '@/content/reviewText';
import { t } from '@/i18n/translations';
import { RECITATION_SLOT_DUA_IDS, recitationFooterKey } from './recitationSlotState';

export type RecitationClaimKey =
  | 'toolOfflineContentSub'
  | 'tawafStepSubtitle'
  | 'packAttribution'
  | 'settingsLegalAttributionFooter'
  // ISL fix r5 (C-R5-H3): the free-features line that claims du'a recitation.
  | 'entitlementFreeFeatEssentials';

const RELEASE_TEXT: Readonly<Record<RecitationClaimKey, string>> = {
  toolOfflineContentSub: 'haramMapSubOffline',
  tawafStepSubtitle: 'tawafStepSubtitleNeutral',
  packAttribution: 'packAttributionNeutral',
  settingsLegalAttributionFooter: 'settingsLegalAttributionFooterNeutral',
  entitlementFreeFeatEssentials: 'entitlementFreeFeatEssentialsNeutral',
};

export function recitationClaim(key: RecitationClaimKey, language: string, recordingsBundled: boolean): string {
  const strings = t(language) as unknown as Record<string, string | undefined>;
  if (recordingsBundled) {
    const claim = internalReviewRecitationClaim(key, language);
    if (claim) return claim;
  }
  return strings[RELEASE_TEXT[key]] ?? '';
}

/** Whether the recordings are bundled in this build (the Tawaf footer's test). */
export function recitationRecordingsBundled(hasBundledAudio: (id: string) => boolean): boolean {
  return recitationFooterKey(RECITATION_SLOT_DUA_IDS, hasBundledAudio) === 'bundled';
}
