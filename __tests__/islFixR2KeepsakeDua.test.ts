/**
 * ISL fix r2 (R2-3): the keepsake card's du'a Arabic ("Taqabbal Allahu minna wa minkum") is a manifest item
 * `dua-arabic:keepsake-taqabbal`. In release the card, and so the image it shares (ViewShot of the card), has no du'a
 * line; the text is an internal review fixture, not in the bundle.
 */
import * as fs from 'fs';
import * as path from 'path';
import { CONTENT_MANIFEST } from '@/content/releaseContentManifest';
import { religiousTextItemIds, type ContentApproval } from '@/content/contentApprovals';
import { gatedDuaArabic } from '@/features/worship/gatedReligiousText';
import { REVIEW_STANDALONE_DUA_ARABIC } from '@/content/internalReview';
import { approveItem } from './helpers/approvals';

const ROOT = path.resolve(__dirname, '..');
const CARD = fs.readFileSync(path.join(ROOT, 'src/components/PilgrimageKeepsakeCard.tsx'), 'utf8');
// ISL fix r6: approve the item in every language that has text (item, language, SHA-256 of the reviewed text).
const ok = (itemId: string): ContentApproval[] => approveItem(itemId, 'Shaykh Example Reviewer', '2026-11-30');

it('is a dua_arabic manifest item awaiting review, approvable, with no meaning items', () => {
  expect(CONTENT_MANIFEST.find((i) => i.id === 'dua-arabic:keepsake-taqabbal')).toMatchObject({ kind: 'dua_arabic', reviewStatus: 'AWAITING RELIGIOUS REVIEW' });
  expect(religiousTextItemIds()).toContain('dua-arabic:keepsake-taqabbal');
  expect(CONTENT_MANIFEST.some((i) => i.id.startsWith('dua-meaning:keepsake-taqabbal'))).toBe(false);
});
it('release: no du’a line; internal review and an approval show the unchanged Arabic', () => {
  expect(gatedDuaArabic('keepsake-taqabbal', 'release')).toBeNull();
  expect(gatedDuaArabic('keepsake-taqabbal', 'internal-review')).toBe('تَقَبَّلَ اللَّهُ مِنَّا وَمِنْكُمْ');
  expect(gatedDuaArabic('keepsake-taqabbal', 'release', ok('dua-arabic:keepsake-taqabbal'))).toBe(REVIEW_STANDALONE_DUA_ARABIC['keepsake-taqabbal']);
  expect(gatedDuaArabic('keepsake-taqabbal', 'release', ok('dua-arabic:talbiyah'))).toBeNull();
});
it('the card (and the image shared from it) renders the line only through the gate', () => {
  expect(CARD).not.toMatch(/تَقَبَّلَ/);
  expect(CARD).toMatch(/const duaLine = gatedDuaArabic\('keepsake-taqabbal'\)/);
  expect(CARD).toMatch(/\{duaLine \? \(/);
  // the shared image is a capture of the card view, so it has the same content
  expect(CARD).toMatch(/<ViewShot ref=\{shotRef\}/);
});
