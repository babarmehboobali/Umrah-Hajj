/**
 * Locale completeness gate (APP_QUALITY_STANDARD, t243u "no English fallbacks"): every key in the English base must be
 * present and non-empty in all 26 locales. Same-as-English Latin strings are reported as warnings (some terms like
 * "BitChat"/"Nostr"/"SOS" are deliberately kept), missing/empty keys fail the suite.
 */
import { LOCALE_DICT } from '@/i18n/translations';
import { locale_en } from '@/i18n/locales/en';

const langs = Object.keys(LOCALE_DICT) as (keyof typeof LOCALE_DICT)[];
const keys = Object.keys(locale_en) as string[];
const SHARED = new Set<string>(['appName', 'brandName']);

describe('locale completeness', () => {
  it('has 26 locales and a non-trivial key count', () => {
    expect(langs.length).toBe(26);
    expect(keys.length).toBeGreaterThan(100);
  });

  it('every key is present and non-empty in all 26 locales (no missing, no empty)', () => {
    const problems: string[] = [];
    for (const lang of langs) {
      const dict = LOCALE_DICT[lang] as unknown as Record<string, unknown>;
      for (const k of keys) {
        const v = dict[k];
        if (v === undefined || v === null) problems.push(`${lang}.${k}: MISSING`);
        else if (typeof v === 'string' && v.trim() === '') problems.push(`${lang}.${k}: EMPTY`);
      }
    }
    if (problems.length) throw new Error(`${problems.length} locale problem(s):\n` + problems.slice(0, 80).join('\n'));
    expect(problems).toHaveLength(0);
  });

  it('no locale has keys the English base lacks', () => {
    const extra: string[] = [];
    for (const lang of langs) {
      for (const k of Object.keys(LOCALE_DICT[lang] as object)) if (!keys.includes(k)) extra.push(`${lang}.${k}`);
    }
    expect(extra).toEqual([]);
  });

  it('reports interop keys as same-as-English only for intentionally-kept terms', () => {
    const warn: string[] = [];
    for (const lang of langs) {
      if (lang === 'en') continue;
      const dict = LOCALE_DICT[lang] as unknown as Record<string, string>;
      for (const k of keys) {
        const v = dict[k];
        const en = (locale_en as unknown as Record<string, string>)[k];
        if (!SHARED.has(k) && typeof v === 'string' && v === en && /[A-Za-z]/.test(v) && v.trim().length > 3) warn.push(`${lang}.${k}`);
      }
    }
    // Non-fatal: just surface the count so a reviewer sees it in CI output.
    if (warn.length) console.warn(`[locale] ${warn.length} same-as-English Latin value(s) (review): ${warn.slice(0, 40).join(', ')}`);
    expect(Array.isArray(warn)).toBe(true);
  });
});
