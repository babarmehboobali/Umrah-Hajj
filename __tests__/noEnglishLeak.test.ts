/**
 * t370u "Arabic to English": no English copies left in non-Latin-script locales. Any key whose value is still the
 * English text (≥ 4 Latin letters) fails, except brand / technology names that are written in Latin everywhere.
 */
import { LOCALE_DICT } from '@/i18n/translations';
import { locale_en } from '@/i18n/locales/en';

const NON_LATIN = ['ar', 'ur', 'fa', 'ps', 'sd', 'bn', 'hi', 'ta', 'ml', 'ru', 'kk', 'zh'] as const;
const BRAND_OK = new Set([
  'connStatusWifiAction', 'rangeCapAware', 'radioDiagTransportWifi', 'settingsSupportEmailSubject', 'connStatusTransportBle',
  'connStatusErrBle', 'radioDiagTransportBle', 'linkedNetSectionBle', 'appName', 'brandName',
]);
const latinLetters = (v: string) => v.replace(/\{[a-zA-Z]+\}/g, '').replace(/[^A-Za-z]/g, '').length;

describe('no English fallbacks in non-Latin locales', () => {
  for (const lang of NON_LATIN) {
    it(`${lang}: every UI string is translated`, () => {
      const dict = LOCALE_DICT[lang] as unknown as Record<string, string>;
      const leaks = Object.entries(locale_en as unknown as Record<string, string>)
        .filter(([k, v]) => typeof v === 'string' && !BRAND_OK.has(k) && dict[k] === v && latinLetters(v) >= 4)
        .map(([k, v]) => `${k}=${JSON.stringify(v)}`);
      expect(leaks).toEqual([]);
    });
  }
});
