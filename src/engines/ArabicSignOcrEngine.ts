import { getArabicSignGlossary, type SignGlossaryEntry } from '@/data/arabicSignGlossary';
import type { SupportedLanguage } from '@/types';

function normalizeArabic(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670]/g, '') // strip tashkeel diacritics (v9 fix: the old range also deleted Arabic-Indic digits ٠-٩)
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .trim();
}

export interface SignTranslationResult {
  rawArabic: string;
  detectedGateNumbers: string[];
  matches: SignGlossaryEntry[];
  summaryEn: string;
  summaryUr: string;
}

export function translateHaramArabicSign(
  rawText: string,
  lang: SupportedLanguage = 'en'
): SignTranslationResult {
  const normInput = normalizeArabic(rawText);
  const glossary = getArabicSignGlossary(lang);
  const matches = glossary.filter((entry) =>
    normInput.includes(normalizeArabic(entry.arabic))
  );

  const detectedGateNumbers = Array.from(normInput.matchAll(/\b(\d{1,3})\b/g)).map(
    (m) => m[1]!
  );

  const summaryEn =
    matches.length > 0
      ? matches.map((m) => m.english).join(' • ') +
        (detectedGateNumbers.length ? ` (No. ${detectedGateNumbers.join(', ')})` : '')
      : detectedGateNumbers.length
        ? `Haram Gate / Pillar Number ${detectedGateNumbers.join(', ')}`
        : 'Point camera clearly at Arabic Haram signage or select a sample sign below.';

  const summaryUr =
    matches.length > 0
      ? matches.map((m) => m.urdu).join(' • ')
      : 'حرم کے عربی بورڈ پر کیمرہ سیدھا رکھیں۔';

  return {
    rawArabic: rawText,
    detectedGateNumbers,
    matches,
    summaryEn,
    summaryUr,
  };
}
