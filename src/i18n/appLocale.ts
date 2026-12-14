import { useAppStore } from '@/store/useAppStore';

/**
 * Locale tag for dates/numbers: always the language chosen in the app, never the phone locale
 * (an English phone with the app in Arabic must show Arabic month names, and vice versa).
 */
export function appLocale(): string {
  const lang = useAppStore.getState().language;
  return lang === 'zh' ? 'zh-CN' : lang;
}
