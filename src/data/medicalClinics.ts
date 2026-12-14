import type { GeoCoord } from '@/engines/HeatSafetyEngine';
import { t, type TranslationStrings } from '@/i18n/translations';
import type { SupportedLanguage as AppLanguage } from '@/types';

export type CityArea = 'makkah' | 'madinah';

export interface OfflineClinicPoint extends GeoCoord {
  id: string;
  city: CityArea;
  name: string;
  nameAr: string;
  areaNote: string;
  category: 'hospital' | 'emergency_center' | 'health_post';
  approx: boolean;
}

export interface ShadeZamzamPoint extends GeoCoord {
  id: string;
  city: CityArea;
  name: string;
  nameAr: string;
  kind: 'zamzam' | 'shaded_courtyard' | 'shaded_ramp';
  note: string;
  approx: boolean;
}

const CLINIC_NAME_KEYS: Record<string, keyof TranslationStrings> = {
  'clinic-ajyad-hospital': 'clinic_ajyad_hospital_name',
  'clinic-haram-emergency-1': 'clinic_haram_emergency_1_name',
  'clinic-king-faisal-shisha': 'clinic_king_faisal_shisha_name',
  'clinic-al-noor-specialist': 'clinic_al_noor_specialist_name',
  'clinic-king-abdullah-medical-city': 'clinic_king_abdullah_medical_city_name',
  'clinic-nabawi-bab-jibril': 'clinic_nabawi_bab_jibril_name',
  'clinic-al-ansar-hospital': 'clinic_al_ansar_hospital_name',
  'clinic-king-fahd-madinah': 'clinic_king_fahd_madinah_name',
};

const CLINIC_NOTE_KEYS: Record<string, keyof TranslationStrings> = {
  'clinic-ajyad-hospital': 'clinic_ajyad_hospital_note',
  'clinic-haram-emergency-1': 'clinic_haram_emergency_1_note',
  'clinic-king-faisal-shisha': 'clinic_king_faisal_shisha_note',
  'clinic-al-noor-specialist': 'clinic_al_noor_specialist_note',
  'clinic-king-abdullah-medical-city': 'clinic_king_abdullah_medical_city_note',
  'clinic-nabawi-bab-jibril': 'clinic_nabawi_bab_jibril_note',
  'clinic-al-ansar-hospital': 'clinic_al_ansar_hospital_note',
  'clinic-king-fahd-madinah': 'clinic_king_fahd_madinah_note',
};

const SHADE_NAME_KEYS: Record<string, keyof TranslationStrings> = {
  'sz-zamzam-king-fahd': 'sz_zamzam_king_fahd_name',
  'sz-zamzam-masaa': 'sz_zamzam_masaa_name',
  'sz-shaded-north-piazza': 'sz_shaded_north_piazza_name',
  'sz-ajyad-shaded-ramp': 'sz_ajyad_shaded_ramp_name',
  'sz-nabawi-umbrellas': 'sz_nabawi_umbrellas_name',
  'sz-nabawi-west-ramp': 'sz_nabawi_west_ramp_name',
};

const SHADE_NOTE_KEYS: Record<string, keyof TranslationStrings> = {
  'sz-zamzam-king-fahd': 'sz_zamzam_king_fahd_note',
  'sz-zamzam-masaa': 'sz_zamzam_masaa_note',
  'sz-shaded-north-piazza': 'sz_shaded_north_piazza_note',
  'sz-ajyad-shaded-ramp': 'sz_ajyad_shaded_ramp_note',
  'sz-nabawi-umbrellas': 'sz_nabawi_umbrellas_note',
  'sz-nabawi-west-ramp': 'sz_nabawi_west_ramp_note',
};

export function getLocalizedClinicName(clinic: OfflineClinicPoint, language: AppLanguage): string {
  const strings = t(language);
  const key = CLINIC_NAME_KEYS[clinic.id];
  const val = key ? strings[key] : undefined;
  return typeof val === 'string' && val.length > 0 ? val : clinic.name;
}

export function getLocalizedClinicNote(clinic: OfflineClinicPoint, language: AppLanguage): string {
  const strings = t(language);
  const key = CLINIC_NOTE_KEYS[clinic.id];
  const val = key ? strings[key] : undefined;
  return typeof val === 'string' && val.length > 0 ? val : clinic.areaNote;
}

export function getLocalizedShadePointName(point: ShadeZamzamPoint, language: AppLanguage): string {
  const strings = t(language);
  const key = SHADE_NAME_KEYS[point.id];
  const val = key ? strings[key] : undefined;
  return typeof val === 'string' && val.length > 0 ? val : point.name;
}

export function getLocalizedShadePointNote(point: ShadeZamzamPoint, language: AppLanguage): string {
  const strings = t(language);
  const key = SHADE_NOTE_KEYS[point.id];
  const val = key ? strings[key] : undefined;
  return typeof val === 'string' && val.length > 0 ? val : point.note;
}

/**
 * Static offline directory of major hospitals and health centers near Al-Masjid Al-Haram
 * and Al-Masjid An-Nabawi commonly referenced in pilgrim guides.
 * Coordinates are approximate reference points — always follow official signs and staff.
 */
export const OFFLINE_MEDICAL_CLINICS: OfflineClinicPoint[] = [
  {
    id: 'clinic-ajyad-hospital',
    city: 'makkah',
    name: 'Ajyad Emergency Hospital',
    nameAr: 'مستشفى أجياد للطوارئ',
    areaNote: 'South of Al-Masjid Al-Haram (Ajyad Gate / King Abdulaziz Gate side)',
    latitude: 21.4188,
    longitude: 39.8266,
    category: 'hospital',
    approx: true,
  },
  {
    id: 'clinic-haram-emergency-1',
    city: 'makkah',
    name: 'Haram Emergency Health Center (Masaa / Marwah)',
    nameAr: 'مركز طوارئ الحرم الصحي (المسعى / المروة)',
    areaNote: 'Near Marwah exit & eastern courtyard health posts',
    latitude: 21.4252,
    longitude: 39.8278,
    category: 'emergency_center',
    approx: true,
  },
  {
    id: 'clinic-king-faisal-shisha',
    city: 'makkah',
    name: 'King Faisal Hospital (Al-Shisha)',
    nameAr: 'مستشفى الملك فيصل بالششة',
    areaNote: 'Al-Shisha district, east of Haram toward Mina road',
    latitude: 21.4342,
    longitude: 39.8586,
    category: 'hospital',
    approx: true,
  },
  {
    id: 'clinic-al-noor-specialist',
    city: 'makkah',
    name: 'Al-Noor Specialist Hospital',
    nameAr: 'مستشفى النور التخصصي',
    areaNote: 'South-east Makkah (Third Ring Road / Arafat direction)',
    latitude: 21.3854,
    longitude: 39.8602,
    category: 'hospital',
    approx: true,
  },
  {
    id: 'clinic-king-abdullah-medical-city',
    city: 'makkah',
    name: 'King Abdullah Medical City',
    nameAr: 'مدينة الملك عبدالله الطبية',
    areaNote: 'Al-Mashaer / Muzdalifah road, Makkah',
    latitude: 21.3831,
    longitude: 39.8832,
    category: 'hospital',
    approx: true,
  },
  {
    id: 'clinic-nabawi-bab-jibril',
    city: 'madinah',
    name: 'Al-Haram Al-Nabawi Emergency Center (Bab Jibril / Baqi)',
    nameAr: 'مركز طوارئ المسجد النبوي (باب جبريل / البقيع)',
    areaNote: 'Eastern courtyard of Al-Masjid An-Nabawi near Al-Baqi',
    latitude: 24.4675,
    longitude: 39.6134,
    category: 'emergency_center',
    approx: true,
  },
  {
    id: 'clinic-al-ansar-hospital',
    city: 'madinah',
    name: 'Al-Ansar Hospital (Central Area)',
    nameAr: 'مستشفى الأنصار العام',
    areaNote: 'North-west of Al-Masjid An-Nabawi central zone',
    latitude: 24.4718,
    longitude: 39.6079,
    category: 'hospital',
    approx: true,
  },
  {
    id: 'clinic-king-fahd-madinah',
    city: 'madinah',
    name: 'King Fahd Hospital (Madinah)',
    nameAr: 'مستشفى الملك فهد بالمدينة المنورة',
    areaNote: 'Al-Jamiah / Khalid ibn Al-Walid Road, Madinah',
    latitude: 24.4596,
    longitude: 39.5892,
    category: 'hospital',
    approx: true,
  },
];

/**
 * Offline reference points for Zamzam water dispensers, shaded umbrellas/piazzas,
 * and shaded wheelchair/pedestrian ramps around the Two Holy Mosques.
 */
export const SHADE_ZAMZAM_POINTS: ShadeZamzamPoint[] = [
  {
    id: 'sz-zamzam-king-fahd',
    city: 'makkah',
    name: 'Zamzam Station — King Fahd Expansion',
    nameAr: 'محطة ماء زمزم — توسعة الملك فهد',
    kind: 'zamzam',
    note: 'Chilled & normal Zamzam dispensers inside air-conditioned hall',
    latitude: 21.4216,
    longitude: 39.8245,
    approx: true,
  },
  {
    id: 'sz-zamzam-masaa',
    city: 'makkah',
    name: 'Zamzam Points — Safa & Marwah Gallery',
    nameAr: 'نقاط ماء زمزم — المسعى (الصفا والمروة)',
    kind: 'zamzam',
    note: 'Dispensers along all levels of the covered Masaa corridor',
    latitude: 21.4237,
    longitude: 39.8273,
    approx: true,
  },
  {
    id: 'sz-shaded-north-piazza',
    city: 'makkah',
    name: 'King Abdullah Expansion Shaded Hall & Umbrellas',
    nameAr: 'ساحات ومظلات توسعة الملك عبدالله',
    kind: 'shaded_courtyard',
    note: 'Covered prayer halls, mist fans, and Zamzam stations',
    latitude: 21.4258,
    longitude: 39.8256,
    approx: true,
  },
  {
    id: 'sz-ajyad-shaded-ramp',
    city: 'makkah',
    name: 'Ajyad Covered Ramp & Rest Area',
    nameAr: 'منحدر أجياد المظلل ومنطقة الاستراحة',
    kind: 'shaded_ramp',
    note: 'Step-free shaded access ramp for elderly & wheelchairs',
    latitude: 21.4202,
    longitude: 39.8264,
    approx: true,
  },
  {
    id: 'sz-nabawi-umbrellas',
    city: 'madinah',
    name: 'Al-Masjid An-Nabawi Canopy Umbrellas & Zamzam',
    nameAr: 'مظلات المسجد النبوي ونقاط زمزم',
    kind: 'shaded_courtyard',
    note: 'Canopy-shaded courtyards with misting fans and Zamzam tanks',
    latitude: 24.4672,
    longitude: 39.6111,
    approx: true,
  },
  {
    id: 'sz-nabawi-west-ramp',
    city: 'madinah',
    name: 'Al-Salam / Western Shaded Ramp & Zamzam',
    nameAr: 'المنحدر الغربي المظلل وماء زمزم (باب السلام)',
    kind: 'shaded_ramp',
    note: 'Covered gentle slope with nearby Zamzam dispensers',
    latitude: 24.4676,
    longitude: 39.6095,
    approx: true,
  },
];
