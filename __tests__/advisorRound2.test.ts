/**
 * §99 step 3 round 2 (Hajj parity with RoamMesh 66f6eb3):
 * 1. [DEVICE FAIL] A12: 'Internet bridge not connected' never showed while Bluetooth was off. AdvisorCard shows two
 *    items and bridge_unavailable came after bluetooth_off / permissions / nobody_in_range. It now follows the radio
 *    blockers, and the card never cuts it off (visibleAdvice).
 * 2. [REVIEW hajj low] relay_off: with relay opt-in, the 'Relay is off' info showed on every fresh install and after
 *    'Not now', and 'all_good' could never appear. The tip is now a dismissible info after everything else, never
 *    hides 'all_good', and is never shown again after 'Not now', the keep question's 'Keep it off', switching relay
 *    off, or dismissing it (persisted).
 */
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: {} }), { virtual: true });
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: { lastDeniedPermissions: [], setCommunityRelay: jest.fn(), applyCourierConsent: jest.fn(), isRelayOnly: () => false } }));
jest.mock('expo-battery', () => ({ BatteryState: { UNKNOWN: 0, UNPLUGGED: 1, CHARGING: 2, FULL: 3 } }), { virtual: true });
import * as fs from 'fs';
import * as path from 'path';
import { advise, pillAdvice, visibleAdvice, type AdvisorInput } from '@/features/comms/commEngine';
import { advisorStrings } from '@/features/comms/advisorStrings';
import { useAppStore } from '@/store/useAppStore';

const base: AdvisorInput = { bluetoothOn: true, bluetoothPresent: true, locationOn: true, deniedPermissions: [], livePhones: 2, relayEnabled: true, queued: 0, survival: false, batterySaver: true, bridgeEnabled: false, bridgeOnline: false };
const read = (f: string) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8');

describe('A12: bridge_unavailable is visible with Bluetooth off', () => {
  it('device case: Bluetooth off, nobody in range, bridge down with a queued message', () => {
    const advice = advise({ ...base, bluetoothOn: false, livePhones: 0, queued: 1, bridgeEnabled: true });
    expect(advice.map((a) => a.id).slice(0, 2)).toEqual(['bluetooth_off', 'bridge_unavailable']);
    expect(visibleAdvice(advice, 2).map((a) => a.id)).toContain('bridge_unavailable');
  });
  it('even behind permissions + Bluetooth, the card keeps it in its last slot', () => {
    const advice = advise({ ...base, deniedPermissions: ['BLUETOOTH_SCAN'], bluetoothOn: false, livePhones: 0, queued: 1, bridgeEnabled: true });
    expect(visibleAdvice(advice, 2).map((a) => a.id)).toEqual(['permissions', 'bridge_unavailable']);
    expect(visibleAdvice(advice, 1).map((a) => a.id)).toEqual(['bridge_unavailable']);
  });
  it('the card uses visibleAdvice, not a plain slice', () => {
    const card = read('src/components/mesh/AdvisorCard.tsx');
    expect(card).toMatch(/const shown = visibleAdvice\(advice, max\);/);
    expect(card).not.toMatch(/advice\.slice\(0, max\)/);
  });
});

describe('relay_off: an opt-in tip, never a permanent nudge', () => {
  it('all radios and peers fine with relay off: all_good appears, the tip follows as a dismissible info', () => {
    const advice = advise({ ...base, relayEnabled: false });
    expect(advice.map((a) => a.id)).toEqual(['all_good', 'relay_off']);
    expect(advice[1]).toMatchObject({ severity: 'info', dismissible: true });
    expect(pillAdvice(advice)).toBeNull();
  });
  it('after the user declined or dismissed, it is never suggested again', () => {
    expect(advise({ ...base, relayEnabled: false, relayAdviceDismissed: true }).map((a) => a.id)).toEqual(['all_good']);
  });
  it('the dismissal is persisted and set by Not now, Keep it off, switching relay off and the close button', () => {
    useAppStore.setState({ relayAdviceDismissed: false } as never);
    expect(useAppStore.getState().relayAdviceDismissed).toBe(false);
    useAppStore.getState().setRelayAdviceDismissed(true);
    const opts = (useAppStore as unknown as { persist: { getOptions: () => { partialize: (s: unknown) => Record<string, unknown> } } }).persist.getOptions();
    expect(opts.partialize(useAppStore.getState()).relayAdviceDismissed).toBe(true);
    useAppStore.setState({ relayAdviceDismissed: false, relayKeepPending: { community: true, courier: false } } as never);
    useAppStore.getState().resolveRelayKeep(false);
    expect(useAppStore.getState().relayAdviceDismissed).toBe(true);
    useAppStore.setState({ relayAdviceDismissed: false, relayKeepPending: { community: true, courier: false } } as never);
    useAppStore.getState().resolveRelayKeep(true); // keeping relay on is not a refusal
    expect(useAppStore.getState().relayAdviceDismissed).toBe(false);
    const sheet = read('src/components/mesh/RelayConsentSheet.tsx');
    // B3.2: 'Not now' on the consent screen opened from Settings / the notice is an answer for the relay tip; on the
    // first-time screen it declines (declineConnectivity also sets the dismissal).
    expect(sheet).toMatch(/else useAppStore\.getState\(\)\.setRelayAdviceDismissed\(true\);[^\n]*\n\s*onClose\(false\);/);
    useAppStore.getState().declineConnectivity();
    expect(useAppStore.getState().relayAdviceDismissed).toBe(true);
    const session = read('src/engines/MeshSession.ts');
    expect(session).toMatch(/if \(!requested\) useAppStore\.getState\(\)\.setRelayAdviceDismissed\(true\);/);
    const status = read('app/(modals)/connection-status.tsx');
    expect(status).toMatch(/onDismiss=\{\(id\) => \{ if \(id === 'relay_off'\) useAppStore\.getState\(\)\.setRelayAdviceDismissed\(true\); \}\}/);
    expect(read('src/features/comms/useCommAdvice.ts')).toMatch(/relayAdviceDismissed/);
  });
  it('the close button has an en/ar/ur label', () => {
    expect(advisorStrings('en').dismiss).toMatch(/Dismiss/);
    expect(advisorStrings('ar').dismiss).toMatch(/[؀-ۿ]/);
    expect(advisorStrings('ur').dismiss).toMatch(/[؀-ۿ]/);
  });
});
