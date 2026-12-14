/**
 * ISL fix r3 (C1-C7): published religious and ruling text that release builds still showed with no gate is now behind
 * manifest `ritual-note:` items. The strings moved word for word from the 26 locales to the internal review fixtures
 * (src/content/internalReview/noteStrings); the English data literals in HajjEngine.ts and haramGates.ts equal the
 * moved en strings and were removed. Nothing was written, rephrased or translated. Release shows the neutral titles
 * (Hajj al-Badal title, day-10 step titles, Jamarat / Sa'i card titles and counters, place names, landmark names,
 * "Umrah timer") and the awaiting-review notice. The splash Basmala is unchanged (owner decision item 4).
 */
import * as fs from 'fs';
import * as path from 'path';
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';
import { CONTENT_MANIFEST } from '@/content/releaseContentManifest';
import { REVIEW_NOTE_STRINGS } from '@/content/internalReview';
import { R3_RITUAL_NOTE_KEYS } from '@/content/reviewItemIds';
import { gatedNoteText } from '@/features/worship/gatedReligiousText';
import { HAJJ_DAY_GUIDANCE, gatedHajjDayWhere, getLocalizedDayTenRites } from '@/engines/HajjEngine';
import { HARAM_LANDMARKS, gatedLandmarkDescription, getLocalizedLandmarkDescription } from '@/data/haramGates';
import type { ContentApproval } from '@/content/contentApprovals';
import { approveItem } from './helpers/approvals';

const ROOT = path.resolve(__dirname, '..');
const LANGS = ALL_SUPPORTED_LANGUAGES as string[];
// ISL fix r6: approve the item in every language that has text (item, language, SHA-256 of the reviewed text).
const ok = (itemId: string): ContentApproval[] => approveItem(itemId, 'Shaykh Example Reviewer', '2026-11-30');
const IDS = Object.keys(R3_RITUAL_NOTE_KEYS);
const MOVED_KEYS = Object.values(R3_RITUAL_NOTE_KEYS).flat();

it('the seven verdict items map to these ritual notes', () => {
  expect(IDS.sort()).toEqual(
    [
      'hajj-badal',
      'hajj-day10-steps',
      'jamarat-rule-day10',
      'jamarat-rule-days11to13',
      'jamarat-takbir-hint',
      'jamarat-nafr-49-notice',
      'hajj-sai-reminder',
      ...[8, 9, 10, 11, 12, 13].map((d) => `hajj-where:${d}`),
      'landmark-101',
      'landmark-112',
      'landmark-403',
      'landmark-404',
      'umrah-timer-summary-title',
    ].sort(),
  );
  expect(MOVED_KEYS).toHaveLength(24);
});

it('each is a ritual_note manifest item awaiting religious review', () => {
  for (const id of IDS) expect(CONTENT_MANIFEST.find((i) => i.id === `ritual-note:${id}`)).toMatchObject({ kind: 'ritual_note', reviewStatus: 'AWAITING RELIGIOUS REVIEW' });
});

describe('the text left the release bundle sources', () => {
  it('no locale and no translation type carries a moved key', () => {
    for (const lang of LANGS) {
      const src = fs.readFileSync(path.join(ROOT, 'src/i18n/locales', `${lang}.ts`), 'utf8');
      for (const k of MOVED_KEYS) {
        expect(src).not.toMatch(new RegExp(`"${k}":`));
        expect((t(lang as never) as unknown as Record<string, unknown>)[k]).toBeUndefined();
      }
    }
    const types = fs.readFileSync(path.join(ROOT, 'src/i18n/translations.ts'), 'utf8');
    for (const k of MOVED_KEYS) expect(types).not.toMatch(new RegExp(`\\b${k}: string;`));
  });
  it('the English data literals are gone from HajjEngine.ts and haramGates.ts', () => {
    const engine = fs.readFileSync(path.join(ROOT, 'src/engines/HajjEngine.ts'), 'utf8');
    expect(engine).not.toMatch(/from Dhuhr until sunset|after Zawal|Fajr of the 9th|Tawaf al-Ifadah, returning/);
    const gates = fs.readFileSync(path.join(ROOT, 'src/data/haramGates.ts'), 'utf8');
    expect(gates).not.toMatch(/men briskly jog|renew Ihram|outside Wadi Uranah|49 or 70 pebbles/);
  });
  it('every moved key is in the internal review fixtures of all 26 locales', () => {
    for (const lang of LANGS) for (const k of MOVED_KEYS) expect(REVIEW_NOTE_STRINGS[lang]?.[k]).toEqual(expect.any(String));
  });
  it('the screens render only the gated lookups, with the awaiting-review notice', () => {
    const companion = fs.readFileSync(path.join(ROOT, 'app/(modals)/hajj-companion.tsx'), 'utf8');
    expect(companion).not.toMatch(/strings\.(hajjBadalPoint\d|hajjJamaratDay10Rule|hajjJamaratDays11to13Rule|hajjAllahuAkbarHint|hajjDay13Target49Notice|hajjSaiReminderBody)/);
    expect(companion).not.toMatch(/dayGuidance\.whereYouShouldBe|strings\[item\.detailKey/);
    expect((companion.match(/<ReviewNotice kind="hidden-until-reviewed"/g) ?? []).length).toBeGreaterThanOrEqual(6);
    for (const title of ['strings.hajjBadalTitle', 'strings.hajjSaiCardTitle', 'strings.hajjJamaratTitle', 'day10OrderHeading', 'item.titleKey'] /* ISL fix r8: the Day 10 order heading is gated */) expect(companion).toContain(title);
  });
  it('the splash Basmala is not touched (owner decision item 4)', () => {
    expect(String((t('ar' as never) as unknown as Record<string, string>).splashTagline).length).toBeGreaterThan(0);
  });
});

describe('release: nothing approved, every item hidden in every locale', () => {
  it.each(LANGS)('%s', (lang) => {
    for (const [id, keys] of Object.entries(R3_RITUAL_NOTE_KEYS)) for (const k of keys) expect(gatedNoteText(id, k, lang, 'release', [])).toBeNull();
    for (const d of [8, 9, 10, 11, 12, 13] as const) expect(gatedHajjDayWhere(d, lang, 'release', [])).toBeNull();
    // ISL fix r8 (C-R7-D2): the step 1-3 titles are gated too (ritual-note:hajj-day10-order-titles); step 4 keeps its neutral title.
    expect(getLocalizedDayTenRites(lang as never, 'release', []).every((r) => r.detail === '' && (r.step <= 3 ? r.title === '' : r.title.length > 2))).toBe(true);
    for (const id of [101, 112, 403, 404]) expect(gatedLandmarkDescription(id, lang, 'release', [])).toBe('');
  });
});

describe('internal review and approval', () => {
  it('internal review shows the moved text unchanged', () => {
    for (const lang of ['en', 'ar', 'ur', 'fa', 'fr']) {
      for (const [id, keys] of Object.entries(R3_RITUAL_NOTE_KEYS)) {
        for (const k of keys) expect(gatedNoteText(id, k, lang, 'internal-review')).toBe(REVIEW_NOTE_STRINGS[lang]![k]);
      }
    }
    for (const d of [8, 9, 10, 11, 12, 13] as const) expect(HAJJ_DAY_GUIDANCE[d].whereYouShouldBe).toBe(REVIEW_NOTE_STRINGS.en![`hajjDay${d}WhereYouShouldBe`]);
    for (const id of [101, 112, 403, 404]) {
      // The data and the localized lookup follow the default channel, release under Jest: empty.
      expect(HARAM_LANDMARKS.find((l) => l.id === id)!.description).toBe('');
      expect(getLocalizedLandmarkDescription({ id, description: '' }, 'ur' as never)).toBe('');
      expect(gatedLandmarkDescription(id, 'ur', 'internal-review')).toBe(REVIEW_NOTE_STRINGS.ur![`haramLandmark${id}Desc`]);
    }
  });
  it('an approval opens exactly its own item in release', () => {
    expect(gatedNoteText('hajj-badal', 'hajjBadalPoint2', 'en', 'release', ok('ritual-note:hajj-badal'))).toBe(REVIEW_NOTE_STRINGS.en!.hajjBadalPoint2);
    expect(gatedNoteText('hajj-sai-reminder', 'hajjSaiReminderBody', 'en', 'release', ok('ritual-note:hajj-badal'))).toBeNull();
    expect(gatedHajjDayWhere(9, 'ar', 'release', ok('ritual-note:hajj-where:9'))).toBe(REVIEW_NOTE_STRINGS.ar!.hajjDay9WhereYouShouldBe);
    expect(gatedHajjDayWhere(10, 'ar', 'release', ok('ritual-note:hajj-where:9'))).toBeNull();
    expect(gatedLandmarkDescription(403, 'en', 'release', ok('ritual-note:landmark-403'))).toBe(REVIEW_NOTE_STRINGS.en!.haramLandmark403Desc);
    expect(gatedLandmarkDescription(404, 'en', 'release', ok('ritual-note:landmark-403'))).toBe('');
    expect(gatedNoteText('umrah-timer-summary-title', 'umrahTimerSummaryTitle', 'ar', 'release', ok('ritual-note:umrah-timer-summary-title'))).toBe(
      REVIEW_NOTE_STRINGS.ar!.umrahTimerSummaryTitle,
    );
  });
});
