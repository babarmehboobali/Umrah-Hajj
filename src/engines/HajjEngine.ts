import { ARAFAT_COORD, MINA_COORD, MUZDALIFAH_COORD } from '@/data/haramGates';
import { haversineMeters } from './HaramGeoEngine';
import { t, type TranslationStrings } from '@/i18n/translations';
import { internalReviewPayload } from '@/content/reviewText';
import { HAJJ_ROADMAP_TASK_KEYS } from '@/content/reviewItemIds';
import { getContentChannel, type ContentChannel } from '@/content/contentChannel';
import { CONTENT_APPROVALS, type ContentApproval } from '@/content/contentApprovals';
import { gatedHajjRoadmapTasks, gatedLabel, gatedNoteText } from '@/features/worship/gatedReligiousText';
import type { SupportedLanguage as LanguageCode } from '@/types';
import type { GeoCoord, HajjDayStage } from '@/types';

export type HajjDayNumber = 8 | 9 | 10 | 11 | 12 | 13;

export interface HajjDayGuidance {
  day: HajjDayNumber;
  whereYouShouldBe: string;
  quickLinks: Array<{
    id: 'jamarat' | 'tawaf_sai' | 'wayfinder' | 'dam_guide' | 'accessibility_guide';
    route?: string;
    scrollToJamarat?: boolean;
  }>;
}

export interface DayTenRiteStep {
  step: number;
  id: 'aqabah' | 'hady' | 'halq' | 'ifadah';
  titleKey: string;
  detailKey: string;
}

export interface LocalizedDayTenRiteStep extends DayTenRiteStep {
  title: string;
  detail: string;
}

export interface AccessibilityLandmark {
  id: string;
  gateId?: string;
  titleKey: string;
  noteKey: string;
  coord: GeoCoord;
}

/**
 * ISL fix r2 (R2-2): the task sentences of each day are ritual instruction notes (`ritual-note:hajj-roadmap:<day>`),
 * moved unchanged to src/content/internalReview/noteStrings. Here they are the English fixture text, so in a release
 * bundle (empty stub) every day has no tasks; screens use gatedHajjRoadmapTasks. Day titles and places stay.
 */
function fixtureTasks(day: HajjDayNumber): string[] {
  const p = internalReviewPayload(`ritual-note:hajj-roadmap:${day}`);
  return (HAJJ_ROADMAP_TASK_KEYS[day] ?? []).map((k) => p?.[`en.${k}`] ?? '').filter(Boolean);
}

/**
 * ISL fix r3 (C5): "where you should be" per day carries Wuquf, Zawal and Nafr timing rulings. It is a gated ritual
 * note (`ritual-note:hajj-where:<day>`), moved unchanged to the internal review fixtures; here it is the English
 * fixture text, so it is '' in a release bundle. Screens use gatedHajjDayWhere.
 */
function fixtureWhere(day: HajjDayNumber): string {
  return internalReviewPayload(`ritual-note:hajj-where:${day}`)?.[`en.hajjDay${day}WhereYouShouldBe`] ?? '';
}

export const HAJJ_FIVE_DAY_ROADMAP: HajjDayStage[] = [
  {
    day: 8,
    hijriLabel: '8th Dhul Hijjah • Yawm al-Tarwiyah',
    // ISL fix r6: the day 8 title (Mina stay) is gated (ritual-note:hajj-title:8); release shows no title (date and place stay).
    title: gatedNoteText('hajj-title:8', 'hajjDay8Title', 'en') ?? '',
    location: 'Makkah → Mina Tent Camp',
    tasks: fixtureTasks(8),
  },
  {
    day: 9,
    hijriLabel: '9th Dhul Hijjah • Yawm al-Arafah',
    // ISL fix r6: the Muzdalifah night is gated (ritual-note:hajj-title:9); release shows the title before the arrow.
    title: gatedNoteText('hajj-title:9', 'hajjDay9Title', 'en') ?? 'Wuquf at Arafah',
    location: 'Mina → Arafah → Muzdalifah',
    tasks: fixtureTasks(9),
  },
  {
    day: 10,
    hijriLabel: '10th Dhul Hijjah • Yawm al-Nahr (Eid)',
    // ISL fix r8 (C-R7-D2): the day 10 title (a fixed sequence of rites incl. the sacrifice) is gated
    // (ritual-note:hajj-title:10); release shows no title (date and place stay). The static English copy that was here
    // differed from the moved English locale value only in one capital letter, so it was dropped, not moved.
    title: gatedNoteText('hajj-title:10', 'hajjDay10Title', 'en') ?? '',
    location: 'Muzdalifah → Jamarat → Masjid al-Haram',
    tasks: fixtureTasks(10),
  },
  {
    day: 11,
    hijriLabel: '11th Dhul Hijjah • 1st Day of Tashreeq',
    // ISL fix r4 (D3): the parenthetical ruling (pebble count) is gated (ritual-note:hajj-title:11); release shows the
    // title before it.
    title: gatedNoteText('hajj-title:11', 'hajjDay11Title', 'en') ?? 'Stone All Three Jamarat',
    location: 'Mina → Jamarat Bridge',
    tasks: fixtureTasks(11),
  },
  {
    day: 12,
    hijriLabel: '12th Dhul Hijjah • 2nd Day of Tashreeq',
    // ISL fix r4 (D3): the parenthetical (nafr awwal) is gated (ritual-note:hajj-title:12); release shows the title
    // before it.
    title: gatedNoteText('hajj-title:12', 'hajjDay12Title', 'en') ?? 'Stone All Three Jamarat',
    location: 'Mina → Jamarat → Makkah',
    tasks: fixtureTasks(12),
  },
  {
    day: 13,
    hijriLabel: '13th Dhul Hijjah • Final Tashreeq & Farewell',
    // ISL fix r6: the day 13 title (final stoning, farewell Tawaf) is gated (ritual-note:hajj-title:13); release shows
    // no title (date and place stay).
    title: gatedNoteText('hajj-title:13', 'hajjDay13Title', 'en') ?? '',
    location: 'Mina → Masjid al-Haram',
    tasks: fixtureTasks(13),
  },
];

const HAJJ_ROADMAP_KEYS: Record<
  HajjDayNumber,
  {
    hijriLabelKey: keyof TranslationStrings;
    /** Release title key; null when the day's title is a gated ritual note with no neutral form (ISL fix r6). */
    titleKey: keyof TranslationStrings | null;
    locationKey: keyof TranslationStrings;
  }
> = {
  8: {
    hijriLabelKey: 'hajjDay8HijriLabel',
    titleKey: null,
    locationKey: 'hajjDay8Location',
  },
  9: {
    hijriLabelKey: 'hajjDay9HijriLabel',
    titleKey: 'hajjDay9TitleNeutral',
    locationKey: 'hajjDay9Location',
  },
  10: {
    hijriLabelKey: 'hajjDay10HijriLabel',
    titleKey: null,
    locationKey: 'hajjDay10Location',
  },
  11: {
    hijriLabelKey: 'hajjDay11HijriLabel',
    titleKey: 'hajjDay11TitleNeutral',
    locationKey: 'hajjDay11Location',
  },
  12: {
    hijriLabelKey: 'hajjDay12HijriLabel',
    titleKey: 'hajjDay12TitleNeutral',
    locationKey: 'hajjDay12Location',
  },
  13: {
    hijriLabelKey: 'hajjDay13HijriLabel',
    titleKey: null,
    locationKey: 'hajjDay13Location',
  },
};

/** ISL fix r4 (D3), r6, r8: roadmap days whose title is a gated ritual note (`ritual-note:hajj-title:<day>`). */
const GATED_TITLE_DAYS: readonly number[] = [8, 9, 10, 11, 12, 13];

export function getLocalizedHajjRoadmap(
  lang: LanguageCode,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): HajjDayStage[] {
  const strings = t(lang);
  return HAJJ_FIVE_DAY_ROADMAP.map((stage) => {
    const dayNum = stage.day as HajjDayNumber;
    const keys = HAJJ_ROADMAP_KEYS[dayNum];
    if (!keys) return stage;
    return {
      day: stage.day,
      hijriLabel: String(strings[keys.hijriLabelKey] || stage.hijriLabel),
      // ISL fix r4 (D3), r6, r8: every day shows its full title only when `ritual-note:hajj-title:<day>` may be shown;
      // otherwise the neutral form (days 9, 11, 12) or no title (days 8, 10 and 13).
      title: GATED_TITLE_DAYS.includes(dayNum)
        ? gatedLabel(`hajj-title:${dayNum}`, `hajjDay${dayNum}Title`, lang, channel, approvals) || stage.title
        : String((keys.titleKey && strings[keys.titleKey]) || stage.title),
      location: String(strings[keys.locationKey] || stage.location),
      // ISL fix r2 (R2-2): gated; [] in a release build until a reviewer approves the day's tasks.
      tasks: gatedHajjRoadmapTasks(dayNum, lang, channel, approvals),
    };
  });
}

export const HAJJ_DAY_GUIDANCE: Record<HajjDayNumber, HajjDayGuidance> = {
  8: {
    day: 8,
    whereYouShouldBe: fixtureWhere(8),
    quickLinks: [
      { id: 'wayfinder', route: '/(modals)/wayfinder' },
      { id: 'accessibility_guide', route: '/(modals)/hajj-guides?tab=wheelchair' },
    ],
  },
  9: {
    day: 9,
    whereYouShouldBe: fixtureWhere(9),
    quickLinks: [
      { id: 'wayfinder', route: '/(modals)/wayfinder' },
      { id: 'dam_guide', route: '/(modals)/hajj-guides?tab=dam' },
    ],
  },
  10: {
    day: 10,
    whereYouShouldBe: fixtureWhere(10),
    quickLinks: [
      { id: 'jamarat', scrollToJamarat: true },
      { id: 'tawaf_sai', route: '/(tabs)/tawaf' },
      { id: 'wayfinder', route: '/(modals)/wayfinder' },
    ],
  },
  11: {
    day: 11,
    whereYouShouldBe: fixtureWhere(11),
    quickLinks: [
      { id: 'jamarat', scrollToJamarat: true },
      { id: 'wayfinder', route: '/(modals)/wayfinder' },
      { id: 'dam_guide', route: '/(modals)/hajj-guides?tab=dam' },
    ],
  },
  12: {
    day: 12,
    whereYouShouldBe: fixtureWhere(12),
    quickLinks: [
      { id: 'jamarat', scrollToJamarat: true },
      { id: 'tawaf_sai', route: '/(tabs)/tawaf' },
      { id: 'wayfinder', route: '/(modals)/wayfinder' },
    ],
  },
  13: {
    day: 13,
    whereYouShouldBe: fixtureWhere(13),
    quickLinks: [
      { id: 'jamarat', scrollToJamarat: true },
      { id: 'tawaf_sai', route: '/(tabs)/tawaf' },
      { id: 'wayfinder', route: '/(modals)/wayfinder' },
    ],
  },
};

/** ISL fix r3 (C5): the internal review note keys (no longer locale keys). */
const HAJJ_DAY_GUIDANCE_KEYS: Record<HajjDayNumber, string> = {
  8: 'hajjDay8WhereYouShouldBe',
  9: 'hajjDay9WhereYouShouldBe',
  10: 'hajjDay10WhereYouShouldBe',
  11: 'hajjDay11WhereYouShouldBe',
  12: 'hajjDay12WhereYouShouldBe',
  13: 'hajjDay13WhereYouShouldBe',
};

/** ISL fix r3 (C5): the day's "where you should be" text this build may show, or null (release: not approved). */
export function gatedHajjDayWhere(
  day: HajjDayNumber,
  lang: LanguageCode | string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string | null {
  return gatedNoteText(`hajj-where:${day}`, HAJJ_DAY_GUIDANCE_KEYS[day], lang, channel, approvals);
}

export function getLocalizedHajjGuidance(
  day: HajjDayNumber,
  lang: LanguageCode,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): HajjDayGuidance {
  return { ...HAJJ_DAY_GUIDANCE[day], whereYouShouldBe: gatedHajjDayWhere(day, lang, channel, approvals) ?? '' };
}

export const DAY_TEN_ORDER_OF_RITES: DayTenRiteStep[] = [
  { step: 1, id: 'aqabah', titleKey: 'hajjDay10Step1Title', detailKey: 'hajjDay10Step1Detail' },
  { step: 2, id: 'hady', titleKey: 'hajjDay10Step2Title', detailKey: 'hajjDay10Step2Detail' },
  { step: 3, id: 'halq', titleKey: 'hajjDay10Step3Title', detailKey: 'hajjDay10Step3Detail' },
  { step: 4, id: 'ifadah', titleKey: 'hajjDay10Step4Title', detailKey: 'hajjDay10Step4Detail' },
];

/**
 * ISL fix r3 (C3): the step titles stay; the step details are the gated ritual note `ritual-note:hajj-day10-steps`
 * ('' in a release build until approved).
 */
/**
 * ISL fix r4 (D3): a day-10 step title. Step 4's full title ("+ Sa'i") is the gated note
 * `ritual-note:hajj-day10-step4-title`; release shows the title before the parenthetical.
 */
export function dayTenStepTitle(
  titleKey: string,
  lang: LanguageCode | string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string {
  if (titleKey === 'hajjDay10Step4Title') return gatedLabel('hajj-day10-step4-title', titleKey, lang, channel, approvals);
  // ISL fix r8 (C-R7-D2): the step 1-3 titles are the gated note `ritual-note:hajj-day10-order-titles` ('' until
  // approved; never the key name).
  return gatedNoteText('hajj-day10-order-titles', titleKey, lang, channel, approvals) ?? '';
}

/**
 * ISL fix r8 (C-R7-D2): the Day 10 order-of-rites heading, or null while `ritual-note:hajj-day10-order-titles` may not
 * be shown. The companion shows the Day 10 order card only when this is non-null; release then shows the neutral
 * journey state (Hijri date, places, counters, awaiting-review notice).
 */
export function day10OrderTitle(
  lang: LanguageCode | string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string | null {
  return gatedNoteText('hajj-day10-order-titles', 'hajjDay10OrderTitle', lang, channel, approvals);
}

export function getLocalizedDayTenRites(
  lang: LanguageCode,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): LocalizedDayTenRiteStep[] {
  return DAY_TEN_ORDER_OF_RITES.map((item) => ({
    ...item,
    title: dayTenStepTitle(item.titleKey, lang, channel, approvals),
    detail: gatedNoteText('hajj-day10-steps', item.detailKey, lang, channel, approvals) ?? '',
  }));
}

export const ACCESSIBILITY_LANDMARKS: AccessibilityLandmark[] = [
  {
    id: 'ajyad-gate-89',
    gateId: 'ajyad-gate-89',
    titleKey: 'hajjAccessAjyadTitle',
    noteKey: 'hajjAccessAjyadNote',
    coord: { lat: 21.4207, lng: 39.8266 },
  },
  {
    id: 'shabikah-bridge',
    gateId: 'shabikah-bridge',
    titleKey: 'hajjAccessShabikahTitle',
    noteKey: 'hajjAccessShabikahNote',
    coord: { lat: 21.4239, lng: 39.8224 },
  },
  {
    id: 'safa-gate-14',
    gateId: 'safa-gate-14',
    titleKey: 'hajjAccessSafaTitle',
    noteKey: 'hajjAccessSafaNote',
    coord: { lat: 21.4214, lng: 39.8278 },
  },
  {
    id: 'mataf-1f-roof',
    titleKey: 'hajjAccessMatafTitle',
    noteKey: 'hajjAccessMatafNote',
    coord: { lat: 21.4225, lng: 39.8262 },
  },
];

export function makeHajjTaskKey(day: HajjDayNumber, taskIndex: number): string {
  return `d${day}_t${taskIndex}`;
}

export function countCompletedTasksForDay(
  day: HajjDayNumber,
  completedMap: Record<string, boolean>
): { completed: number; total: number } {
  const stage = HAJJ_FIVE_DAY_ROADMAP.find((s) => s.day === day);
  if (!stage) return { completed: 0, total: 0 };
  let completed = 0;
  stage.tasks.forEach((_, idx) => {
    if (completedMap[makeHajjTaskKey(day, idx)]) completed += 1;
  });
  return { completed, total: stage.tasks.length };
}

export type MashairZone = 'arafat' | 'muzdalifah' | 'mina' | 'outside_mashair';

export function getLocalizedMashairLabel(
  area: MashairZone,
  lang: LanguageCode
): { label: string; disclaimer: string } {
  const strings = t(lang);
  const disclaimer = String(
    strings.mashairBoundaryDisclaimer ||
      'Approximate area around center point — not the official Ministry boundary.'
  );
  const zoneKeyMap: Record<MashairZone, keyof TranslationStrings> = {
    arafat: 'mashairZoneArafatLabel',
    muzdalifah: 'mashairZoneMuzdalifahLabel',
    mina: 'mashairZoneMinaLabel',
    outside_mashair: 'mashairZoneOutsideLabel',
  };
  const defaultLabelMap: Record<MashairZone, string> = {
    arafat: 'Near Plain of Arafat (Approximate area, not the official boundary)',
    muzdalifah: 'Near Muzdalifah Area (Approximate area, not the official boundary)',
    mina: 'Near Mina Tent Area (Approximate area, not the official boundary)',
    outside_mashair: 'Outside Approximate Mashair Radii (Makkah / Transit)',
  };
  return {
    label: String(strings[zoneKeyMap[area]] || defaultLabelMap[area]),
    disclaimer,
  };
}

export function checkMashairBoundary(
  coord: GeoCoord,
  lang?: LanguageCode
): {
  zone: MashairZone;
  label: string;
  disclaimer: string;
  isApproximate: true;
  distanceMeters: number;
} {
  const dArafat = Math.round(haversineMeters(coord, ARAFAT_COORD));
  if (dArafat <= 3200) {
    const localized = lang
      ? getLocalizedMashairLabel('arafat', lang)
      : {
          label: 'Near Plain of Arafat (Approximate area, not the official boundary)',
          disclaimer: 'Approximate area around center point — not the official Ministry boundary.',
        };
    return {
      zone: 'arafat',
      label: localized.label,
      disclaimer: localized.disclaimer,
      isApproximate: true,
      distanceMeters: dArafat,
    };
  }

  const dMuz = Math.round(haversineMeters(coord, MUZDALIFAH_COORD));
  if (dMuz <= 2400) {
    const localized = lang
      ? getLocalizedMashairLabel('muzdalifah', lang)
      : {
          label: 'Near Muzdalifah Area (Approximate area, not the official boundary)',
          disclaimer: 'Approximate area around center point — not the official Ministry boundary.',
        };
    return {
      zone: 'muzdalifah',
      label: localized.label,
      disclaimer: localized.disclaimer,
      isApproximate: true,
      distanceMeters: dMuz,
    };
  }

  const dMina = Math.round(haversineMeters(coord, MINA_COORD));
  if (dMina <= 2600) {
    const localized = lang
      ? getLocalizedMashairLabel('mina', lang)
      : {
          label: 'Near Mina Tent Area (Approximate area, not the official boundary)',
          disclaimer: 'Approximate area around center point — not the official Ministry boundary.',
        };
    return {
      zone: 'mina',
      label: localized.label,
      disclaimer: localized.disclaimer,
      isApproximate: true,
      distanceMeters: dMina,
    };
  }

  const localized = lang
    ? getLocalizedMashairLabel('outside_mashair', lang)
    : {
        label: 'Outside Approximate Mashair Radii (Makkah / Transit)',
        disclaimer: 'Approximate area around center point — not the official Ministry boundary.',
      };
  return {
    zone: 'outside_mashair',
    label: localized.label,
    disclaimer: localized.disclaimer,
    isApproximate: true,
    distanceMeters: Math.min(dArafat, dMuz, dMina),
  };
}
