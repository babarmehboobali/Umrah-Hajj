/**
 * B3.4 task A (device D1): a Hajj volunteer gateway carried only its ACTIVE group. B heard A's message for group HjR3
 * over the LAN but uploaded nothing for 3 minutes while its open group was XApp, although its card read 'Helping
 * others now'. Help my groups covers every group the user holds the key for: a member's frame for another of the
 * user's groups is authenticated with that group's key and offered to the internet bridge as relayed own-group
 * traffic (the same consent, Stop All, battery and allowance gates). Frames of groups the user is not in are not.
 */
delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
(globalThis as any).__DEV__ = false;
const native = {
  isAvailable: () => true,
  startMesh: jest.fn(async () => ({ ok: true, errors: {} })),
  stopMesh: jest.fn(async () => {}),
  broadcastPayload: jest.fn(async () => 1),
  sendPayloadTo: jest.fn(async () => 1),
  noteEngineRunning: jest.fn(async () => {}),
  setWifiDirectEnabled: jest.fn(async () => ({ ok: true })),
  addBeaconListener: () => ({ remove: () => {} }),
  addPayloadListener: () => ({ remove: () => {} }),
  addPeerStateListener: () => ({ remove: () => {} }),
  addRadioErrorListener: () => ({ remove: () => {} }),
  addRadioStateListener: () => ({ remove: () => {} }),
  updateBeaconPayload: jest.fn(async () => {}),
  setDutyCycleMode: jest.fn(async () => {}),
  setCommunityRelayEnabled: jest.fn(async () => {}),
  getRadioState: jest.fn(async () => null),
  getLinks: jest.fn(async () => ({})),
};
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: native }), { virtual: true });
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('@noble/hashes/crypto', () => jest.requireActual('../node_modules/@noble/hashes/crypto.js'));
jest.mock('expo-battery', () => ({ getBatteryLevelAsync: jest.fn(async () => 0.8), getBatteryStateAsync: jest.fn(async () => 1), addBatteryLevelListener: jest.fn(() => ({ remove: jest.fn() })), addBatteryStateListener: jest.fn(() => ({ remove: jest.fn() })), BatteryState: { CHARGING: 2, FULL: 3 } }), { virtual: true });
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: false, isInternetReachable: false })), addNetworkStateListener: jest.fn(() => ({ remove: jest.fn() })) }), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }), { virtual: true });

import '../src/polyfills';
import { createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { makeFrame, wireBindingFor, WIRE_BINDING_KEY, type WireFrame } from '../src/mesh/MeshProtocol';
import { routingTagFor, utcDayIndex } from '../src/mesh/InternetBridge';
import { useAppStore } from '../src/store/useAppStore';
import { useMeshStore } from '../src/store/useMeshStore';
import { CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment, volunteerLedger } from '../src/mesh/relayAccounting/volunteerLedger';
import type { MeshGroup } from '../src/types';

const ctl = p2pMeshController as any;
let other: MeshGroup;
let active: MeshGroup;
const offers: Array<{ frame: WireFrame; source: string; opts: unknown }> = [];
let realBridge: unknown;

async function memberFrame(group: MeshGroup, from: number, ch: 'chat' | 'sos', id: string): Promise<WireFrame> {
  const body = { id, senderName: 'A', sentMs: Date.now(), text: 'hello', [WIRE_BINDING_KEY]: wireBindingFor(ch) };
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), group.groupKeyBase64, from);
  return { ...makeFrame(env.nonceHex, from, ch, env), rt: routingTagFor(group.groupKeyBase64, utcDayIndex(Date.now())) };
}

beforeAll(async () => {
  jest.useRealTimers();
  other = await createAndStartGroup('HjR3', {});
  active = await createAndStartGroup('XApp', {});
  expect(useMeshStore.getState().group?.groupId).toBe(active.groupId);
  expect(useMeshStore.getState().groups.some((g) => g.groupId === other.groupId)).toBe(true);
  resetVolunteerLedgerForTests();
  const l = await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined });
  l.giveConsent(CONNECTIVITY_CONSENT_VERSION);
  setVolunteerEnvironment({ netClass: 'cellular', batteryPct: 90, charging: false });
  realBridge = ctl.internetBridge;
  const fake: Record<string, unknown> = {
    isUsable: () => true,
    holdsFrame: () => false,
    offer: (frame: WireFrame, source: string, opts: unknown) => {
      offers.push({ frame, source, opts });
      return true;
    },
  };
  ctl.internetBridge = new Proxy(fake, { get: (t, k) => (k in t ? t[k as string] : () => undefined) });
});
afterAll(() => {
  ctl.internetBridge = realBridge;
  stopMeshSession();
});
beforeEach(() => {
  offers.length = 0;
  // B3.4: another member's SOS goes to the internet under Emergency relay (the Internet gateway covers the rest).
  useAppStore.setState({ helpMyGroupsEnabled: true, emergencyRelayEnabled: true });
  volunteerLedger()?.resume?.();
});

describe('Help my groups carries every group the user holds the key for', () => {
  it('a member\'s message for another of the user\'s groups (not the open one) is offered as relayed own-group traffic', async () => {
    const f = await memberFrame(other, 4242, 'chat', 'hjr3-msg-1');
    await ctl.processFrame(f, 'peerA', 'lan_udp');
    const o = offers.find((x) => x.frame.id === f.id);
    expect(o).toBeDefined();
    expect(o!.source).toBe('own');
    expect(o!.opts).toMatchObject({ relayed: true });
  });

  it('a member\'s SOS for another of the user\'s groups is offered too', async () => {
    const f = await memberFrame(other, 4243, 'sos', 'hjr3-sos-1');
    await ctl.processFrame(f, 'peerA', 'ble');
    expect(offers.some((x) => x.frame.id === f.id && x.source === 'own')).toBe(true);
  });

  it('the open group is still carried', async () => {
    const f = await memberFrame(active, 4244, 'chat', 'xapp-msg-1');
    await ctl.processFrame(f, 'peerB', 'lan_udp');
    expect(offers.some((x) => x.frame.id === f.id && x.source === 'own')).toBe(true);
  });

  it('a group the user is not in is never offered as own-group traffic', async () => {
    const stranger: MeshGroup = { ...other, groupId: 'stranger', groupKeyBase64: 'QUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUFBQUE=' };
    const f = await memberFrame(stranger, 4245, 'chat', 'stranger-1');
    await ctl.processFrame(f, 'peerC', 'lan_udp');
    expect(offers.some((x) => x.frame.id === f.id && x.source === 'own')).toBe(false);
  });

  it('a frame whose routing tag names another of the user\'s groups but is sealed under another key is not offered', async () => {
    const stranger: MeshGroup = { ...other, groupId: 'stranger', groupKeyBase64: 'QkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkJCQkI=' };
    const forged = { ...(await memberFrame(stranger, 4246, 'chat', 'forged-1')), rt: routingTagFor(other.groupKeyBase64, utcDayIndex(Date.now())) };
    await ctl.processFrame(forged, 'peerC', 'lan_udp');
    expect(offers.some((x) => x.frame.id === forged.id)).toBe(false);
  });

  it('with Help my groups off, another group\'s member frame is not offered', async () => {
    useAppStore.setState({ helpMyGroupsEnabled: false });
    const f = await memberFrame(other, 4247, 'chat', 'hjr3-msg-2');
    await ctl.processFrame(f, 'peerA', 'lan_udp');
    expect(offers.some((x) => x.frame.id === f.id)).toBe(false);
  });

  it('a frame for another of the user\'s groups that came from the internet is not uploaded again', async () => {
    const f = await memberFrame(other, 4248, 'chat', 'hjr3-msg-3');
    await ctl.processFrame(f, undefined, 'internet');
    expect(offers.some((x) => x.frame.id === f.id)).toBe(false);
  });
});
