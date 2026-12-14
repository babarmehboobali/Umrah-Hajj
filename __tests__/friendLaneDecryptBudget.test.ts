/**
 * Review follow-up to the friend lane port (RoamMesh 01B R6): a public frame refused by the anonymous budget used to be
 * DECRYPTED before any limit applied (to see whether it was a friend DM to us). The public key is public, so a flood of
 * validly signed public frames turned every refusal into decrypt work, and relayed copies were opened again each time.
 * Now a refused frame is opened only within a bounded decrypt budget, and a copy already found not ours is skipped.
 * Driven through the real receive path (P2PMeshBridge.processFrame).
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
import { FRIEND_LANE_INSPECT_LIMIT, FRIEND_LANE_LIMIT, FriendLaneGuard, PUBLIC_INGRESS_LIMIT } from '../src/features/nearby/nearbyPolicy';

const ctl = p2pMeshController as any;
const PUB = nearbyChannelKeyBase64();
const ME = 'HUR-ME-0002';
const got: Array<Record<string, unknown>> = [];
let nextSender = 30_000;

async function publicFrame(body: Record<string, unknown>, ttl = 3): Promise<WireFrame> {
  const sender = nextSender++;
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), PUB, sender);
  return { ...makeFrame(env.nonceHex, sender, 'chat', env), ttl };
}
const stranger = (i: number) => ({ pub: 1, pr: 1, n: `s${i}`, pad: 'x'.repeat(400) });
const friendDm = (id: string, to = ME) => ({ pub: 1, fdm: 1, to, from: 'HUR-FRIEND-02', fm: 7, id, ts: Date.now(), s: { c: 'x' } });
async function saturate(link: string, base: number) {
  for (let i = 0; i < PUBLIC_INGRESS_LIMIT.perNeighbourPerMinute; i++) await ctl.processFrame(await publicFrame(stranger(base + i)), link, 'ble');
}

beforeAll(async () => {
  jest.useRealTimers();
  await createAndStartGroup('Budget', {});
  ctl.profile = { ...ctl.profile, userId: ME };
  ctl.setPublicChannel({ keyBase64: PUB, onBody: (raw: Record<string, unknown>) => got.push(raw) });
});
afterAll(() => stopMeshSession());
afterEach(() => jest.restoreAllMocks());

describe('friend lane — decrypt budget', () => {
  it('the inspect budget is bounded per neighbour and globally, and sits above the lane limits', () => {
    const lane = new FriendLaneGuard();
    const now = 7_000_000;
    let a = 0;
    for (let i = 0; i < 500; i++) if (lane.mayInspect('n1', now)) a++;
    expect(a).toBe(FRIEND_LANE_INSPECT_LIMIT.perNeighbourPerMinute);
    let b = 0;
    for (let i = 0; i < 500; i++) if (lane.mayInspect('n2', now)) b++;
    expect(b).toBe(FRIEND_LANE_INSPECT_LIMIT.globalPerMinute - FRIEND_LANE_INSPECT_LIMIT.perNeighbourPerMinute);
    expect(lane.mayInspect('n3', now + 61_000)).toBe(true);
    expect(FRIEND_LANE_INSPECT_LIMIT.perNeighbourPerMinute).toBeGreaterThanOrEqual(FRIEND_LANE_LIMIT.perNeighbourPerMinute);
    expect(FRIEND_LANE_INSPECT_LIMIT.globalPerMinute).toBeGreaterThanOrEqual(FRIEND_LANE_LIMIT.globalPerMinute);
  });

  it('relayed copies of a refused frame that is not ours are decrypted once, not once per copy', async () => {
    await saturate('copyLink', 0);
    const decrypt = jest.spyOn(zeroTrustSecurity, 'decryptVerified');
    const frame = await publicFrame(stranger(900));
    for (let i = 0; i < 20; i++) await ctl.processFrame({ ...frame }, 'copyLink', 'ble');
    expect(decrypt).toHaveBeenCalledTimes(1);
  });

  it('a flood of over-budget frames not addressed to us costs a bounded number of decrypts', async () => {
    await saturate('floodLink', 1000);
    const decrypt = jest.spyOn(zeroTrustSecurity, 'decryptVerified');
    const flood = 200;
    for (let i = 0; i < flood; i++) await ctl.processFrame(await publicFrame(i % 2 ? stranger(2000 + i) : friendDm(`other-${i}`, 'HUR-SOMEONE-ELSE')), 'floodLink', 'ble');
    expect(decrypt.mock.calls.length).toBeLessThanOrEqual(FRIEND_LANE_INSPECT_LIMIT.perNeighbourPerMinute);
    expect(decrypt.mock.calls.length).toBeLessThan(flood);
    expect(got.some((b) => typeof b.id === 'string' && (b.id as string).startsWith('other-'))).toBe(false);
  });

  it('a genuine friend DM to this phone still arrives on another link after the flood', async () => {
    await saturate('quietLink', 3000);
    await ctl.processFrame(await publicFrame(friendDm('dm-after-flood')), 'quietLink', 'ble');
    expect(got.filter((b) => b.id === 'dm-after-flood')).toHaveLength(1);
  });

  it('a frame the decrypt budget refused on a flooded link is not delivered (dropped unopened)', async () => {
    const decrypt = jest.spyOn(zeroTrustSecurity, 'decryptVerified');
    await ctl.processFrame(await publicFrame(friendDm('dm-on-flooded-link')), 'floodLink', 'ble');
    expect(decrypt).not.toHaveBeenCalled();
    expect(got.some((b) => b.id === 'dm-on-flooded-link')).toBe(false);
  });
});
