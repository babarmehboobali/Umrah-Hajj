/**
 * §99 step 3, A12 (U038, port of RoamMesh 2e5a670): the Hajj advisor said nothing when the internet bridge was switched
 * on but could not reach the server while messages waited, and its header still said the bridge is "held off" in Hajj
 * (stale since Hajj has InternetBridge.ts). advise() now warns 'bridge_unavailable' with the count and an action to the
 * bridge settings. The bridge counts as "on" only when this build may run it (release builds keep the security hold, so
 * they never show it) and the user did not pause it on purpose (paused_data / paused_battery have their own UI).
 */
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: {} }), { virtual: true });
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { lastDeniedPermissions: [] } }));
jest.mock('expo-battery', () => ({ BatteryState: { UNKNOWN: 0, UNPLUGGED: 1, CHARGING: 2, FULL: 3 } }), { virtual: true });
import * as fs from 'fs';
import * as path from 'path';
import { advise, adviceTarget, type AdvisorInput } from '@/features/comms/commEngine';
import { advisorStrings } from '@/features/comms/advisorStrings';
import { bridgeAdvisorState } from '@/features/comms/commContext';

const base: AdvisorInput = { bluetoothOn: true, bluetoothPresent: true, locationOn: true, deniedPermissions: [], livePhones: 2, relayEnabled: true, queued: 0, survival: false, batterySaver: true, bridgeEnabled: false, bridgeOnline: false };

describe('A12: bridge_unavailable', () => {
  it('bridge on, offline, messages waiting: a warning with the count, opening the bridge settings', () => {
    const a = advise({ ...base, bridgeEnabled: true, bridgeOnline: false, queued: 3 }).find((x) => x.id === 'bridge_unavailable');
    expect(a).toEqual({ id: 'bridge_unavailable', severity: 'warning', action: 'bridge_settings', count: 3 });
    expect(adviceTarget('bridge_settings')).toEqual({ kind: 'route', pathname: '/(modals)/settings', params: { section: 'connections' } });
  });
  it('not shown when nothing waits, the bridge is online, or it is off', () => {
    const ids = (i: Partial<AdvisorInput>) => advise({ ...base, ...i }).map((x) => x.id);
    expect(ids({ bridgeEnabled: true, bridgeOnline: false, queued: 0 })).not.toContain('bridge_unavailable');
    expect(ids({ bridgeEnabled: true, bridgeOnline: true, queued: 4 })).not.toContain('bridge_unavailable');
    expect(ids({ bridgeEnabled: false, bridgeOnline: false, queued: 4 })).not.toContain('bridge_unavailable');
  });
  // Round 2 (device A12): right after the radio blockers (so it stays visible with Bluetooth off), before relay-off.
  it('comes before nobody-in-range and before relay-off', () => {
    const ids = advise({ ...base, livePhones: 0, queued: 2, bridgeEnabled: true, relayEnabled: false }).map((x) => x.id);
    expect(ids).toEqual(['bridge_unavailable', 'nobody_in_range_queued', 'relay_off']);
  });
});

describe('A12: what counts as "bridge on" for the advisor', () => {
  it('needs the user setting and a running bridge; the security hold (not_configured) and deliberate pauses never count', () => {
    expect(bridgeAdvisorState('connecting', true)).toEqual({ bridgeEnabled: true, bridgeOnline: false });
    expect(bridgeAdvisorState('no_internet', true)).toEqual({ bridgeEnabled: true, bridgeOnline: false });
    expect(bridgeAdvisorState('online', true)).toEqual({ bridgeEnabled: true, bridgeOnline: true });
    expect(bridgeAdvisorState('connecting', false).bridgeEnabled).toBe(false); // switched off by the user
    for (const s of ['off', 'not_configured', 'paused_data', 'paused_battery'] as const) expect(bridgeAdvisorState(s, true).bridgeEnabled).toBe(false);
    expect(bridgeAdvisorState(undefined, true).bridgeEnabled).toBe(false);
    // release builds: the hold gives the mesh bridge no key, so it reports not_configured (P2PMeshBridge)
    expect(fs.readFileSync(path.join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8')).toMatch(/const meshBridgeKey = bridgePermitted && /);
  });
});

describe('A12: strings and the stale header', () => {
  it('en/ar/ur title, body with the count and the action label', () => {
    for (const l of ['en', 'ar', 'ur']) {
      const s = advisorStrings(l);
      expect(s.items.bridge_unavailable.title.length).toBeGreaterThan(5);
      expect(s.items.bridge_unavailable.body(4)).toContain('4');
      expect(s.actions.bridge_settings.length).toBeGreaterThan(3);
    }
    expect(advisorStrings('en').items.bridge_unavailable.body(1)).toContain('1 message is');
    expect(advisorStrings('ar').items.bridge_unavailable.title).toMatch(/[؀-ۿ]/);
    expect(advisorStrings('ur').actions.bridge_settings).toMatch(/[؀-ۿ]/);
  });
  it('the header no longer says the bridge is held off in Hajj; both advisor inputs carry the bridge state', () => {
    const engine = fs.readFileSync(path.join(__dirname, '..', 'src/features/comms/commEngine.ts'), 'utf8');
    expect(engine).not.toMatch(/bridge is held off/);
    const ctx = fs.readFileSync(path.join(__dirname, '..', 'src/features/comms/commContext.ts'), 'utf8');
    expect(ctx).toMatch(/bridgeStats\?\.status/);
    const hook = fs.readFileSync(path.join(__dirname, '..', 'src/features/comms/useCommAdvice.ts'), 'utf8');
    expect(hook).toMatch(/bridgeStats\?\.status/);
  });
});
