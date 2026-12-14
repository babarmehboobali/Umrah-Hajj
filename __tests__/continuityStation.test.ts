/**
 * §99 step 3, useAppStore / P2PMeshBridge sequencing tasks for Hajj (ports from RoamMesh, test from hypermesh300):
 * A8 (U006, "port continuity"): Hajj had no continuity mode. continuity.ts (bulkAllowed, stationActive), a persisted
 *    continuityMode (default OFF) and a Settings > Battery toggle are ported. In Hajj the only bulk lane is the group
 *    video/document stream (RichChatEngine), so outgoing streams there wait while continuity is on, while an SOS is
 *    active, or below 15 % battery with the battery saver on. Text, voice notes, photos, location and SOS are never
 *    affected (they do not use that lane). A message whose stream waited can be streamed later on request.
 * A10 (U054): powered relay station. A persisted stationMode (default OFF) raises the radio duty cycle to maximum range
 *    only while the phone is charging AND community relay and Smart Courier are on (both need the B3.1 consent). Hajj
 *    has no age model (no Kid mode), so the adult gate RoamMesh applies is always met here. It never enables relaying
 *    or changes its permissions.
 */
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));
import * as fs from 'fs';
import * as path from 'path';
import { bulkAllowed, mediaBridgeAttempt, stationActive } from '@/features/hypermesh/continuity';
import { useAppStore } from '@/store/useAppStore';
import { step3Strings } from '@/i18n/step3Strings';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
type Persist = { partialize: (s: any) => any; merge: (p: unknown, c: unknown) => any };
const opts = (): Persist => (useAppStore as any).persist.getOptions();

describe('A8: continuity (hypermesh300 port)', () => {
  it('continuity, low battery with saver, and SOS defer bulk only', () => {
    const x = { continuity: false, sos: false, batteryPct: 80, saver: true };
    expect(bulkAllowed(x)).toBe(true);
    expect(bulkAllowed({ ...x, sos: true })).toBe(false);
    expect(bulkAllowed({ ...x, continuity: true })).toBe(false);
    expect(bulkAllowed({ ...x, batteryPct: 14 })).toBe(false);
    expect(bulkAllowed({ ...x, batteryPct: 14, saver: false })).toBe(true);
    expect(bulkAllowed({ ...x, batteryPct: Number.NaN })).toBe(true);
    expect(mediaBridgeAttempt(1, 1)).toBe(0);
    expect(mediaBridgeAttempt(1, 3)).toBe(1);
    expect(mediaBridgeAttempt(0, 1)).toBe(1);
  });
  it('continuityMode is off by default and persisted', () => {
    expect(useAppStore.getState().continuityMode).toBe(false);
    useAppStore.getState().setContinuityMode(true);
    expect(opts().partialize(useAppStore.getState()).continuityMode).toBe(true);
    useAppStore.getState().setContinuityMode(false);
  });
  it('the group bulk stream (videos, documents) checks bulkAllowed before streaming; nothing else is gated', () => {
    const rich = read('src/engines/RichChatEngine.ts');
    const fn = rich.slice(rich.indexOf('private async streamChunks('), rich.indexOf('async requestBulk('));
    expect(fn).toMatch(/if \(!bulkStreamAllowed\(\)\) return;/);
    expect(rich).toMatch(/bulkAllowed\(\{ continuity: app\.continuityMode === true, sos: /);
    expect(read('src/engines/P2PMeshBridge.ts')).not.toMatch(/bulkAllowed/); // text / SOS path untouched
  });
  it('Settings > Battery has the toggle', () => {
    const settings = read('app/(modals)/settings.tsx');
    const battery = settings.slice(settings.indexOf("sec === 'battery'"), settings.indexOf("sec === 'storage'"));
    expect(battery).toMatch(/value=\{app\.continuityMode === true\}/);
    expect(battery).toMatch(/continuityTitle/);
  });
});

describe('A10: powered relay station', () => {
  it('cannot bypass power or either relay consent (hypermesh300)', () => {
    const x = { enabled: true, charging: true, adult: true, communityRelay: true, courier: true };
    expect(stationActive(x)).toBe(true);
    for (const k of Object.keys(x) as (keyof typeof x)[]) expect(stationActive({ ...x, [k]: false })).toBe(false);
  });
  it('stationMode is off by default and persisted', () => {
    expect(useAppStore.getState().stationMode).toBe(false);
    useAppStore.getState().setStationMode(true);
    expect(opts().partialize(useAppStore.getState()).stationMode).toBe(true);
    useAppStore.getState().setStationMode(false);
  });
  it('the mesh controller raises the duty cycle only while the station is active, and re-checks on every input change', () => {
    const src = read('src/engines/P2PMeshBridge.ts');
    expect(src).toMatch(/private poweredStation\(\): boolean \{[^}]*stationActive\(\{ enabled: app\.stationMode === true, charging: this\.localCharging, adult: true, communityRelay: this\.communityRelayEnabled, courier: app\.friendCourierRelayEnabled === true \}\)/s);
    const duty = src.slice(src.indexOf('private applyDutyCycle('), src.indexOf('private applyDutyCycle(') + 600);
    expect(duty).toMatch(/maxRangeEnabled: this\.maxRangeEnabled \|\| this\.poweredStation\(\),/);
    expect(src).toMatch(/next\.stationMode !== prev\.stationMode \|\| next\.friendCourierRelayEnabled !== prev\.friendCourierRelayEnabled/);
    const relay = src.slice(src.indexOf('setCommunityRelay(enabled: boolean, keepHeld = false) {'), src.indexOf('setCommunityRelay(enabled: boolean, keepHeld = false) {') + 1800); // B3.4: the method grew (relay controls; DF-2 keepHeld)
    expect(relay).toMatch(/this\.refreshStationPolicy\(\);/);
  });
  it('Settings > Connections has the toggle with a confirmation; it needs relay and courier on', () => {
    const settings = read('app/(modals)/settings.tsx');
    expect(settings).toMatch(/value=\{app\.stationMode === true\}/);
    expect(settings).toMatch(/stationConfirm/);
  });
});

describe('A8/A10 strings en/ar/ur', () => {
  it('present and translated', () => {
    const en = step3Strings('en');
    for (const l of ['ar', 'ur']) {
      const s = step3Strings(l);
      for (const k of ['continuityTitle', 'continuityDesc', 'stationTitle', 'stationDesc', 'stationNeedsRelay', 'stationConfirm', 'stationConfirmYes', 'cancel'] as const) {
        expect([l, k, s[k] !== en[k] && s[k].length > 1]).toEqual([l, k, true]);
      }
    }
    expect(en.continuityDesc).toMatch(/SOS/);
    expect(en.stationDesc).toMatch(/charging/);
  });
});
