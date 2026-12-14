/**
 * Port of RoamMesh 5.1 / 01B R6 to Hajj (GAP_ANALYSIS P4): a friend's DMs and receipts ride the public channel and were
 * charged to the anonymous per-neighbour budget (30 / min). On a busy link that budget fills and the friend's frames
 * were dropped like spam. Now, when the public budget refuses, a friend DM / receipt ADDRESSED TO THIS PHONE gets a
 * separate bounded lane (60 / min per neighbour, 120 / min global); it is delivered locally and never relayed.
 * Receive-side only: nothing on the wire changes. Driven through the real receive path (P2PMeshBridge.processFrame).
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
import { makeFrame, type WireFrame } from '../src/mesh/MeshProtocol';
import { nearbyChannelKeyBase64 } from '../src/mesh/reservedGroupKey';
import { FRIEND_LANE_LIMIT, FriendLaneGuard, PUBLIC_INGRESS_LIMIT, PublicIngressGuard, isFriendTrafficTo } from '../src/features/nearby/nearbyPolicy';

const ctl = p2pMeshController as any;
const PUB = nearbyChannelKeyBase64();
const ME = 'HUR-ME-0001';
const got: Array<Record<string, unknown>> = [];
let nextSender = 20_000;

async function publicFrame(body: Record<string, unknown>, ttl = 3): Promise<WireFrame> {
  const sender = nextSender++;
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), PUB, sender);
  return { ...makeFrame(env.nonceHex, sender, 'chat', env), ttl };
}
const stranger = (i: number) => ({ pub: 1, pr: 1, n: `s${i}` });
const friendDm = (id: string, to = ME) => ({ pub: 1, fdm: 1, to, from: 'HUR-FRIEND-01', fm: 7, id, ts: Date.now(), s: { c: 'x' } });
const friendReceipt = (id: string) => ({ pub: 1, fdr: 1, to: ME, from: 'HUR-FRIEND-01', fm: 7, id, s: { c: 'y' } });

beforeAll(async () => {
  jest.useRealTimers();
  await createAndStartGroup('Lane', {});
  ctl.profile = { ...ctl.profile, userId: ME };
  ctl.setPublicChannel({ keyBase64: PUB, onBody: (raw: Record<string, unknown>) => got.push(raw) });
});
afterAll(() => stopMeshSession());

describe('friend lane — policy (port of RoamMesh 01B R6)', () => {
  it('only a friend DM or receipt addressed to ME qualifies (shape check, nothing opened)', () => {
    expect(isFriendTrafficTo({ pub: 1, fdm: 1, to: 'HUR-ME', from: 'HUR-A' }, 'HUR-ME')).toBe(true);
    expect(isFriendTrafficTo({ pub: 1, fdr: 1, to: 'HUR-ME', from: 'HUR-A' }, 'HUR-ME')).toBe(true);
    expect(isFriendTrafficTo({ pub: 1, fdm: 1, to: 'HUR-OTHER', from: 'HUR-A' }, 'HUR-ME')).toBe(false);
    expect(isFriendTrafficTo({ pub: 1, fdm: 1, to: 'HUR-ME', from: 'HUR-ME' }, 'HUR-ME')).toBe(false);
    expect(isFriendTrafficTo({ pub: 1, fr: 'req', to: 'HUR-ME', from: 'HUR-A' }, 'HUR-ME')).toBe(false); // requests stay public
    expect(isFriendTrafficTo({ text: 'hi' }, 'HUR-ME')).toBe(false);
    expect(isFriendTrafficTo([{ fdm: 1 }], 'HUR-ME')).toBe(false);
    expect(isFriendTrafficTo({ pub: 1, fdm: 1, to: 'HUR-ME', from: 'HUR-A' }, '')).toBe(false);
  });

  it('the lane is bounded per neighbour and globally, separately from the public budget', () => {
    const pub = new PublicIngressGuard();
    const lane = new FriendLaneGuard();
    const now = 5_000_000;
    let pubOk = 0;
    for (let i = 0; i < 100; i++) if (pub.accept('10.0.2.15', 1000 + i, now)) pubOk++;
    expect(pubOk).toBe(PUBLIC_INGRESS_LIMIT.perNeighbourPerMinute);
    let laneOk = 0;
    for (let i = 0; i < 100; i++) if (lane.accept('10.0.2.15', now)) laneOk++;
    expect(laneOk).toBe(FRIEND_LANE_LIMIT.perNeighbourPerMinute);
    let other = 0;
    for (let i = 0; i < 100; i++) if (lane.accept('10.0.2.16', now)) other++;
    expect(other).toBe(FRIEND_LANE_LIMIT.globalPerMinute - FRIEND_LANE_LIMIT.perNeighbourPerMinute);
    expect(lane.accept('10.0.2.17', now + 61_000)).toBe(true);
  });
});

describe('friend lane — real receive path', () => {
  it('a busy link exhausts the public budget, yet a friend DM and receipt to ME still arrive and are not relayed', async () => {
    const relaySpy = jest.spyOn(ctl, 'scheduleRelay');
    for (let i = 0; i < PUBLIC_INGRESS_LIMIT.perNeighbourPerMinute + 5; i++) await ctl.processFrame(await publicFrame(stranger(i)), 'busyLink', 'ble');
    const strangersShown = got.filter((b) => b.pr === 1).length;
    expect(strangersShown).toBeLessThanOrEqual(PUBLIC_INGRESS_LIMIT.perNeighbourPerMinute);
    // The public budget of that link now refuses everything…
    await ctl.processFrame(await publicFrame(stranger(999)), 'busyLink', 'ble');
    expect(got.filter((b) => b.pr === 1)).toHaveLength(strangersShown);
    // …but the friend's frames addressed to this phone get through, once each, and are never relayed.
    relaySpy.mockClear();
    const dm = await publicFrame(friendDm('dm-lane-1'));
    await ctl.processFrame(dm, 'busyLink', 'ble');
    await ctl.processFrame({ ...dm }, 'busyLink', 'ble'); // the same frame again
    await ctl.processFrame(await publicFrame(friendReceipt('rc-lane-1')), 'busyLink', 'ble');
    expect(got.filter((b) => b.id === 'dm-lane-1')).toHaveLength(1);
    expect(got.filter((b) => b.id === 'rc-lane-1')).toHaveLength(1);
    expect(relaySpy).not.toHaveBeenCalled();
    // A friend DM for someone else stays refused (it is not ours; the public budget decides, as before).
    await ctl.processFrame(await publicFrame(friendDm('dm-other', 'HUR-SOMEONE-ELSE')), 'busyLink', 'ble');
    expect(got.some((b) => b.id === 'dm-other')).toBe(false);
    relaySpy.mockRestore();
  });

  it('a flood of spoofed "to me" frames on one link is capped by the lane', async () => {
    for (let i = 0; i < PUBLIC_INGRESS_LIMIT.perNeighbourPerMinute; i++) await ctl.processFrame(await publicFrame(stranger(5000 + i)), 'floodLink', 'ble');
    const before = got.filter((b) => typeof b.id === 'string' && (b.id as string).startsWith('flood-')).length;
    for (let i = 0; i < FRIEND_LANE_LIMIT.perNeighbourPerMinute + 20; i++) await ctl.processFrame(await publicFrame(friendDm(`flood-${i}`)), 'floodLink', 'ble');
    const admitted = got.filter((b) => typeof b.id === 'string' && (b.id as string).startsWith('flood-')).length - before;
    expect(admitted).toBe(FRIEND_LANE_LIMIT.perNeighbourPerMinute);
  });
});
