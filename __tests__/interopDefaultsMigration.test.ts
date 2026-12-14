/**
 * Relay audit H2 (RELAY_TECHNOLOGY_STATUS_REPORT.md section 6), replacing the v11.4.1 (t258u) default-ON model:
 * BitChat BLE, the BitChat tunnel and Nostr stay OFF until consent. A fresh install starts with every linked network
 * OFF; existing installs (silently ON by default or by the one-time v11.4.1 migration) are NOT silently ON after the
 * update: they are switched off and proposed on the B3.2 consent screen, where an explicit OFF they chose is kept.
 */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n) }));
import { DEFAULT_INTEROP_FLAGS, ALL_ON_INTEROP_FLAGS, ALL_OFF_INTEROP_FLAGS, LINKED_NETWORKS, networkActive, withNetwork, HARDWARE_NETWORKS, parseInteropFlags, bitchatActive } from '@/interop/flags';
import { useInteropStore, interopPreset } from '@/interop/useInteropStore';
import * as fs from 'fs';
import * as path from 'path';

type Merge = (p: unknown, c: unknown) => any;
const merge = (): Merge => (useInteropStore as any).persist.getOptions().merge;
const initial = useInteropStore.getState();
afterEach(() => useInteropStore.setState(initial, true));

describe('H2: linked networks are OFF until consent', () => {
  it('the shipped default has the master switch and every network OFF, tunnel off', () => {
    expect(DEFAULT_INTEROP_FLAGS.enabled).toBe(false);
    for (const n of LINKED_NETWORKS) expect(networkActive(DEFAULT_INTEROP_FLAGS, n)).toBe(false);
    expect(DEFAULT_INTEROP_FLAGS.bitchat.tunnel).toBe(false);
    expect(parseInteropFlags(undefined).enabled).toBe(false);
    expect(parseInteropFlags(null).bitchat.tunnel).toBe(false);
  });

  it('a fresh install store is OFF and proposes BitChat, the tunnel and Nostr ON on the consent screen', () => {
    const s = useInteropStore.getState();
    expect(bitchatActive(s.flags)).toBe(false);
    expect(networkActive(s.flags, 'nostr')).toBe(false);
    expect(interopPreset(s)).toEqual({ bitchat: true, bitchatTunnel: true, nostr: true });
    expect(merge()(undefined, s).flags.enabled).toBe(false);
  });

  it('an existing install (v11.4.1 default-ON or migrated ON) is switched OFF, not silently ON', () => {
    const m = merge()({ flags: ALL_ON_INTEROP_FLAGS, migratedOnByDefault: true }, useInteropStore.getState());
    expect(m.flags.enabled).toBe(false);
    for (const n of LINKED_NETWORKS) expect(networkActive(m.flags, n)).toBe(false);
    expect(interopPreset(m)).toEqual({ bitchat: true, bitchatTunnel: true, nostr: true });
    const old = merge()({ flags: ALL_OFF_INTEROP_FLAGS }, useInteropStore.getState());
    expect(old.flags.enabled).toBe(false);
  });

  it('an explicit OFF chosen in the older version is kept as the proposal', () => {
    const userOff = { ...withNetwork(ALL_ON_INTEROP_FLAGS as never, 'bitchat', false), nostr: { enabled: false } };
    const m = merge()({ flags: userOff, migratedOnByDefault: true }, useInteropStore.getState());
    expect(interopPreset(m)).toEqual({ bitchat: false, bitchatTunnel: false, nostr: false });
    const masterOff = merge()({ flags: { ...ALL_ON_INTEROP_FLAGS, enabled: false }, migratedOnByDefault: true }, useInteropStore.getState());
    expect(interopPreset(masterOff)).toEqual({ bitchat: false, bitchatTunnel: false, nostr: false });
  });

  it('after consent the choices persist across restarts and updates', () => {
    useInteropStore.getState().applyConsentChoices({ bitchat: true, bitchatTunnel: false, nostr: true });
    const s = useInteropStore.getState();
    expect(bitchatActive(s.flags)).toBe(true);
    expect(s.flags.bitchat.tunnel).toBe(false);
    expect(networkActive(s.flags, 'nostr')).toBe(true);
    expect(networkActive(s.flags, 'telegram')).toBe(false);
    const saved = (useInteropStore as any).persist.getOptions().partialize(s);
    const back = merge()(JSON.parse(JSON.stringify(saved)), initial);
    expect(bitchatActive(back.flags)).toBe(true);
    expect(networkActive(back.flags, 'nostr')).toBe(true);
    expect(back.flags.bitchat.tunnel).toBe(false);
  });

  it('declining or withdrawing switches all three off', () => {
    useInteropStore.getState().applyConsentChoices({ bitchat: true, bitchatTunnel: true, nostr: true });
    useInteropStore.getState().applyConsentChoices({ bitchat: false, bitchatTunnel: false, nostr: false });
    expect(useInteropStore.getState().flags.enabled).toBe(false);
  });

  it('hardware networks can never activate, even from the all-ON helper', () => {
    for (const n of HARDWARE_NETWORKS) expect(networkActive(ALL_ON_INTEROP_FLAGS, n)).toBe(false);
  });

  it('the flags file no longer ships ON and the store has no ON migration', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/interop/useInteropStore.ts'), 'utf8');
    expect(src).not.toMatch(/allNetworksOn\(parsed\)/);
  });
});
