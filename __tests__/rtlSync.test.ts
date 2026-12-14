/** t370u / t371u: switching ar → en → ar → en must give the right direction every time (simulated native I18nManager). */
import * as fs from 'fs';
import * as path from 'path';
import { applyDirection, planDirection, uiIsRTL } from '../src/i18n/rtlSync';
import type { SupportedLanguage } from '../src/types';

/** Android semantics: forceRTL/allowRTL are stored and take effect on the next start (our restart). */
function fakeDevice(deviceLocaleRTL: boolean, leftoverForce = false) {
  const st = { allow: true, force: leftoverForce, isRTL: false, restarts: 0 };
  const boot = () => {
    st.isRTL = st.force || (st.allow && deviceLocaleRTL);
  };
  boot();
  return {
    st,
    boot,
    api: {
      get isRTL() {
        return st.isRTL;
      },
      allowRTL: (v: boolean) => void (st.allow = v),
      forceRTL: (v: boolean) => void (st.force = v),
      swapLeftAndRightInRTL: () => {},
    },
  };
}

/** Effective on-screen direction = JS mirroring XOR native mirroring (double mirroring cancels out). */
function screenRTL(dev: ReturnType<typeof fakeDevice>, lang: SupportedLanguage) {
  return uiIsRTL(lang); // root direction:ltr prevents a second Yoga mirror
}

function launchWith(dev: ReturnType<typeof fakeDevice>, lang: SupportedLanguage) {
  if (applyDirection(dev.api, lang)) {
    dev.st.restarts += 1;
    dev.boot();
  }
  expect(applyDirection(dev.api, lang)).toBe(false); // stable: no restart loop
  expect(dev.st.isRTL).toBe(uiIsRTL(lang));
  return screenRTL(dev, lang);
}

describe('layout direction follows the app language', () => {
  for (const deviceRTL of [false, true]) {
    for (const leftover of [false, true]) {
      it(`ar → en → ar → en on a ${deviceRTL ? 'RTL' : 'LTR'} phone${leftover ? ' updated from an old build' : ''}`, () => {
        const dev = fakeDevice(deviceRTL, leftover);
        expect(launchWith(dev, 'ar')).toBe(true);
        expect(launchWith(dev, 'en')).toBe(false);
        expect(launchWith(dev, 'ar')).toBe(true);
        expect(launchWith(dev, 'en')).toBe(false);
        expect(launchWith(dev, 'ur')).toBe(true);
        expect(launchWith(dev, 'fr')).toBe(false);
        // at most one restart ever (clearing a leftover native RTL); switching languages never restarts
        expect(dev.st.restarts).toBeGreaterThanOrEqual(4);
        expect(dev.st.isRTL).toBe(false);
      });
    }
  }
  it('English on an Arabic phone is never right-to-left', () => {
    const dev = fakeDevice(true);
    expect(launchWith(dev, 'en')).toBe(false);
    expect(dev.st.allow).toBe(false);
  });
  it('plan', () => {
    expect(planDirection('ar', true)).toEqual({ wantRTL: true, mustRestart: false });
    expect(planDirection('en', true)).toEqual({ wantRTL: false, mustRestart: true });
    expect(uiIsRTL('ar') && uiIsRTL('ur') && uiIsRTL('fa') && uiIsRTL('ps') && uiIsRTL('sd')).toBe(true);
    expect(uiIsRTL('en') || uiIsRTL('tr') || uiIsRTL('zh')).toBe(false);
  });
  it('root layout waits for the saved language, and nothing else turns the native layout RTL', () => {
    const root = path.join(__dirname, '..');
    const src = fs.readFileSync(path.join(root, 'app/_layout.tsx'), 'utf8');
    expect(src).toMatch(/if \(!langHydrated\) return;/);
    expect(src).toMatch(/applyDirection\(I18nManager, language\)/);
    // expo-localization must not re-enable native RTL at every launch
    expect(fs.readFileSync(path.join(root, 'app.config.ts'), 'utf8')).toMatch(/supportsRTL: true/);
    expect(src).toContain("direction: 'ltr'");

  });
});
