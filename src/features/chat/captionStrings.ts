/**
 * §99 step 3, A22 (U034) voice-caption copy, same words as RoamMesh 122afac. en complete; ar/ur written by hand.
 * B3.4 part 2, DF-3: every other shipped language added (machine-translated by Claude for owner review), the same
 * text that voiceCaptionStrings().autoDesc quotes.
 */
import type { SupportedLanguage } from '@/types';

export interface CaptionStrings {
  /** Shown under a voice note's caption that was sent without review (the separate automatic opt-in). */
  autoCaption: string;
}
const LOCALES: Record<SupportedLanguage, CaptionStrings> = {
  en: { autoCaption: "Auto caption, may be inaccurate" },
  ar: { autoCaption: "تفريغ تلقائي، قد لا يكون دقيقًا" },
  ur: { autoCaption: "خودکار کیپشن، غلط ہو سکتا ہے" },
  fa: { autoCaption: "زیرنویس خودکار، ممکن است نادرست باشد" },
  ps: { autoCaption: "اتومات لیکنه، ښايي سمه نه وي" },
  sd: { autoCaption: "خودڪار ڪيپشن، غلط ٿي سگهي ٿو" },
  id: { autoCaption: "Teks otomatis, mungkin tidak akurat" },
  ms: { autoCaption: "Kapsyen automatik, mungkin tidak tepat" },
  bn: { autoCaption: "স্বয়ংক্রিয় ক্যাপশন, ভুল হতে পারে" },
  tr: { autoCaption: "Otomatik altyazı, hatalı olabilir" },
  fr: { autoCaption: "Sous-titre automatique, peut être inexact" },
  de: { autoCaption: "Automatischer Untertitel, möglicherweise ungenau" },
  es: { autoCaption: "Subtítulo automático, puede ser inexacto" },
  ru: { autoCaption: "Автоматическая подпись, возможны неточности" },
  uz: { autoCaption: "Avtomatik matn, noaniq bo‘lishi mumkin" },
  ha: { autoCaption: "Rubutu na atomatik, yana iya yin kuskure" },
  sw: { autoCaption: "Maandishi ya kiotomatiki, huenda si sahihi" },
  zh: { autoCaption: "自动字幕，可能不准确" },
  hi: { autoCaption: "स्वचालित कैप्शन, गलत हो सकता है" },
  ta: { autoCaption: "தானியங்கு உரை, தவறாக இருக்கலாம்" },
  ml: { autoCaption: "സ്വയമേവയുള്ള അടിക്കുറിപ്പ്, കൃത്യമല്ലാതിരിക്കാം" },
  az: { autoCaption: "Avtomatik mətn, qeyri-dəqiq ola bilər" },
  kk: { autoCaption: "Автоматты мәтін, қате болуы мүмкін" },
  sq: { autoCaption: "Titër automatik, mund të jetë i pasaktë" },
  bs: { autoCaption: "Automatski titl, možda netačan" },
  so: { autoCaption: "Qoraal toos ah, waxaa laga yaabaa inuu khaldan yahay" },
};
export function captionStrings(language: string | null | undefined): CaptionStrings {
  return LOCALES[(language ?? 'en') as SupportedLanguage] ?? LOCALES.en;
}
