import type { SupportedLanguage } from '@/types';
import { chat_en, type ChatStrings } from './en';
import { CHAT_LOCALES } from './generated';

export type { ChatStrings } from './en';

export const CHAT_DICT: Record<SupportedLanguage, ChatStrings> = { en: chat_en, ...CHAT_LOCALES };

/** 1.1.3 chat strings for a language (falls back to English only if a locale is missing at runtime). */
export function chatT(lang: SupportedLanguage): ChatStrings {
  return CHAT_DICT[lang] ?? chat_en;
}

export function fill(template: string, vars: Record<string, string | number>): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in vars ? String(vars[k]) : m));
}
