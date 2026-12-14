// Copied verbatim from the ISL review r1 probe stage-ISL-isolated/review-r1/probes/probeReleaseContentRoutes.test.ts (regression test for fix r1).
/**
 * Review probe (ISL review r1): every route by which unreviewed / unlicensed religious content could reach a RELEASE
 * build (HAJJ_CONTENT_CHANNEL unset). Positive checks first; the DEFECT CHECK cases are expected to pass only if the
 * gate is complete.
 */
import * as fs from 'fs';
import * as path from 'path';

const ROOT = path.join(__dirname, '..');
const read = (p: string) => fs.readFileSync(path.join(ROOT, p), 'utf8');

// Simulate a release build exactly as app.config.ts would produce with HAJJ_CONTENT_CHANNEL unset.
const RELEASE_EXTRA = { contentChannel: (undefined as unknown) === 'internal-review' ? 'internal-review' : 'release' };
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: { contentChannel: 'release' } } } }));

const inserted: string[] = [];
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => ({
    execAsync: async () => {},
    getFirstAsync: async () => ({ cnt: 0 }),
    getAllAsync: async () => [],
    runAsync: async (sql: string, params: unknown[]) => { if (sql.includes('INSERT INTO fiqh_rulings')) inserted.push(String(params[0])); },
  })),
}));

import { getContentChannel } from '@/content/contentChannel';
import { manifestForChannel, CONTENT_MANIFEST } from '@/content/releaseContentManifest';
import { FIQH_RULINGS, visibleFiqhRulings, getLocalizedFiqhRulings } from '@/data/fiqhDatabase';
import { RITUAL_DUAS, getLocalizedRitualDuas } from '@/data/ritualDuas';
import { getCommonMistakes } from '@/data/commonMistakes';
import { fiqhEngine } from '@/engines/FiqhEngine';
import { ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';

describe('probe: release channel defaults', () => {
  it('app.config.ts expression with env unset gives release, and runtime resolves release', () => {
    expect(RELEASE_EXTRA.contentChannel).toBe('release');
    expect(read('app.config.ts')).toMatch(/contentChannel: process\.env\.HAJJ_CONTENT_CHANNEL === 'internal-review' \? 'internal-review' : 'release'/);
    expect(getContentChannel()).toBe('release');
  });
  it('eas.json profiles never set HAJJ_CONTENT_CHANNEL', () => {
    expect(read('eas.json')).not.toMatch(/HAJJ_CONTENT_CHANNEL/);
  });
  it('no runtime setting, deep link or store can switch the channel (only src/content reads it)', () => {
    const { execSync } = require('child_process');
    const hits = execSync(`grep -rln "internal-review" app src || true`, { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    // These two projections only read the resolved channel. Neither can set a build/runtime channel.
    const readOnlyProjections = ['src/data/fiqhDatabase.ts', 'src/features/dua/duaPresentation.ts'];
    expect(hits.filter((h: string) => !h.startsWith('src/content/') && !readOnlyProjections.includes(h))).toEqual([]);
    const presentation = read('src/features/dua/duaPresentation.ts');
    expect(presentation).toMatch(/channel: ContentChannel/);
    expect(presentation).not.toMatch(/setContentChannel|resolveContentChannel|HAJJ_CONTENT_CHANNEL|expo-constants|process\.env|useAppStore/);
  });
});

describe('probe: UI-level gate in release', () => {
  it('no fiqh rulings via guide list, hajj-guides, search or urgent pills', async () => {
    expect(visibleFiqhRulings()).toEqual([]);
    expect(getLocalizedFiqhRulings('fr')).toEqual([]);
    expect(await fiqhEngine.search('', 'hanafi')).toEqual([]);
    expect(await fiqhEngine.search('tawaf', 'shafii')).toEqual([]);
    expect(fiqhEngine.getUrgentPills()).toEqual([]);
  });
  it('du’a meanings: every non-en/ur locale shows the English meaning (no machine translation)', () => {
    const en = getLocalizedRitualDuas('en');
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      if (lang === 'en' || lang === 'ur') continue;
      const loc = getLocalizedRitualDuas(lang);
      loc.forEach((d, i) => expect(d.translationEn).toBe(en[i]!.translationEn));
    }
  });
  it('manifest for release has no fiqh ruling, machine meaning, recitation or Quran translation', () => {
    const rel = manifestForChannel('release');
    expect(rel.filter((i) => i.kind === 'fiqh_ruling' || i.kind === 'recitation_audio' || i.kind === 'quran_translation')).toEqual([]);
    expect(rel.filter((i) => i.translationStatus === 'MACHINE')).toEqual([]);
  });
  it('no QuranEnc text or Tanzil translation is bundled in app/ or src/', () => {
    const { execSync } = require('child_process');
    const hits = execSync(`grep -rliE "quranenc" app src || true`, { cwd: ROOT, encoding: 'utf8' }).trim().split('\n').filter(Boolean);
    expect(hits.filter((h: string) => !h.startsWith('src/content/'))).toEqual([]);
  });
});

describe('probe: DEFECT CHECKS (bundle and other screens)', () => {
  it('DEFECT CHECK A: release startup must not write unreviewed rulings to the on-device fiqh database', async () => {
    inserted.length = 0;
    await fiqhEngine.initialize();
    // eslint-disable-next-line no-console
    console.log(`release FiqhEngine.initialize inserted ${inserted.length} of ${FIQH_RULINGS.length} unreviewed rulings into umrah_platinum_fiqh.db`);
    expect(inserted).toEqual([]);
  });
  it('DEFECT CHECK B: unreviewed fiqh guidance shown via Common Mistakes (Tawaf screen + Hajj guides women tab) is gated', () => {
    // commonMistakes.ts says of itself: "Needs a scholar review before a production release". The items are rulings
    // (e.g. women in menses, Raml, doubt in count). Not in CONTENT_MANIFEST and not channel-gated.
    const fr = getCommonMistakes('fr');
    const inManifest = CONTENT_MANIFEST.some((i) => i.id.startsWith('mistake') || (i.note ?? '').toLowerCase().includes('mistake'));
    // eslint-disable-next-line no-console
    console.log(`release getCommonMistakes('fr') returns ${fr.length} unreviewed, machine-translated rulings; in manifest: ${inManifest}`);
    expect(fr.length === 0 || inManifest).toBe(true);
  });
  it('DEFECT CHECK C: release JS bundle contains no unreviewed ruling text (only runtime-filtered)', () => {
    // fiqhDatabase.ts (with every ruling in 4 schools) is imported by app/(tabs)/guide.tsx and app/(modals)/hajj-guides.tsx,
    // and the 26 locale files carry fiqh_* ruling strings; metro.config.js stubs only the 3 MP3s.
    const metro = read('metro.config.js');
    const stubsFiqh = /fiqhDatabase|fiqh_/.test(metro);
    const guideImports = /from '@\/data\/fiqhDatabase'/.test(read('app/(tabs)/guide.tsx'));
    const localeHasRulings = /"fiqh_[a-z_]+_hanafi":/.test(read('src/i18n/locales/fr.ts'));
    // eslint-disable-next-line no-console
    console.log(`metro stubs fiqh: ${stubsFiqh}; guide.tsx imports fiqhDatabase: ${guideImports}; fr locale carries fiqh rulings: ${localeHasRulings}`);
    expect(stubsFiqh || (!guideImports && !localeHasRulings)).toBe(true);
  });
  it('DEFECT CHECK D: Raml appears only under Tawaf in every user-visible string (incl. map landmarks)', () => {
    // Arabic-script whole word only (Pashto 'درمل' = medicine is not Raml).
    const RAML = /\braml\b|(^|[\s(«"])(ال)?رمل(?=[\s).،؛:»"]|$)/i;
    const offenders: string[] = [];
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const src = read(`src/i18n/locales/${lang}.ts`);
      for (const m of src.matchAll(/"([A-Za-z0-9_]+)": "((?:[^"\\]|\\.)*)"/g)) {
        const [, key, val] = m;
        if (!RAML.test(val!)) continue;
        if (/^mistake_tawaf_raml_/.test(key!)) continue; // Tawaf
        if (key === 'tawafGreenLightNote') continue; // retired, no longer rendered (checked by the writer's test)
        offenders.push(`${lang}:${key}`);
      }
    }
    if (/\braml\b/i.test(read('src/data/haramGates.ts'))) offenders.push('src/data/haramGates.ts (landmark 101 Sa’i green lights)');
    // eslint-disable-next-line no-console
    console.log('Raml outside Tawaf: ' + JSON.stringify(offenders));
    expect(offenders).toEqual([]);
  });
});
