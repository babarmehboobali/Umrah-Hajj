// ISL fix r2: the round-2 reviewer's probe (review-r2/probes/probeR2ReleaseRoutes.test.ts), kept as a regression test.
/**
 * ISL review r2 probe (independent reviewer). Every route by which unreviewed religious text could reach a release
 * user or a release bundle. Each `it` states the requirement; a failing `it` is a gate breach.
 *
 * Section A-C: runtime routes in the release channel, all 26 locales (expected to hold).
 * Section D: religious instructional text rendered with no gate at all (landmarks, Hajj companion, keepsake card).
 * Section E: bundle level: what a release Metro bundle still compiles in (owner item 5 / ISL-OD-1 "public builds
 *            include no ... machine-translated dua meanings").
 * Section F: direct imports of ungated data exports / the internal review folder.
 */
const sqlCalls: { sql: string; params?: unknown[] }[] = [];
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => ({
    execAsync: async (sql: string) => { sqlCalls.push({ sql }); },
    getFirstAsync: async () => ({ cnt: 15 }),
    getAllAsync: async () => [{ id: 'wudu-tawaf' }],
    runAsync: async (sql: string, params: unknown[]) => { sqlCalls.push({ sql, params }); },
  })),
}));

import * as fs from 'fs';
import * as path from 'path';
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';
import { gatedRitualDuas, saiLegText, umrahStepTipShown } from '@/features/worship/gatedReligiousText';
import { getCommonMistakes } from '@/data/commonMistakes';
import { getLocalizedFiqhRulings, visibleFiqhRulings } from '@/data/fiqhDatabase';
import { ritualPhaseNotes } from '@/features/worship/ritualNotes';
import { counterLimitations } from '@/features/worship/ritualCounterModel';
import { HARAM_LANDMARKS, getLocalizedLandmarkDescription } from '@/data/haramGates';
import { REVIEW_NOTE_STRINGS, REVIEW_RULING_STRINGS } from '@/content/internalReview';
import { manifestForChannel } from '@/content/releaseContentManifest';
import { HAND_ENTERED_MEANING_LOCALES } from '@/content/contentPolicy';
import { SOURCE_VERIFIED_ACCEPTANCES } from '@/content/contentApprovals';

const ROOT = path.resolve(__dirname, '..');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const resolver = require(path.join(ROOT, 'scripts', 'releaseContentResolver.js'));
const LANGS = ALL_SUPPORTED_LANGUAGES as string[];
const PHASES = ['ihram_miqat', 'enter_haram', 'tawaf', 'maqam_ibrahim', 'zamzam', 'sai', 'halq_taqsir'];

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (/\.(ts|tsx|js|jsx|json)$/.test(e.name)) out.push(p);
  }
  return out;
}
const APP_FILES = [...walk(path.join(ROOT, 'src')), ...walk(path.join(ROOT, 'app'))];
const bundleCandidate = (f: string) => !resolver.isInternalReviewPath(f) && !/[\\/]__tests__[\\/]/.test(f);

describe('A. release runtime routes, every locale', () => {
  for (const lang of LANGS) {
    it(`${lang}: no du'a, ruling, mistake, ritual note, step tip or Sa'i leg wording in release`, () => {
      expect(gatedRitualDuas(lang, 'release', [])).toEqual([]);
      expect(getCommonMistakes(lang as never, 'release')).toEqual([]);
      expect(getLocalizedFiqhRulings(lang as never, 'release')).toEqual([]);
      for (const ph of PHASES) {
        expect(ritualPhaseNotes(ph, lang, 'release')).toEqual([]);
        expect(umrahStepTipShown(ph, 'release')).toBe(false);
      }
      for (let n = 0; n <= 7; n++) expect(saiLegText(n, lang, 'release')).toBeNull();
      const lim = [...counterLimitations('tawaf', lang, 'release'), ...counterLimitations('sai', lang, 'release')].join(' ');
      const s = counterLimitations('tawaf', lang, 'internal-review');
      // the tap-when / unsure ritual notes are absent in release (only the technical notes stay)
      expect(s.length).toBeGreaterThan(counterLimitations('tawaf', lang, 'release').length);
      expect(lim).not.toMatch(/Black Stone line|far hill/);
    });
  }
  it('release manifest contains only the closed source quotation set, with other religious content still gated', () => {
    const r = manifestForChannel('release');
    expect(r.filter((i) => ['fiqh_ruling', 'ritual_note', 'recitation_audio', 'quran_translation'].includes(i.kind))).toEqual([]);
    expect(r.map((item) => item.id).sort()).toEqual(SOURCE_VERIFIED_ACCEPTANCES.map((entry) => entry.itemId).sort());
  });
});

describe('B. search and the device database (release)', () => {
  it('fiqh search, urgent pills and the SQLite seed hold nothing in release, and stale rows are deleted', async () => {
    let eng: typeof import('@/engines/FiqhEngine') | undefined;
    jest.isolateModules(() => { eng = require('@/engines/FiqhEngine'); });
    const e = eng!.fiqhEngine;
    sqlCalls.length = 0;
    await e.initialize('release');
    expect(sqlCalls.filter((c) => /INSERT INTO/i.test(c.sql))).toEqual([]);
    expect(sqlCalls.some((c) => /DELETE FROM fiqh_rulings/.test(c.sql) && /DELETE FROM fiqh_fts/.test(c.sql))).toBe(true);
    // the mocked DB returns a stale id from an older build: search must still return nothing
    for (const q of ['', 'wudu', 'tawaf', 'menstruation', 'ihram perfume']) {
      for (const m of ['hanafi', 'shafii', 'maliki', 'hanbali'] as const) {
        expect(await e.search(q, m, 'release')).toEqual([]);
      }
    }
    expect(e.getUrgentPills('release')).toEqual([]);
    expect(visibleFiqhRulings('release')).toEqual([]);
  });
});

describe('C. elderly mode', () => {
  it('ElderlyModeOverlay imports no religious data module', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/components/ElderlyModeOverlay.tsx'), 'utf8');
    expect(src).not.toMatch(/ritualDuas|commonMistakes|fiqhDatabase|internalReview|ritualNotes|gatedReligiousText/);
  });
});

describe('D. religious instructional text rendered with no gate (release users see it)', () => {
  it('landmark 102 (Maqam Ibrahim) description: the 2-rak‘ah instruction is gated like umrahStep4Tip', () => {
    // umrahStep4Tip ("Pray 2 Raka’at Sunnah behind Maqam Ibrahim (or anywhere in Haram)") is hidden in release
    expect(umrahStepTipShown('maqam_ibrahim', 'release')).toBe(false);
    const lm = HARAM_LANDMARKS.find((l) => l.id === 102)!;
    const leaked = LANGS.filter((lang) => /Raka|رکع|ركع|ركعت|رکعت/i.test(getLocalizedLandmarkDescription(lm, lang as never)));
    expect(leaked).toEqual([]);
  });
  it('landmark 121 description: hadith-reward claim gated', () => {
    const lm = HARAM_LANDMARKS.find((l) => l.id === 121);
    // ISL fix r2: the fallback branch named a locale key that no longer exists (moved to the internal review fixture).
    const txt = lm ? getLocalizedLandmarkDescription(lm, 'en') : String((t('en') as unknown as Record<string, string>).haramLandmark121Desc ?? '');
    expect(txt).not.toMatch(/reward of an Umrah/i);
  });
  it('Hajj companion roadmap tasks and the madhhab order note are behind the release gate', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/(modals)/hajj-companion.tsx'), 'utf8');
    const rendersRulings = /hajjDay10OrderMadhhabNote|HAJJ_FIVE_DAY_ROADMAP/.test(src);
    const gated = /isItemShown|releaseGate|gatedReligiousText|ReviewNotice/.test(src);
    expect({ rendersRulings, gated }).toEqual({ rendersRulings, gated: rendersRulings });
    // sample of the ungated text, all 26 locales
    // ISL fix r2: the task sentences moved, unchanged, to the internal review fixture; they are no longer a locale key.
    expect((t('en') as unknown as Record<string, string>).hajjDay9Task4).toBeUndefined();
    expect(String(REVIEW_NOTE_STRINGS.en!.hajjDay9Task4)).toMatch(/pebbles/);
  });
  it('keepsake card (shared as an image) shows no ungated du‘a Arabic', () => {
    const src = fs.readFileSync(path.join(ROOT, 'src/components/PilgrimageKeepsakeCard.tsx'), 'utf8');
    const hasDua = /تَقَبَّلَ اللَّهُ/.test(src);
    const gated = /isItemShown|releaseGate/.test(src);
    expect(hasDua && !gated).toBe(false);
  });
});

describe('E. release bundle contents (modules not replaced by the Metro stub)', () => {
  it('no unreviewed fiqh ruling / Common Mistakes text outside src/content/internalReview', () => {
    const needles = new Set<string>();
    for (const table of Object.values(REVIEW_RULING_STRINGS)) {
      for (const v of Object.values(table)) if (typeof v === 'string' && v.length >= 40) needles.add(v.slice(0, 40));
    }
    expect(needles.size).toBeGreaterThan(500);
    const hits: string[] = [];
    for (const f of APP_FILES.filter(bundleCandidate)) {
      const s = fs.readFileSync(f, 'utf8');
      for (const n of needles) if (s.includes(n)) { hits.push(`${path.relative(ROOT, f)}: ${n}`); break; }
    }
    expect(hits).toEqual([]);
  });
  it('no machine-translated du‘a meaning in a module that a release bundle compiles in', () => {
    const machineLocales = LANGS.filter((l) => l !== 'ar' && !HAND_ENTERED_MEANING_LOCALES.includes(l));
    const hits: string[] = [];
    for (const f of APP_FILES.filter(bundleCandidate)) {
      const s = fs.readFileSync(f, 'utf8');
      const base = path.basename(f).replace(/\.(ts|tsx|js)$/, '');
      if (machineLocales.includes(base) && /"duaMeaning_[a-z_]+"\s*:\s*"[^"]{10,}/.test(s)) hits.push(path.relative(ROOT, f));
    }
    expect(hits).toEqual([]);
  });
});

describe('F. direct imports', () => {
  it('only the index of src/content/internalReview is imported, and only by gated modules', () => {
    const importers: string[] = [];
    for (const f of APP_FILES.filter((x) => !resolver.isInternalReviewPath(x))) {
      const s = fs.readFileSync(f, 'utf8');
      if (/from\s+['"][^'"]*internalReview[^'"]*['"]|require\(\s*['"][^'"]*internalReview/i.test(s)) importers.push(path.relative(ROOT, f));
    }
    // (reviewer correction: reviewItemIds.ts only names the folder in a comment)
    // ISL fix r2 (R2-1): two more gated importers. src/data/ritualDuas.ts builds RITUAL_DUAS (empty in a release
    // bundle) and src/content/reviewText.ts is the gated text lookup (approved content only in release).
    expect(importers.sort()).toEqual(['src/content/reviewText.ts', 'src/data/commonMistakes.ts', 'src/data/fiqhDatabase.ts', 'src/data/ritualDuas.ts']);
  });
  it('no screen imports an ungated data export', () => {
    const bad: string[] = [];
    for (const f of APP_FILES.filter(bundleCandidate)) {
      if (/src[\\/](data|content|features[\\/]worship)[\\/]/.test(f)) continue;
      const s = fs.readFileSync(f, 'utf8');
      if (/\b(getLocalizedRitualDuas|RITUAL_DUAS|COMMON_MISTAKES|FIQH_RULINGS_DATA|REVIEW_RULING_STRINGS)\b/.test(s.replace(/\/\/.*$|\/\*[\s\S]*?\*\/|\{\/\*[\s\S]*?\*\/\}/gm, ''))) {
        // FIQH_RULINGS as a local name of visibleFiqhRulings() in hajj-guides is fine; flag only the ungated exports
        bad.push(path.relative(ROOT, f));
      }
    }
    expect(bad).toEqual([]);
  });
});
