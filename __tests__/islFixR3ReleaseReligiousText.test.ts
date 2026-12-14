/**
 * ISL fix r3 (C1-C7): review r3 content probe r3ContentRelease.test.ts.txt, promoted. Part A and every leak assertion
 * of part B are unchanged. Part B's "fact" lines described the screen at 3ec4307 (the companion rendered
 * strings.hajjBadalPoint1 etc. directly); they are inverted to state the fixed screen (no direct rendering, the gated
 * lookup instead), and each block gains the release-gate check of its new ritual-note item.
 *
 * r3 content lens probe 2: a RELEASE bundle simulation. src/content/internalReview is replaced by the real Metro stub
 * (src/content/stubs/internalReviewContent.js), exactly as metro.config.js does for channel 'release'.
 * Part A: gates hold with no approvals, and an approved item appears from approvedContent alone.
 * Part B: religious instructional text still reachable in release with NO approval (expected to FAIL at HEAD).
 */
import * as fs from 'fs';
import * as path from 'path';
jest.mock('@/content/internalReview', () => jest.requireActual('../src/content/stubs/internalReviewContent.js'));
const APPROVED_JSON = process.env.R3_APPROVED;
jest.mock('@/content/approvedContent', () => ({
  APPROVED_CONTENT: process.env.R3_APPROVED ? JSON.parse(require('fs').readFileSync(process.env.R3_APPROVED, 'utf8')) : {},
}));
import { t, ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { gatedRitualDuas, gatedHajjRoadmapTasks, gatedDuaArabic, gatedNoteText } from '@/features/worship/gatedReligiousText';
import { visibleFiqhRulings, getLocalizedFiqhRulings } from '@/data/fiqhDatabase';
import { getCommonMistakes } from '@/data/commonMistakes';
import { getLocalizedLandmarkDescription, HARAM_LANDMARKS } from '@/data/haramGates';
import { HAJJ_DAY_GUIDANCE, getLocalizedDayTenRites, getLocalizedHajjGuidance } from '@/engines/HajjEngine';
import type { ContentApproval } from '@/content/contentApprovals';
import { approveItem } from './helpers/approvals';

const R = 'release' as const;
const LANGS = [...ALL_SUPPORTED_LANGUAGES];
const A: ContentApproval[] = [
  'dua-arabic:talbiyah', 'dua-meaning:talbiyah:en', 'ritual-note:hajj-roadmap:10', 'fiqh:wudu-tawaf',
  'mistake:tawaf-start', 'dua-arabic:keepsake-taqabbal', 'ritual-note:landmark-102',
].flatMap((itemId) => approveItem(itemId, 'Abdullah Rahman', '2026-12-01'));
const ROOT = path.resolve(__dirname, '..');
const companion = fs.readFileSync(path.join(ROOT, 'app/(modals)/hajj-companion.tsx'), 'utf8');

(APPROVED_JSON ? describe.skip : describe)('A1. release, nothing approved: every gate closed in 26 locales', () => {
  it.each(LANGS)('%s', (lang) => {
    expect(gatedRitualDuas(lang, R, [])).toEqual([]);
    for (const d of [8, 9, 10, 11, 12, 13]) expect(gatedHajjRoadmapTasks(d, lang, R, [])).toEqual([]);
    expect(gatedNoteText('hajj-day10-order', 'hajjDay10OrderMadhhabNote', lang, R, [])).toBeNull();
    expect(gatedDuaArabic('keepsake-taqabbal', R, [])).toBeNull();
    expect(visibleFiqhRulings(R, [])).toEqual([]);
    expect(getCommonMistakes(lang as never, R, [] as never)).toEqual([]);
    expect(getLocalizedLandmarkDescription({ id: 102, description: '' }, lang as never)).toBe('');
    expect(getLocalizedLandmarkDescription({ id: 121, description: '' }, lang as never)).toBe('');
  });
  it('stubbed data: the static landmark descriptions 102/121 are empty', () => {
    expect(HARAM_LANDMARKS.find((l) => l.id === 102)!.description).toBe('');
    expect(HARAM_LANDMARKS.find((l) => l.id === 121)!.description).toBe('');
  });
});

(APPROVED_JSON ? describe : describe.skip)('A2. release with approvals + generated approvedContent: approved items appear, others do not', () => {
  it('approved items appear from approvedContent alone (stubbed fixtures)', () => {
    const en = gatedRitualDuas('en', R, A);
    expect(en.map((d) => d.id)).toEqual(['talbiyah']);
    expect(en[0]!.arabic).toMatch(/لَبَّيْكَ/);
    expect(en[0]!.translationEn.length).toBeGreaterThan(10);
    expect(gatedHajjRoadmapTasks(10, 'en', R, A)).toHaveLength(4);
    expect(gatedHajjRoadmapTasks(9, 'en', R, A)).toEqual([]);
    expect(visibleFiqhRulings(R, A).map((r) => r.id)).toEqual(['wudu-tawaf']);
    expect(getLocalizedFiqhRulings('ur' as never, R, A)[0]!.question.length).toBeGreaterThan(5);
    expect(getCommonMistakes('en' as never, R, A as never).map((m) => m.id)).toEqual(['tawaf-start']);
    expect(gatedDuaArabic('keepsake-taqabbal', R, A)).toMatch(/تَقَبَّلَ/);
    expect(gatedNoteText('landmark-102', 'haramLandmark102Desc', 'en', R, A)).toBeTruthy();
  });
  it('approvedContent present but approval missing or invalid -> hidden', () => {
    expect(gatedRitualDuas('en', R, [])).toEqual([]);
    const bad = A.map((a) => ({ ...a, reviewer: 'TBD' }));
    expect(gatedRitualDuas('en', R, bad)).toEqual([]);
    expect(visibleFiqhRulings(R, bad)).toEqual([]);
    const future = A.map((a) => ({ ...a, reviewedOn: '2099-01-01' }));
    expect(gatedHajjRoadmapTasks(10, 'en', R, future)).toEqual([]);
  });
});

(APPROVED_JSON ? describe.skip : describe)('B. ungated instructional religious text reachable in release (no approval)', () => {
  const rendered = (key: string) => new RegExp(`strings\\.${key}\\b`).test(companion);
  it('B1 Hajj al-Badal card: madhhab-specific ruling + niyyah formula rendered with no gate, 26 locales', () => {
    expect(rendered('hajjBadalPoint1')).toBe(false); // fixed: no longer rendered directly
    expect(companion).toMatch(/gatedNoteText\('hajj-badal', key, language\)/);
    for (const l of LANGS) for (const k of ['hajjBadalPoint1', 'hajjBadalPoint2', 'hajjBadalPoint3', 'hajjBadalPoint4']) expect(gatedNoteText('hajj-badal', k, l, R, [])).toBeNull();
    const leaked = LANGS.filter((l) => (t(l as never) as any).hajjBadalPoint1 && (t(l as never) as any).hajjBadalPoint2);
    // owner item 4/5: school-specific instructional ruling must not reach release without approval
    expect(leaked).toEqual([]);
  });
  it('B2 Arabic niyyah "لَبَّيْكَ عَنْ" (du‘a Arabic) shown ungated', () => {
    const leaked = LANGS.filter((l) => /لَبَّيْكَ/.test(String((t(l as never) as any).hajjBadalPoint2)));
    expect(leaked).toEqual([]);
  });
  it('B3 gated roadmap day 10 is hidden, but the same rites/rulings show via the Day-10 order card', () => {
    expect(gatedHajjRoadmapTasks(10, 'en', R, [])).toEqual([]); // the gate
    expect(/DAY_TEN_ORDER_OF_RITES\.map/.test(companion) && /item\.detailKey/.test(companion)).toBe(true); // fact
    expect(companion).toMatch(/gatedNoteText\('hajj-day10-steps', item\.detailKey, language\)/);
    expect(companion).not.toMatch(/strings\[item\.detailKey/);
    for (const l of LANGS) for (const r of getLocalizedDayTenRites(l as never, R, [])) expect(r.detail).toBe('');
    // Probe line adjusted: String(undefined) is "undefined", which /\S/ counted as a leak once the key left the locales.
    // The key must now be absent (stricter than empty) and no locale may carry text for it.
    for (const l of LANGS) for (const k of ['hajjDay10Step1Detail', 'hajjDay10Step2Detail', 'hajjDay10Step3Detail', 'hajjDay10Step4Detail']) expect((t(l as never) as any)[k]).toBeUndefined();
    const leaked = LANGS.filter((l) => /\S/.test(String((t(l as never) as any).hajjDay10Step3Detail ?? '')));
    expect(leaked).toEqual([]);
  });
  it('B4 Jamarat rules, Nafr notice, Sa‘i women/green-light rule rendered ungated', () => {
    for (const k of ['hajjJamaratDay10Rule', 'hajjJamaratDays11to13Rule', 'hajjDay13Target49Notice', 'hajjSaiReminderBody', 'hajjAllahuAkbarHint']) expect(rendered(k)).toBe(false); // fixed
    const notes: Array<[string, string]> = [
      ['jamarat-rule-day10', 'hajjJamaratDay10Rule'],
      ['jamarat-rule-days11to13', 'hajjJamaratDays11to13Rule'],
      ['jamarat-takbir-hint', 'hajjAllahuAkbarHint'],
      ['jamarat-nafr-49-notice', 'hajjDay13Target49Notice'],
      ['hajj-sai-reminder', 'hajjSaiReminderBody'],
    ];
    for (const l of LANGS) for (const [id, k] of notes) expect(gatedNoteText(id, k, l, R, [])).toBeNull();
    const leaked = LANGS.filter((l) => String((t(l as never) as any).hajjSaiReminderBody).length > 20);
    expect(leaked).toEqual([]);
  });
  it('B5 whereYouShouldBe (wuquf/stoning timing) shown ungated', () => {
    expect(/dayGuidance\.whereYouShouldBe/.test(companion)).toBe(false); // fixed
    expect(companion).toMatch(/gatedHajjDayWhere\(hajjDay, language\)/);
    for (const d of [8, 9, 10, 11, 12, 13] as const) {
      expect(HAJJ_DAY_GUIDANCE[d].whereYouShouldBe).toBe('');
      for (const l of LANGS) expect(getLocalizedHajjGuidance(d, l as never, R, []).whereYouShouldBe).toBe('');
    }
    expect(HAJJ_DAY_GUIDANCE[9].whereYouShouldBe).not.toMatch(/sunset/i);
  });
  it('B6 landmark descriptions repeat gated roadmap rulings (Wadi Uranah, 49/70 pebbles, Tan‘eem Ihram)', () => {
    const d = (id: number, l: string) => getLocalizedLandmarkDescription({ id, description: '' }, l as never);
    expect(d(403, 'en')).not.toMatch(/Uranah/);
    expect(d(404, 'en')).not.toMatch(/49|70/);
    expect(d(112, 'en')).not.toMatch(/Ihram/);
    for (const id of [101, 112, 403, 404]) {
      expect(HARAM_LANDMARKS.find((l) => l.id === id)!.description).toBe('');
      for (const l of LANGS) expect(d(id, l)).toBe('');
    }
  });
  it('B7 the keepsake du‘a gated in R2-3 is shown ungated in Arabic on the Umrah timer summary', () => {
    expect(String((t('ar' as never) as any).umrahTimerSummaryTitle)).not.toMatch(/تقبّل الله|تقبل الله/);
    for (const l of LANGS) {
      expect((t(l as never) as any).umrahTimerSummaryTitle).toBeUndefined();
      expect(gatedNoteText('umrah-timer-summary-title', 'umrahTimerSummaryTitle', l, R, [])).toBeNull();
    }
    const card = fs.readFileSync(path.join(ROOT, 'src/features/umrahTimer/UmrahTimerCard.tsx'), 'utf8');
    expect(card).toMatch(/gatedNoteText\('umrah-timer-summary-title', 'umrahTimerSummaryTitle', labels\.language\) \?\? tr\.umrahTimerTitle/);
  });
});
