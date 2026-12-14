/**
 * ISL fix r2 (R2-2): instructional religious text that release showed with no gate is now behind manifest
 * `ritual-note:` items: landmark 102 prayer guidance, landmark 121 reward claim, the Hajj companion task sentences of
 * each day, and hajjDay10OrderMadhhabNote. Release shows only the neutral titles. The text moved, unchanged, to the
 * internal review fixtures; nothing new was written.
 */
import * as fs from 'fs';
import * as path from 'path';
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';
import { HARAM_LANDMARKS, getLocalizedLandmarkDescription, getLocalizedLandmarkName, gatedLandmarkDescription } from '@/data/haramGates';
import { HAJJ_FIVE_DAY_ROADMAP, getLocalizedHajjRoadmap } from '@/engines/HajjEngine';
import { gatedHajjRoadmapTasks, gatedNoteText } from '@/features/worship/gatedReligiousText';
import { CONTENT_MANIFEST } from '@/content/releaseContentManifest';
import { REVIEW_NOTE_STRINGS } from '@/content/internalReview';
import type { ContentApproval } from '@/content/contentApprovals';
import { approveItem } from './helpers/approvals';

const ROOT = path.resolve(__dirname, '..');
const LANGS = ALL_SUPPORTED_LANGUAGES as string[];
const DAYS = [8, 9, 10, 11, 12, 13] as const;
// ISL fix r6: approve the item in every language that has text (item, language, SHA-256 of the reviewed text).
const ok = (itemId: string): ContentApproval[] => approveItem(itemId, 'Shaykh Example Reviewer', '2026-11-30');

describe('manifest items', () => {
  it('each text is a ritual_note item awaiting review', () => {
    const ids = ['landmark-102', 'landmark-121', ...DAYS.map((d) => `hajj-roadmap:${d}`), 'hajj-day10-order'].map((x) => `ritual-note:${x}`);
    for (const id of ids) expect(CONTENT_MANIFEST.find((i) => i.id === id)).toMatchObject({ kind: 'ritual_note', reviewStatus: 'AWAITING RELIGIOUS REVIEW' });
  });
});

describe('release: neutral titles only, in every locale', () => {
  it('landmarks 102 and 121: name kept, description empty (data and localized)', () => {
    for (const id of [102, 121]) {
      const lm = HARAM_LANDMARKS.find((l) => l.id === id)!;
      expect(lm.description).toBe('');
      for (const lang of LANGS) {
        expect(getLocalizedLandmarkDescription(lm, lang as never)).toBe('');
        expect(getLocalizedLandmarkName(lm, lang as never).length).toBeGreaterThan(2);
      }
    }
  });
  it('Hajj companion: no task sentence and no madhhab note; day titles and places stay', () => {
    for (const lang of LANGS) {
      for (const d of DAYS) expect(gatedHajjRoadmapTasks(d, lang, 'release')).toEqual([]);
      expect(gatedNoteText('hajj-day10-order', 'hajjDay10OrderMadhhabNote', lang, 'release')).toBeNull();
      const road = getLocalizedHajjRoadmap(lang as never, 'release');
      // ISL fix r6: the day 8 and day 13 titles are gated ritual notes with no neutral form (Mina stay, final stoning /
      // farewell Tawaf); those days show the Hijri date and the place only. ISL fix r8 (C-R7-D2): so does day 10 (order of
      // rites incl. the sacrifice).
      expect(road.every((s) => s.tasks.length === 0 && (s.day === 8 || s.day === 10 || s.day === 13 ? s.title === '' : s.title.length > 3) && s.location.length > 3)).toBe(true);
    }
  });
  it('no locale key carries the text any more', () => {
    const en = t('en') as unknown as Record<string, string>;
    for (const k of ['haramLandmark102Desc', 'haramLandmark121Desc', 'hajjDay10OrderMadhhabNote', 'hajjDay9Task4', 'hajjDay8Task3']) expect(en[k]).toBeUndefined();
    for (const lang of LANGS) {
      const src = fs.readFileSync(path.join(ROOT, 'src/i18n/locales', `${lang}.ts`), 'utf8');
      expect(src).not.toMatch(/"(hajjDay\d+Task\d+|hajjDay10OrderMadhhabNote|haramLandmark(102|121)Desc)":/);
    }
    const engine = fs.readFileSync(path.join(ROOT, 'src/engines/HajjEngine.ts'), 'utf8');
    expect(engine).not.toMatch(/chickpea-sized pebbles|outside Wadi Uranah|Leave Mina before sunset|Combine Dhuhr/);
    const gates = fs.readFileSync(path.join(ROOT, 'src/data/haramGates.ts'), 'utf8');
    expect(gates).not.toMatch(/reward of an Umrah|Pray 2 Raka/);
  });
  it('the companion screen renders only the gated text', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/(modals)/hajj-companion.tsx'), 'utf8');
    expect(src).not.toMatch(/strings\.hajjDay10OrderMadhhabNote|activeStage\.tasks/);
    expect(src).toMatch(/gatedHajjRoadmapTasks\(hajjDay, language\)/);
    expect(src).toMatch(/<ReviewNotice kind="hidden-until-reviewed"/);
  });
});

describe('internal review and approval', () => {
  it('internal review shows the moved text unchanged', () => {
    expect(gatedLandmarkDescription(102, 'en', 'internal-review')).toBe(REVIEW_NOTE_STRINGS.en!.haramLandmark102Desc);
    expect(gatedLandmarkDescription(121, 'fr', 'internal-review')).toBe(REVIEW_NOTE_STRINGS.fr!.haramLandmark121Desc);
    expect(gatedHajjRoadmapTasks(9, 'en', 'internal-review')).toEqual(['hajjDay9Task1', 'hajjDay9Task2', 'hajjDay9Task3', 'hajjDay9Task4'].map((k) => REVIEW_NOTE_STRINGS.en![k]));
    expect(HAJJ_FIVE_DAY_ROADMAP.find((d) => d.day === 9)!.tasks).toHaveLength(4);
    expect(gatedNoteText('hajj-day10-order', 'hajjDay10OrderMadhhabNote', 'ur', 'internal-review')).toBe(REVIEW_NOTE_STRINGS.ur!.hajjDay10OrderMadhhabNote);
  });
  it('an approval opens exactly its own item in release', () => {
    expect(gatedLandmarkDescription(102, 'en', 'release', ok('ritual-note:landmark-102'))).toMatch(/Raka/);
    expect(gatedLandmarkDescription(121, 'en', 'release', ok('ritual-note:landmark-102'))).toBe('');
    expect(gatedHajjRoadmapTasks(10, 'en', 'release', ok('ritual-note:hajj-roadmap:10'))).toHaveLength(4);
    expect(gatedHajjRoadmapTasks(11, 'en', 'release', ok('ritual-note:hajj-roadmap:10'))).toEqual([]);
  });
});
