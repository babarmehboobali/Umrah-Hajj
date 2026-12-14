import { t, type TranslationStrings } from '@/i18n/translations';
import { REVIEW_DUA_MEANINGS, REVIEW_DUA_TEXT } from '@/content/internalReview';
import type { SupportedLanguage } from '@/types';
import { getContentChannel, type ContentChannel } from '@/content/contentChannel';
import { duaMeaningAllowed } from '@/content/contentPolicy';
import SOURCE_VERIFIED_DUA_POLICY from '@/content/sourceVerifiedDuas.json';

export type DuaCategory =
  | 'ihram'
  | 'masjid'
  | 'tawaf'
  | 'maqam_ibrahim'
  | 'zamzam'
  | 'sai'
  | 'arafah'
  | 'muzdalifah'
  | 'mina'
  | 'madinah'
  | 'travel'
  | 'general';

export const DUA_CATEGORIES: { id: DuaCategory; label: string }[] = [
  { id: 'ihram', label: 'Ihram & Talbiyah' },
  { id: 'masjid', label: 'Masjid' },
  { id: 'tawaf', label: 'Tawaf' },
  { id: 'maqam_ibrahim', label: 'Maqam Ibrahim' },
  { id: 'zamzam', label: 'Zamzam' },
  { id: 'sai', label: "Sa'i" },
  { id: 'arafah', label: 'Arafah' },
  { id: 'muzdalifah', label: 'Muzdalifah' },
  { id: 'mina', label: 'Mina & Jamarat' },
  { id: 'madinah', label: 'Madinah' },
  { id: 'travel', label: 'Travel' },
  { id: 'general', label: 'Any time' },
];

/**
 * v10.2: the v10.1 list had only 6 du'as and the Tawaf screen filtered them by the current phase, so most phases
 * showed exactly one (the user's "only one Du'a appears"). The list now has 26 entries with their source, and every
 * one is reachable from the Du'as screen (list by category, swipe pager with next/prev, "3 / 26" counter, search).
 * Arabic is Qur'an or well-known hadith wording and is never machine-translated. Translations need a scholar review
 * before a production release (see DECISIONS). ISL fix r2: the text itself is an internal review fixture (see below).
 */
export interface RitualDua {
  id: string;
  phase: DuaCategory;
  source?: string;
  title: string;
  arabic: string;
  transliteration: string;
  translationEn: string;
  translationUr: string;
  whisperDurationSec: number;
}

/**
 * ISL fix r2 (R2-1): the parts of a du'a that are not religious text (id, category, neutral title, source reference,
 * whisper duration). They stay in every build. The Arabic, transliteration and meanings are internal review fixtures
 * (src/content/internalReview/duaText.ts and duaMeanings/), which a release bundle replaces with an empty stub.
 */
export type RitualDuaMeta = Pick<RitualDua, 'id' | 'phase' | 'source' | 'title' | 'whisperDurationSec'>;

export const RITUAL_DUA_META: RitualDuaMeta[] = [
  {
    id: 'tawaf-istilam',
    phase: 'tawaf',
    title: 'Passing Hajar al-Aswad (Every Lap)',
    whisperDurationSec: 4,
  },
  {
    id: 'tawaf-yemeni',
    phase: 'tawaf',
    title: 'Between Yemeni Corner & Black Stone',
    whisperDurationSec: 11,
  },
  {
    id: 'maqam-ibrahim-ayah',
    phase: 'maqam_ibrahim',
    title: 'Approaching Maqam Ibrahim',
    whisperDurationSec: 6,
  },
  {
    id: 'zamzam-dua',
    phase: 'zamzam',
    title: 'Drinking Zamzam Water',
    whisperDurationSec: 12,
  },
  {
    id: 'sai-safa',
    phase: 'sai',
    title: 'Starting at Safa (Quran 2:158)',
    // ISL-OD-6 (2026-12-08): the added sentence "Abda'u bima bada'a Allahu bih" was removed from the
    // transliteration and meanings because it is not in the Arabic field (text/translation mismatch). Nothing was
    // added. Whether to show that sentence as a separate, sourced item is for the religious reviewer.
    whisperDurationSec: 10,
  },
  {
    id: 'sai-green-lights',
    phase: 'sai',
    title: 'Between the Green Lights (Mas’a)',
    whisperDurationSec: 7,
  },
  {
    id: 'talbiyah',
    phase: 'ihram',
    title: 'Talbiyah (after Ihram, often until Tawaf / Jamarat)',
    source: 'Sahih al-Bukhari 1549',
    whisperDurationSec: 14,
  },
  {
    id: 'niyyah-umrah',
    phase: 'ihram',
    title: 'Intention for Umrah (at the Miqat)',
    source: 'Sahih Muslim 1232 (wording of the Talbiyah for Umrah)',
    whisperDurationSec: 4,
  },
  {
    id: 'niyyah-hajj',
    phase: 'ihram',
    title: 'Intention for Hajj (8th Dhul-Hijjah or at the Miqat)',
    source: 'Sahih Muslim 1232',
    whisperDurationSec: 4,
  },
  {
    id: 'enter-masjid',
    phase: 'masjid',
    title: 'Entering the Masjid (right foot first)',
    source: 'Sahih Muslim 713; Sunan Abi Dawud 465',
    whisperDurationSec: 8,
  },
  {
    id: 'leave-masjid',
    phase: 'masjid',
    title: 'Leaving the Masjid (left foot first)',
    source: 'Sahih Muslim 713',
    whisperDurationSec: 7,
  },
  {
    id: 'kaaba-accept',
    phase: 'tawaf',
    title: 'At the Kaaba — du\u2019a of Ibrahim (Qur\u2019an 2:127)',
    source: "Qur'an 2:127",
    whisperDurationSec: 6,
  },
  {
    id: 'safa-dhikr',
    phase: 'sai',
    title: 'On Safa and Marwah, facing the Kaaba',
    source: 'Sahih Muslim 1218',
    whisperDurationSec: 25,
  },
  {
    id: 'arafah-best',
    phase: 'arafah',
    title: 'Best du\u2019a on the Day of Arafah',
    source: "Jami' at-Tirmidhi 3585",
    whisperDurationSec: 10,
  },
  {
    id: 'arafah-afw',
    phase: 'arafah',
    title: 'Asking for pardon',
    source: "Jami' at-Tirmidhi 3513",
    whisperDurationSec: 6,
  },
  {
    id: 'istighfar-sayyid',
    phase: 'arafah',
    title: 'Sayyid al-Istighfar (master supplication for forgiveness)',
    source: 'Sahih al-Bukhari 6306',
    whisperDurationSec: 30,
  },
  {
    id: 'muzdalifah-dhikr',
    phase: 'muzdalifah',
    title: "At al-Mash'ar al-Haram (Qur'an 2:198)",
    source: "Qur'an 2:198; Sahih Muslim 1218",
    whisperDurationSec: 8,
  },
  {
    id: 'jamarat-takbir',
    phase: 'mina',
    title: 'Stoning the Jamarat — with each pebble',
    source: 'Sahih al-Bukhari 1751',
    whisperDurationSec: 2,
  },
  {
    id: 'sacrifice',
    phase: 'mina',
    title: 'At the sacrifice (Qurbani / Hady)',
    source: 'Sahih Muslim 1966',
    whisperDurationSec: 3,
  },
  {
    id: 'takbir-tashreeq',
    phase: 'mina',
    title: 'Takbir of the days of Tashreeq',
    source: "Musannaf Ibn Abi Shaybah (from Ibn Mas'ud)",
    whisperDurationSec: 9,
  },
  {
    id: 'salam-prophet',
    phase: 'madinah',
    title: 'Greeting the Prophet ﷺ in Masjid an-Nabawi',
    source: "Muwatta Malik (practice of Ibn 'Umar)",
    whisperDurationSec: 8,
  },
  {
    id: 'visit-graves',
    phase: 'madinah',
    title: "Visiting al-Baqi' / graves",
    source: 'Sahih Muslim 975',
    whisperDurationSec: 12,
  },
  {
    id: 'travel',
    phase: 'travel',
    title: "Boarding a vehicle / travel (Qur'an 43:13-14)",
    source: "Qur'an 43:13-14; Sahih Muslim 1342",
    whisperDurationSec: 9,
  },
  {
    id: 'hasbunallah',
    phase: 'general',
    title: "When lost, worried or in a crowd (Qur'an 3:173)",
    source: "Qur'an 3:173",
    whisperDurationSec: 4,
  },
  {
    id: 'yunus',
    phase: 'general',
    title: "Du'a of Yunus in distress (Qur'an 21:87)",
    source: "Qur'an 21:87",
    whisperDurationSec: 6,
  },
  {
    id: 'steadfast-heart',
    phase: 'general',
    title: "For a steadfast heart (Qur'an 3:8)",
    source: "Qur'an 3:8",
    whisperDurationSec: 9,
  },
  {
    id: 'parents',
    phase: 'general',
    title: "For parents (Qur'an 17:24)",
    source: "Qur'an 17:24",
    whisperDurationSec: 5,
  },
];

/**
 * Every du'a with its text, for the internal review build and for tests. ISL fix r2 (R2-1): the text comes from the
 * internal review fixtures, so in a release bundle (empty stub) this list is empty. Screens use gatedRitualDuas
 * (src/features/worship/gatedReligiousText.ts), which in a release build takes approved text from
 * src/content/approvedContent.ts only.
 */
export const RITUAL_DUAS: RitualDua[] = RITUAL_DUA_META.filter((m) => REVIEW_DUA_TEXT[m.id]).map((m) => ({
  ...m,
  ...REVIEW_DUA_TEXT[m.id]!,
}));

const CATEGORY_KEY_MAP: Record<DuaCategory, string> = {
  ihram: 'duaCat_ihram',
  masjid: 'duaCat_masjid',
  tawaf: 'duaCat_tawaf',
  maqam_ibrahim: 'duaCat_maqam_ibrahim',
  zamzam: 'duaCat_zamzam',
  sai: 'duaCat_sai',
  arafah: 'duaCat_arafah',
  muzdalifah: 'duaCat_muzdalifah',
  mina: 'duaCat_mina',
  madinah: 'duaCat_madinah',
  travel: 'duaCat_travel',
  general: 'duaCat_general',
};

const DUA_TITLE_KEY_MAP: Record<string, string> = {
  'tawaf-istilam': 'duaTitle_tawaf_istilam',
  'tawaf-yemeni': 'duaTitle_tawaf_yemeni',
  'maqam-ibrahim-ayah': 'duaTitle_maqam_ibrahim_ayah',
  'zamzam-dua': 'duaTitle_zamzam_dua',
  'sai-safa': 'duaTitle_sai_safa',
  'sai-green-lights': 'duaTitle_sai_green_lights',
  talbiyah: 'duaTitle_talbiyah',
  'niyyah-umrah': 'duaTitle_niyyah_umrah',
  'niyyah-hajj': 'duaTitle_niyyah_hajj',
  'enter-masjid': 'duaTitle_enter_masjid',
  'leave-masjid': 'duaTitle_leave_masjid',
  'kaaba-accept': 'duaTitle_kaaba_accept',
  'safa-dhikr': 'duaTitle_safa_dhikr',
  'arafah-best': 'duaTitle_arafah_best',
  'arafah-afw': 'duaTitle_arafah_afw',
  'istighfar-sayyid': 'duaTitle_istighfar_sayyid',
  'muzdalifah-dhikr': 'duaTitle_muzdalifah_dhikr',
  'jamarat-takbir': 'duaTitle_jamarat_takbir',
  sacrifice: 'duaTitle_sacrifice',
  'takbir-tashreeq': 'duaTitle_takbir_tashreeq',
  'salam-prophet': 'duaTitle_salam_prophet',
  'visit-graves': 'duaTitle_visit_graves',
  travel: 'duaTitle_travel',
  hasbunallah: 'duaTitle_hasbunallah',
  yunus: 'duaTitle_yunus',
  'steadfast-heart': 'duaTitle_steadfast_heart',
  parents: 'duaTitle_parents',
};

const DUA_MEANING_KEY_MAP: Record<string, string> = {
  'tawaf-istilam': 'duaMeaning_tawaf_istilam',
  'tawaf-yemeni': 'duaMeaning_tawaf_yemeni',
  'maqam-ibrahim-ayah': 'duaMeaning_maqam_ibrahim_ayah',
  'zamzam-dua': 'duaMeaning_zamzam_dua',
  'sai-safa': 'duaMeaning_sai_safa',
  'sai-green-lights': 'duaMeaning_sai_green_lights',
  talbiyah: 'duaMeaning_talbiyah',
  'niyyah-umrah': 'duaMeaning_niyyah_umrah',
  'niyyah-hajj': 'duaMeaning_niyyah_hajj',
  'enter-masjid': 'duaMeaning_enter_masjid',
  'leave-masjid': 'duaMeaning_leave_masjid',
  'kaaba-accept': 'duaMeaning_kaaba_accept',
  'safa-dhikr': 'duaMeaning_safa_dhikr',
  'arafah-best': 'duaMeaning_arafah_best',
  'arafah-afw': 'duaMeaning_arafah_afw',
  'istighfar-sayyid': 'duaMeaning_istighfar_sayyid',
  'muzdalifah-dhikr': 'duaMeaning_muzdalifah_dhikr',
  'jamarat-takbir': 'duaMeaning_jamarat_takbir',
  sacrifice: 'duaMeaning_sacrifice',
  'takbir-tashreeq': 'duaMeaning_takbir_tashreeq',
  'salam-prophet': 'duaMeaning_salam_prophet',
  'visit-graves': 'duaMeaning_visit_graves',
  travel: 'duaMeaning_travel',
  hasbunallah: 'duaMeaning_hasbunallah',
  yunus: 'duaMeaning_yunus',
  'steadfast-heart': 'duaMeaning_steadfast_heart',
  parents: 'duaMeaning_parents',
};

const DUA_SOURCE_KEY_MAP: Record<string, string> = {
  talbiyah: 'duaSource_talbiyah',
  'niyyah-umrah': 'duaSource_niyyah_umrah',
  'niyyah-hajj': 'duaSource_niyyah_hajj',
  'enter-masjid': 'duaSource_enter_masjid',
  'leave-masjid': 'duaSource_leave_masjid',
  'kaaba-accept': 'duaSource_kaaba_accept',
  'safa-dhikr': 'duaSource_safa_dhikr',
  'arafah-best': 'duaSource_arafah_best',
  'arafah-afw': 'duaSource_arafah_afw',
  'istighfar-sayyid': 'duaSource_istighfar_sayyid',
  'muzdalifah-dhikr': 'duaSource_muzdalifah_dhikr',
  'jamarat-takbir': 'duaSource_jamarat_takbir',
  sacrifice: 'duaSource_sacrifice',
  'takbir-tashreeq': 'duaSource_takbir_tashreeq',
  'salam-prophet': 'duaSource_salam_prophet',
  'visit-graves': 'duaSource_visit_graves',
  travel: 'duaSource_travel',
  hasbunallah: 'duaSource_hasbunallah',
  yunus: 'duaSource_yunus',
  'steadfast-heart': 'duaSource_steadfast_heart',
  parents: 'duaSource_parents',
};

export function getDuaCategoryLabel(category: DuaCategory, lang: SupportedLanguage): string {
  const strings = t(lang) as unknown as Record<string, string>;
  const key = CATEGORY_KEY_MAP[category];
  if (key && strings[key]) {
    return strings[key];
  }
  return DUA_CATEGORIES.find((c) => c.id === category)?.label ?? category;
}

export function getLocalizedDuaCategories(lang: SupportedLanguage): { id: DuaCategory; label: string }[] {
  return DUA_CATEGORIES.map((cat) => ({
    id: cat.id,
    label: getDuaCategoryLabel(cat.id, lang),
  }));
}

export function getDuaTitle(dua: Pick<RitualDua, 'id' | 'title'>, lang: SupportedLanguage): string {
  const accepted = (SOURCE_VERIFIED_DUA_POLICY.items as Record<string, { title: Record<string, string> }>)[dua.id];
  if (accepted) return accepted.title[lang] ?? `[English] ${accepted.title.en}`;
  const strings = t(lang) as unknown as Record<string, string>;
  const key = DUA_TITLE_KEY_MAP[dua.id];
  if (key && strings[key]) {
    return strings[key];
  }
  return dua.title;
}

/**
 * ISL-OD-1: true when this language's du'a meaning is replaced by the English meaning in this build, because the
 * language's meanings are machine translated (excluded from public builds; kept for the internal review build).
 */
export function duaMeaningIsFallback(lang: SupportedLanguage, channel: ContentChannel = getContentChannel()): boolean {
  return lang !== 'en' && !duaMeaningAllowed(lang, channel);
}

/**
 * ISL-OD-6: du'as whose localized meanings (other than EN/UR) are known not to match the Arabic field. They show the
 * corrected English meaning in every build until a reviewer checks each language (LOCALIZATION_BACKLOG_PILGRIM_TOOLS).
 */
export const MEANING_MISMATCH_DUA_IDS: ReadonlySet<string> = new Set(['sai-safa']);

export function getDuaTranslation(dua: RitualDua, lang: SupportedLanguage, channel: ContentChannel = getContentChannel()): string {
  // English and Urdu use the same canonical draft fields as the exact-payload approval hashes.
  if (lang === 'en') return dua.translationEn;
  if (lang === 'ur' && dua.translationUr) {
    return dua.translationUr;
  }
  if (duaMeaningIsFallback(lang, channel) || MEANING_MISMATCH_DUA_IDS.has(dua.id)) return dua.translationEn;
  // ISL fix r2 (R2-1): the duaMeaning_* strings are internal review fixtures (empty in a release bundle).
  const strings = REVIEW_DUA_MEANINGS[lang] ?? {};
  const key = DUA_MEANING_KEY_MAP[dua.id];
  if (key && strings[key]) {
    return strings[key];
  }
  return dua.translationEn;
}

export function getDuaSource(dua: Pick<RitualDua, 'id' | 'source'>, lang: SupportedLanguage): string | undefined {
  const accepted = (SOURCE_VERIFIED_DUA_POLICY.items as Record<string, { sourceLabel: Record<string, string> }>)[dua.id];
  if (accepted) return accepted.sourceLabel[lang] ?? `[English] ${accepted.sourceLabel.en}`;
  if (!dua.source) return undefined;
  const strings = t(lang) as unknown as Record<string, string>;
  const key = DUA_SOURCE_KEY_MAP[dua.id];
  if (key && strings[key]) {
    return strings[key];
  }
  return dua.source;
}

/** Every du'a, localized. Screens use gatedRitualDuas (src/features/worship/gatedReligiousText.ts) instead. */
export function getLocalizedRitualDuas(lang: SupportedLanguage, channel: ContentChannel = getContentChannel()): RitualDua[] {
  return RITUAL_DUAS.map((dua) => ({
    ...dua,
    title: getDuaTitle(dua, lang),
    source: getDuaSource(dua, lang),
    translationEn: getDuaTranslation(dua, lang, channel),
  }));
}

