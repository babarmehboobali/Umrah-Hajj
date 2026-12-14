import { CONTENT_APPROVALS, CONTENT_ACCEPTANCES, SOURCE_VERIFIED_ACCEPTANCES, SOURCE_VERIFIED_DUA_IDS, validateApprovals, type ContentApproval } from '@/content/contentApprovals';
import { APPROVED_CONTENT } from '@/content/approvedContent';
import POLICY from '@/content/sourceVerifiedDuas.json';
import { buildApprovedContent, internalReviewPayload, reviewedTextSha256, shownPayload, staleApprovals } from '@/content/reviewText';
import { buildContentManifest, manifestForChannel } from '@/content/releaseContentManifest';
import { gatedRitualDuas } from '@/features/worship/gatedReligiousText';
import { getDuaSource, getDuaTitle, getLocalizedRitualDuas, RITUAL_DUA_META } from '@/data/ritualDuas';
import { approval } from './helpers/approvals';

const source = SOURCE_VERIFIED_ACCEPTANCES[0]!;

it('keeps human approvals empty and records exactly the owner-authorized 13 × 3 source acceptances', () => {
  expect(CONTENT_APPROVALS).toEqual([]);
  expect(SOURCE_VERIFIED_DUA_IDS).toHaveLength(13);
  expect(SOURCE_VERIFIED_ACCEPTANCES).toHaveLength(39);
  expect(validateApprovals(CONTENT_ACCEPTANCES)).toEqual([]);
  expect(staleApprovals(CONTENT_ACCEPTANCES)).toEqual([]);
  expect(APPROVED_CONTENT).toEqual(buildApprovedContent(CONTENT_ACCEPTANCES));
  for (const entry of SOURCE_VERIFIED_ACCEPTANCES) {
    expect(entry.basis).toBe('source_verified_quotation');
    expect(entry.verifiedBy).toBe('OpenAI ChatGPT research');
    expect(entry.ownerDecision).toBe('2026-12-13-source-verified-core-duas');
    expect('reviewer' in entry || 'reviewedOn' in entry).toBe(false);
    expect(entry.textSha256).toBe(reviewedTextSha256(entry.itemId, entry.locale));
  }
});

it.each(['en', 'ur', 'ar'])('%s: exposes exactly the 13 core duas and preserves every other item gate', (language) => {
  expect(gatedRitualDuas(language, 'release').map((dua) => dua.id).sort()).toEqual([...SOURCE_VERIFIED_DUA_IDS].sort());
  expect(gatedRitualDuas(language, 'release', [])).toEqual([]);
  expect(gatedRitualDuas(language, 'internal-review')).toHaveLength(27);
});

it('uses truthful manifest statuses and does not admit fiqh, ritual instructions, translations or recordings outside scope', () => {
  const manifest = buildContentManifest();
  const sourceItems = manifest.filter((item) => item.reviewStatus === 'SOURCE VERIFIED');
  expect(sourceItems).toHaveLength(39);
  for (const item of sourceItems) {
    expect(item.kind === 'dua_arabic' || item.kind === 'dua_meaning').toBe(true);
    expect(item.reviewer).toBeUndefined();
    expect(item.reviewedOn).toBeUndefined();
    if (item.kind === 'dua_meaning') expect(item.translationStatus).toBe('SOURCE_CHECKED');
  }
  expect(manifestForChannel('release')).toHaveLength(39);
  expect(manifestForChannel('release').some((item) => ['fiqh_ruling', 'ritual_note', 'recitation_audio', 'quran_translation'].includes(item.kind))).toBe(false);
});

it('uses the selected source labels and neutral titles instead of shadowed locale metadata', () => {
  for (const id of SOURCE_VERIFIED_DUA_IDS) {
    const item = (POLICY.items as Record<string, { title: Record<string, string>; sourceLabel: Record<string, string> }>)[id]!;
    const meta = RITUAL_DUA_META.find((entry) => entry.id === id)!;
    for (const language of ['en', 'ar', 'ur'] as const) {
      expect(getDuaTitle(meta, language)).toBe(item.title[language]);
      expect(getDuaSource(meta, language)).toBe(item.sourceLabel[language]);
    }
  }
});

it('uses the exact canonical English draft in internal review as well as the generated accepted content', () => {
  for (const dua of getLocalizedRitualDuas('en', 'internal-review')) {
    expect(dua.translationEn).toBe(internalReviewPayload(`dua-meaning:${dua.id}:en`)!.meaning);
  }
});

it('uses labeled English outside the three accepted locales and never presents an unaccepted local meaning', () => {
  const french = gatedRitualDuas('fr', 'release');
  expect(french).toHaveLength(13);
  expect(french.every((dua) => dua.translationEn.startsWith('[English] '))).toBe(true);
  for (const dua of french) expect(dua.translationEn).not.toBe(internalReviewPayload(`dua-meaning:${dua.id}:fr`)?.meaning);
});

it.each([
  ['hash', { textSha256: 'f'.repeat(64) }],
  ['pending', { status: 'pending' }],
  ['basis', { basis: 'self_approved' }],
  ['owner decision', { ownerDecision: 'other-decision' }],
  ['research identity', { verifiedBy: 'Qualified Mufti' }],
  ['date', { verifiedOn: '2099-01-01' }],
  ['references', { sourceRefs: ['https://example.invalid/fake'] }],
  ['text relation', { textRelation: 'fiqh_ruling' }],
  ['human reviewer injection', { reviewer: 'Invented Reviewer' }],
  ['human date injection', { reviewedOn: '2026-12-13' }],
  ['unknown item', { itemId: 'dua-arabic:new-item' }],
  ['noncore item', { itemId: 'dua-arabic:zamzam-dua' }],
  ['fiqh item', { itemId: 'fiqh:wudu-tawaf', locale: 'en' }],
  ['other locale', { itemId: 'dua-meaning:tawaf-yemeni:fr', locale: 'fr' }],
] as const)('rejects changed source %s metadata', (_name, patch) => {
  const altered = { ...source, ...patch } as ContentApproval;
  expect(validateApprovals([altered])).toHaveLength(1);
  expect(gatedRitualDuas('en', 'release', [altered])).toEqual([]);
});

it('rejects duplicate acceptances and does not turn removed provenance into a human approval', () => {
  expect(validateApprovals([source, source])).toHaveLength(1);
  const noBasis = { ...source };
  delete noBasis.basis;
  expect(validateApprovals([noBasis])).toHaveLength(1);
  expect(validateApprovals([approval('dua-arabic:talbiyah', 'ar', { reviewer: 'AI Reviewer' })])).toHaveLength(1);
});

it('prevents exported metadata mutation from changing the accepted hash or source baseline', () => {
  expect(Object.isFrozen(SOURCE_VERIFIED_ACCEPTANCES)).toBe(true);
  expect(Object.isFrozen(source)).toBe(true);
  expect(Object.isFrozen(source.sourceRefs)).toBe(true);
  const hash = source.textSha256;
  expect(() => { (source as { textSha256: string }).textSha256 = 'f'.repeat(64); }).toThrow();
  expect(source.textSha256).toBe(hash);
  expect(validateApprovals([{ ...source, textSha256: 'f'.repeat(64) }])).toHaveLength(1);
});

it('shows no changed payload even when its original source acceptance is valid', () => {
  const original = APPROVED_CONTENT[source.itemId]!;
  const edited = { ...APPROVED_CONTENT, [source.itemId]: { ...original, text: { ...original.text, arabic: `${original.text.arabic} changed` } } };
  expect(shownPayload(source.itemId, 'release', CONTENT_ACCEPTANCES, edited)).toBeNull();
});

it('copies only accepted fields from a payload, never an injected extra field', () => {
  const original = APPROVED_CONTENT[source.itemId]!;
  const injected = { ...APPROVED_CONTENT, [source.itemId]: { ...original, text: { ...original.text, 'fr.injected': 'unaccepted text' } } };
  const shown = shownPayload(source.itemId, 'release', CONTENT_ACCEPTANCES, injected);
  expect(shown).toEqual(original.text);
  expect(shown).not.toHaveProperty('fr.injected');
});
