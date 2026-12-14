/**
 * ISL fix r1, owner policy (a): "Keep religious text and restricted media behind explicit release-content acceptance
 * gates" and item 4 (Arabic–translation matching needs reviewer approval before publication), applied literally.
 *
 * In the release channel only religious text items whose manifest review status is APPROVED are shown: du'a Arabic
 * and transliteration, du'a meanings, Umrah step instruction notes, the Raml / Sa'i notes and the counter's ritual
 * instruction notes. Approval is a manifest entry with a reviewer name and a date. None exists yet, so release shows
 * the "awaiting religious review" state while the safe tools keep working. Internal review keeps everything.
 */
import * as fs from 'fs';
import * as path from 'path';
import { CONTENT_APPROVALS, SOURCE_VERIFIED_ACCEPTANCES, validateApprovals, type ContentApproval } from '@/content/contentApprovals';
import { CONTENT_MANIFEST, manifestForChannel } from '@/content/releaseContentManifest';
import { isItemShown } from '@/content/releaseGate';
import { gatedRitualDuas, umrahStepTipShown, saiLegText } from '@/features/worship/gatedReligiousText';
import { ritualPhaseNotes } from '@/features/worship/ritualNotes';
import { counterLimitations } from '@/features/worship/ritualCounterModel';
import { RITUAL_DUAS } from '@/data/ritualDuas';
import { pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import { RITUAL_DUA_IDS } from '@/content/reviewItemIds';
import { approval, approveItem } from './helpers/approvals';

const root = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(root, p), 'utf8');
const PHASES = ['ihram_miqat', 'enter_haram', 'tawaf', 'maqam_ibrahim', 'zamzam', 'sai', 'halq_taqsir'] as const;

describe('(a) release shows only APPROVED religious text', () => {
  it('no reviewer is appointed: the approvals register is empty and valid', () => {
    expect(CONTENT_APPROVALS).toEqual([]);
    expect(validateApprovals(CONTENT_APPROVALS)).toEqual([]);
    expect(CONTENT_MANIFEST.every((i) => i.reviewStatus !== 'APPROVED')).toBe(true);
  });

  it('the manifest lists every religious text item, and release includes none of them', () => {
    expect(RITUAL_DUAS.map((d) => d.id)).toEqual([...RITUAL_DUA_IDS]);
    const kinds = new Set(CONTENT_MANIFEST.map((i) => i.kind));
    for (const k of ['fiqh_ruling', 'dua_arabic', 'dua_meaning', 'ritual_note']) expect(kinds.has(k as never)).toBe(true);
    for (const p of PHASES) expect(CONTENT_MANIFEST.some((i) => i.id === `ritual-note:umrah-step-tip:${p}`)).toBe(true);
    for (const id of ['tawaf-raml', 'sai-green-lights', 'sai-legs', 'counter-tap-when-tawaf', 'counter-tap-when-sai', 'counter-unsure']) {
      expect(CONTENT_MANIFEST.some((i) => i.id === `ritual-note:${id}`)).toBe(true);
    }
    const release = manifestForChannel('release');
    expect(release.filter((i) => ['fiqh_ruling', 'ritual_note'].includes(i.kind))).toEqual([]);
    expect(release.map((item) => item.id).sort()).toEqual(SOURCE_VERIFIED_ACCEPTANCES.map((entry) => entry.itemId).sort());
  });

  it('release: no du’a, no ritual note, no Umrah step tip, no Sa’i leg wording; counters keep neutral notes', () => {
    for (const lang of ['en', 'ar', 'ur', 'fr']) {
      expect(gatedRitualDuas(lang, 'release', [])).toEqual([]);
      for (const p of PHASES) {
        expect(ritualPhaseNotes(p, lang, 'release')).toEqual([]);
        expect(umrahStepTipShown(p, 'release')).toBe(false);
      }
      for (let n = 0; n <= 7; n++) expect(saiLegText(n, lang, 'release')).toBeNull();
      const s = pilgrimToolsStrings(lang);
      expect(counterLimitations('tawaf', lang, 'release')).toEqual([s.counterLimitManual, s.counterLimitSensor]);
      expect(counterLimitations('sai', lang, 'release')).toEqual([s.counterLimitManual, s.counterLimitSensor]);
    }
  });

  it('internal review keeps everything, labelled', () => {
    expect(gatedRitualDuas('en', 'internal-review')).toHaveLength(RITUAL_DUAS.length);
    expect(ritualPhaseNotes('tawaf', 'en', 'internal-review')).toHaveLength(1);
    expect(ritualPhaseNotes('sai', 'en', 'internal-review')).toHaveLength(1);
    for (const p of PHASES) expect(umrahStepTipShown(p, 'internal-review')).toBe(true);
    expect(saiLegText(0, 'en', 'internal-review')).toMatch(/Safa/);
    expect(counterLimitations('sai', 'en', 'internal-review')).toHaveLength(4);
  });

  it('approving an item needs a reviewer name and a date; then exactly that item appears in release', () => {
    const ok: ContentApproval[] = [
      // ISL fix r2: dates were 2026-12-20, now refused as a future date (written 2026-12-08); same assertions.
      ...approveItem('dua-arabic:talbiyah', 'Named Reviewer', '2026-12-01'),
      ...approveItem('dua-meaning:talbiyah:en', 'Named Reviewer', '2026-12-01'),
      ...approveItem('ritual-note:tawaf-raml', 'Named Reviewer', '2026-12-01'),
    ];
    expect(validateApprovals(ok)).toEqual([]);
    const duas = gatedRitualDuas('en', 'release', ok);
    expect(duas.map((d) => d.id)).toEqual(['talbiyah']);
    expect(duas[0]!.arabic.length).toBeGreaterThan(0);
    expect(duas[0]!.translationEn.length).toBeGreaterThan(0);
    // Meaning not approved for Urdu or French: the Arabic shows, the English approved meaning is the fallback.
    const ur = gatedRitualDuas('ur', 'release', ok)[0]!;
    expect(ur.translationUr).toBe('');
    expect(ritualPhaseNotes('tawaf', 'en', 'release', ok).map((n) => n.id)).toEqual(['tawaf-raml']);
    expect(ritualPhaseNotes('sai', 'en', 'release', ok)).toEqual([]);
    expect(isItemShown('dua-arabic:sai-safa', 'release', ok)).toBe(false);
  });

  it('an Arabic text approved without its meaning shows no meaning (Arabic–translation matching not approved)', () => {
    const onlyArabic: ContentApproval[] = approveItem('dua-arabic:talbiyah', 'Named Reviewer', '2026-12-01');
    const d = gatedRitualDuas('en', 'release', onlyArabic)[0]!;
    expect(d.arabic.length).toBeGreaterThan(0);
    expect(d.translationEn).toBe('');
  });

  it('an approval without reviewer, with a bad date or for an unknown item is rejected and shows nothing', () => {
    const bad: ContentApproval[] = [
      approval('dua-arabic:talbiyah', 'ar', { reviewer: '', reviewedOn: '2026-12-01' }),
      approval('dua-arabic:sai-safa', 'ar', { reviewer: 'Named Reviewer', reviewedOn: 'soon' }),
      approval('dua-arabic:no-such-dua', 'ar', { reviewer: 'Named Reviewer', reviewedOn: '2026-12-01' }),
    ];
    expect(validateApprovals(bad)).toHaveLength(3);
    expect(gatedRitualDuas('en', 'release', bad)).toEqual([]);
  });

  it('the screens use the gate and show the awaiting-review state', () => {
    expect(pilgrimToolsStrings('en').contentHiddenUntilReviewed).toMatch(/This content is awaiting religious review/);
    const duas = read('app/(modals)/duas.tsx');
    expect(duas).toMatch(/gatedRitualDuas\(/);
    expect(duas).toMatch(/kind="hidden-until-reviewed"/);
    const tawaf = read('app/(tabs)/tawaf.tsx');
    expect(tawaf).toMatch(/gatedRitualDuas\(/);
    // ISL fix r2 (R2-1): the screen now reads the gated tip text itself (umrahStepTip), not a shown/hidden flag.
    expect(tawaf).toMatch(/umrahStepTip\(/);
    expect(tawaf).toMatch(/saiLegText\(/);
    expect(tawaf).not.toMatch(/getLocalizedRitualDuas\(/);
  });

  it('the impact note records this as an owner decision point and explains approval', () => {
    const doc = read('docs/RELEASE_CONTENT_GATE_IMPACT.md');
    expect(doc).toMatch(/OWNER DECISION POINT/);
    expect(doc).toMatch(/reviewer/i);
    expect(doc).toMatch(/reviewedOn/);
    expect(doc).toMatch(/src\/content\/contentApprovals\.ts/);
  });
});
