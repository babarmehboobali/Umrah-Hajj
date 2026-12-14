// ISL fix r2: the round-2 reviewer's probe (review-r2/probes/probeR2Approvals.test.ts), kept as a regression test.
/**
 * ISL review r2 probe: the approvals register (src/content/contentApprovals.ts). Invalid entries must be rejected
 * (validateApprovals reports them, the manifest ignores them, the release gate stays closed); a valid entry needs a
 * reviewer name and a real YYYY-MM-DD date. Section "observation" is reported separately (not counted as a defect).
 */
import { CONTENT_APPROVALS, validateApprovals, validApprovalsByItem, religiousTextItemIds, type ContentApproval } from '@/content/contentApprovals';
import { buildContentManifest } from '@/content/releaseContentManifest';
import { isItemShown } from '@/content/releaseGate';
import { gatedRitualDuas } from '@/features/worship/gatedReligiousText';
import { ritualPhaseNotes } from '@/features/worship/ritualNotes';
import { approval, approveItem } from './helpers/approvals';

// ISL fix r6: an approval names item, language and the SHA-256 of the reviewed text (approval() fills both).
const ok = (itemId: string, extra: Partial<ContentApproval> = {}): ContentApproval => approval(itemId, undefined, extra);

describe('register as shipped', () => {
  it('is empty and valid', () => {
    expect(CONTENT_APPROVALS).toEqual([]);
    expect(validateApprovals(CONTENT_APPROVALS)).toEqual([]);
  });
});

describe('invalid entries are rejected and never open the gate', () => {
  const bad: Array<[string, unknown]> = [
    ['no reviewer', { itemId: 'dua-arabic:talbiyah', reviewedOn: '2026-11-30' }],
    ['empty reviewer', ok('dua-arabic:talbiyah', { reviewer: '' })],
    ['blank reviewer', ok('dua-arabic:talbiyah', { reviewer: '    ' })],
    ['1-char reviewer', ok('dua-arabic:talbiyah', { reviewer: 'X' })],
    ['reviewer not a string', ok('dua-arabic:talbiyah', { reviewer: 42 as never })],
    ['no date', { itemId: 'dua-arabic:talbiyah', reviewer: 'Shaykh Example Reviewer' }],
    ['impossible date 2026-02-30', ok('dua-arabic:talbiyah', { reviewedOn: '2026-02-30' })],
    ['month 13', ok('dua-arabic:talbiyah', { reviewedOn: '2026-13-01' })],
    ['unpadded', ok('dua-arabic:talbiyah', { reviewedOn: '2026-1-5' })],
    ['two-digit year', ok('dua-arabic:talbiyah', { reviewedOn: '26-01-05' })],
    ['datetime', ok('dua-arabic:talbiyah', { reviewedOn: '2026-01-05T10:00:00Z' })],
    ['slashes', ok('dua-arabic:talbiyah', { reviewedOn: '2026/01/05' })],
    ['text', ok('dua-arabic:talbiyah', { reviewedOn: 'today' })],
    ['Date object', ok('dua-arabic:talbiyah', { reviewedOn: new Date('2026-01-05') as never })],
    ['unknown id', ok('dua-arabic:not-a-dua')],
    ['id with trailing space', ok('dua-arabic:talbiyah ')],
    ['id in wrong case', ok('DUA-ARABIC:talbiyah')],
    ['Arabic as a meaning locale', ok('dua-meaning:talbiyah:ar')],
    ['recitation (licence-gated, not approvable)', ok('recitation:quran_002201.mp3')],
    ['quranenc (licence-gated, not approvable)', ok('quran-translation:quranenc')],
    ['bare prefix', ok('fiqh:')],
    ['null entry', null],
  ];
  for (const [name, entry] of bad) {
    it(name, () => {
      const list = [entry as ContentApproval];
      let errs: string[] = [];
      expect(() => { errs = validateApprovals(list); }).not.toThrow();
      expect(errs.length).toBe(1);
      expect(validApprovalsByItem(list).size).toBe(0);
      expect(buildContentManifest(list).some((i) => i.reviewStatus === 'APPROVED')).toBe(false);
      expect(isItemShown('dua-arabic:talbiyah', 'release', list)).toBe(false);
    });
  }
  it('a duplicate approval is reported; only the first counts', () => {
    const list = [ok('dua-arabic:talbiyah'), ok('dua-arabic:talbiyah', { reviewer: 'Someone Else' })];
    expect(validateApprovals(list).length).toBe(1);
    expect(validApprovalsByItem(list).get('dua-arabic:talbiyah')![0]!.reviewer).toBe('Shaykh Example Reviewer');
  });
});

describe('a valid approval opens exactly its own item', () => {
  it('Arabic approved, no meaning approved: du‘a shown with no meaning', () => {
    const list = [ok('dua-arabic:talbiyah')];
    const d = gatedRitualDuas('fr', 'release', list);
    expect(d.map((x) => x.id)).toEqual(['talbiyah']);
    expect(d[0]!.translationEn).toBe('');
    expect(d[0]!.translationUr).toBe('');
  });
  it('a meaning approved without its Arabic shows nothing', () => {
    expect(gatedRitualDuas('en', 'release', [ok('dua-meaning:talbiyah:en')])).toEqual([]);
  });
  it('the manifest carries reviewer and date', () => {
    const m = buildContentManifest(approveItem('ritual-note:tawaf-raml')).find((i) => i.id === 'ritual-note:tawaf-raml')!;
    expect(m).toMatchObject({ reviewStatus: 'APPROVED', reviewer: 'Shaykh Example Reviewer', reviewedOn: '2026-11-30' });
    expect(ritualPhaseNotes('tawaf', 'en', 'release', approveItem('ritual-note:tawaf-raml')).map((n) => n.id)).toEqual(['tawaf-raml']);
    expect(ritualPhaseNotes('sai', 'en', 'release', approveItem('ritual-note:tawaf-raml'))).toEqual([]);
  });
  it('every approvable id is a religious text id (no licence-gated media)', () => {
    expect(religiousTextItemIds().some((id) => /^(recitation|quran-translation):/.test(id))).toBe(false);
  });
});

describe('observation (not counted as a defect)', () => {
  it('OBSERVATION: a review date in the future is accepted', () => {
    const errs = validateApprovals([ok('dua-arabic:talbiyah', { reviewedOn: '2099-01-01' })]);
    // recorded either way; the log shows which
    console.log(`future-dated approval errors: ${JSON.stringify(errs)}`);
    expect(true).toBe(true);
  });
  it('OBSERVATION: placeholder reviewer names are accepted', () => {
    const errs = validateApprovals(['TBD', 'AI', 'Claude', 'xx'].map((r, i) => ok(`dua-arabic:${['talbiyah', 'tawaf-istilam', 'tawaf-yemeni', 'zamzam-dua'][i]}`, { reviewer: r })));
    console.log(`placeholder reviewer errors: ${JSON.stringify(errs)}`);
    expect(true).toBe(true);
  });
});
