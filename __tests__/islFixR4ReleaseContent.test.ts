/**
 * ISL fix r4: review r4 content lens D1-D3 (+ the minor tawafModeTawaf hint), promoted from
 * review-r4/content/probes/r4ContentRelease.test.ts.txt.
 *
 * - D1: the Sa'i leg direction ("Walk from Safa → Marwah", "finished at Marwah") was rendered with no gate.
 * - D2: the landmark 101 name carried the gated jogging practice in parentheses.
 * - D3: day titles carried the pebble count / nafr awwal, and the day-10 step 4 title "+ Sa'i".
 * - minor: the Tawaf mode label carried the counter-clockwise hint.
 * The full strings moved word for word into the internal review fixtures (not in a release bundle); release shows the
 * `<key>Neutral` value, which is the moved value cut before the parenthetical or hint. The probe's
 * raw-locale lookups (`t(l).haramLandmark101Name`, `en.hajjDay11Title`) are absent keys now, so they are checked as
 * absent and the release-shown text is checked instead.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { t, ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { gatedLabel, gatedNoteText, saiLegText } from '@/features/worship/gatedReligiousText';
import { getLocalizedHajjRoadmap, getLocalizedDayTenRites, dayTenStepTitle, HAJJ_FIVE_DAY_ROADMAP } from '@/engines/HajjEngine';
import { HARAM_LANDMARKS, getLocalizedLandmarkDescription, getLocalizedLandmarkName, gatedLandmarkName } from '@/data/haramGates';
import { getSaiDirectionHint } from '@/engines/ritualCounter';
import { R4_NEUTRAL_KEYS, R4_RITUAL_NOTE_KEYS, RITUAL_NOTE_IDS } from '@/content/reviewItemIds';
import { REVIEW_NOTE_STRINGS } from '@/content/internalReview';
import type { ContentApproval } from '@/content/contentApprovals';
import { approveItem } from './helpers/approvals';

const R = 'release' as const;
const LANGS = [...ALL_SUPPORTED_LANGUAGES];
const ROOT = path.resolve(__dirname, '..');
const BASE = '316b8657fba85f1dd0ce4e39be9e97b7884541bf';
const companion = fs.readFileSync(path.join(ROOT, 'app/(modals)/hajj-companion.tsx'), 'utf8');
const tawafScreen = fs.readFileSync(path.join(ROOT, 'app/(tabs)/tawaf.tsx'), 'utf8');
const dir = fs.readFileSync(path.join(ROOT, 'src/components/HaramLandmarkDirectory.tsx'), 'utf8');
// ISL fix r6: approve the item in every language that has text (item, language, SHA-256 of the reviewed text).
const ok = (itemId: string): ContentApproval[] => approveItem(itemId, 'Abdullah Rahman', '2026-12-01');
const s = (l: string) => t(l as never) as unknown as Record<string, string | undefined>;
const JOG = /jog|run|lauf|course|trote|lari|hervele|هرول|منډ|دوڙ|دوڑ|奔走|быстр|tez|kukimbia|orod|gudu|ubrzan|shpejt|দ্রুত|तेज़|വേഗ|விரைவு|жылдам|Yüyürmə/i;

function baseLocale(lang: string): Record<string, string> {
  const src = execFileSync('git', ['show', `${BASE}:src/i18n/locales/${lang}.ts`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const body = src.slice(src.indexOf('{', src.indexOf('export const')), src.lastIndexOf('}') + 1);
  return JSON.parse(body.replace(/,\s*}$/, '}'));
}
let gitOk = true;
try {
  execFileSync('git', ['cat-file', '-e', `${BASE}^{commit}`], { cwd: ROOT, stdio: 'ignore' });
} catch {
  gitOk = false;
}

describe('D1: the Sa’i leg direction is not shown in release (numeric counter only)', () => {
  it('the gate is closed with no approval, in every locale, for every lap', () => {
    expect(saiLegText(0, 'en', R, [])).toBeNull();
    expect(gatedNoteText('hajj-sai-reminder', 'hajjSaiReminderBody', 'en', R, [])).toBeNull();
    for (const l of LANGS) for (const n of [0, 1, 6, 7]) expect(gatedNoteText('sai-direction', getSaiDirectionHint(n).directionKey, l, R, [])).toBeNull();
  });
  it('the screen renders the direction only through the gate (probe: no strings[saiHint.directionKey])', () => {
    expect(/strings\[saiHint\.directionKey\]/.test(companion)).toBe(false);
    expect(companion).toMatch(/gatedNoteText\('sai-direction', saiHint\.directionKey, language\)/);
    expect(companion).toMatch(/\{saiDirection \?/);
  });
  it('the three strings are in no locale (not in a release bundle)', () => {
    const leaked = LANGS.filter((l) => ['saiDirSafaToMarwah', 'saiDirMarwahToSafa', 'saiDirComplete'].some((k) => s(l)[k] !== undefined));
    expect(leaked).toEqual([]);
  });
  it('approved: the direction is shown again (internal review / after a reviewer approves)', () => {
    expect(gatedNoteText('sai-direction', 'saiDirSafaToMarwah', 'en', R, ok('ritual-note:sai-direction'))).toMatch(/Safa → Marwah/);
    expect(gatedNoteText('sai-direction', 'saiDirComplete', 'en', 'internal-review', [])).toMatch(/Marwah/);
  });
});

describe('D2: the landmark 101 name does not carry the jogging practice in release', () => {
  it('probe: the name the directory renders (nameEn / nameAr) has no jogging wording; the description gate stays closed', () => {
    expect(getLocalizedLandmarkDescription({ id: 101, description: '' }, 'en' as never)).toBe('');
    const lm = HARAM_LANDMARKS.find((l) => l.id === 101)!;
    expect(/item\.nameEn/.test(dir)).toBe(true);
    expect(`${lm.nameEn} ${lm.nameAr}`).not.toMatch(/jog|هرولة/i);
  });
  it('probe: no locale name (neutral or localized) carries it; the old key is gone', () => {
    const leaked = LANGS.filter((l) => JOG.test(String(s(l).haramLandmark101NameNeutral)) || JOG.test(getLocalizedLandmarkName(HARAM_LANDMARKS.find((x) => x.id === 101)!, l as never)));
    expect(leaked).toEqual([]);
    for (const l of LANGS) expect(s(l).haramLandmark101Name).toBeUndefined();
    for (const l of LANGS) expect(gatedLandmarkName(101, l, R, [])).toBe('');
  });
  it('approved: the full name is shown', () => {
    expect(gatedLandmarkName(101, 'en', R, ok('ritual-note:landmark-101-name'))).toMatch(/Jogging/);
  });
});

describe('D3: release titles carry no ruling (pebble count, nafr awwal, + Sa’i)', () => {
  it('probe (en): the titles release shows', () => {
    expect(gatedNoteText('jamarat-rule-days11to13', 'hajjJamaratDays11to13Rule', 'en', R, [])).toBeNull();
    expect(gatedNoteText('hajj-day10-steps', 'hajjDay10Step4Detail', 'en', R, [])).toBeNull();
    const road = getLocalizedHajjRoadmap('en' as never, R, []);
    expect(road.find((d) => d.day === 11)!.title).not.toMatch(/21|pebble/i);
    expect(road.find((d) => d.day === 12)!.title).not.toMatch(/nafr/i);
    expect(getLocalizedDayTenRites('en' as never, R, [])[3]!.title).not.toMatch(/Sa.i/);
    expect(dayTenStepTitle('hajjDay10Step4Title', 'en', R, [])).not.toMatch(/Sa.i/);
    const en = s('en');
    expect(en.hajjDay11Title).toBeUndefined();
    expect(en.hajjDay10Step4Title).toBeUndefined();
  });
  it('every locale: release titles are the neutral values, with no parenthetical', () => {
    for (const l of LANGS) {
      const road = getLocalizedHajjRoadmap(l as never, R, []);
      expect(road.find((d) => d.day === 11)!.title).toBe(s(l).hajjDay11TitleNeutral);
      expect(road.find((d) => d.day === 12)!.title).toBe(s(l).hajjDay12TitleNeutral);
      expect(getLocalizedDayTenRites(l as never, R, [])[3]!.title).toBe(s(l).hajjDay10Step4TitleNeutral);
      for (const v of [s(l).hajjDay11TitleNeutral, s(l).hajjDay12TitleNeutral, s(l).hajjDay10Step4TitleNeutral]) expect(v).not.toMatch(/[（()）]|21|٢١|۲۱|২১/);
    }
  });
  it('the English code literals of the roadmap carry no parenthetical (release build)', () => {
    expect(HAJJ_FIVE_DAY_ROADMAP.find((d) => d.day === 11)!.title).not.toMatch(/\(/);
    expect(HAJJ_FIVE_DAY_ROADMAP.find((d) => d.day === 12)!.title).not.toMatch(/\(/);
  });
  it('approved: the full titles are shown', () => {
    const A = ['ritual-note:hajj-title:11', 'ritual-note:hajj-title:12', 'ritual-note:hajj-day10-step4-title'].flatMap(ok);
    const road = getLocalizedHajjRoadmap('en' as never, R, A);
    expect(road.find((d) => d.day === 11)!.title).toMatch(/21 pebbles/);
    expect(road.find((d) => d.day === 12)!.title).toMatch(/nafr awwal/);
    expect(getLocalizedDayTenRites('en' as never, R, A)[3]!.title).toMatch(/Sa’i/);
  });
});

describe('minor: the Tawaf mode label has no counter-clockwise hint in release', () => {
  it('every locale', () => {
    expect(tawafScreen).not.toMatch(/strings\.tawafModeTawaf\b/);
    for (const l of LANGS) {
      const v = gatedLabel('tawaf-mode-direction', 'tawafModeTawaf', l, R, []);
      expect(v).toBe(s(l).tawafModeTawafNeutral);
      expect(v).not.toMatch(/[·•]|clockwise|عكس|uhrzeiger|逆时针/i);
    }
    expect(gatedLabel('tawaf-mode-direction', 'tawafModeTawaf', 'en', R, ok('ritual-note:tawaf-mode-direction'))).toMatch(/counter-clockwise/);
  });
});

describe('the new items are in the manifest and their keys are the internal review fixture keys', () => {
  it('ids and fixture keys', () => {
    for (const id of Object.keys(R4_RITUAL_NOTE_KEYS)) expect(RITUAL_NOTE_IDS).toContain(id);
    for (const l of LANGS) {
      const fx = REVIEW_NOTE_STRINGS[l as keyof typeof REVIEW_NOTE_STRINGS] as Record<string, string>;
      for (const k of Object.values(R4_RITUAL_NOTE_KEYS).flat()) expect(typeof fx[k]).toBe('string');
    }
  });
});

(gitOk ? describe : describe.skip)('word-for-word move check against 316b865 (nothing written or translated)', () => {
  it.each(LANGS)('%s', (lang) => {
    const old = baseLocale(lang);
    const fx = REVIEW_NOTE_STRINGS[lang as keyof typeof REVIEW_NOTE_STRINGS] as Record<string, string>;
    const bad: string[] = [];
    for (const k of Object.values(R4_RITUAL_NOTE_KEYS).flat()) {
      if (fx[k] !== old[k]) bad.push(`${k}: fixture differs from 316b865`);
      if (s(lang)[k] !== undefined) bad.push(`${k}: still in locale`);
      const nk = R4_NEUTRAL_KEYS[k];
      if (nk) {
        const n = s(lang)[nk];
        if (!n || !old[k]!.startsWith(n)) bad.push(`${nk}: not a verbatim prefix of the moved value`);
      }
    }
    expect(bad).toEqual([]);
  });
  it('the removed English code literals were the parenthetical only', () => {
    const he = execFileSync('git', ['show', `${BASE}:src/engines/HajjEngine.ts`], { cwd: ROOT, encoding: 'utf8' });
    const hg = execFileSync('git', ['show', `${BASE}:src/data/haramGates.ts`], { cwd: ROOT, encoding: 'utf8' });
    expect(he).toContain("title: 'Stone All Three Jamarat (21 Pebbles)'");
    expect(he).toContain("title: 'Stone All Three Jamarat (Nafr Awwal Option)'");
    expect(hg).toContain("nameEn: 'Green Light Area (Sa’i Jogging Zone)'");
    expect(hg).toContain("nameAr: 'الميلين الأخضرين (منطقة الهرولة في السعي)'");
    expect(REVIEW_NOTE_STRINGS.en!.haramLandmark101Name).toBe('Green Light Area (Sa’i Jogging Zone)');
  });
});
