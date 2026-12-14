/**
 * ISL fix r8, part B (religious-content screens), review r7 content lens defects:
 * - R7-5 (C-R7-D1): a fiqh approval in one language must never show unlabelled English in any language; one
 *   per-language reviewed projection (src/content/reviewedFiqh.ts) used by every screen; a one-character change of the
 *   reviewed text invalidates the approval.
 * - R7-6 (C-R7-D2): the Day 10 order of rites (hajjDay10OrderTitle, hajjDay10Title, hajjDay10Step1Title..Step3Title)
 *   is not rendered in release; the values moved word for word to the internal review fixtures.
 * - R7-7 (C-R7-D3): the Toolkit journal subtitle promises nothing that is not shipped (no du'as, no recordings, no
 *   certificate).
 * - Remaining OPEN triage rows: haramLandmark338Desc (gated: it names the Salam upon the Prophet as the purpose of the
 *   route; zh renders Rawdah as "VIP room") and haramLandmark110Desc (kept: a historical place description with a
 *   distance, no act, ruling, timing or du'a).
 *
 * Owner decision 2026-12-08: approval per item, language and reviewed version; English fallback accurately labelled;
 * gate all unreviewed religious instructions including legacy content. No religious text is written here.
 */
import { execFileSync } from 'child_process';
import { createHash } from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import { t, ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { buildApprovedContent, ENGLISH_FALLBACK_LABEL, internalReviewPayload, localeSlice, reviewedTextSha256, sliceSha256 } from '@/content/reviewText';
import { FIQH_I18N_KEYS, FIQH_RULINGS_DATA, REVIEW_NOTE_STRINGS, REVIEW_RULING_STRINGS } from '@/content/internalReview';
import { FIQH_RULING_IDS, RITUAL_NOTE_IDS } from '@/content/reviewItemIds';
import { getLocalizedFiqhRulings, visibleFiqhRulings } from '@/data/fiqhDatabase';
import { HARAM_LANDMARKS, getLocalizedLandmarkDescription } from '@/data/haramGates';
import { HAJJ_FIVE_DAY_ROADMAP, DAY_TEN_ORDER_OF_RITES, dayTenStepTitle, getLocalizedDayTenRites, getLocalizedHajjRoadmap } from '@/engines/HajjEngine';
import { approveItem } from './helpers/approvals';

jest.mock('expo-file-system/legacy', () => ({}));

const R = 'release' as const;
const IR = 'internal-review' as const;
const LANGS = [...ALL_SUPPORTED_LANGUAGES] as string[];
const ROOT = path.resolve(__dirname, '..');
/** The round's base for part B: writer A's head on feature/pilgrim-tools-r8-2026-12-08. */
const BASE = 'c245f94bcb0a12b48b3cecbfffd3058de44cf15c';
const WHO = ['Abdullah Rahman', '2026-12-01'] as const;
const s = (l: string) => t(l as never) as unknown as Record<string, string | undefined>;
const note = (l: string) => (REVIEW_NOTE_STRINGS[l] ?? {}) as Record<string, string | undefined>;
const rs = (l: string) => (REVIEW_RULING_STRINGS[l] ?? {}) as Record<string, string | undefined>;
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
/* eslint-disable @typescript-eslint/no-var-requires */
const reviewedFiqh = () => require('@/content/reviewedFiqh') as typeof import('@/content/reviewedFiqh');
const toolCopy = () => require('@/features/guides/toolCardCopy') as { journalToolSubtitle: (language: string) => string };
const retired = () => require('@/content/internalReview/retiredUiCopy').RETIRED_UI_COPY as Record<string, Record<string, string>>;
/* eslint-enable @typescript-eslint/no-var-requires */

const DAY10_KEYS = ['hajjDay10OrderTitle', 'hajjDay10Title', 'hajjDay10Step1Title', 'hajjDay10Step2Title', 'hajjDay10Step3Title'] as const;

let gitOk = true;
try {
  execFileSync('git', ['cat-file', '-e', `${BASE}^{commit}`], { cwd: ROOT });
} catch {
  gitOk = false;
}
function baseLocale(lang: string): Record<string, string> {
  const src = execFileSync('git', ['show', `${BASE}:src/i18n/locales/${lang}.ts`], { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 << 20 });
  const body = src.slice(src.indexOf('{', src.indexOf('export const')), src.lastIndexOf('}') + 1);
  return JSON.parse(body.replace(/,\s*}$/, '}'));
}

/** Every displayed text field of a ruling row. */
const fields = (r: { urgentPill?: string; question: string; rulings: Record<string, string>; reference: string }) =>
  [r.urgentPill ?? '', r.question, r.rulings.hanafi, r.rulings.shafii, r.rulings.maliki, r.rulings.hanbali, r.reference].filter((v): v is string => typeof v === 'string' && v !== '');
/** Every English text of ruling `id` (the shared ruling JSON and the en locale strings). */
function englishTexts(id: string): Set<string> {
  const raw = FIQH_RULINGS_DATA.find((r) => r.id === id)!;
  const k = FIQH_I18N_KEYS[id]!;
  const en = rs('en');
  return new Set(
    [raw.urgentPill, raw.question, ...Object.values(raw.rulings), raw.reference, en[k.urgentPill ?? ''], en[k.question], ...Object.values(k.rulings).map((x) => en[x]), en[k.reference]].filter(
      (v): v is string => typeof v === 'string' && v.length > 0,
    ),
  );
}
const ownTexts = (id: string, l: string) => {
  const k = FIQH_I18N_KEYS[id]!;
  const d = rs(l);
  return { urgentPill: d[k.urgentPill ?? ''] ?? '', question: d[k.question], rulings: Object.fromEntries(Object.entries(k.rulings).map(([m, x]) => [m, d[x]])), reference: d[k.reference] };
};

describe('R8-5. fiqh: one per-language reviewed projection; never unlabelled English', () => {
  const ID = FIQH_RULING_IDS[0]!;
  const ITEM = `fiqh:${ID}`;
  const arOnly = approveItem(ITEM, ...WHO, ['ar']);
  const enOnly = approveItem(ITEM, ...WHO, ['en']);
  const arFr = approveItem(ITEM, ...WHO, ['ar', 'fr']);

  it('fixture sanity: the approvals exist and differ per language', () => {
    expect(arOnly).toHaveLength(1);
    expect(enOnly).toHaveLength(1);
    expect(arFr).toHaveLength(2);
    expect(arOnly[0]!.textSha256).not.toBe(enOnly[0]!.textSha256);
  });

  it('an approval in a non-English language never covers the shared English ruling / keys JSON (same rule as the verifier)', () => {
    const p = internalReviewPayload(ITEM)!;
    for (const l of LANGS.filter((x) => x !== 'en')) {
      const slice = localeSlice(ITEM, p, l);
      if (!slice) continue;
      expect([l, Object.keys(slice).filter((k) => !k.startsWith(`${l}.`))]).toEqual([l, []]);
    }
    expect(Object.keys(localeSlice(ITEM, p, 'en')!)).toEqual(expect.arrayContaining(['ruling', 'keys']));
  });

  it.each(LANGS.filter((l) => l !== 'ar'))('ar-only approval, %s user: no ruling at all (no English approved, no reverse fallback)', (l) => {
    expect(reviewedFiqh().reviewedFiqhViews(l, R, arOnly).filter((v) => v.id === ID)).toEqual([]);
    for (const row of getLocalizedFiqhRulings(l as never, R, arOnly).filter((r) => r.id === ID)) for (const v of fields(row)) expect(englishTexts(ID).has(v)).toBe(false);
  });

  it('ar-only approval: the ar user sees the approved ar text, unlabelled, word for word', () => {
    const [v] = reviewedFiqh().reviewedFiqhViews('ar', R, arOnly).filter((x) => x.id === ID);
    const own = ownTexts(ID, 'ar');
    expect(v).toMatchObject({ locale: 'ar', languageLabel: null, question: own.question, rulings: own.rulings, reference: own.reference });
  });

  it('the legacy English entry points never return the shared English text for an ar-only approval', () => {
    for (const row of visibleFiqhRulings(R, arOnly).filter((r) => r.id === ID)) for (const v of fields(row)) expect(englishTexts(ID).has(v)).toBe(false);
  });

  it.each(LANGS.filter((l) => l !== 'en'))('en-only approval, %s user: every field is the approved English marked "[English]"', (l) => {
    const views = reviewedFiqh().reviewedFiqhViews(l, R, enOnly).filter((x) => x.id === ID);
    expect(views).toHaveLength(1);
    const v = views[0]!;
    const en = ownTexts(ID, 'en');
    expect(v.locale).toBe('en');
    expect(v.languageLabel).toBe(ENGLISH_FALLBACK_LABEL);
    expect(v.question).toBe(`${ENGLISH_FALLBACK_LABEL} ${en.question}`);
    for (const m of Object.keys(en.rulings)) expect(v.rulings[m as never]).toBe(`${ENGLISH_FALLBACK_LABEL} ${en.rulings[m]}`);
    expect(v.reference).toBe(`${ENGLISH_FALLBACK_LABEL} ${en.reference}`);
    for (const x of fields(v)) expect(x.startsWith(`${ENGLISH_FALLBACK_LABEL} `)).toBe(true);
    // and the legacy localized entry point is the same projection
    for (const x of fields(getLocalizedFiqhRulings(l as never, R, enOnly).find((r) => r.id === ID)!)) expect(x.startsWith(`${ENGLISH_FALLBACK_LABEL} `)).toBe(true);
  });

  it('en-only approval, en user: the approved English, unlabelled', () => {
    const [v] = reviewedFiqh().reviewedFiqhViews('en', R, enOnly).filter((x) => x.id === ID);
    expect(v).toMatchObject({ locale: 'en', languageLabel: null, question: ownTexts(ID, 'en').question });
  });

  it('two differently approved languages (ar + fr, no en): ar sees ar, fr sees fr, the other 24 see nothing', () => {
    const P = reviewedFiqh();
    expect(P.reviewedFiqhViews('ar', R, arFr).find((x) => x.id === ID)!.question).toBe(ownTexts(ID, 'ar').question);
    expect(P.reviewedFiqhViews('fr', R, arFr).find((x) => x.id === ID)!.question).toBe(ownTexts(ID, 'fr').question);
    for (const l of LANGS.filter((x) => x !== 'ar' && x !== 'fr')) expect([l, P.reviewedFiqhViews(l, R, arFr).filter((x) => x.id === ID)]).toEqual([l, []]);
  });

  it('a one-character change of the reviewed text invalidates the approval (hash and screens)', () => {
    const P = reviewedFiqh();
    const k = FIQH_I18N_KEYS[ID]!;
    for (const [l, A] of [['en', enOnly], ['ar', arOnly]] as const) {
      const built = buildApprovedContent(A);
      const key = `${l}.${k.question}`;
      const orig = built[ITEM]!.text[key]!;
      const edited = { ...built, [ITEM]: { ...built[ITEM]!, text: { ...built[ITEM]!.text, [key]: `${orig.slice(0, -1)}${orig.endsWith('.') ? ',' : '.'}` } } };
      expect(sliceSha256(localeSlice(ITEM, edited[ITEM]!.text, l)!)).not.toBe(A[0]!.textSha256);
      expect(P.reviewedFiqhViews(l, R, A, built).filter((x) => x.id === ID)).toHaveLength(1);
      expect(P.reviewedFiqhViews(l, R, A, edited).filter((x) => x.id === ID)).toEqual([]);
      for (const other of ['fr', 'ur', 'zh']) expect(P.reviewedFiqhViews(other, R, A, edited).filter((x) => x.id === ID)).toEqual([]);
    }
    expect(reviewedTextSha256(ITEM, 'en')).toBe(enOnly[0]!.textSha256);
  });

  it.each(LANGS)('release with the empty register, %s: no ruling in any entry point', (l) => {
    expect(reviewedFiqh().reviewedFiqhViews(l, R, [])).toEqual([]);
    expect(getLocalizedFiqhRulings(l as never, R, [])).toEqual([]);
    expect(visibleFiqhRulings(R, [])).toEqual([]);
  });

  it('internal review: every ruling, own language where it exists, English otherwise labelled', () => {
    const P = reviewedFiqh();
    expect(P.reviewedFiqhViews('en', IR).map((v) => v.id)).toEqual([...FIQH_RULING_IDS]);
    for (const v of P.reviewedFiqhViews('ar', IR)) {
      const own = ownTexts(v.id, 'ar').question;
      expect(v.question).toBe(own ?? `${ENGLISH_FALLBACK_LABEL} ${ownTexts(v.id, 'en').question}`);
    }
  });

  it('the structure the projection needs without the English JSON (key names, categories) equals the fixtures', () => {
    const P = reviewedFiqh();
    for (const r of FIQH_RULINGS_DATA) {
      expect(P.fiqhKeyMap(r.id)).toEqual(FIQH_I18N_KEYS[r.id]);
      expect(P.fiqhCategory(r.id)).toBe(r.category);
    }
  });

  it('every screen and engine uses the projection; none reads the raw fiqh data or the legacy entry points', () => {
    const users = ['app/(modals)/hajj-guides.tsx', 'app/(tabs)/guide.tsx', 'src/engines/FiqhEngine.ts', 'src/features/guides/toolCardCopy.ts'];
    for (const f of users) {
      const src = read(f);
      expect([f, /\b(visibleFiqhRulings|getLocalizedFiqhRulings|FIQH_RULINGS_DATA|FIQH_RULINGS|REVIEW_RULING_STRINGS)\b/.test(src)]).toEqual([f, false]);
      expect([f, /reviewedFiqhViews/.test(src)]).toEqual([f, true]);
    }
    // the guide tab no longer falls back to an unprojected engine row
    expect(read('app/(tabs)/guide.tsx')).not.toMatch(/\?\?\s*p\)/);
    // no other app / feature file imports the fiqh database
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(rel);
        else if (/\.(ts|tsx)$/.test(e.name) && /from '@\/data\/fiqhDatabase'/.test(read(rel))) offenders.push(rel);
      }
    };
    walk('app');
    walk('src/features');
    walk('src/components');
    walk('src/engines');
    expect(offenders).toEqual([]);
  });
});

describe('R8-6. Day 10 order of rites: not rendered in release, moved word for word', () => {
  it.each(LANGS)('%s: the five keys left the release locale and live in the internal review fixtures', (l) => {
    for (const k of DAY10_KEYS) {
      expect([l, k, s(l)[k]]).toEqual([l, k, undefined]);
      expect(typeof note(l)[k]).toBe('string');
    }
  });

  it.each(LANGS)('%s: release shows no Day 10 title, no order title, no step 1-3 titles (empty, never the key name)', (l) => {
    const road = getLocalizedHajjRoadmap(l as never, R, []);
    expect(road.find((d) => d.day === 10)!.title).toBe('');
    for (const step of DAY_TEN_ORDER_OF_RITES.filter((x) => x.step <= 3)) expect(dayTenStepTitle(step.titleKey, l, R, [])).toBe('');
    for (const r of getLocalizedDayTenRites(l as never, R, []).filter((x) => x.step <= 3)) expect(r.title).toBe('');
    const all = JSON.stringify([road, getLocalizedDayTenRites(l as never, R, [])]);
    for (const k of DAY10_KEYS) {
      const v = note(l)[k] ?? baseOrNull(l, k);
      if (v) expect([l, k, all.includes(JSON.stringify(v).slice(1, -1))]).toEqual([l, k, false]);
    }
    expect(reviewedDay10Order(l, R, [])).toBeNull();
  });

  it('static English roadmap: the Day 10 title is gated too', () => {
    expect(HAJJ_FIVE_DAY_ROADMAP.find((d) => d.day === 10)!.title).toBe('');
    expect(JSON.stringify(HAJJ_FIVE_DAY_ROADMAP.map((d) => d.title))).not.toMatch(/qurbani|hady|halq/i);
  });

  it.each(LANGS)('%s: approved items publish the moved values word for word', (l) => {
    const A = [...approveItem('ritual-note:hajj-title:10'), ...approveItem('ritual-note:hajj-day10-order-titles')];
    expect(getLocalizedHajjRoadmap(l as never, R, A).find((d) => d.day === 10)!.title).toBe(note(l).hajjDay10Title);
    const steps = DAY_TEN_ORDER_OF_RITES.filter((x) => x.step <= 3).map((x) => dayTenStepTitle(x.titleKey, l, R, A));
    expect(steps).toEqual([note(l).hajjDay10Step1Title, note(l).hajjDay10Step2Title, note(l).hajjDay10Step3Title]);
    expect(reviewedDay10Order(l, R, A)).toBe(note(l).hajjDay10OrderTitle);
  });

  it('the new items are manifest ritual notes', () => {
    for (const id of ['hajj-title:10', 'hajj-day10-order-titles', 'landmark-338']) expect(RITUAL_NOTE_IDS).toContain(id);
  });

  it('the hajj companion renders the Day 10 card only through the gate (no raw order title)', () => {
    const src = read('app/(modals)/hajj-companion.tsx');
    expect(src).not.toMatch(/strings\.hajjDay10OrderTitle/);
    expect(src).toMatch(/hajjDay === 10 && day10OrderHeading \?/);
    expect(src).toMatch(/const day10OrderHeading = day10OrderTitle\(language\)/);
  });

  it('no distributable src/i18n source holds a value quarantined by the trusted lock (Day 10, toolJournalSub)', () => {
    const lock = JSON.parse(read('release-verifier/trusted-config.lock.json'));
    const want = new Set<string>(lock.quarantinedLocaleText.sha256);
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const { extractStringLiterals } = require('../release-verifier/lib/strings');
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const e of fs.readdirSync(path.join(ROOT, dir), { withFileTypes: true })) {
        const rel = `${dir}/${e.name}`;
        if (e.isDirectory()) walk(rel);
        else if (e.name.endsWith('.ts')) for (const v of extractStringLiterals(read(rel)).values as string[]) if (want.has(createHash('sha256').update(v, 'utf8').digest('hex'))) hits.push(`${rel}: ${v.slice(0, 20)}`);
      }
    };
    walk('src/i18n');
    expect(hits).toEqual([]);
  });
});

function baseOrNull(l: string, k: string): string | null {
  if (!gitOk) return null;
  return baseLocale(l)[k] ?? null;
}
function reviewedDay10Order(l: string, channel: 'release' | 'internal-review', approvals: readonly unknown[]): string | null {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { day10OrderTitle } = require('@/engines/HajjEngine') as { day10OrderTitle?: (l: string, c: string, a: readonly unknown[]) => string | null };
  if (typeof day10OrderTitle !== 'function') throw new Error('HajjEngine.day10OrderTitle (the gated Day 10 order title) is missing');
  return day10OrderTitle(l, channel, approvals);
}

describe('R8-7. the Toolkit journal subtitle promises nothing that is not shipped', () => {
  const PROMISE = /du[’']?as?\b|dua|recit|record|audio|certificate/i;
  it('English: the new neutral subtitle names only what the journal ships, no du\'a, recording or certificate', () => {
    const sub = toolCopy().journalToolSubtitle('en');
    expect(sub.length).toBeGreaterThan(0);
    expect(sub).not.toMatch(PROMISE);
  });
  it.each(LANGS.filter((l) => l !== 'en'))('%s: hidden (no translation exists yet), never the old promise', (l) => {
    expect(toolCopy().journalToolSubtitle(l)).toBe('');
  });
  it.each(LANGS)('%s: the old toolJournalSub left the release locale (moved unchanged to review-only material)', (l) => {
    expect(s(l).toolJournalSub).toBeUndefined();
    expect(typeof retired()[l]?.toolJournalSub).toBe('string');
  });
  it('vault.tsx uses the gated copy', () => {
    const vault = read('app/(tabs)/vault.tsx');
    expect(vault).not.toMatch(/s\.toolJournalSub\b/);
    expect(vault).toMatch(/journalToolSubtitle\(/);
  });
});

describe('R8-L. open triage rows haramLandmark338Desc (gated) and haramLandmark110Desc (kept)', () => {
  const lm = (id: number) => HARAM_LANDMARKS.find((x) => x.id === id)!;
  it.each(LANGS)('%s: landmark 338 has no description in release; the value moved to the fixtures', (l) => {
    expect(getLocalizedLandmarkDescription(lm(338), l as never)).toBe('');
    expect(s(l).haramLandmark338Desc).toBeUndefined();
    expect(typeof note(l).haramLandmark338Desc).toBe('string');
  });
  it('static data: landmark 338 description is gated', () => {
    expect(lm(338).description).toBe('');
  });
  it.each(LANGS)('%s: landmark 110 keeps its historical place description (control)', (l) => {
    expect(getLocalizedLandmarkDescription(lm(110), l as never)).toBe(s(l).haramLandmark110Desc);
    expect(s(l).haramLandmark110Desc!.length).toBeGreaterThan(0);
  });
});

(gitOk ? describe : describe.skip)(`R8-M. move check against ${BASE.slice(0, 7)}: every moved value word for word; nothing else changed`, () => {
  const MOVED_NOTES = [...DAY10_KEYS, 'haramLandmark338Desc'];
  it.each(LANGS)('%s', (l) => {
    const base = baseLocale(l);
    for (const k of MOVED_NOTES) {
      expect(typeof base[k]).toBe('string');
      expect([l, k, note(l)[k]]).toEqual([l, k, base[k]]);
    }
    expect(retired()[l]!.toolJournalSub).toBe(base.toolJournalSub);
    const cur = s(l);
    const moved = new Set<string>([...MOVED_NOTES, 'toolJournalSub']);
    for (const [k, v] of Object.entries(base)) if (!moved.has(k)) expect([l, k, cur[k]]).toEqual([l, k, v]);
    for (const k of Object.keys(cur)) expect([l, k, k in base]).toEqual([l, k, true]);
  });
});
