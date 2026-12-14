/**
 * ISL fix r6, part B (content decisions), owner decision 2026-12-08 "Hajj release-content security gate / final scope":
 * - approve religious content separately by item, language and reviewed version (SHA-256 of the exact text);
 * - accurately labelled English fallback, never presented as a translation;
 * - gate landmark 401 (review r6 D-R6-C1) and the miqat part of the landmark 112 name; keep Mina / Tan'eem guidance and
 *   the day 8 / 9 / 13 roadmap titles gated;
 * - no tool title, subtitle or footer promises content (rulings, Hajj al-Badal notes, recitation) that release hides;
 * - every moved value word for word (against the round's base commit), release shows null / the exact prefix.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { t, ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { CONTENT_APPROVALS, CONTENT_ACCEPTANCES, validateApprovals, type ContentApproval } from '@/content/contentApprovals';
import { APPROVED_CONTENT } from '@/content/approvedContent';
import {
  buildApprovedContent,
  ENGLISH_FALLBACK_LABEL,
  internalReviewPayload,
  payloadString,
  reviewedTextSha256,
  staleApprovals,
} from '@/content/reviewText';
import { REVIEW_NOTE_STRINGS } from '@/content/internalReview';
import { R6_NEUTRAL_KEYS, R6_RITUAL_NOTE_KEYS, RITUAL_NOTE_IDS } from '@/content/reviewItemIds';
import { gatedLabel, gatedNoteText, gatedRitualDuas } from '@/features/worship/gatedReligiousText';
import {
  HARAM_LANDMARKS,
  gatedLandmarkDescription,
  gatedLandmarkName,
  getLocalizedLandmarkDescription,
  getLocalizedLandmarkName,
} from '@/data/haramGates';
import { HAJJ_FIVE_DAY_ROADMAP, getLocalizedHajjRoadmap } from '@/engines/HajjEngine';
import {
  fiqhGuideSubtitle,
  fiqhToolSubtitle,
  fiqhToolTitle,
  hajjGuidesToolSubtitle,
  hajjToolSubtitle,
  scholarFooter,
} from '@/features/guides/toolCardCopy';
import { getLocalizedFreeFeatures } from '@/billing/entitlements';
import { approval, approveItem } from './helpers/approvals';

jest.mock('expo-file-system/legacy', () => ({}));

const R = 'release' as const;
const IR = 'internal-review' as const;
const LANGS = [...ALL_SUPPORTED_LANGUAGES];
const ROOT = path.resolve(__dirname, '..');
/** The round's base: HEAD before part B (writer A's last commit). */
const BASE = '8bc1ba34f2cb5eb93a57e0f1b378944d3da31920';
const s = (l: string) => t(l as never) as unknown as Record<string, string | undefined>;
const note = (l: string) => REVIEW_NOTE_STRINGS[l] as Record<string, string>;
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

let gitOk = true;
function baseLocale(lang: string): Record<string, string> {
  const src = execFileSync('git', ['show', `${BASE}:src/i18n/locales/${lang}.ts`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const body = src.slice(src.indexOf('{', src.indexOf('export const')), src.lastIndexOf('}') + 1);
  return JSON.parse(body.replace(/,\s*}$/, '}'));
}
try {
  execFileSync('git', ['cat-file', '-e', `${BASE}^{commit}`], { cwd: ROOT });
} catch {
  gitOk = false;
}

describe('R6-A. approvals per item, per language and per reviewed version (SHA-256)', () => {
  const ITEM = 'ritual-note:landmark-21';
  const en = () => note('en').haramLandmark21Desc!;
  const enOnly = approveItem(ITEM, 'Abdullah Rahman', '2026-12-01', ['en']);

  it('the register as shipped is empty, valid, with no stale entry, and approved content is empty', () => {
    expect(CONTENT_APPROVALS).toEqual([]);
    expect(validateApprovals(CONTENT_APPROVALS)).toEqual([]);
    expect(staleApprovals(CONTENT_APPROVALS)).toEqual([]);
    expect(APPROVED_CONTENT).toEqual(buildApprovedContent(CONTENT_ACCEPTANCES));
  });

  it('an approval names item, locale and the SHA-256 of the exact reviewed text (64 hex)', () => {
    expect(enOnly).toHaveLength(1);
    expect(enOnly[0]).toMatchObject({ itemId: ITEM, locale: 'en', reviewer: 'Abdullah Rahman', reviewedOn: '2026-12-01' });
    expect(enOnly[0]!.textSha256).toMatch(/^[0-9a-f]{64}$/);
    expect(enOnly[0]!.textSha256).toBe(reviewedTextSha256(ITEM, 'en'));
    expect(reviewedTextSha256(ITEM, 'fr')).not.toBe(reviewedTextSha256(ITEM, 'en'));
  });

  it('approving English publishes English only; every other language shows the English text labelled "[English]"', () => {
    expect(gatedLandmarkDescription(21, 'en', R, enOnly)).toBe(en());
    for (const l of LANGS.filter((x) => x !== 'en')) {
      expect(gatedLandmarkDescription(21, l, R, enOnly)).toBe(`[English] ${en()}`);
      expect(gatedLandmarkDescription(21, l, R, enOnly)).not.toBe(note(l).haramLandmark21Desc);
    }
  });

  it('a language publishes its own text only with its own matching approval', () => {
    const withFr = [...enOnly, ...approveItem(ITEM, 'Abdullah Rahman', '2026-12-01', ['fr'])];
    expect(gatedLandmarkDescription(21, 'fr', R, withFr)).toBe(note('fr').haramLandmark21Desc);
    expect(gatedLandmarkDescription(21, 'de', R, withFr)).toBe(`[English] ${en()}`);
    // French approved alone: English and German have no text (no fallback without an English approval).
    const frOnly = approveItem(ITEM, 'Abdullah Rahman', '2026-12-01', ['fr']);
    expect(gatedLandmarkDescription(21, 'fr', R, frOnly)).toBe(note('fr').haramLandmark21Desc);
    expect(gatedLandmarkDescription(21, 'en', R, frOnly)).toBe('');
    expect(gatedLandmarkDescription(21, 'de', R, frOnly)).toBe('');
  });

  it('a hash that is not the current text (text edited after review, or another language) publishes nothing', () => {
    const stale = enOnly.map((a) => ({ ...a, textSha256: 'f'.repeat(64) }));
    expect(validateApprovals(stale)).toEqual([]);
    expect(staleApprovals(stale)).toEqual(stale);
    expect(gatedLandmarkDescription(21, 'en', R, stale)).toBe('');
    const frHashAsEn = enOnly.map((a) => ({ ...a, textSha256: reviewedTextSha256(ITEM, 'fr')! }));
    expect(gatedLandmarkDescription(21, 'en', R, frHashAsEn)).toBe('');
    expect(gatedLandmarkDescription(21, 'fr', R, frHashAsEn)).toBe('');
  });

  it('the generated approved content carries only the approved languages, with their hash, reviewer and date', () => {
    const built = buildApprovedContent(enOnly);
    expect(Object.keys(built)).toEqual([ITEM]);
    expect(built[ITEM]!.approvals).toEqual([{ locale: 'en', textSha256: enOnly[0]!.textSha256, reviewer: 'Abdullah Rahman', reviewedOn: '2026-12-01' }]);
    expect(built[ITEM]!.text).toEqual({ 'en.haramLandmark21Desc': en() });
    expect(buildApprovedContent(enOnly.map((a) => ({ ...a, textSha256: 'f'.repeat(64) })))).toEqual({});
  });

  it('a register entry for a language the item cannot take, or with a malformed hash, is refused', () => {
    expect(validateApprovals([approval('dua-arabic:talbiyah', 'en')])[0]).toMatch(/locale "en" is not a language this item can be approved in/);
    expect(validateApprovals([approval('dua-meaning:talbiyah:fr', 'de')])[0]).toMatch(/locale "de"/);
    expect(validateApprovals([approval(ITEM, 'xx')])[0]).toMatch(/locale "xx"/);
    expect(validateApprovals([approval(ITEM, 'en', { textSha256: 'ABC' })])[0]).toMatch(/textSha256 must be/);
    expect(validateApprovals([approval(ITEM, 'en'), approval(ITEM, 'en')])[0]).toMatch(/approved twice/);
    expect(validateApprovals([approval(ITEM, 'en'), approval(ITEM, 'fr')])).toEqual([]);
  });

  it("du'as: an English meaning approval never publishes another language's meaning; the English one is labelled", () => {
    const A: ContentApproval[] = [...approveItem('dua-arabic:talbiyah'), ...approveItem('dua-meaning:talbiyah:en')];
    const fr = gatedRitualDuas('fr', R, A)[0]!;
    expect(fr.translationEn).toBe(`[English] ${internalReviewPayload('dua-meaning:talbiyah:en')!.meaning}`);
    expect(fr.translationEn).not.toContain(internalReviewPayload('dua-meaning:talbiyah:fr')!.meaning!);
    expect(gatedRitualDuas('en', R, A)[0]!.translationEn).toBe(internalReviewPayload('dua-meaning:talbiyah:en')!.meaning);
    const withFr = [...A, ...approveItem('dua-meaning:talbiyah:fr')];
    expect(gatedRitualDuas('fr', R, withFr)[0]!.translationEn).toBe(internalReviewPayload('dua-meaning:talbiyah:fr')!.meaning);
  });

  it('a simulated release bundle (stub fixtures + generated approved content) applies the same per-language rule', () => {
    const built = buildApprovedContent(enOnly);
    let g: typeof import('@/data/haramGates') | undefined;
    jest.isolateModules(() => {
      jest.doMock('@/content/internalReview', () => jest.requireActual('../src/content/stubs/internalReviewContent.js'));
      jest.doMock('@/content/approvedContent', () => ({ APPROVED_CONTENT: built }));
      g = require('@/data/haramGates');
    });
    jest.dontMock('@/content/internalReview');
    jest.dontMock('@/content/approvedContent');
    expect(g!.gatedLandmarkDescription(21, 'en', R, enOnly)).toBe(en());
    expect(g!.gatedLandmarkDescription(21, 'ur', R, enOnly)).toBe(`[English] ${en()}`);
    expect(g!.gatedLandmarkDescription(21, 'en', R, [])).toBe('');
  });
});

describe('R6-B. English fallback label', () => {
  it('is the plain label "[English]" (the language name as the language picker shows it)', () => {
    expect(ENGLISH_FALLBACK_LABEL).toBe('[English]');
    const p = { 'en.k': 'Text', 'fr.k': 'Texte' };
    expect(payloadString(p, 'k', 'fr')).toBe('Texte');
    expect(payloadString(p, 'k', 'en')).toBe('Text');
    expect(payloadString(p, 'k', 'ar')).toBe('[English] Text');
    expect(payloadString({ 'fr.k': 'Texte' }, 'k', 'ar')).toBeNull();
  });
});

describe('R6-C. Mina and Tan\'eem guidance, landmark 401 (D-R6-C1), landmark 112 name, day titles 8 / 9 / 13', () => {
  it('the new ritual notes are manifest items with text in 26 locales', () => {
    for (const id of Object.keys(R6_RITUAL_NOTE_KEYS)) {
      expect(RITUAL_NOTE_IDS).toContain(id);
      for (const l of LANGS) for (const k of R6_RITUAL_NOTE_KEYS[id]!) expect(note(l)[k]).toBeTruthy();
    }
  });

  it.each(LANGS)('%s: release with no approval shows none of the moved text (null / exact neutral prefix)', (l) => {
    for (const [id, keys] of Object.entries(R6_RITUAL_NOTE_KEYS)) for (const k of keys) expect(gatedNoteText(id, k, l, R, [])).toBeNull();
    expect(gatedLandmarkDescription(401, l, R, [])).toBe('');
    expect(getLocalizedLandmarkDescription({ id: 401, description: '' }, l as never)).toBe('');
    expect(gatedLandmarkName(112, l, R, [])).toBe('');
    const name112 = getLocalizedLandmarkName(HARAM_LANDMARKS.find((x) => x.id === 112)!, l as never);
    expect(name112).not.toBe(note(l).haramLandmark112Name);
    expect(note(l).haramLandmark112Name!.startsWith(l === 'ar' ? 'مسجد السيدة عائشة' : name112)).toBe(true);
    const road = getLocalizedHajjRoadmap(l as never, R, []);
    expect(road.find((d) => d.day === 8)!.title).toBe('');
    expect(road.find((d) => d.day === 13)!.title).toBe('');
    expect(road.find((d) => d.day === 9)!.title).toBe(s(l).hajjDay9TitleNeutral);
    expect(note(l).hajjDay9Title!.startsWith(s(l).hajjDay9TitleNeutral!)).toBe(true);
    expect(gatedLabel('hajj-title:9', 'hajjDay9Title', l, R, [])).toBe(s(l).hajjDay9TitleNeutral);
    // The moved keys left the locale (nothing ships in the release locale bundle).
    for (const k of ['haramLandmark401Desc', 'haramLandmark112Name', 'hajjDay8Title', 'hajjDay9Title', 'hajjDay13Title']) expect(s(l)[k]).toBeUndefined();
  });

  it('English release values: "Masjid Aisha", "Wuquf at Arafah", no day 8 / 13 title, no Mina description', () => {
    const lm112 = HARAM_LANDMARKS.find((x) => x.id === 112)!;
    expect(lm112.nameEn).toBe('Masjid Aisha');
    expect(getLocalizedLandmarkName(lm112, 'en' as never)).toBe('Masjid Aisha');
    expect(HARAM_LANDMARKS.find((x) => x.id === 401)!.description).toBe('');
    expect(HAJJ_FIVE_DAY_ROADMAP.find((d) => d.day === 8)!.title).toBe('');
    expect(HAJJ_FIVE_DAY_ROADMAP.find((d) => d.day === 9)!.title).toBe('Wuquf at Arafah');
    expect(HAJJ_FIVE_DAY_ROADMAP.find((d) => d.day === 13)!.title).toBe('');
  });

  it.each(LANGS)('%s: approved items publish the moved text word for word', (l) => {
    const A = Object.keys(R6_RITUAL_NOTE_KEYS).flatMap((id) => approveItem(`ritual-note:${id}`));
    expect(gatedLandmarkDescription(401, l, R, A)).toBe(note(l).haramLandmark401Desc);
    expect(gatedLandmarkName(112, l, R, A)).toBe(note(l).haramLandmark112Name);
    const road = getLocalizedHajjRoadmap(l as never, R, A);
    expect(road.find((d) => d.day === 8)!.title).toBe(note(l).hajjDay8Title);
    expect(road.find((d) => d.day === 9)!.title).toBe(note(l).hajjDay9Title);
    expect(road.find((d) => d.day === 13)!.title).toBe(note(l).hajjDay13Title);
  });

  it('internal review shows the full text', () => {
    expect(gatedLandmarkDescription(401, 'en', IR)).toBe(note('en').haramLandmark401Desc);
    expect(getLocalizedHajjRoadmap('en' as never, IR).find((d) => d.day === 13)!.title).toBe(note('en').hajjDay13Title);
  });

  it('the hajj companion hides an empty day title and the Mina pin note copies the (gated) description', () => {
    expect(read('app/(modals)/hajj-companion.tsx')).toMatch(/\{activeStage\.title \? <Text/);
    expect(read('app/(modals)/take-me-back.tsx')).toMatch(/note: landmark\.description/);
  });
});

(gitOk ? describe : describe.skip)(`R6-M. move check against ${BASE.slice(0, 7)}: every moved value word for word, neutral values exact prefixes`, () => {
  it.each(LANGS)('%s', (l) => {
    const base = baseLocale(l);
    for (const k of ['haramLandmark401Desc', 'haramLandmark112Name', 'hajjDay8Title', 'hajjDay9Title', 'hajjDay13Title']) {
      expect(typeof base[k]).toBe('string');
      expect(note(l)[k]).toBe(base[k]); // word for word
    }
    for (const [k, nk] of Object.entries(R6_NEUTRAL_KEYS)) {
      const nv = s(l)[nk]!;
      expect(nv.length).toBeGreaterThan(0);
      expect(base[k]!.startsWith(nv)).toBe(true);
      expect(nv).not.toBe(base[k]);
    }
    const sub = s(l).toolHajjSubNeutral!;
    expect(base.toolHajjSub!.startsWith(sub)).toBe(true);
    expect(sub.length).toBeLessThan(base.toolHajjSub!.length);
    // Every other locale value is unchanged.
    const cur = s(l);
    const moved = new Set(['haramLandmark401Desc', 'haramLandmark112Name', 'hajjDay8Title', 'hajjDay9Title', 'hajjDay13Title']);
    // ISL fix r8 part B moved these later (word for word; checked against c245f94 by islFixR8ContentScreens R8-M).
    for (const k of ['hajjDay10OrderTitle', 'hajjDay10Title', 'hajjDay10Step1Title', 'hajjDay10Step2Title', 'hajjDay10Step3Title', 'haramLandmark338Desc', 'toolJournalSub']) moved.add(k);
    const added = new Set(['haramLandmark112NameNeutral', 'hajjDay9TitleNeutral', 'toolHajjSubNeutral']);
    for (const [k, v] of Object.entries(base)) if (!moved.has(k)) expect([k, cur[k]]).toEqual([k, v]);
    for (const k of Object.keys(cur)) if (!(k in base)) expect(added.has(k)).toBe(true);
  });
});

describe('R6-D. tool titles, subtitles and footers promise nothing a release build hides', () => {
  it.each(LANGS)('%s: release, nothing approved', (l) => {
    expect(hajjToolSubtitle(l, R, [])).toBe(s(l).toolHajjSubNeutral);
    expect(fiqhToolTitle(l, R, [])).toBe(s(l).entitlementFreeFeatEssentialsNeutral);
    expect(fiqhToolSubtitle(l, R, [])).toBe('');
    expect(fiqhGuideSubtitle(l, R, [])).toBe('');
    expect(hajjGuidesToolSubtitle(l, R, [])).toBe('');
    expect(scholarFooter(false, l)).toBeNull();
    // the free-features (Trip Pass) list has no recitation claim
    for (const line of getLocalizedFreeFeatures(l as never, false)) expect(line).not.toMatch(/recit|husary|husari|تلاوة|تلاوت|الحصري|朗诵|诵读/i);
  });
  it('internal review (and an approved ruling / note) keeps the full strings', () => {
    expect(hajjToolSubtitle('en', IR)).toBe(s('en').toolHajjSub);
    expect(fiqhToolTitle('en', IR)).toBe(s('en').toolFiqhTitle);
    expect(fiqhToolSubtitle('en', IR)).toBe(s('en').toolFiqhSub);
    expect(fiqhGuideSubtitle('en', IR)).toBe(s('en').guide_fiqh_subtitle);
    expect(hajjGuidesToolSubtitle('en', IR)).toBe(s('en').toolHajjGuidesSub);
    expect(scholarFooter(true, 'en')).toBe(s('en').hajjScholarFooter);
    expect(hajjToolSubtitle('en', R, approveItem('ritual-note:hajj-badal'))).toBe(s('en').toolHajjSub);
    expect(fiqhToolTitle('en', R, approveItem('fiqh:wudu-tawaf'))).toBe(s('en').toolFiqhTitle);
  });
  it('the screens use the gated copy, not the raw strings', () => {
    const vault = read('app/(tabs)/vault.tsx');
    for (const k of ['toolHajjSub', 'toolFiqhTitle', 'toolFiqhSub', 'toolHajjGuidesSub']) expect(vault).not.toMatch(new RegExp(`s\\.${k}\\b`));
    expect(read('src/features/guides/GuideToolsRow.tsx')).not.toMatch(/s\.toolFiqhTitle\b/);
    expect(read('app/(tabs)/guide.tsx')).not.toMatch(/strings\.guide_fiqh_subtitle\b/);
    expect(read('app/(modals)/hajj-guides.tsx')).not.toMatch(/strings\.hajjScholarFooter\b/);
    expect(read('app/(modals)/hajj-companion.tsx')).not.toMatch(/strings\.hajjScholarFooter\b/);
  });
  it('Trip Pass screen: no string it renders claims recitation audio, in 26 locales', () => {
    const src = read('app/(modals)/trip-pass.tsx');
    const keys = [...new Set([...src.matchAll(/strings\.([A-Za-z0-9_]+)/g)].map((m) => m[1]!))];
    expect(keys.length).toBeGreaterThan(10);
    for (const l of LANGS) for (const k of keys) expect([l, k, s(l)[k] ?? '']).not.toEqual([l, k, expect.stringMatching(/recit|husary|husari|تلاوة|الحصري/i)]);
  });
});
