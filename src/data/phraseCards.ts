import { t, type TranslationStrings } from '@/i18n/translations';
import type { SupportedLanguage as AppLanguage } from '@/types';
import { useAppStore } from '@/store/useAppStore';

export type PhraseCategory =
  | 'emergency'
  | 'police'
  | 'hospital'
  | 'taxi'
  | 'hotel'
  | 'haram'
  | 'shopping'
  | 'courtesy';

export interface PhraseCardTemplate {
  id: string;
  category: PhraseCategory;
  en: string;
  ar: string;
  ur: string;
  transliteration?: string;
  showToOther: boolean;
  audioKey: string;
  requiresHotel?: boolean;
  requiresPhone?: boolean;
  requiresGate?: boolean;
}

export interface PhraseProfileContext {
  displayName?: string;
  hotelName?: string;
  hotelAddressArabic?: string;
  roomNumber?: string;
  leaderPhone?: string;
  emergencyPhone?: string;
  bloodType?: string;
  medicalNotes?: string;
  gateNumber?: string;
}

export interface InterpolatedPhraseCard extends PhraseCardTemplate {
  resolvedEn: string;
  resolvedAr: string;
  resolvedUr: string;
  resolvedUserLang: string;
  missingHotelPrompt: boolean;
  missingPhonePrompt: boolean;
}

const PHRASE_CARD_KEYS: Record<string, keyof TranslationStrings> = {
  lost_help: 'phraseCard_lost_help',
  group_leader_number: 'phraseCard_group_leader_number',
  call_number: 'phraseCard_call_number',
  where_police: 'phraseCard_where_police',
  where_lost_found: 'phraseCard_where_lost_found',
  lost_passport_nusuk: 'phraseCard_lost_passport_nusuk',
  need_doctor_hospital: 'phraseCard_need_doctor_hospital',
  need_water_heat: 'phraseCard_need_water_heat',
  need_wheelchair: 'phraseCard_need_wheelchair',
  take_to_hotel: 'phraseCard_take_to_hotel',
  how_much_fare: 'phraseCard_how_much_fare',
  official_fare_only: 'phraseCard_official_fare_only',
  hotel_room_key: 'phraseCard_hotel_room_key',
  hotel_bus_stop: 'phraseCard_hotel_bus_stop',
  where_gate: 'phraseCard_where_gate',
  where_womens_prayer: 'phraseCard_where_womens_prayer',
  where_toilets: 'phraseCard_where_toilets',
  where_zamzam: 'phraseCard_where_zamzam',
  how_much_price: 'phraseCard_how_much_price',
  sim_water_pharmacy: 'phraseCard_sim_water_pharmacy',
  peace_greeting: 'phraseCard_peace_greeting',
  thank_you_dua: 'phraseCard_thank_you_dua',
};

export function getLocalizedPhraseMeaning(
  card: PhraseCardTemplate,
  language: AppLanguage,
): string {
  if (language === 'ar') return card.ar;
  if (language === 'ur') return card.ur;
  const strings = t(language);
  const key = PHRASE_CARD_KEYS[card.id];
  const localized = key ? strings[key] : undefined;
  return typeof localized === 'string' && localized.length > 0 ? localized : card.en;
}

export const PHRASE_CATEGORIES: readonly PhraseCategory[] = [
  'emergency',
  'police',
  'hospital',
  'taxi',
  'hotel',
  'haram',
  'shopping',
  'courtesy',
] as const;

export const PHRASE_CARDS: readonly PhraseCardTemplate[] = [
  {
    id: 'lost_help',
    category: 'emergency',
    en: 'I am lost. Please help me.',
    ar: 'أنا تائه. أرجو مساعدتي من فضلك.',
    ur: 'میں راستہ بھول گیا ہوں۔ براہِ کرم میری مدد کریں۔',
    transliteration: 'Ana ta’ih. Arju musa’adati min fadlik.',
    showToOther: true,
    audioKey: 'phrase_lost_help',
  },
  {
    id: 'group_leader_number',
    category: 'emergency',
    en: 'I am with a group; this is my leader’s number: {{phone}}',
    ar: 'أنا ضمن حملة حج أو عمرة، وهذا رقم مشرف المجموعة: {{phone}}',
    ur: 'میں ایک قافلے کے ساتھ ہوں؛ یہ میرے گروپ لیڈر کا نمبر ہے: {{phone}}',
    transliteration: 'Ana dimna hamlah, wa hadha raqm mushrif al-majmu’ah: {{phone}}',
    showToOther: true,
    audioKey: 'phrase_group_leader',
    requiresPhone: true,
  },
  {
    id: 'call_number',
    category: 'emergency',
    en: 'Please call this number: {{phone}}',
    ar: 'من فضلك اتصل بهذا الرقم: {{phone}}',
    ur: 'براہِ کرم اس نمبر پر کال کریں: {{phone}}',
    transliteration: 'Min fadlik ittasil bi-hadha al-raqm: {{phone}}',
    showToOther: true,
    audioKey: 'phrase_call_number',
    requiresPhone: true,
  },
  {
    id: 'where_police',
    category: 'police',
    en: 'Where is the police or security post?',
    ar: 'أين مركز الشرطة أو رجال الأمن من فضلك؟',
    ur: 'پولیس یا سیکیورٹی چوکی کہاں ہے؟',
    transliteration: 'Ayna markaz al-shurtah aw rijal al-amn min fadlik?',
    showToOther: true,
    audioKey: 'phrase_where_police',
  },
  {
    id: 'where_lost_found',
    category: 'police',
    en: 'Where is the lost-and-found office?',
    ar: 'أين مكتب المفقودات من فضلك؟',
    ur: 'گمشدہ اشیاء کا دفتر کہاں ہے؟',
    transliteration: 'Ayna maktab al-mafqudat min fadlik?',
    showToOther: true,
    audioKey: 'phrase_lost_found',
  },
  {
    id: 'lost_passport_nusuk',
    category: 'police',
    en: 'I lost my bag or identification card. Please help me report it.',
    ar: 'فقدت حقيبتي أو بطاقة التعريف. أرجو مساعدتي في الإبلاغ عنها.',
    ur: 'میرا بیگ یا شناختی کارڈ گم ہو گیا ہے۔ براہِ کرم رپورٹ درج کرانے میں مدد کریں۔',
    transliteration: 'Faqadtu haqibati aw bitaqat al-ta’rif. Arju musa’adati fi al-iblagh.',
    showToOther: true,
    audioKey: 'phrase_lost_id',
  },
  {
    id: 'need_doctor_hospital',
    category: 'hospital',
    en: 'I need a doctor or hospital urgently.',
    ar: 'أحتاج إلى طبيب أو مستشفى بشكل عاجل.',
    ur: 'مجھے فوری طور پر ڈاکٹر یا ہسپتال کی ضرورت ہے۔',
    transliteration: 'Ahtaju ila tabib aw mustashfa bi-shakl ajil.',
    showToOther: true,
    audioKey: 'phrase_need_doctor',
  },
  {
    id: 'need_water_heat',
    category: 'hospital',
    en: 'I need water. I feel ill from the heat.',
    ar: 'أحتاج إلى ماء. أشعر بالتعب والإعياء بسبب الحر.',
    ur: 'مجھے پانی چاہیے۔ گرمی کی وجہ سے میری طبیعت خراب ہو رہی ہے۔',
    transliteration: 'Ahtaju ila ma’. Ash’uru bi-al-ta’ab wa al-i’ya’ bi-sabab al-harr.',
    showToOther: true,
    audioKey: 'phrase_need_water_heat',
  },
  {
    id: 'need_wheelchair',
    category: 'hospital',
    en: 'I need a wheelchair or medical assistance.',
    ar: 'أحتاج إلى كرسي متحرك أو مساعدة طبية من فضلك.',
    ur: 'مجھے وہیل چیئر یا طبی امداد کی ضرورت ہے۔',
    transliteration: 'Ahtaju ila kursi mutaharrik aw musa’adah tibbiyyah min fadlik.',
    showToOther: true,
    audioKey: 'phrase_need_wheelchair',
  },
  {
    id: 'take_to_hotel',
    category: 'taxi',
    en: 'Please take me to this hotel: {{hotel}}',
    ar: 'من فضلك أوصلني إلى هذا الفندق: {{hotelAr}}',
    ur: 'براہِ کرم مجھے اس ہوٹل تک پہنچا دیں: {{hotel}}',
    transliteration: 'Min fadlik awsilni ila hadha al-funduq: {{hotel}}',
    showToOther: true,
    audioKey: 'phrase_take_to_hotel',
    requiresHotel: true,
  },
  {
    id: 'how_much_fare',
    category: 'taxi',
    en: 'How much is the fare to my hotel?',
    ar: 'كم أجرة التوصيل إلى الفندق من فضلك؟',
    ur: 'ہوٹل تک کا کرایہ کتنا ہے؟',
    transliteration: 'Kam ujrat al-tawsil ila al-funduq min fadlik?',
    showToOther: true,
    audioKey: 'phrase_how_much_fare',
  },
  {
    id: 'official_fare_only',
    category: 'taxi',
    en: 'Please use the meter. I will pay the official fare only.',
    ar: 'من فضلك شغّل العداد. سأدفع الأجرة الرسمية فقط.',
    ur: 'براہِ کرم میٹر چلائیں۔ میں صرف سرکاری کرایہ ادا کروں گا۔',
    transliteration: 'Min fadlik shaghghil al-addad. Sa-adfa’ al-ujrah al-rasmiyyah faqat.',
    showToOther: true,
    audioKey: 'phrase_official_fare',
  },
  {
    id: 'hotel_room_key',
    category: 'hotel',
    en: 'I am staying at {{hotel}}, Room {{room}}. Please help me with my room key.',
    ar: 'أنا نزيل في {{hotelAr}}، غرفة رقم {{room}}. أرجو المساعدة بخصوص مفتاح الغرفة.',
    ur: 'میں {{hotel}} کے کمرہ نمبر {{room}} میں مقیم ہوں۔ براہِ کرم کمرے کی چابی کے سلسلے میں مدد کریں۔',
    transliteration: 'Ana nazil fi {{hotel}}, ghurfah raqm {{room}}.',
    showToOther: true,
    audioKey: 'phrase_hotel_room',
    requiresHotel: true,
  },
  {
    id: 'hotel_bus_stop',
    category: 'hotel',
    en: 'Where is the shuttle bus stop for {{hotel}}?',
    ar: 'أين موقف حافلات التوصيل إلى {{hotelAr}}؟',
    ur: '{{hotel}} جانے والی شٹل بس کا اسٹاپ کہاں ہے؟',
    transliteration: 'Ayna mawqif hafilat al-tawsil ila {{hotel}}?',
    showToOther: true,
    audioKey: 'phrase_hotel_bus',
    requiresHotel: true,
  },
  {
    id: 'where_gate',
    category: 'haram',
    en: 'Where is Gate {{gate}}?',
    ar: 'أين باب رقم {{gate}} من فضلك؟',
    ur: 'گیٹ نمبر {{gate}} کہاں ہے؟',
    transliteration: 'Ayna bab raqm {{gate}} min fadlik?',
    showToOther: true,
    audioKey: 'phrase_where_gate',
    requiresGate: true,
  },
  {
    id: 'where_womens_prayer',
    category: 'haram',
    en: 'Where is the women’s prayer area?',
    ar: 'أين مصلى النساء من فضلك؟',
    ur: 'خواتین کے نماز پڑھنے کی جگہ (مصلیٰ) کہاں ہے؟',
    transliteration: 'Ayna musalla al-nisa’ min fadlik?',
    showToOther: true,
    audioKey: 'phrase_womens_prayer',
  },
  {
    id: 'where_toilets',
    category: 'haram',
    en: 'Where are the toilets and wudu area?',
    ar: 'أين دورات المياه ومكان الوضوء من فضلك؟',
    ur: 'بیت الخلا (واش روم) اور وضو خانہ کہاں ہے؟',
    transliteration: 'Ayna dawrat al-miyah wa makan al-wudu’ min fadlik?',
    showToOther: true,
    audioKey: 'phrase_where_toilets',
  },
  {
    id: 'where_zamzam',
    category: 'haram',
    en: 'Where is the Zamzam water station?',
    ar: 'أين ماء زمزم من فضلك؟',
    ur: 'آبِ زمزم کہاں دستیاب ہے؟',
    transliteration: 'Ayna ma’ Zamzam min fadlik?',
    showToOther: true,
    audioKey: 'phrase_where_zamzam',
  },
  {
    id: 'how_much_price',
    category: 'shopping',
    en: 'How much does this cost?',
    ar: 'بكم هذا من فضلك؟',
    ur: 'اس کی قیمت کیا ہے؟',
    transliteration: 'Bi-kam hadha min fadlik?',
    showToOther: false,
    audioKey: 'phrase_how_much_price',
  },
  {
    id: 'sim_water_pharmacy',
    category: 'shopping',
    en: 'Where is the nearest pharmacy or grocery store?',
    ar: 'أين أقرب صيدلية أو بقالة من فضلك؟',
    ur: 'قریب ترین میڈیکل اسٹور (فارمیسی) یا دکان کہاں ہے؟',
    transliteration: 'Ayna aqrab saydaliyyah aw baqalah min fadlik?',
    showToOther: false,
    audioKey: 'phrase_where_pharmacy',
  },
  {
    id: 'peace_greeting',
    category: 'courtesy',
    en: 'Peace be upon you.',
    ar: 'السَّلَامُ عَلَيْكُمْ وَرَحْمَةُ اللَّهِ وَبَرَكَاتُهُ',
    ur: 'السلام علیکم ورحمۃ اللہ وبرکاتہ',
    transliteration: 'As-salamu alaykum wa rahmatullahi wa barakatuh.',
    showToOther: false,
    audioKey: 'phrase_peace',
  },
  {
    id: 'thank_you_dua',
    category: 'courtesy',
    en: 'Thank you very much. May Allah reward you with good.',
    ar: 'شكراً جزيلاً لك. جزاك الله خيراً.',
    ur: 'بہت بہت شکریہ۔ جزاک اللہ خیراً۔',
    transliteration: 'Shukran jazilan lak. JazakAllahu khayran.',
    showToOther: false,
    audioKey: 'phrase_thank_you',
  },
];

function clean(value?: string): string {
  return (value ?? '').trim();
}

export function interpolatePhraseCard(
  card: PhraseCardTemplate,
  profile: PhraseProfileContext,
  missingHotelLabel?: string,
  missingPhoneLabel?: string,
  language?: AppLanguage,
): InterpolatedPhraseCard {
  const activeLang: AppLanguage = language ?? useAppStore.getState().language;
  const strings = t(activeLang);
  const resolvedMissingHotelLabel = missingHotelLabel ?? strings.phraseCard_missingHotel;
  const resolvedMissingPhoneLabel = missingPhoneLabel ?? strings.phraseCard_missingPhone;

  const hotelName = clean(profile.hotelName);
  const hotelAddressArabic = clean(profile.hotelAddressArabic);
  const roomNumber = clean(profile.roomNumber);
  const phone = clean(profile.leaderPhone) || clean(profile.emergencyPhone);
  const gate = clean(profile.gateNumber) || '1';

  const hasHotel = hotelName.length > 0 || hotelAddressArabic.length > 0;
  const hasPhone = phone.length > 0;

  const enHotelText = hasHotel
    ? `${hotelName || hotelAddressArabic}${roomNumber ? ` (${strings.phraseCard_roomPrefix} ${roomNumber})` : ''}`
    : `[${resolvedMissingHotelLabel}]`;

  const arHotelText = hasHotel
    ? `${hotelAddressArabic || hotelName}${roomNumber ? ` (غرفة ${roomNumber})` : ''}`
    : `[${resolvedMissingHotelLabel}]`;

  const urHotelText = hasHotel
    ? `${hotelName || hotelAddressArabic}${roomNumber ? ` (کمرہ ${roomNumber})` : ''}`
    : `[${resolvedMissingHotelLabel}]`;

  const userLangHotelText =
    activeLang === 'ar' ? arHotelText : activeLang === 'ur' ? urHotelText : enHotelText;

  const phoneText = hasPhone ? phone : `[${resolvedMissingPhoneLabel}]`;
  const roomText = roomNumber || '—';

  const applyTokens = (template: string, hotelVal: string): string =>
    template
      .replace(/\{\{hotel\}\}/g, hotelVal)
      .replace(/\{\{hotelAr\}\}/g, hotelVal)
      .replace(/\{\{room\}\}/g, roomText)
      .replace(/\{\{phone\}\}/g, phoneText)
      .replace(/\{\{gate\}\}/g, gate);

  const userLangTemplate = getLocalizedPhraseMeaning(card, activeLang);

  return {
    ...card,
    resolvedEn: applyTokens(card.en, enHotelText),
    resolvedAr: applyTokens(card.ar, arHotelText),
    resolvedUr: applyTokens(card.ur, urHotelText),
    resolvedUserLang: applyTokens(userLangTemplate, userLangHotelText),
    missingHotelPrompt: Boolean(card.requiresHotel && !hasHotel),
    missingPhonePrompt: Boolean(card.requiresPhone && !hasPhone),
  };
}

export function filterPhraseCards(
  cards: readonly PhraseCardTemplate[],
  options: {
    category?: PhraseCategory | 'all';
    query?: string;
    profile?: PhraseProfileContext;
    missingHotelLabel?: string;
    missingPhoneLabel?: string;
    language?: AppLanguage;
  } = {},
): InterpolatedPhraseCard[] {
  const {
    category = 'all',
    query = '',
    profile = {},
    missingHotelLabel,
    missingPhoneLabel,
    language,
  } = options;
  const q = query.trim().toLowerCase();

  return cards
    .filter((card) => category === 'all' || card.category === category)
    .map((card) =>
      interpolatePhraseCard(card, profile, missingHotelLabel, missingPhoneLabel, language),
    )
    .filter((card) => {
      if (!q) return true;
      return (
        card.resolvedEn.toLowerCase().includes(q) ||
        card.resolvedAr.toLowerCase().includes(q) ||
        card.resolvedUr.toLowerCase().includes(q) ||
        card.resolvedUserLang.toLowerCase().includes(q) ||
        (card.transliteration?.toLowerCase().includes(q) ?? false) ||
        card.category.toLowerCase().includes(q)
      );
    });
}
