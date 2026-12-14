/**
 * ISL fix r5: review r5 content lens C-R5-H1..H3 and critic CR-R5-1, promoted from
 * review-r5/content/probes/r5ContentRelease.test.ts.txt (H and AP) and review-r5/critic/probes/r5CriticPackCard.test.ts.txt.
 *
 * RELEASE bundle simulation: src/content/internalReview is replaced by the Metro stub, as metro.config.js does.
 * - H1: the Marwa gate (21) description ("after completing Sa’i Lap 7") was shown with no gate.
 * - H2: the sign phrasebook glossed Safa / Marwa as "Sa’i Start" / "Sa’i End".
 * - H3: the Trip Pass free-features list said "du’as with recitation" while release ships no recordings.
 * - CR-R5-1: the pack manager (and the vault store default) listed the Husary recitation pack as "Included".
 * The probe lines that recorded the HEAD state (`getLocalizedFreeFeatures(language)` rendered unconditionally, the pack
 * map with no recordings check) are inverted: they now assert the fixed source.
 * AP: an approval of the r5 items publishes the moved text word for word; with no approval release stays neutral.
 * The word-for-word move check compares every moved value with the locales at 1b84f44.
 */
import { execFileSync } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';

jest.mock('@/content/internalReview', () => jest.requireActual('../src/content/stubs/internalReviewContent.js'));
// AP fills this with the approved payloads (read at call time, so the getter sees the filled object).
const mockApproved: Record<string, { approvals: unknown[]; text: Record<string, string> }> = {};
jest.mock('@/content/approvedContent', () => ({
  get APPROVED_CONTENT() {
    return mockApproved;
  },
}));
jest.mock('expo-file-system/legacy', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { t, ALL_SUPPORTED_LANGUAGES } from '@/i18n/translations';
import { gatedLabel, gatedNoteText, gatedRitualDuas } from '@/features/worship/gatedReligiousText';
import { HARAM_LANDMARKS, getLocalizedLandmarkDescription, gatedLandmarkDescription } from '@/data/haramGates';
import { translateHaramArabicSign } from '@/engines/ArabicSignOcrEngine';
import { getArabicSignGlossary } from '@/data/arabicSignGlossary';
import { FREE_FEATURES, getLocalizedFreeFeatures } from '@/billing/entitlements';
import { DEFAULT_PLATINUM_PACKS, includedOfflinePacks } from '@/engines/OfflinePackManager';
import { recitationRecordingsBundled } from '@/features/dua/recitationClaims';
import { R5_NEUTRAL_KEYS, R5_RITUAL_NOTE_KEYS, RITUAL_NOTE_IDS } from '@/content/reviewItemIds';
import type { ContentApproval } from '@/content/contentApprovals';
import { approveItem } from './helpers/approvals';

const R = 'release' as const;
const LANGS = [...ALL_SUPPORTED_LANGUAGES];
const ROOT = path.resolve(__dirname, '..');
const BASE = '1b84f441118f2986a57064606adf21b16b6ffbf1';
const s = (l: string) => t(l as never) as unknown as Record<string, string | undefined>;
// ISL fix r6: approve the item in every language with text (item, language, SHA-256 of the reviewed text).
const ok = (itemId: string): ContentApproval[] => approveItem(itemId, 'Abdullah Rahman', '2026-12-01');
const read = (rel: string) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const noteOf = (l: string): Record<string, string> => {
  const mod = jest.requireActual(`../src/content/internalReview/noteStrings/${l}.ts`) as Record<string, unknown>;
  return Object.values(mod).find((v) => v && typeof v === 'object') as Record<string, string>;
};
const claims = (): Record<string, Record<string, string>> =>
  (jest.requireActual('../src/content/internalReview/recitationClaims.ts') as { REVIEW_RECITATION_CLAIM_STRINGS: Record<string, Record<string, string>> })
    .REVIEW_RECITATION_CLAIM_STRINGS;
const CLAIM = /recit|husary|husari|ayat|تلاوة|الحصري/i;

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

describe('H. ritual / recitation-availability text is not shown in release with no approval (probe r5ContentRelease H)', () => {
  beforeEach(() => {
    for (const k of Object.keys(mockApproved)) delete mockApproved[k];
  });

  it('H1 landmark 21 (Marwa gate) description is gated like sai-direction and hajj-sai-reminder', () => {
    expect(gatedNoteText('sai-direction', 'saiDirComplete', 'en', R, [])).toBeNull();
    expect(gatedNoteText('hajj-sai-reminder', 'hajjSaiReminderBody', 'en', R, [])).toBeNull();
    const lm = HARAM_LANDMARKS.find((x) => x.id === 21)!;
    const shown = LANGS.map((l) => [l, getLocalizedLandmarkDescription(lm, l as never)] as const).filter(([, d]) => d.trim().length > 0);
    expect(shown).toEqual([]);
    expect(getLocalizedLandmarkDescription(lm, 'en' as never)).not.toMatch(/Sa.i/);
    expect(lm.description).not.toMatch(/Sa.i/);
    expect(RITUAL_NOTE_IDS).toContain('landmark-21');
    expect(read('src/data/haramGates.ts')).not.toMatch(/Primary exit after completing/);
  });

  it('H2 the sign phrasebook shows the place names only ("Safa Hill", "Marwa Hill"), no Sa’i start / end gloss', () => {
    const sample = 'المسعى - الصفا - العربات الكهربائية';
    expect(read('app/(modals)/sign-ocr.tsx')).toMatch(/result\.summaryEn/); // rendered
    expect(translateHaramArabicSign(sample, 'en' as never).summaryEn).not.toMatch(/Sa.i (Start|End)/);
    const leaked = LANGS.filter((l) => /\(.+\)|（.+）/.test(String(s(l).sign_safa ?? '')) || /\(.+\)|（.+）/.test(String(s(l).sign_marwa ?? '')));
    expect(leaked).toEqual([]);
    for (const l of LANGS) {
      const g = getArabicSignGlossary(l as never);
      const safa = g.find((e) => e.arabic === 'الصفا')!.english;
      const marwa = g.find((e) => e.arabic === 'المروة')!.english;
      expect(safa).toBe(s(l).sign_safaNeutral);
      expect(marwa).toBe(s(l).sign_marwaNeutral);
      expect(safa).not.toMatch(/\(|（/);
      expect(marwa).not.toMatch(/\(|（/);
    }
    expect(getArabicSignGlossary('en' as never).find((e) => e.arabic === 'الصفا')!.english).toBe('Safa Hill');
    expect(getArabicSignGlossary('en' as never).find((e) => e.arabic === 'المروة')!.english).toBe('Marwa Hill');
  });

  it('H3 the Trip Pass free-features list makes no recitation claim while no recordings ship', () => {
    expect(gatedRitualDuas('en', R, [])).toEqual([]);
    const src = read('app/(modals)/trip-pass.tsx');
    // Inverted from the probe's HEAD record (`getLocalizedFreeFeatures(language)` rendered unconditionally).
    expect(src).not.toMatch(/getLocalizedFreeFeatures\(language\)/);
    expect(src).toMatch(/getLocalizedFreeFeatures\(language, recitationRecordingsBundled\(\(id\) => audioVoiceEngine\.hasDuaAudio\(id\)\)\)/);
    expect(getLocalizedFreeFeatures('en' as never).join(' | ')).not.toMatch(/recitation|du.as/i);
    for (const l of LANGS) {
      expect(getLocalizedFreeFeatures(l as never)[8]).toBe(s(l).entitlementFreeFeatEssentialsNeutral);
      // Even with recordings reported bundled, a release bundle has no claim text (the fixture is the stub).
      expect(getLocalizedFreeFeatures(l as never, true)[8]).toBe(s(l).entitlementFreeFeatEssentialsNeutral);
    }
    expect(FREE_FEATURES.join(' | ')).not.toMatch(/recitation|du.as/i);
    expect(FREE_FEATURES[8]).toBe('Prayer times, Qibla');
  });
});

describe('CR-R5-1. no Husary recitation pack card in release (probe r5CriticPackCard)', () => {
  const screen = read('app/(modals)/pack-manager.tsx');
  it('release state: recordings are not bundled (hasDuaAudio false for every slot)', () => {
    expect(recitationRecordingsBundled(() => false)).toBe(false);
  });
  it('the screen maps the included packs through the recordings check (inverted from the probe HEAD record)', () => {
    expect(screen.indexOf('DEFAULT_PLATINUM_PACKS.map(')).toBe(-1);
    const i = screen.indexOf('includedOfflinePacks(');
    expect(i).toBeGreaterThan(0);
    const block = screen.slice(i, screen.indexOf('packFreeDownloadsSection', i));
    expect(block).toContain('packIncludedBadge');
    expect(block).toMatch(/^includedOfflinePacks\(recitationRecordingsBundled\(\(id\) => audioVoiceEngine\.hasDuaAudio\(id\)\)\)\.map\(/);
  });
  it('release "Included in the app" list carries no recitation / Husary card (screen list and store default)', () => {
    const show = (packs: typeof DEFAULT_PLATINUM_PACKS) =>
      packs.map((p) => `${p.id} | ${p.title} | ${p.subtitle} | status=${p.status} | badge="${s('en').packIncludedBadge}"`);
    expect(show(includedOfflinePacks(false)).filter((x) => CLAIM.test(x))).toEqual([]);
    expect(show(includedOfflinePacks(true)).filter((x) => CLAIM.test(x))).toEqual([]); // stubbed fixture: no card text
    expect(show(DEFAULT_PLATINUM_PACKS).filter((x) => CLAIM.test(x))).toEqual([]);
    expect(DEFAULT_PLATINUM_PACKS.map((p) => p.id)).toEqual(['bundled-map-makkah', 'bundled-map-madinah']);
    // The vault store default is DEFAULT_PLATINUM_PACKS (maps only).
    expect(read('src/store/useVaultStore.ts')).toMatch(/packs: DEFAULT_PLATINUM_PACKS,/);
    expect(read('src/engines/OfflinePackManager.ts')).not.toMatch(/Al-Husary|Quran recitation \(3 ayat\)/);
  });
  (process.env.R5_BUNDLE ? it : it.skip)('real release bundle has no Husary pack subtitle', () => {
    const b = fs.readFileSync(process.env.R5_BUNDLE as string, 'utf8');
    expect(b.split('recited by Sheikh Mahmoud Khalil Al-Husary').length - 1).toBe(0);
  });
});

describe('AP. release + approval of the r5 items publishes the moved text word for word; no approval stays neutral', () => {
  const A = ['ritual-note:landmark-21', 'ritual-note:sign-sai-ends'].flatMap(ok);
  beforeAll(() => {
    for (const [id, keys] of Object.entries(R5_RITUAL_NOTE_KEYS)) {
      const text: Record<string, string> = {};
      for (const l of LANGS) for (const k of keys) if (noteOf(l)[k]) text[`${l}.${k}`] = noteOf(l)[k]!;
      mockApproved[`ritual-note:${id}`] = { approvals: A.filter((a) => a.itemId === `ritual-note:${id}`), text };
    }
  });
  afterAll(() => {
    for (const k of Object.keys(mockApproved)) delete mockApproved[k];
  });
  it.each(LANGS)('%s', (l) => {
    const n = noteOf(l);
    expect(gatedLandmarkDescription(21, l, R, A)).toBe(n.haramLandmark21Desc);
    expect(gatedLabel('sign-sai-ends', 'sign_safa', l, R, A)).toBe(n.sign_safa);
    expect(gatedLabel('sign-sai-ends', 'sign_marwa', l, R, A)).toBe(n.sign_marwa);
    // approvals absent -> neutral / empty
    expect(gatedLandmarkDescription(21, l, R, [])).toBe('');
    expect(gatedLabel('sign-sai-ends', 'sign_safa', l, R, [])).toBe(s(l).sign_safaNeutral);
    expect(gatedLabel('sign-sai-ends', 'sign_marwa', l, R, [])).toBe(s(l).sign_marwaNeutral);
    // an invalid approval (AI reviewer) does not publish
    expect(gatedLabel('sign-sai-ends', 'sign_safa', l, R, ok('ritual-note:sign-sai-ends').map((a) => ({ ...a, reviewer: 'AI Reviewer' })))).toBe(
      s(l).sign_safaNeutral,
    );
  });
});

(gitOk ? describe : describe.skip)('word-for-word move check against 1b84f44 (nothing written or translated)', () => {
  it.each(LANGS)('%s', (l) => {
    const base = baseLocale(l);
    const cur = s(l);
    const n = noteOf(l);
    const c = claims()[l]!;
    for (const k of ['sign_safa', 'sign_marwa', 'haramLandmark21Desc', 'entitlementFreeFeatEssentials']) {
      expect(typeof base[k]).toBe('string');
      expect(cur[k]).toBeUndefined(); // gone from the locale (and so from a release bundle)
    }
    expect(n.sign_safa).toBe(base.sign_safa);
    expect(n.sign_marwa).toBe(base.sign_marwa);
    expect(n.haramLandmark21Desc).toBe(base.haramLandmark21Desc);
    expect(c.entitlementFreeFeatEssentials).toBe(base.entitlementFreeFeatEssentials);
    // neutral values: the moved value cut before its parenthetical / second list separator, trailing space trimmed
    for (const k of Object.keys(R5_NEUTRAL_KEYS)) {
      const neutral = cur[R5_NEUTRAL_KEYS[k]!]!;
      expect(neutral.length).toBeGreaterThan(0);
      expect(base[k]!.startsWith(neutral)).toBe(true);
      expect(base[k]!.slice(neutral.length)).toMatch(/^\s*[(（]/);
    }
    const ess = cur.entitlementFreeFeatEssentialsNeutral!;
    expect(base.entitlementFreeFeatEssentials!.startsWith(ess)).toBe(true);
    expect(base.entitlementFreeFeatEssentials!.slice(ess.length)).toMatch(/^[,،、]/);
  });
  it('the pack card and the English free-features line moved unchanged', () => {
    const om = execFileSync('git', ['show', `${BASE}:src/engines/OfflinePackManager.ts`], { cwd: ROOT, encoding: 'utf8' });
    const en = claims().en!;
    expect(om).toContain(`title: '${en.bundledRecitationPackTitle}'`);
    expect(om).toContain(`subtitle: '${en.bundledRecitationPackSubtitle}'`);
    const ent = execFileSync('git', ['show', `${BASE}:src/billing/entitlements.ts`], { cwd: ROOT, encoding: 'utf8' });
    expect(ent).toContain(`'${en.entitlementFreeFeatEssentials}',`);
    expect(en.entitlementFreeFeatEssentials!.startsWith(FREE_FEATURES[8]!)).toBe(true);
    const hg = execFileSync('git', ['show', `${BASE}:src/data/haramGates.ts`], { cwd: ROOT, encoding: 'utf8' });
    expect(hg).toContain(`description: '${noteOf('en').haramLandmark21Desc}',`);
  });
});
