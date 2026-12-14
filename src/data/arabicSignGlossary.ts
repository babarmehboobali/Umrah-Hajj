import { t, type TranslationStrings } from '@/i18n/translations';
import type { SupportedLanguage } from '@/types';
import { gatedLabel } from '@/features/worship/gatedReligiousText';

export interface SignGlossaryEntry {
  arabic: string;
  english: string;
  urdu: string;
  category: 'gate' | 'ritual' | 'facility' | 'transport' | 'safety';
}

interface SignGlossarySpec {
  arabic: string;
  /** A locale key, or (ISL fix r5, C-R5-H2) a key moved into the gated ritual note `sign-sai-ends`. */
  englishKey: keyof TranslationStrings | GatedSignKey;
  urdu: string;
  category: SignGlossaryEntry['category'];
}

/**
 * ISL fix r5 (C-R5-H2): the Safa / Marwa glosses (the Sa'i start and end points) are ritual sequence text. The full labels
 * are the gated ritual note `sign-sai-ends`; release shows `sign_safaNeutral` / `sign_marwaNeutral` (the same labels cut
 * before the parenthetical).
 */
type GatedSignKey = 'sign_safa' | 'sign_marwa';
const GATED_SIGN_KEYS: ReadonlySet<string> = new Set<GatedSignKey>(['sign_safa', 'sign_marwa']);

const SIGN_GLOSSARY_SPECS: SignGlossarySpec[] = [
  { arabic: 'المطاف', englishKey: 'sign_mataf', urdu: 'مطاف (طواف کی جگہ)', category: 'ritual' },
  { arabic: 'المسعى', englishKey: 'sign_masa', urdu: 'مسعیٰ (صفا مروہ)', category: 'ritual' },
  { arabic: 'الصفا', englishKey: 'sign_safa', urdu: 'صفا پہاڑی', category: 'ritual' },
  { arabic: 'المروة', englishKey: 'sign_marwa', urdu: 'مروہ پہاڑی', category: 'ritual' },
  { arabic: 'باب الملك فهد', englishKey: 'sign_gate_king_fahd', urdu: 'باب الملک فہد', category: 'gate' },
  { arabic: 'باب الملك عبدالعزيز', englishKey: 'sign_gate_king_abdulaziz', urdu: 'باب الملک عبدالعزیز', category: 'gate' },
  { arabic: 'باب العمرة', englishKey: 'sign_gate_umrah', urdu: 'باب العمرہ', category: 'gate' },
  { arabic: 'باب السلام', englishKey: 'sign_gate_bab_al_salam', urdu: 'باب السلام', category: 'gate' },
  { arabic: 'مصلى النساء', englishKey: 'sign_womens_prayer_hall', urdu: 'خواتین کا مصلیٰ', category: 'facility' },
  { arabic: 'مصلى الرجال', englishKey: 'sign_mens_prayer_hall', urdu: 'مردوں کا مصلیٰ', category: 'facility' },
  { arabic: 'دورات المياه', englishKey: 'sign_restrooms', urdu: 'بیت الخلا / واش روم', category: 'facility' },
  { arabic: 'مواضئ', englishKey: 'sign_wudu_area', urdu: 'وضو خانہ', category: 'facility' },
  { arabic: 'ماء زمزم', englishKey: 'sign_zamzam_station', urdu: 'آبِ زمزم', category: 'facility' },
  { arabic: 'العربات الكهربائية', englishKey: 'sign_electric_carts', urdu: 'الیکٹرک وہیل چیئر', category: 'facility' },
  { arabic: 'ذوي الإعاقة', englishKey: 'sign_accessible_lane', urdu: 'معذور افراد کا راستہ', category: 'facility' },
  { arabic: 'السلالم الكهربائية', englishKey: 'sign_escalators', urdu: 'برقی سیڑھیاں', category: 'facility' },
  { arabic: 'المصاعد', englishKey: 'sign_elevators', urdu: 'لفٹ', category: 'facility' },
  { arabic: 'الدور الأول', englishKey: 'sign_first_floor', urdu: 'پہلی منزل', category: 'facility' },
  { arabic: 'الدور الثاني', englishKey: 'sign_second_floor', urdu: 'دوسری منزل', category: 'facility' },
  { arabic: 'السطح', englishKey: 'sign_roof_level', urdu: 'چھت', category: 'facility' },
  { arabic: 'مخرج طوارئ', englishKey: 'sign_emergency_exit', urdu: 'ہنگامی راستہ', category: 'safety' },
  { arabic: 'إسعاف', englishKey: 'sign_medical_aid', urdu: 'طبی امداد / کلینک', category: 'safety' },
  { arabic: 'مفقودات', englishKey: 'sign_lost_and_found', urdu: 'گمشدہ اشیاء کا دفتر', category: 'safety' },
  { arabic: 'حافلات الحرم', englishKey: 'sign_haram_shuttle_buses', urdu: 'حرم شٹل بس اسٹاپ', category: 'transport' },
  { arabic: 'قطار الحرمين', englishKey: 'sign_haramain_train', urdu: 'حرمین تیز رفتار ٹرین', category: 'transport' },
  { arabic: 'الروضة الشريفة', englishKey: 'sign_al_rawdah', urdu: 'روضہ رسول ﷺ (ریاض الجنہ)', category: 'ritual' },
];

export function getArabicSignGlossary(lang: SupportedLanguage): SignGlossaryEntry[] {
  const strings = t(lang);
  return SIGN_GLOSSARY_SPECS.map((spec) => ({
    arabic: spec.arabic,
    english: GATED_SIGN_KEYS.has(spec.englishKey)
      ? gatedLabel('sign-sai-ends', spec.englishKey, lang)
      : String(strings[spec.englishKey as keyof TranslationStrings]),
    urdu: spec.urdu,
    category: spec.category,
  }));
}

export function getLocalizedSignMatch(arabicPhrase: string, lang: SupportedLanguage): SignGlossaryEntry | undefined {
  const normalized = arabicPhrase.trim();
  if (!normalized) return undefined;
  const glossary = getArabicSignGlossary(lang);
  return glossary.find((entry) => normalized.includes(entry.arabic) || entry.arabic.includes(normalized));
}

export const ARABIC_SIGN_GLOSSARY: SignGlossaryEntry[] = getArabicSignGlossary('en');
