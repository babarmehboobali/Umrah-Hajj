/**
 * ISL fix r2: the documented approval path. A release bundle has no internal review fixtures (empty stub), so an
 * approved item's text reaches it only through src/content/approvedContent.ts, generated from the approvals register.
 *
 * - This test fails when approvedContent.ts and the register differ (regenerate with UPDATE_APPROVED_CONTENT=1).
 * - It simulates a release bundle (internal review module replaced by the real stub) and shows that an approved du'a,
 *   meaning, ritual note, fiqh ruling and Common Mistakes note appear from approved content alone, and nothing else.
 */
import * as fs from 'fs';
import * as path from 'path';
import { CONTENT_APPROVALS, CONTENT_ACCEPTANCES, SOURCE_VERIFIED_ACCEPTANCES, validateApprovals, type ContentApproval } from '@/content/contentApprovals';
import { APPROVED_CONTENT } from '@/content/approvedContent';
import { buildApprovedContent, internalReviewPayload, renderApprovedContentModule, reviewedTextSha256 } from '@/content/reviewText';
import { approveItem } from './helpers/approvals';
import { RITUAL_NOTE_IDS } from '@/content/reviewItemIds';
import { RITUAL_NOTE_SOURCE_KEYS } from '@/content/reviewText';

const ROOT = path.resolve(__dirname, '..');
const FILE = path.join(ROOT, 'src', 'content', 'approvedContent.ts');
const STUB = path.join(ROOT, 'src', 'content', 'stubs', 'internalReviewContent.js');
// ISL fix r6: approve an item in every language with text (item, language, SHA-256 of the reviewed text).
const ok = (itemId: string): ContentApproval[] => approveItem(itemId);

describe('approvedContent.ts is generated from the register', () => {
  it('matches the register exactly (regenerate with UPDATE_APPROVED_CONTENT=1)', () => {
    const expected = buildApprovedContent(CONTENT_ACCEPTANCES);
    if (process.env.UPDATE_APPROVED_CONTENT === '1') {
      const src = fs.readFileSync(FILE, 'utf8');
      const header = src.slice(0, src.indexOf('export const APPROVED_CONTENT'));
      const generated = renderApprovedContentModule(header, expected);
      fs.writeFileSync(FILE, generated);
      expect(fs.readFileSync(FILE, 'utf8')).toBe(generated);
    } else {
      expect(APPROVED_CONTENT).toEqual(expected);
    }
  });
  it('keeps human review separate from the owner-authorized closed source-verification set', () => {
    expect(CONTENT_APPROVALS).toEqual([]);
    expect(SOURCE_VERIFIED_ACCEPTANCES).toHaveLength(39);
    expect(validateApprovals(CONTENT_ACCEPTANCES)).toEqual([]);
    expect(SOURCE_VERIFIED_ACCEPTANCES.every((entry) => !('reviewer' in entry) && !('reviewedOn' in entry))).toBe(true);
  });
  it('every ritual note id has its source keys and text', () => {
    expect(Object.keys(RITUAL_NOTE_SOURCE_KEYS).sort()).toEqual([...RITUAL_NOTE_IDS].sort());
    for (const id of RITUAL_NOTE_IDS) expect(internalReviewPayload(`ritual-note:${id}`)).not.toBeNull();
  });
  it('the generator copies the fixture text unchanged, with reviewer and date, for valid approvals only', () => {
    const list = [...ok('dua-arabic:talbiyah'), ...ok('dua-meaning:talbiyah:fr'), { ...ok('dua-arabic:yunus')[0]!, reviewer: '' }];
    const built = buildApprovedContent(list);
    expect(Object.keys(built)).toEqual(['dua-arabic:talbiyah', 'dua-meaning:talbiyah:fr']);
    expect(built['dua-arabic:talbiyah']).toEqual({
      approvals: [{ locale: 'ar', textSha256: reviewedTextSha256('dua-arabic:talbiyah', 'ar'), reviewer: 'Shaykh Example Reviewer', reviewedOn: '2026-11-30' }],
      text: internalReviewPayload('dua-arabic:talbiyah'),
    });
    const rendered = renderApprovedContentModule('/* h */\n', built);
    expect(rendered).toContain(internalReviewPayload('dua-arabic:talbiyah')!.arabic!);
  });
});

describe('a simulated release bundle (internal review fixtures replaced by the real stub)', () => {
  const approvals = [
    ...ok('dua-arabic:talbiyah'),
    ...ok('dua-meaning:talbiyah:en'),
    ...ok('ritual-note:tawaf-raml'),
    ...ok('ritual-note:umrah-step-tip:tawaf'),
    ...ok('fiqh:wudu-tawaf'),
    ...ok('mistake:tawaf-start'),
  ];
  // Text of the approved items, built while the fixtures are still visible (as the generator does in the repo).
  const built = buildApprovedContent(approvals);
  function loadRelease(withApprovedContent: boolean) {
    let mods: Record<string, any> = {};
    jest.isolateModules(() => {
      jest.doMock('@/content/internalReview', () => jest.requireActual(STUB));
      jest.doMock('@/content/approvedContent', () => ({ APPROVED_CONTENT: withApprovedContent ? built : {} }));
      mods = {
        g: require('@/features/worship/gatedReligiousText'),
        n: require('@/features/worship/ritualNotes'),
        f: require('@/data/fiqhDatabase'),
        m: require('@/data/commonMistakes'),
        d: require('@/data/ritualDuas'),
      };
    });
    jest.dontMock('@/content/internalReview');
    jest.dontMock('@/content/approvedContent');
    return mods;
  }
  it('without approved content nothing appears, even with the approvals (no fixture text in the bundle)', () => {
    const { g, n, f, m, d } = loadRelease(false);
    expect(d.RITUAL_DUAS).toEqual([]);
    expect(g.gatedRitualDuas('en', 'release', approvals)).toEqual([]);
    expect(g.gatedRitualDuas('en', 'internal-review', approvals)).toEqual([]);
    expect(n.ritualPhaseNotes('tawaf', 'en', 'release', approvals)).toEqual([]);
    expect(g.umrahStepTip('tawaf', 'en', 'release', approvals)).toBeNull();
    expect(f.getLocalizedFiqhRulings('en', 'release', approvals)).toEqual([]);
    expect(m.getCommonMistakes('en', 'release', approvals)).toEqual([]);
  });
  it('with generated approved content exactly the approved items appear', () => {
    const { g, n, f, m } = loadRelease(true);
    const duas = g.gatedRitualDuas('fr', 'release', approvals);
    expect(duas.map((x: { id: string }) => x.id)).toEqual(['talbiyah']);
    expect(duas[0].arabic).toBe(internalReviewPayload('dua-arabic:talbiyah')!.arabic);
    // ISL fix r6: French has no approved meaning; the approved English meaning is shown marked as English.
    expect(duas[0].translationEn).toBe(`[English] ${internalReviewPayload('dua-meaning:talbiyah:en')!.meaning}`);
    expect(n.ritualPhaseNotes('tawaf', 'en', 'release', approvals).map((x: { id: string }) => x.id)).toEqual(['tawaf-raml']);
    expect(n.ritualPhaseNotes('sai', 'en', 'release', approvals)).toEqual([]);
    expect(g.umrahStepTip('tawaf', 'en', 'release', approvals)).toBe(internalReviewPayload('ritual-note:umrah-step-tip:tawaf')!['en.umrahStep3Tip']);
    expect(g.umrahStepTip('sai', 'en', 'release', approvals)).toBeNull();
    const rulings = f.getLocalizedFiqhRulings('fr', 'release', approvals);
    expect(rulings.map((r: { id: string }) => r.id)).toEqual(['wudu-tawaf']);
    expect(rulings[0].rulings.hanafi.length).toBeGreaterThan(10);
    expect(m.getCommonMistakes('en', 'release', approvals).map((x: { id: string }) => x.id)).toEqual(['tawaf-start']);
    // an approval that is not in the register passed to the build shows nothing
    expect(g.gatedRitualDuas('fr', 'release', [])).toEqual([]);
  });
});
