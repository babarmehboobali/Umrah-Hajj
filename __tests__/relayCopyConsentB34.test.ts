/**
 * B3.4 task D (device defect (e), Hajj emulator run 2026-12-03, RC8-en-B11-howitworks-demo-text.txt): the first-run
 * "How it works" demo, shown before the consent screen, said "Phones nearby pass it on over Bluetooth and Wi-Fi" and
 * "It hops from phone to phone, up to 4 hops", presenting forwarding by other phones as a given. Under the corrected
 * relay consent policy (owner decision 2026-12-03) forwarding for others is each owner's choice (Offline group relay,
 * Internet gateway), so the demo now says that phones whose owners agreed to help pass it on. The older relay consent
 * points also said "Below 30% battery only SOS is carried; below 15% carrying pauses unless charging", against the 40 %
 * minimum for all volunteer relaying, also while charging.
 *
 * Checked in en, ar and ur (Arabic and Urdu translated, never English copies).
 */
import { v116T } from '@/i18n/v116';
import { v116_en } from '@/i18n/v116/en';
import { step3Strings } from '@/i18n/step3Strings';

const LANGS = ['en', 'ar', 'ur'] as const;
const AGREED: Record<(typeof LANGS)[number], RegExp> = {
  en: /agreed to help/,
  ar: /وافق/,
  ur: /رضامند/,
};

describe('the How it works demo does not present forwarding by other phones as automatic', () => {
  it.each(LANGS)('%s: the passing-on and hopping steps say the other phones agreed to help', (lang) => {
    const s = v116T(lang);
    for (const k of ['demoStep2', 'demoStep3', 'demoStep4'] as const) {
      expect([k, AGREED[lang].test(s[k])]).toEqual([k, true]);
    }
  });

  it('English no longer states that nearby phones pass it on as a given', () => {
    expect(v116_en.demoStep2).not.toMatch(/^Phones nearby pass it on/);
    expect(v116_en.demoStep3).not.toMatch(/^It hops from phone to phone/);
    expect(v116_en.demoStep3).toMatch(/4 hops/);
  });

  it.each(['ar', 'ur'] as const)('%s: the changed steps are translated, not English copies', (lang) => {
    const s = v116T(lang);
    for (const k of ['demoStep2', 'demoStep3', 'demoStep4'] as const) expect([k, s[k] === v116_en[k]]).toEqual([k, false]);
  });
});

describe('no relay copy contradicts the 40 % battery minimum', () => {
  it.each(LANGS)('%s: the relay consent points name the 40 % minimum, also while charging, and no 30 % / 15 % rule', (lang) => {
    const text = step3Strings(lang).relayConsentPoints.join(' ');
    expect(text).not.toMatch(/30|15|٣٠|١٥|۳۰|۱۵/);
    expect(text).toMatch(/40/);
  });
});
