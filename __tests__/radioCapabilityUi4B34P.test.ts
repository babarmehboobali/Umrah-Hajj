/**
 * B3.4 part 2, UI4 (owner phone finding U4): 'Long-range Bluetooth: Working now' and 'Wi-Fi Aware: Working now' were
 * shown because the radio was supported and switched on (Coded PHY advertising/scanning, a Wi-Fi Aware session attached),
 * not because anything was exchanged with another phone. Radio status now separates:
 * - capability the phone reports: 'Not on this phone' / 'Supported by this phone';
 * - switched on but not yet confirmed: 'Switched on; no phone confirmed yet';
 * - verified communication, only after a real exchange: 'Phones heard: N' (a valid own-group frame received over that
 *   radio in the last 2 minutes). Long-range Bluetooth has no per-radio receive signal in this build, so it never
 *   claims verified communication.
 * 'Working now' is never shown for a radio merely because it is supported or switched on.
 */
import * as fs from 'fs';
import * as path from 'path';
import { ALL_SUPPORTED_LANGUAGES, t } from '@/i18n/translations';
import { radioCapState, radioCapText, RADIO_HEARD_WINDOW_MS } from '@/features/connectivity/radioCapability';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
/** The old 'Working now' texts of en, ar, ur, fa, de, zh (before B3.4 part 2). */
const OLD_WORKING = ['Working now', 'يعمل الآن', 'ابھی کام کر رہا ہے', 'در حال کار', 'Jetzt aktiv', '当前生效'];

describe('UI4: capability-only states never render as working', () => {
  it('state from capability, switch and verified exchange', () => {
    expect(radioCapState({ supported: false, switchedOn: false })).toBe('unsupported');
    expect(radioCapState({ supported: undefined, switchedOn: undefined })).toBe('unknown');
    expect(radioCapState({ supported: true, switchedOn: false })).toBe('supported');
    expect(radioCapState({ supported: true, switchedOn: true })).toBe('on_unverified');
    expect(radioCapState({ supported: true, switchedOn: true, heardPhones: 0 })).toBe('on_unverified');
    expect(radioCapState({ supported: true, switchedOn: true, heardPhones: 3 })).toBe('heard');
    // A phone heard over a radio is verified even if the switch report lags.
    expect(radioCapState({ supported: true, switchedOn: false, heardPhones: 1 })).toBe('heard');
  });

  for (const lang of ALL_SUPPORTED_LANGUAGES) {
    it(`${lang}: supported or switched on never reads as working; heard shows the count`, () => {
      const s = t(lang);
      const supported = radioCapText('supported', 0, s);
      const onOnly = radioCapText('on_unverified', 0, s);
      for (const x of [supported, onOnly]) for (const w of OLD_WORKING) expect([lang, x.includes(w)]).toEqual([lang, false]);
      expect(supported).toBe(s.rangeCapYes);
      expect(onOnly).toBe(s.rangeCapActive);
      expect(supported).not.toBe(onOnly);
      expect(radioCapText('heard', 4, s)).toBe(s.rangeCapHeard.replace('{count}', '4'));
      expect(s.rangeCapHeard).toContain('{count}');
      expect(radioCapText('unsupported', 0, s)).toBe(s.rangeCapNo);
      if (lang !== 'en') {
        expect([lang, s.rangeCapHeard === t('en').rangeCapHeard]).toEqual([lang, false]);
        expect([lang, s.rangeCapActive === t('en').rangeCapActive]).toEqual([lang, false]);
      }
    });
  }

  it('English wording', () => {
    const s = t('en');
    expect(s.rangeCapYes).toBe('Supported by this phone');
    expect(s.rangeCapActive).toBe('Switched on; no phone confirmed yet');
    expect(s.rangeCapHeard).toBe('Phones heard: {count}');
  });
});

describe('UI4: the screens use verified exchange, not the switch, for "heard"', () => {
  it('radio diagnostics: Long-range Bluetooth has no receive signal, Wi-Fi Aware uses phones heard', () => {
    const diag = read('app/(modals)/radio-diagnostics.tsx');
    expect(diag).not.toMatch(/active \? strings\.rangeCapActive/);
    expect(diag).toMatch(/capText\(caps\?\.bleCodedPhy, links\?\.bleCodedActive\)/);
    expect(diag).toMatch(/capText\(caps\?\.wifiAware, links\?\.wifiAwareActive, p2pMeshController\.phonesHeardOverWifiAware\(\)\)/);
    expect(diag).toMatch(/radioCapText\(radioCapState\(\{ supported, switchedOn, heardPhones \}\), heardPhones \?\? 0, strings\)/);
  });

  it('Network card: the Wi-Fi Aware cell shows phones heard, else switched on / off', () => {
    const card = read('src/components/mesh/NetworkCenterCard.tsx');
    expect(card).not.toMatch(/wifiAwareActive \? strings\.rangeCapActive/);
    expect(card).toMatch(/phonesHeardOverWifiAware\(\)/);
  });

  it('the bridge notes a phone only after a valid own-group frame arrived over Wi-Fi Aware', () => {
    const bridge = read('src/engines/P2PMeshBridge.ts');
    const i = bridge.indexOf("if (transport === 'wifi_aware') {");
    const macCheck = bridge.lastIndexOf('decoded.macValid', i);
    expect(macCheck).toBeGreaterThan(0);
    expect(bridge.slice(i, i + 400)).toMatch(/this\.awareHeard\.note\(String\(decoded\.senderId\), nowMs\);/);
    expect(bridge).toMatch(/phonesHeardOverWifiAware\(\): number \{\s*return this\.awareHeard\.count\(Date\.now\(\)\);/);
    expect(bridge).toMatch(/new CrowdPeerTracker\(256, RADIO_HEARD_WINDOW_MS\)/);
    expect(RADIO_HEARD_WINDOW_MS).toBe(120_000);
  });
});
