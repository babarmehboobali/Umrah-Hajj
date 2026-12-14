/**
 * ISL fix r2 (R2-1): a release bundle carries no unreleased religious text. The du'a Arabic, transliteration and
 * meanings (machine-translated duaMeaning_* of every locale, en/ur drafts), the ritual instruction notes (Umrah step
 * tips, Raml / green-light notes, Sa'i leg wording, counter notes, ar/ur AI drafts) are internal review fixtures, which
 * the real metro.config.js replaces with an empty stub in release. Only approved items come back, through
 * src/content/approvedContent.ts (empty: nothing approved).
 */
import * as fs from 'fs';
import * as path from 'path';
import { REVIEW_DUA_MEANINGS, REVIEW_DUA_TEXT, REVIEW_NOTE_STRINGS } from '@/content/internalReview';
import { ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { gatedRitualDuas, saiLegText, umrahStepTip } from '@/features/worship/gatedReligiousText';
import { ritualPhaseNotes } from '@/features/worship/ritualNotes';
import { counterLimitations } from '@/features/worship/ritualCounterModel';
import { APPROVED_CONTENT } from '@/content/approvedContent';
import { CONTENT_ACCEPTANCES } from '@/content/contentApprovals';
import { buildApprovedContent } from '@/content/reviewText';

const ROOT = path.resolve(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const resolver = require(path.join(ROOT, 'scripts', 'releaseContentResolver.js'));
const STUB = path.join(ROOT, 'src', 'content', 'stubs', 'internalReviewContent.js');
const PHASES = ['ihram_miqat', 'enter_haram', 'tawaf', 'maqam_ibrahim', 'zamzam', 'sai', 'halq_taqsir'];

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|jsx|json)$/.test(e.name)) out.push(p);
  }
  return out;
}
const BUNDLE_FILES = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'app'))].filter((f) => !resolver.isInternalReviewPath(f));

describe('the text is only in src/content/internalReview', () => {
  it('fixtures hold 27 du’as, duaMeaning_* for 26 locales and the notes', () => {
    expect(Object.keys(REVIEW_DUA_TEXT)).toHaveLength(27);
    expect(Object.keys(REVIEW_DUA_MEANINGS).sort()).toEqual([...ALL_SUPPORTED_LANGUAGES].sort());
    for (const l of ALL_SUPPORTED_LANGUAGES) {
      expect(Object.keys(REVIEW_DUA_MEANINGS[l]!).filter((k) => k.startsWith('duaMeaning_'))).toHaveLength(27);
      expect(REVIEW_NOTE_STRINGS[l]!.umrahStep4Tip).toBeTruthy();
    }
    for (const l of ['en', 'ar', 'ur']) expect(REVIEW_NOTE_STRINGS[l]!.tawafRamlNote).toBeTruthy();
  });
  it('no locale file or other bundled module carries a du’a meaning key, step tip key or note key', () => {
    const hits: string[] = [];
    for (const f of BUNDLE_FILES) {
      const s = fs.readFileSync(f, 'utf8');
      if (/"duaMeaning_[a-z_]+"\s*:|"umrahStep[1-7]Tip"\s*:|"tawafGreenLightNote"\s*:|\b(tawafRamlNote|saiGreenLightNote|counterLimitTapWhenTawaf|counterLimitTapWhenSai|counterLimitUnsure|saiLegSafaToMarwa|saiLegMarwaToSafa|saiStartsAtSafa|saiComplete)\s*:\s*['"]/.test(s)) {
        hits.push(path.relative(ROOT, f));
      }
    }
    expect(hits).toEqual([]);
  });
  it('no bundled module contains the fixture text itself (every string of 24+ characters)', () => {
    // The generated module is the single explicit exception, and must exactly match all valid acceptances.
    expect(APPROVED_CONTENT).toEqual(buildApprovedContent(CONTENT_ACCEPTANCES));
    const needles = new Set<string>();
    for (const d of Object.values(REVIEW_DUA_TEXT)) for (const v of Object.values(d)) if (v.length >= 24) needles.add(v);
    for (const t of [...Object.values(REVIEW_DUA_MEANINGS), ...Object.values(REVIEW_NOTE_STRINGS)]) {
      for (const v of Object.values(t)) if (v.length >= 24) needles.add(v.slice(0, 60));
    }
    expect(needles.size).toBeGreaterThan(700);
    const hits: string[] = [];
    for (const f of BUNDLE_FILES) {
      if (path.relative(ROOT, f).replace(/\\/g, '/') === 'src/content/approvedContent.ts') continue;
      const s = fs.readFileSync(f, 'utf8');
      for (const n of needles) if (s.includes(n)) { hits.push(`${path.relative(ROOT, f)}: ${n}`); break; }
    }
    expect(hits).toEqual([]);
  });
});

describe('release behaviour (nothing approved): the “awaiting religious review” state', () => {
  it('no du’a, meaning, step tip, ritual note, Sa’i leg wording or ritual counter note in any locale', () => {
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      expect(gatedRitualDuas(lang, 'release', [])).toEqual([]);
      for (const ph of PHASES) {
        expect(umrahStepTip(ph, lang, 'release')).toBeNull();
        expect(ritualPhaseNotes(ph, lang, 'release')).toEqual([]);
      }
      for (let n = 0; n <= 7; n++) expect(saiLegText(n, lang, 'release')).toBeNull();
      expect(counterLimitations('tawaf', lang, 'release')).toHaveLength(2);
    }
  });
  it('the internal review build shows them, labelled', () => {
    expect(gatedRitualDuas('fr', 'internal-review')).toHaveLength(27);
    expect(umrahStepTip('maqam_ibrahim', 'en', 'internal-review')).toMatch(/Raka/);
    expect(saiLegText(0, 'en', 'internal-review')).toMatch(/Safa/);
    expect(counterLimitations('sai', 'en', 'internal-review')).toHaveLength(4);
  });
  it('with the real stub in place of the fixtures, even the internal review accessors have no text', () => {
    jest.isolateModules(() => {
      jest.doMock('@/content/internalReview', () => jest.requireActual(STUB));
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const g = require('@/features/worship/gatedReligiousText');
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const d = require('@/data/ritualDuas');
      expect(d.RITUAL_DUAS).toEqual([]);
      expect(g.gatedRitualDuas('fr', 'internal-review')).toEqual([]);
      expect(g.umrahStepTip('tawaf', 'en', 'internal-review')).toBeNull();
    });
    jest.dontMock('@/content/internalReview');
  });
  it('the Tawaf screen reads step tips only through the gate', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/(tabs)/tawaf.tsx'), 'utf8');
    expect(src).toMatch(/umrahStepTip\(currentStep\.key, language\)/);
    expect(src).not.toMatch(/umrahStep\dTip/);
  });
});
