import { ALL_SUPPORTED_LANGUAGES, LOCALE_DICT, RTL_LANGUAGES, isRtlLanguage } from '@/i18n/translations';
import { HAJJ_FIVE_DAY_ROADMAP, checkMashairBoundary } from '@/engines/HajjEngine';
import { ARAFAT_COORD, MINA_COORD, MUZDALIFAH_COORD } from '@/data/haramGates';

describe('Platinum v8.0 Year-Round Viral & Universal Companion Tests', () => {
  test('18-language localization has 100% key parity & exact 5 RTL languages', () => {
    expect(ALL_SUPPORTED_LANGUAGES.length).toBeGreaterThanOrEqual(18); // v10.2: 26 languages
    const baseKeys = Object.keys(LOCALE_DICT.en).sort();
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      expect(Object.keys(LOCALE_DICT[lang]).sort()).toEqual(baseKeys);
    }
    expect(RTL_LANGUAGES).toEqual(['ar', 'ur', 'fa', 'ps', 'sd']);
    expect(isRtlLanguage('sd')).toBe(true);
    expect(isRtlLanguage('en')).toBe(false);
  });

  test('5-Day Hajj Roadmap covers Dhul Hijjah Days 8..13 & Mashair GPS boundaries', () => {
    expect(HAJJ_FIVE_DAY_ROADMAP.map((d) => d.day)).toEqual([8, 9, 10, 11, 12, 13]);
    expect(checkMashairBoundary(ARAFAT_COORD).zone).toBe('arafat');
    expect(checkMashairBoundary(MUZDALIFAH_COORD).zone).toBe('muzdalifah');
    expect(checkMashairBoundary(MINA_COORD).zone).toBe('mina');
  });
});
