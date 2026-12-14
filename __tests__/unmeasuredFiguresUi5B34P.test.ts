/**
 * B3.4 part 2, UI5 (owner phone finding U4; report 05 items DF-5 and G18): figures shown to users that were never
 * physically measured become neutral until they are measured:
 * - the range note 'Bluetooth reaches about 10–30 m in the open…' (Network screen, SOS tab) now says range depends on
 *   the phones, walls and crowd and has not been measured for this app yet;
 * - the maximum-range mode note 'Uses about 15–25% battery an hour' now says it uses much more battery than usual.
 * Checked in all 26 locales, in Western, Arabic-Indic, Persian and Bengali digits.
 */
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';

const DIGITS: Record<string, string> = { '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4', '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9', '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4', '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9', '০': '0', '১': '1', '২': '2', '৩': '3', '৪': '4', '৫': '5', '৬': '6', '৭': '7', '৮': '8', '৯': '9' };
const western = (s: string) => s.replace(/[٠-٩۰-۹০-৯]/g, (d) => DIGITS[d] ?? d);

describe('UI5: no unmeasured range or battery figure in any locale', () => {
  for (const lang of ALL_SUPPORTED_LANGUAGES) {
    it(`${lang}: the range note has no distance figure; the max-range note has no battery-per-hour figure`, () => {
      const s = t(lang);
      const note = western(s.honestRangeNote);
      expect([lang, /\d/.test(note)]).toEqual([lang, false]);
      const max = western(s.rangeMaxDesc);
      expect([lang, /25/.test(max)]).toEqual([lang, false]);
      // The measured-independent safety rule stays: it still steps down below 15 % unless an SOS is active.
      expect([lang, /15/.test(max)]).toEqual([lang, true]);
    });
  }

  it('English wording', () => {
    const s = t('en');
    expect(s.honestRangeNote).toBe('Range depends on the phones, walls and crowd around you, and has not yet been measured for this app.');
    expect(s.rangeMaxDesc).toContain('Uses much more battery than usual and can warm the phone.');
    expect(s.rangeMaxDesc).not.toMatch(/15–25|an hour/);
  });

  it('non-English notes are translated, not English copies', () => {
    const en = t('en');
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      if (lang === 'en') continue;
      expect([lang, t(lang).honestRangeNote === en.honestRangeNote]).toEqual([lang, false]);
      expect([lang, t(lang).rangeMaxDesc === en.rangeMaxDesc]).toEqual([lang, false]);
    }
  });
});
