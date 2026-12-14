import { t, type TranslationStrings } from '@/i18n/translations';
import type { SupportedLanguage as LanguageCode } from '@/types';
import type { GeoCoord, HaramLandmark } from '@/types';
import { getContentChannel, type ContentChannel } from '@/content/contentChannel';
import { CONTENT_APPROVALS, type ContentApproval } from '@/content/contentApprovals';
import { payloadString, shownPayload } from '@/content/reviewText';

/**
 * ISL fix r2 (R2-2): landmarks whose description is instructional religious text (prayer guidance, a reward claim).
 * The text is an internal review fixture (`ritual-note:landmark-<id>`); a release build shows the name only.
 */
const GATED_LANDMARK_NOTES: Readonly<Record<number, { noteId: string; key: string }>> = {
  102: { noteId: 'landmark-102', key: 'haramLandmark102Desc' },
  121: { noteId: 'landmark-121', key: 'haramLandmark121Desc' },
  // ISL fix r3 (C6): the four landmark descriptions that review r3 found carrying rulings (verdict item C6).
  101: { noteId: 'landmark-101', key: 'haramLandmark101Desc' },
  112: { noteId: 'landmark-112', key: 'haramLandmark112Desc' },
  403: { noteId: 'landmark-403', key: 'haramLandmark403Desc' },
  404: { noteId: 'landmark-404', key: 'haramLandmark404Desc' },
  // ISL fix r5 (C-R5-H1): the Marwa gate description ties the exit to completing Sa'i lap 7 (a ritual sequence).
  21: { noteId: 'landmark-21', key: 'haramLandmark21Desc' },
  // ISL fix r6 (D-R6-C1): the Mina tent-zone description fixes the Mina nights (8th and 11th-13th), which the gated
  // roadmap notes make conditional (Nafr Awwal); moved word for word to the internal review fixtures.
  401: { noteId: 'landmark-401', key: 'haramLandmark401Desc' },
  // ISL fix r8 (open triage row from r6): the Bab al-Salam description names the Salam upon the Prophet as the purpose
  // of the route (a ziyarah practice, unreviewed; the zh value also renders Rawdah as "VIP room"). Moved word for word
  // to the internal review fixtures; release shows the gate name only.
  338: { noteId: 'landmark-338', key: 'haramLandmark338Desc' },
};

export function gatedLandmarkDescription(
  id: number,
  lang: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string {
  const g = GATED_LANDMARK_NOTES[id];
  if (!g) return '';
  return payloadString(shownPayload(`ritual-note:${g.noteId}`, channel, approvals), g.key, lang) ?? '';
}

/** ISL fix r4 (D2): landmark names whose full form is a gated ritual note; '' when it may not be shown. */
const GATED_LANDMARK_NAMES: Readonly<Record<number, { noteId: string; key: string }>> = {
  101: { noteId: 'landmark-101-name', key: 'haramLandmark101Name' },
  // ISL fix r6: the parenthetical of the landmark 112 name calls the place a miqat (Tan'eem guidance stays gated);
  // release shows the name cut before the parenthetical (haramLandmark112NameNeutral).
  112: { noteId: 'landmark-112-name', key: 'haramLandmark112Name' },
};

export function gatedLandmarkName(
  id: number,
  lang: string,
  channel: ContentChannel = getContentChannel(),
  approvals: readonly ContentApproval[] = CONTENT_APPROVALS,
): string {
  const g = GATED_LANDMARK_NAMES[id];
  if (!g) return '';
  return payloadString(shownPayload(`ritual-note:${g.noteId}`, channel, approvals), g.key, lang) ?? '';
}

export interface ExtendedHaramLandmark extends HaramLandmark {
  approx?: boolean;
  crowded?: boolean;
  categoryNote?: string;
}

export const KAABA_COORD: GeoCoord = { lat: 21.422487, lng: 39.826206 };
export const SAFA_COORD: GeoCoord = { lat: 21.42162, lng: 39.82738 };
export const MARWA_COORD: GeoCoord = { lat: 21.42501, lng: 39.82734 };
export const SAI_GREEN_LIGHT_COORD: GeoCoord = {
  lat: Number(((SAFA_COORD.lat + MARWA_COORD.lat) / 2).toFixed(6)),
  lng: Number(((SAFA_COORD.lng + MARWA_COORD.lng) / 2).toFixed(6)),
};
export const MASJID_NABAWI_COORD: GeoCoord = { lat: 24.467213, lng: 39.611132 };
export const MINA_COORD: GeoCoord = { lat: 21.4133, lng: 39.8933 };
export const JAMARAT_COORD: GeoCoord = { lat: 21.4209, lng: 39.8731 };
export const ARAFAT_COORD: GeoCoord = { lat: 21.3549, lng: 39.9841 };
export const MUZDALIFAH_COORD: GeoCoord = { lat: 21.3924, lng: 39.9378 };

export const HARAM_LANDMARKS: ExtendedHaramLandmark[] = [
  // Makkah Gates (known coordinates preserved)
  {
    id: 1,
    city: 'Makkah',
    kind: 'gate',
    gateNumber: 1,
    nameEn: 'King Abdulaziz Gate (Gate 1)',
    nameAr: 'باب الملك عبدالعزيز ١',
    floor: 'G',
    coord: { lat: 21.42095, lng: 39.82605 },
    description: 'Primary southern entrance facing Abraj Al Bait (Clock Tower) hotels.',
  },
  {
    id: 14,
    city: 'Makkah',
    kind: 'gate',
    gateNumber: 14,
    nameEn: 'Safa Bridge & Electric Cart Entry (Gate 14)',
    nameAr: 'باب الصفا ١٤',
    floor: '1F',
    coord: { lat: 21.42144, lng: 39.82765 },
    description: 'Direct ramp to Safa hill and mezzanine electric mobility scooters.',
  },
  {
    id: 21,
    city: 'Makkah',
    kind: 'gate',
    gateNumber: 21,
    nameEn: 'Marwa Exit Gate (Gate 21)',
    nameAr: 'باب المروة ٢١',
    floor: 'G',
    coord: { lat: 21.42518, lng: 39.82768 },
    // ISL fix r5 (C-R5-H1): gated (ritual-note:landmark-21), moved to the internal review fixtures; empty in a
    // release build until approved. The name stays.
    description: gatedLandmarkDescription(21, 'en'),
  },
  {
    id: 45,
    city: 'Makkah',
    kind: 'gate',
    gateNumber: 45,
    nameEn: 'Al-Fath Gate (Gate 45)',
    nameAr: 'باب الفتح ٤٥',
    floor: 'G',
    coord: { lat: 21.42442, lng: 39.82631 },
    description: 'Northern gate with wide escalators and shaded courtyards.',
  },
  {
    id: 62,
    city: 'Makkah',
    kind: 'gate',
    gateNumber: 62,
    nameEn: 'Umrah Gate (Bab al-Umrah 62)',
    nameAr: 'باب العمرة ٦٢',
    floor: 'G',
    coord: { lat: 21.42321, lng: 39.82441 },
    description: 'Direct western approach toward Mataf courtyard.',
  },
  {
    id: 64,
    city: 'Makkah',
    kind: 'gate',
    gateNumber: 64,
    nameEn: 'Al-Shabikah Gate (Gate 64)',
    nameAr: 'باب الشبيكة ٦٤',
    floor: 'G',
    coord: { lat: 21.42275, lng: 39.82412 },
    description: 'Western access near wheelchair bridge and hotel promenade.',
  },
  {
    id: 79,
    city: 'Makkah',
    kind: 'gate',
    gateNumber: 79,
    nameEn: 'King Fahd Gate (Gate 79)',
    nameAr: 'باب الملك فهد ٧٩',
    floor: 'G',
    coord: { lat: 21.42188, lng: 39.82448 },
    description: 'Iconic southwestern entrance leading straight toward Mataf ground floor.',
  },
  {
    id: 89,
    city: 'Makkah',
    kind: 'gate',
    gateNumber: 89,
    nameEn: 'Ajyad Wheelchair & Escalator Gate (Gate 89)',
    nameAr: 'باب أجياد ٨٩',
    floor: '1F',
    coord: { lat: 21.42111, lng: 39.82684 },
    description: 'Dedicated ramp access to 1st-floor Tawaf and wheelchair bridge.',
  },
  {
    id: 100,
    city: 'Makkah',
    kind: 'gate',
    gateNumber: 100,
    nameEn: 'King Abdullah Expansion Gate (Gate 100)',
    nameAr: 'باب توسعة الملك عبدالله ١٠٠',
    floor: 'G',
    coord: { lat: 21.42542, lng: 39.82491 },
    description: 'Main northern expansion hall entrance.',
  },

  // Makkah Ritual, Sa'i, Zamzam, Wheelchair Ramps & Meeting Guidance
  {
    id: 101,
    city: 'Makkah',
    kind: 'ritual',
    // ISL fix r4 (D2): the parenthetical names the men's jogging practice (and drops its condition). It is the gated
    // note ritual-note:landmark-101-name (moved unchanged to the internal review fixtures); release shows the place name
    // before the parenthetical.
    nameEn: gatedLandmarkName(101, 'en') || 'Green Light Area',
    nameAr: gatedLandmarkName(101, 'ar') || 'الميلين الأخضرين',
    floor: 'G',
    coord: SAI_GREEN_LIGHT_COORD,
    approx: true,
    // ISL fix r3 (C6): gated (ritual-note:landmark-101), moved unchanged to the internal review fixtures.
    description: gatedLandmarkDescription(101, 'en'),
  },
  {
    id: 102,
    city: 'Makkah',
    kind: 'ritual',
    nameEn: 'Maqam Ibrahim (Station of Ibrahim)',
    nameAr: 'مقام إبراهيم عليه السلام',
    floor: 'G',
    coord: { lat: 21.42254, lng: 39.82634 },
    approx: true,
    crowded: true,
    // ISL fix r2 (R2-2): the description gives prayer guidance; it is gated (ritual-note:landmark-102), moved to the
    // internal review fixtures, and empty in a release build until approved. The name stays.
    description: gatedLandmarkDescription(102, 'en'),
  },
  {
    id: 103,
    city: 'Makkah',
    kind: 'zamzam',
    nameEn: 'Mas’a Zamzam Hydration Station (Safa Side)',
    nameAr: 'سقيا زمزم - جهة الصفا',
    floor: 'G',
    coord: { lat: 21.42195, lng: 39.82722 },
    description: 'Chilled and room-temperature Zamzam dispensers along Safa corridor.',
  },
  {
    id: 105,
    city: 'Makkah',
    kind: 'zamzam',
    nameEn: 'Zamzam Dispensers (King Fahd Wing / Gate 79)',
    nameAr: 'سقيا زمزم - توسعة الملك فهد (باب ٧٩)',
    floor: 'G',
    coord: { lat: 21.42188, lng: 39.82448 },
    approx: true,
    description: 'Zamzam water coolers and cup stations inside the King Fahd prayer hall.',
  },
  {
    id: 106,
    city: 'Makkah',
    kind: 'zamzam',
    nameEn: 'Zamzam Dispensers (Marwa Exit / Gate 21)',
    nameAr: 'سقيا زمزم - جهة المروة (باب ٢١)',
    floor: 'G',
    coord: { lat: 21.42518, lng: 39.82768 },
    approx: true,
    description: 'Hydration dispensers near the northern end of the Sa’i corridor.',
  },
  {
    id: 104,
    city: 'Makkah',
    kind: 'ramp',
    nameEn: 'Shabikah Wheelchair Bridge',
    nameAr: 'جسر الشبيكة للعربات',
    floor: '2F',
    coord: { lat: 21.42261, lng: 39.82405 },
    description: 'Step-free access directly to 2nd floor and Roof Mataf wheelchair track.',
  },
  {
    id: 107,
    city: 'Makkah',
    kind: 'ramp',
    nameEn: 'Ajyad Wheelchair Ramp & Mezzanine Access',
    nameAr: 'منحدر أجياد للعربات (باب ٨٩)',
    floor: '1F',
    coord: { lat: 21.42111, lng: 39.82684 },
    approx: true,
    description: 'Step-free ramp connecting the southern courtyard to the 1st-floor Tawaf ring.',
  },
  {
    id: 108,
    city: 'Makkah',
    kind: 'ramp',
    nameEn: 'Safa Electric Cart & Wheelchair Hub',
    nameAr: 'محطة العربات الكهربائية - الصفا (باب ١٤)',
    floor: '1F',
    coord: { lat: 21.42144, lng: 39.82765 },
    approx: true,
    description: 'Official rental desk and boarding ramp for electric Tawaf & Sa’i carts.',
  },
  {
    id: 109,
    city: 'Makkah',
    kind: 'meeting_point',
    nameEn: 'Shoe-Rack Meeting Point Note (King Fahd Gate 79)',
    nameAr: 'نقطة التقاء خزائن الأحذية (باب الملك فهد ٧٩)',
    floor: 'G',
    coord: { lat: 21.42188, lng: 39.82448 },
    approx: true,
    description: 'Tip: Photograph the numbered shoe rack and pillar code inside Gate 79, then save it as a personal pin.',
  },
  {
    id: 113,
    city: 'Makkah',
    kind: 'meeting_point',
    nameEn: 'Shoe-Rack Meeting Point Note (King Abdulaziz Gate 1)',
    nameAr: 'نقطة التقاء خزائن الأحذية (باب الملك عبدالعزيز ١)',
    floor: 'G',
    coord: { lat: 21.42095, lng: 39.82605 },
    approx: true,
    description: 'Tip: Save a custom pin and note the exact shoe-rack shelf number before entering the courtyard.',
  },

  // Makkah Ziyarah
  {
    id: 110,
    city: 'Makkah',
    kind: 'ziyarah',
    nameEn: 'Jabal al-Nour (Cave Hira)',
    nameAr: 'جبل النور - غار حراء',
    floor: 'G',
    coord: { lat: 21.45753, lng: 39.85966 },
    description: 'Site of the first Quranic revelation (Surah Al-Alaq). ~4 km northeast of Haram.',
    historicalNote: 'Best visited before Fajr to avoid midday heat.',
  },
  {
    id: 111,
    city: 'Makkah',
    kind: 'ziyarah',
    nameEn: 'Jabal Thawr (Cave Thawr)',
    nameAr: 'جبل ثور - غار ثور',
    floor: 'G',
    coord: { lat: 21.37705, lng: 39.84982 },
    description: 'Sanctuary of the Prophet (PBUH) and Abu Bakr (RA) during Hijrah.',
  },
  {
    id: 112,
    city: 'Makkah',
    kind: 'ziyarah',
    // ISL fix r6: the full name is gated (ritual-note:landmark-112-name); release shows the name before the parenthetical.
    nameEn: gatedLandmarkName(112, 'en') || 'Masjid Aisha',
    nameAr: 'مسجد السيدة عائشة - التنعيم',
    floor: 'G',
    coord: { lat: 21.46944, lng: 39.80054 },
    // ISL fix r3 (C6): gated (ritual-note:landmark-112), moved unchanged to the internal review fixtures.
    description: gatedLandmarkDescription(112, 'en'),
  },

  // Madinah
  {
    id: 325,
    city: 'Madinah',
    kind: 'gate',
    gateNumber: 325,
    nameEn: 'Bab al-Nisa (Gate 325)',
    nameAr: 'باب النساء ٣٢٥',
    floor: 'G',
    coord: { lat: 24.46821, lng: 39.61221 },
    description: 'Primary women’s prayer hall and Rawdah assembly corridor.',
  },
  {
    id: 338,
    city: 'Madinah',
    kind: 'gate',
    gateNumber: 338,
    nameEn: 'Bab al-Salam / Rawdah Courtyard (Gate 338)',
    nameAr: 'باب السلام / ساحة الروضة ٣٣٨',
    floor: 'G',
    coord: { lat: 24.46664, lng: 39.61095 },
    // ISL fix r8: gated (ritual-note:landmark-338); this static English copy equalled the moved English locale value.
    description: gatedLandmarkDescription(338, 'en'),
  },
  {
    id: 365,
    city: 'Madinah',
    kind: 'gate',
    gateNumber: 365,
    nameEn: 'Bab al-Baqi (Gate 365)',
    nameAr: 'باب البقيع ٣٦٥',
    floor: 'G',
    coord: { lat: 24.46711, lng: 39.61382 },
    description: 'Eastern courtyard gate facing Jannat al-Baqi.',
  },
  {
    id: 121,
    city: 'Madinah',
    kind: 'ziyarah',
    nameEn: 'Masjid Quba',
    nameAr: 'مسجد قباء',
    floor: 'G',
    coord: { lat: 24.43925, lng: 39.61731 },
    // ISL fix r2 (R2-2): hadith-reward claim; gated (ritual-note:landmark-121), empty in release until approved.
    description: gatedLandmarkDescription(121, 'en'),
  },
  {
    id: 122,
    city: 'Madinah',
    kind: 'ziyarah',
    nameEn: 'Mount Uhud & Martyrs Cemetery',
    nameAr: 'جبل أحد وشهداء أحد',
    floor: 'G',
    coord: { lat: 24.50342, lng: 39.61142 },
    description: 'Site of the Battle of Uhud and resting place of Sayyiduna Hamza (RA).',
  },

  // Mashair
  {
    id: 401,
    city: 'Mashair',
    kind: 'mashair',
    gateNumber: 401,
    nameEn: 'Mina Maktab Tent Zone',
    nameAr: 'مخيمات منى',
    floor: 'G',
    coord: MINA_COORD,
    // ISL fix r6 (D-R6-C1): gated (ritual-note:landmark-401), moved unchanged to the internal review fixtures.
    description: gatedLandmarkDescription(401, 'en'),
  },
  {
    id: 402,
    city: 'Mashair',
    kind: 'mashair',
    gateNumber: 402,
    nameEn: 'Jamarat Bridge (Sughra, Wusta, Aqabah)',
    nameAr: 'جسر الجمرات',
    floor: '1F',
    coord: JAMARAT_COORD,
    description: 'Multi-level pedestrian stoning bridge.',
  },
  {
    id: 403,
    city: 'Mashair',
    kind: 'mashair',
    gateNumber: 403,
    nameEn: 'Plain of Arafat (Jabal al-Rahmah)',
    nameAr: 'عرفات - جبل الرحمة',
    floor: 'G',
    coord: ARAFAT_COORD,
    // ISL fix r3 (C6): gated (ritual-note:landmark-403), moved unchanged to the internal review fixtures.
    description: gatedLandmarkDescription(403, 'en'),
  },
  {
    id: 404,
    city: 'Mashair',
    kind: 'mashair',
    gateNumber: 404,
    nameEn: 'Muzdalifah Open Plain',
    nameAr: 'مزدلفة',
    floor: 'G',
    coord: MUZDALIFAH_COORD,
    // ISL fix r3 (C6): gated (ritual-note:landmark-404), moved unchanged to the internal review fixtures.
    description: gatedLandmarkDescription(404, 'en'),
  },
];

const LANDMARK_I18N_KEYS: Record<
  number,
  {
    nameKey: keyof TranslationStrings;
    /** Absent for a landmark whose description is gated religious text (GATED_LANDMARK_NOTES). */
    descriptionKey?: keyof TranslationStrings;
    historicalNoteKey?: keyof TranslationStrings;
  }
> = {
  1: { nameKey: 'haramLandmark1Name', descriptionKey: 'haramLandmark1Desc' },
  14: { nameKey: 'haramLandmark14Name', descriptionKey: 'haramLandmark14Desc' },
  21: { nameKey: 'haramLandmark21Name' },
  45: { nameKey: 'haramLandmark45Name', descriptionKey: 'haramLandmark45Desc' },
  62: { nameKey: 'haramLandmark62Name', descriptionKey: 'haramLandmark62Desc' },
  64: { nameKey: 'haramLandmark64Name', descriptionKey: 'haramLandmark64Desc' },
  79: { nameKey: 'haramLandmark79Name', descriptionKey: 'haramLandmark79Desc' },
  89: { nameKey: 'haramLandmark89Name', descriptionKey: 'haramLandmark89Desc' },
  100: { nameKey: 'haramLandmark100Name', descriptionKey: 'haramLandmark100Desc' },
  101: { nameKey: 'haramLandmark101NameNeutral' },
  102: { nameKey: 'haramLandmark102Name' },
  103: { nameKey: 'haramLandmark103Name', descriptionKey: 'haramLandmark103Desc' },
  105: { nameKey: 'haramLandmark105Name', descriptionKey: 'haramLandmark105Desc' },
  106: { nameKey: 'haramLandmark106Name', descriptionKey: 'haramLandmark106Desc' },
  104: { nameKey: 'haramLandmark104Name', descriptionKey: 'haramLandmark104Desc' },
  107: { nameKey: 'haramLandmark107Name', descriptionKey: 'haramLandmark107Desc' },
  108: { nameKey: 'haramLandmark108Name', descriptionKey: 'haramLandmark108Desc' },
  109: { nameKey: 'haramLandmark109Name', descriptionKey: 'haramLandmark109Desc' },
  113: { nameKey: 'haramLandmark113Name', descriptionKey: 'haramLandmark113Desc' },
  110: {
    nameKey: 'haramLandmark110Name',
    descriptionKey: 'haramLandmark110Desc',
    historicalNoteKey: 'haramLandmark110HistoricalNote',
  },
  111: { nameKey: 'haramLandmark111Name', descriptionKey: 'haramLandmark111Desc' },
  112: { nameKey: 'haramLandmark112NameNeutral' },
  325: { nameKey: 'haramLandmark325Name', descriptionKey: 'haramLandmark325Desc' },
  338: { nameKey: 'haramLandmark338Name' },
  365: { nameKey: 'haramLandmark365Name', descriptionKey: 'haramLandmark365Desc' },
  121: { nameKey: 'haramLandmark121Name' },
  122: { nameKey: 'haramLandmark122Name', descriptionKey: 'haramLandmark122Desc' },
  401: { nameKey: 'haramLandmark401Name' },
  402: { nameKey: 'haramLandmark402Name', descriptionKey: 'haramLandmark402Desc' },
  403: { nameKey: 'haramLandmark403Name' },
  404: { nameKey: 'haramLandmark404Name' },
};

export function getLocalizedLandmarkName(
  landmark: Pick<HaramLandmark, 'id' | 'nameEn' | 'nameAr'>,
  lang: LanguageCode
): string {
  // ISL fix r4 (D2): a gated full name when it may be shown.
  const gated = gatedLandmarkName(landmark.id, lang);
  if (gated) return gated;
  if (lang === 'ar' && landmark.nameAr) {
    return landmark.nameAr;
  }
  const strings = t(lang);
  const entry = LANDMARK_I18N_KEYS[landmark.id];
  if (entry) {
    const localized = strings[entry.nameKey];
    if (localized) return String(localized);
  }
  return landmark.nameEn;
}

export function getLocalizedLandmarkDescription(
  landmark: Pick<HaramLandmark, 'id' | 'description'>,
  lang: LanguageCode
): string {
  if (GATED_LANDMARK_NOTES[landmark.id]) return gatedLandmarkDescription(landmark.id, lang);
  const strings = t(lang);
  const entry = LANDMARK_I18N_KEYS[landmark.id];
  if (entry?.descriptionKey) {
    const localized = strings[entry.descriptionKey];
    if (localized) return String(localized);
  }
  return landmark.description;
}

export function getLocalizedLandmarkHistoricalNote(
  landmark: Pick<HaramLandmark, 'id' | 'historicalNote'>,
  lang: LanguageCode
): string | undefined {
  const strings = t(lang);
  const entry = LANDMARK_I18N_KEYS[landmark.id];
  if (entry?.historicalNoteKey) {
    const localized = strings[entry.historicalNoteKey];
    if (localized) return String(localized);
  }
  return landmark.historicalNote;
}
