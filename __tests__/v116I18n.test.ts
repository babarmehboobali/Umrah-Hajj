import { V116_LOCALES, v116T } from '@/i18n/v116';
import { v116_en } from '@/i18n/v116/en';
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';

const placeholders = (s: string) => (s.match(/\{\w+\}/g) ?? []).sort();

describe('v11.6.0 i18n (demo, invite, backup, mailbox, Daylight)', () => {
  test('every supported language has a locale', () => {
    expect(ALL_SUPPORTED_LANGUAGES.length).toBe(26);
    for (const lang of ALL_SUPPORTED_LANGUAGES) expect(V116_LOCALES[lang]).toBeDefined();
  });
  test('every locale fills every key with the same placeholders as English', () => {
    const keys = Object.keys(v116_en) as (keyof typeof v116_en)[];
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const s = v116T(lang);
      expect(Object.keys(s).sort()).toEqual([...keys].sort());
      for (const k of keys) {
        expect(s[k].trim().length).toBeGreaterThan(0);
        expect([lang, k, placeholders(s[k])]).toEqual([lang, k, placeholders(v116_en[k])]);
      }
    }
  });
  test('non-English locales are translated, not English copies', () => {
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      if (lang === 'en') continue;
      expect([lang, v116T(lang).demoStep2 === v116_en.demoStep2]).toEqual([lang, false]);
      expect([lang, v116T(lang).backupWarning === v116_en.backupWarning]).toEqual([lang, false]);
    }
  });
  test('the demo says 4 hops, the real default relay TTL, and uses this app\u2019s own name', () => {
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const s = v116T(lang);
      // 11.6.0 (t470u): only the People-nearby app badge may name the sister app.
      const { nbAppRoam: _badge, ...rest } = s;
      expect([lang, /RoamMesh/.test(Object.values(rest).join(' '))]).toEqual([lang, false]);
      expect([lang, s.demoTitle.includes(t(lang).appTitle)]).toEqual([lang, true]);
    }
    expect(v116_en.demoStep3).toMatch(/4 hops/);
  });
});
