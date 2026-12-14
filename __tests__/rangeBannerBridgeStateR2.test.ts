/**
 * Step 3 round 2 review (Hajj low, RangeNoticeBanner.tsx:70): the range banner said 'The internet bridge is on' from
 * the stored switch alone, with `bridgeAllowed` hard-coded to true. In the flag-off release (INTERNET_BRIDGE_SECURITY_HOLD
 * and no device-qa bridge) the bridge never runs, yet the switch defaults to on, so the banner claimed the bridge was on.
 * The banner (and the Network centre card, which had the same hard-coded line) now show the bridge as on only when the
 * user's switch is on AND this build may run it (meshInternetBridgePermitted).
 */
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
import * as fs from 'fs';
import * as path from 'path';
import { bridgeShownOn, bridgePermittedBy, meshInternetBridgePermitted } from '@/config/bridge';
import { connectivityStrings, rangeNoticeIntroFor } from '@/i18n/connectivityStrings';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('range banner follows the real bridge state and setting (round 2 review)', () => {
  it('bridgeShownOn: on only when the switch is on and the build may run the bridge', () => {
    expect(bridgeShownOn(true, true)).toBe(true);
    expect(bridgeShownOn(true, false)).toBe(false);
    expect(bridgeShownOn(false, true)).toBe(false);
    expect(bridgeShownOn(false, false)).toBe(false);
  });

  it('a release build (hold on, no device-qa bridge) is not permitted, so the flag-off banner says the bridge is off', () => {
    expect(bridgePermittedBy(true, null)).toBe(false);
    expect(meshInternetBridgePermitted()).toBe(false); // jest = no EXPO_PUBLIC_SMARTPATH_BRIDGE, like the release
    const on = bridgeShownOn(true, meshInternetBridgePermitted());
    for (const lang of ['en', 'ar', 'ur']) {
      const cs = connectivityStrings(lang);
      expect(rangeNoticeIntroFor(cs, on, false)).toContain(cs.rangeBridgeOff);
      expect(rangeNoticeIntroFor(cs, on, false)).not.toContain(cs.rangeBridgeOn);
    }
  });

  it('the banner reads the build permission, never a hard-coded bridgeAllowed = true', () => {
    const banner = read('src/components/mesh/RangeNoticeBanner.tsx');
    expect(banner).not.toMatch(/bridgeAllowed\s*=\s*true/);
    expect(banner).toMatch(/const bridgeAllowed = meshInternetBridgePermitted\(\);/);
    expect(banner).toMatch(/const bridgeLive = bridgeShownOn\(bridgeOn, bridgeAllowed\);/);
    // The step-3 intro ('the bridge is on ...') only while the bridge really is on and relay is off.
    expect(banner).toMatch(/bridgeLive && !relayOn \? s3\.rangeNoticeIntro : rangeNoticeIntroFor\(cs, bridgeLive, relayOn\)/); // B3.4: relayOn = any of the four relay controls
    expect(banner).toMatch(/value: bridgeLive, disabled: !bridgeAllowed/);
  });

  it('the Network centre card shows the bridge state the same way', () => {
    const card = read('src/components/mesh/NetworkCenterCard.tsx');
    expect(card).not.toMatch(/bridgeAllowed\s*=\s*true/);
    expect(card).toMatch(/const bridgeEffective = bridgeShownOn\(bridgeOn, meshInternetBridgePermitted\(\)\);/);
  });
});
