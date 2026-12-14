export interface FutureLocaleEntry {
  code: string;
  englishName: string;
  nativeName: string;
  isRtl: boolean;
}

export const FUTURE_LOCALES: readonly FutureLocaleEntry[] = [
  { code: 'ckb', englishName: 'Central Kurdish (Sorani)', nativeName: 'کوردیی ناوەندی', isRtl: true },
  { code: 'kmr', englishName: 'Northern Kurdish (Kurmanji)', nativeName: 'Kurmancî', isRtl: false },
  { code: 'pa-Arab', englishName: 'Punjabi (Shahmukhi)', nativeName: 'پنجابی', isRtl: true },
  { code: 'ky', englishName: 'Kyrgyz', nativeName: 'Кыргызча', isRtl: false },
  { code: 'tg', englishName: 'Tajik', nativeName: 'Тоҷикӣ', isRtl: false },
  { code: 'tt', englishName: 'Tatar', nativeName: 'Татарча', isRtl: false },
  { code: 'ce', englishName: 'Chechen', nativeName: 'Нохчийн', isRtl: false },
  { code: 'ug', englishName: 'Uyghur', nativeName: 'ئۇيغۇرچە', isRtl: true },
  { code: 'dv', englishName: 'Dhivehi', nativeName: 'ދިވެހި', isRtl: true },
  { code: 'ks', englishName: 'Kashmiri', nativeName: 'कॉशुर / كٲشُر', isRtl: true },
  { code: 'bal', englishName: 'Balochi', nativeName: 'بلوچی', isRtl: true },
  { code: 'yo', englishName: 'Yoruba', nativeName: 'Yorùbá', isRtl: false },
  { code: 'wo', englishName: 'Wolof', nativeName: 'Wolof', isRtl: false },
  { code: 'ff', englishName: 'Fulah', nativeName: 'Fulfulde', isRtl: false },
  { code: 'th', englishName: 'Thai', nativeName: 'ไทย', isRtl: false },
  { code: 'tl', englishName: 'Tagalog', nativeName: 'Tagalog', isRtl: false },
  { code: 'am', englishName: 'Amharic', nativeName: 'አማርኛ', isRtl: false },
] as const;
