import * as fs from 'fs';
import * as path from 'path';
import { resolveAppLanguage, APP_LANGUAGE_IDS } from '../src/i18n/resolveLanguage';
import { ALL_SUPPORTED_LANGUAGES, t, isRtlLanguage } from '../src/i18n/translations';
import { applyDirection, planDirection, uiIsRTL } from '../src/i18n/rtlSync';
import { resolveAppLanguage as exported } from '../src/i18n/translations';

const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('11.9.1 language safety', () => {
  it('falls back to English for any bad stored locale', () => {
    expect(resolveAppLanguage('ar')).toBe('ar');
    expect(resolveAppLanguage('UR')).toBe('ur');
    expect(resolveAppLanguage(' en ')).toBe('en');
    expect(resolveAppLanguage('en-US')).toBe('en');
    expect(resolveAppLanguage('arabic')).toBe('en');
    expect(resolveAppLanguage(null)).toBe('en');
    expect(resolveAppLanguage(undefined)).toBe('en');
    expect(resolveAppLanguage({ lang: 'ar' })).toBe('en');
    expect(resolveAppLanguage('')).toBe('en');
    expect(exported('nope')).toBe('en');
    expect(t('not-a-locale').settingsTitle).toBe(t('en').settingsTitle);
    expect(t(undefined).tabChat).toBe(t('en').tabChat);
    expect(isRtlLanguage('nope')).toBe(false);
  });

  it('every language option has UI strings; ar and ur actually change them; RTL is correct', () => {
    expect([...ALL_SUPPORTED_LANGUAGES]).toEqual([...APP_LANGUAGE_IDS]);
    const en = t('en');
    expect(en.tabChat).toBe('Chats');
    expect(en.settingsTitle).toBe('Settings');
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const s = t(lang);
      expect(s.tabChat.length).toBeGreaterThan(0);
      expect(s.settingsTitle.length).toBeGreaterThan(0);
      expect(s.done.length).toBeGreaterThan(0);
    }
    expect(t('ar').tabChat).toBe('المحادثات');
    expect(t('ar').settingsTitle).not.toBe(en.settingsTitle);
    expect(t('ur').settingsTitle).not.toBe(en.settingsTitle);
    expect(isRtlLanguage('ar') && isRtlLanguage('ur') && isRtlLanguage('fa')).toBe(true);
    expect(isRtlLanguage('en') || isRtlLanguage('tr') || isRtlLanguage('zh')).toBe(false);
    expect(uiIsRTL('ar')).toBe(true);
    expect(uiIsRTL('en')).toBe(false);
  });

  it('cycles en → ar → ur → en without a process-kill loop, even if native RTL stays stale', () => {
    const st = { isRTL: false, force: false };
    const api = {
      get isRTL() {
        return st.isRTL;
      },
      allowRTL: () => {},
      forceRTL: (v: boolean) => {
        st.force = v;
      },
      swapLeftAndRightInRTL: () => {},
    };
    const launch = (lang: 'en' | 'ar' | 'ur') => {
      const resolved = resolveAppLanguage(lang);
      applyDirection(api, resolved);
      // 11.9.1: no process restart. Strings and JS RTL must still update.
      expect(uiIsRTL(resolved)).toBe(resolved === 'ar' || resolved === 'ur');
      expect(t(resolved).settingsTitle.length).toBeGreaterThan(0);
    };
    launch('en');
    launch('ar');
    launch('ur');
    launch('en');
    expect(t('ar').tabChat).not.toBe(t('en').tabChat);
    expect(t('ur').settingsTitle).not.toBe(t('en').settingsTitle);
    expect(planDirection('ar', true).mustRestart).toBe(false);
    expect(planDirection('en', true).mustRestart).toBe(true);
  });

  it('root layout waits to hydrate, sanitizes the locale, and no longer process-kills on a language change', () => {
    const src = read('app/_layout.tsx');
    expect(src).toMatch(/if \(!langHydrated\) return;/);
    expect(src).toMatch(/applyDirection\(I18nManager, language\)/);
    expect(src).toMatch(/hasHydrated\?\.\(\) === true/);
    expect(src).toContain('resolveAppLanguage');
    expect(src).toContain("import { resolveAppLanguage } from '@/i18n/resolveLanguage'");
    expect(src).not.toMatch(/UmrahP2PBridge\.restartApp/);
    const store = read('src/store/useAppStore.ts');
    expect(store).toContain('resolveAppLanguage(language)');
    expect(store).toContain('merged.language = resolveAppLanguage(merged.language)');
    expect(read('app/(modals)/settings.tsx')).toMatch(/LanguagePicker value=\{app\.language\} onChange=\{app\.setLanguage\}/);
  });
});
