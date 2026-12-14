/**
 * 1.4.0 Smart Courier card: strings in all 26 locales (no hard-coded UI text), RTL handling, and layout rules that keep it
 * readable at 200% font scale without overlapping the rows around it (no fixed text heights / line heights).
 */
import { ALL_SUPPORTED_LANGUAGES, isRtlLanguage, t } from '@/i18n/translations';
const ROAM_LOCALES: any = Object.fromEntries(ALL_SUPPORTED_LANGUAGES.map((l) => [l, { s: t(l) }]));
const roam_en: any = t('en');

const KEYS = ['courierTitle','courierDesc','courierHeld','courierSwitch','courierOn','courierOff','courierNeedRelay','courierPaused',
  'courierAdultOnly','courierLinks','courierNote','courierMore','courierLocalWifi','courierExternalBle'] as const;
const fs = require('fs') as typeof import('fs');
const path = require('path') as typeof import('path');
const card: string = fs.readFileSync(path.join(__dirname, '../src/components/mesh/NetworkCenterCard.tsx'), 'utf8');

describe('Smart Courier card strings', () => {
  test('26 locales carry all 14 courier keys, non-empty', () => {
    expect(ALL_SUPPORTED_LANGUAGES.length).toBe(26);
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const s = ROAM_LOCALES[lang].s as unknown as Record<string, string>;
      for (const k of KEYS) expect([lang, k, typeof s[k] === 'string' && s[k].trim().length > 0]).toEqual([lang, k, true]);
    }
  });
  test('non-English locales are translated, not English copies (title, description, relay hint)', () => {
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      if (lang === 'en') continue;
      const s = ROAM_LOCALES[lang].s as unknown as Record<string, string>;
      expect([lang, s.courierDesc === (roam_en as any).courierDesc]).toEqual([lang, false]);
      expect([lang, s.courierNeedRelay === (roam_en as any).courierNeedRelay]).toEqual([lang, false]);
    }
  });
  test('the description says text stays encrypted and public posts / internet are not used (en)', () => {
    const d: string = (roam_en as any).courierDesc;
    expect(d).toMatch(/encrypted/i);
    expect(d).toMatch(/never carried/i);
    expect(d).toMatch(/no internet/i);
  });
  test('the card has no hard-coded user-visible copy', () => {
    expect(card).not.toMatch(/Smart Courier/);
    expect(card).not.toMatch(/Enable community relay/);
    expect(card).toContain('t(language)');
  });
  test('Arabic, Urdu, Persian, Pashto and Sindhi are treated as RTL', () => {
    for (const l of ['ar', 'ur', 'fa', 'ps', 'sd'] as const) expect(isRtlLanguage(l)).toBe(true);
    expect(isRtlLanguage('en')).toBe(false);
  });
});

describe('Smart Courier card layout rules', () => {
  test('RTL: rows reverse, text aligns right, chevron mirrors', () => {
    expect(card).toMatch(/rtl && styles\.reverse/);
    expect(card).toMatch(/const align = rtl \? 'right' : 'left'/);
    expect(card).toMatch(/rtl\?'chevron-back':'chevron-forward'/);
  });
  test('200% font scale: no fixed lineHeight or height on text, text can shrink, touch targets >= 48dp', () => {
    expect(card).not.toMatch(/lineHeight/);
    expect(card).not.toMatch(/maxFontSizeMultiplier/);
    expect(card).not.toMatch(/allowFontScaling=\{false\}/);
    expect(card).toMatch(/flex:\{flex:1,flexShrink:1\}/);
    expect(card).toMatch(/minHeight:48/);
    expect(card).toMatch(/flexWrap:'wrap'/);
  });
  test('the switch is a labelled control and is disabled unless community relay is on and the profile is an adult', () => {
    expect(card).toMatch(/accessibilityLabel=\{words\.state\}/);
    // B3.4 task D: 'on' means switched on and not under Stop All (communityLive).
    expect(card).toMatch(/const communityLive = community && !volunteerStopped;/);
    expect(card).toMatch(/disabled=\{!communityLive \|\| !allowed\}/);
    expect(card).toMatch(/accessibilityRole="header"/);
    expect(card).toMatch(/accessibilityRole="button"/);
  });
  test('it is not placed on any SOS or sacred screen and contains no ad code', () => {
    expect(card).not.toMatch(/admob|reward|banner|interstitial/i);
    const dir = path.join(__dirname, '../app');
    const users: string[] = [];
    const walk = (d: string) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (/\.tsx$/.test(f) && fs.readFileSync(p, 'utf8').includes('NetworkCenterCard')) users.push(f); } };
    walk(dir);
    expect(users.sort()).toEqual(['radio-diagnostics.tsx', 'settings.tsx']);
  });
});
