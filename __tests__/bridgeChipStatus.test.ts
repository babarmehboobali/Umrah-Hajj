/**
 * Stage 1 honest status: "Nearby chat on · No phones connected" while the internet bridge carried the messages (and the
 * same text with no internet at all). The chip now names the bridge state in builds that run the bridge.
 */
import * as fs from 'fs';
import * as path from 'path';
import { bridgeChipState, bridgeChipStrings, withBridgeState } from '@/features/status/bridgeChipStatus';

const BASE = 'Nearby chat on · No phones connected';

describe('Stage 1: the chats chip says what the internet bridge is doing', () => {
  it('bridge online / connecting / no internet are named; other states add nothing', () => {
    expect(withBridgeState(BASE, 'online', 'en')).toBe(`${BASE} · Internet bridge on`);
    expect(withBridgeState(BASE, 'connecting', 'en')).toBe(`${BASE} · Internet bridge connecting…`);
    expect(withBridgeState(BASE, 'no_internet', 'en')).toBe(`${BASE} · No internet`);
    for (const st of ['off', 'not_configured', 'paused_battery', 'paused_data', 'needs_upgrade', null, undefined] as const) {
      expect(bridgeChipState(st)).toBeNull();
      expect(withBridgeState(BASE, st, 'en')).toBe(BASE); // release builds (bridge held: not_configured) look as before
    }
  });

  it('Arabic and Urdu are written out; other languages fall back to English', () => {
    expect(bridgeChipStrings('ar').online).toBe('جسر الإنترنت يعمل');
    expect(bridgeChipStrings('ur').online).toBe('انٹرنیٹ برج آن ہے');
    for (const lang of ['ar', 'ur']) {
      const s = bridgeChipStrings(lang);
      for (const v of [s.online, s.connecting, s.noInternet]) expect(v).not.toMatch(/[A-Za-z]/);
    }
    expect(bridgeChipStrings('fr')).toEqual(bridgeChipStrings('en'));
  });

  it('StatusBanner uses it with the live bridge status', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/components/StatusBanner.tsx'), 'utf8');
    expect(src).toMatch(/useMeshLinkStore\(\(s\) => s\.bridgeStats\?\.status/);
    expect(src).toMatch(/withBridgeState\(/);
  });
});
