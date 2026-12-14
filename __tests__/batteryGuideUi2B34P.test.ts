/**
 * B3.4 part 2, UI2 (owner phone finding U6): the Android battery guide showed the iOS term 'NSPrivacyTracking' and named
 * ColorOS but not OxygenOS (OnePlus phones). Platform-specific guidance shows only on its platform:
 * - no locale shows 'NSPrivacyTracking' to anyone (the rest of the privacy line is true on both platforms);
 * - every locale that names ColorOS also names OxygenOS;
 * - the OEM battery box (Android battery optimisation and OEM AutoStart settings) is shown on Android only, and the
 *   Tools entry on iOS does not promise Android vendor steps.
 */
jest.mock('react-native', () => ({ Platform: { OS: 'android' } }));
import * as fs from 'fs';
import * as path from 'path';
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';
import { batteryGuideCopy } from '@/features/settings/batteryGuideCopy';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('UI2: no iOS term in any locale; OxygenOS named next to ColorOS', () => {
  it('no locale shows NSPrivacyTracking', () => {
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const s = t(lang);
      for (const [k, v] of Object.entries(s)) expect([lang, k, String(v).includes('NSPrivacyTracking')]).toEqual([lang, k, false]);
    }
  });

  it('every string naming ColorOS also names OxygenOS', () => {
    let seen = 0;
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      for (const [k, v] of Object.entries(t(lang))) {
        if (!String(v).includes('ColorOS')) continue;
        seen += 1;
        expect([lang, k, String(v).includes('OxygenOS')]).toEqual([lang, k, true]);
      }
    }
    expect(seen).toBe(52);
  });
});

describe('UI2: platform-specific guidance only on its platform', () => {
  it('Android: the OEM box shows and the Tools entry names the vendor steps', () => {
    const tr = t('en');
    const c = batteryGuideCopy('android', tr);
    expect(c.showOemBox).toBe(true);
    expect(c.toolSub).toBe(tr.toolBatteryGuideSub);
    expect(c.toolSub).toContain('OxygenOS');
  });

  it('iOS: no OEM box and no Android vendor names in the Tools entry', () => {
    for (const lang of ALL_SUPPORTED_LANGUAGES) {
      const tr = t(lang);
      const c = batteryGuideCopy('ios', tr);
      expect(c.showOemBox).toBe(false);
      expect([lang, /ColorOS|OxygenOS|One ?UI|HyperOS/.test(c.toolSub)]).toEqual([lang, false]);
    }
  });

  it('the guide screen and the Tools entry use the helper', () => {
    const guide = read('app/(modals)/permissions-guide.tsx');
    expect(guide).toMatch(/batteryGuideCopy\(Platform\.OS, tr\)/);
    expect(guide).toMatch(/\{guide\.showOemBox \? \(/);
    const vault = read('app/(tabs)/vault.tsx');
    expect(vault).toMatch(/sub: batteryGuideCopy\(Platform\.OS, s\)\.toolSub/);
  });
});
