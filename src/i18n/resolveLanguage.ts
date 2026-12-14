import type { SupportedLanguage } from '@/types';

/** Same 26 ids as translations.ALL_SUPPORTED_LANGUAGES; kept here so locale loaders can sanitize without a cycle. */
export const APP_LANGUAGE_IDS: readonly SupportedLanguage[] = [
  'en', 'ar', 'ur', 'fa', 'ps', 'sd', 'id', 'ms', 'bn', 'tr', 'fr', 'de', 'es', 'ru', 'uz', 'ha', 'sw', 'zh',
  'hi', 'ta', 'ml', 'az', 'kk', 'sq', 'bs', 'so',
] as const;

/** Unknown or corrupted persisted values become English so a bad locale cannot crash startup. */
export function resolveAppLanguage(raw: unknown): SupportedLanguage {
  const v = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
  return (APP_LANGUAGE_IDS as readonly string[]).includes(v) ? (v as SupportedLanguage) : 'en';
}
