/**
 * ISL fix r5 (C-R5-H1..H3, CR-R5-1): the internal review build (real fixtures, no stub) still shows the moved text
 * word for word, so the reviewer sees exactly what release would publish on approval.
 */
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { gatedLabel } from '@/features/worship/gatedReligiousText';
import { gatedLandmarkDescription } from '@/data/haramGates';
import { getLocalizedFreeFeatures } from '@/billing/entitlements';
import { includedOfflinePacks } from '@/engines/OfflinePackManager';
import { buildApprovedContent } from '@/content/reviewText';
import { REVIEW_NOTE_STRINGS, REVIEW_RECITATION_CLAIM_STRINGS } from '@/content/internalReview';
import { approveItem } from './helpers/approvals';

const IR = 'internal-review' as const;
const LANGS = [...ALL_SUPPORTED_LANGUAGES];
const notes = REVIEW_NOTE_STRINGS as Record<string, Record<string, string>>;
const claims = REVIEW_RECITATION_CLAIM_STRINGS as Record<string, Record<string, string>>;

it.each(LANGS)('%s: internal review shows the moved landmark / sign / free-feature text', (l) => {
  expect(gatedLandmarkDescription(21, l, IR, [])).toBe(notes[l]!.haramLandmark21Desc);
  expect(gatedLabel('sign-sai-ends', 'sign_safa', l, IR, [])).toBe(notes[l]!.sign_safa);
  expect(gatedLabel('sign-sai-ends', 'sign_marwa', l, IR, [])).toBe(notes[l]!.sign_marwa);
  expect(getLocalizedFreeFeatures(l as never, true)[8]).toBe(claims[l]!.entitlementFreeFeatEssentials);
});

it('internal review lists the recordings pack, word for word, only when the recordings are bundled', () => {
  const withRec = includedOfflinePacks(true);
  expect(withRec.map((p) => p.id)).toEqual(['bundled-map-makkah', 'bundled-map-madinah', 'bundled-quran-recitation']);
  const pack = withRec[2]!;
  expect(pack.title).toBe('Quran recitation (3 ayat)');
  expect(pack.subtitle).toBe('Al-Baqarah 2:125, 2:158 and 2:201 recited by Sheikh Mahmoud Khalil Al-Husary, used in the Tawaf & Sa’i guide.');
  expect([pack.sizeMb, pack.version, pack.status, pack.progressPct]).toEqual([0.9, '1.0', 'installed', 100]);
  expect(includedOfflinePacks(false).map((p) => p.id)).toEqual(['bundled-map-makkah', 'bundled-map-madinah']);
});

it('an approval of the r5 items generates approved content in 26 locales (buildApprovedContent)', () => {
  const ok = (itemId: string) => approveItem(itemId, 'Abdullah Rahman', '2026-12-01');
  const out = buildApprovedContent([...ok('ritual-note:landmark-21'), ...ok('ritual-note:sign-sai-ends')]);
  expect(Object.keys(out).sort()).toEqual(['ritual-note:landmark-21', 'ritual-note:sign-sai-ends']);
  expect(Object.keys(out['ritual-note:landmark-21']!.text).filter((k) => k.endsWith('.haramLandmark21Desc'))).toHaveLength(26);
  expect(Object.keys(out['ritual-note:sign-sai-ends']!.text).filter((k) => k.endsWith('.sign_safa'))).toHaveLength(26);
  expect(Object.keys(out['ritual-note:sign-sai-ends']!.text).filter((k) => k.endsWith('.sign_marwa'))).toHaveLength(26);
});
