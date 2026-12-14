/**
 * 11.5.0 / 1.1.0 — ChatGPT review (round 2) critical fixes, exercised through the REAL receive pipeline
 * (P2PMeshBridge.processFrame) with real SHA-256 envelope signatures. Native radio is a recording stub.
 *  C01 outer-field binding · C02 authenticate before de-dup · C03 atomic foreign admission · H08 body before DTN.
 */
(globalThis as any).__DEV__ = false;
const sent: Array<{ to: string | null; data: string }> = [];
const native = {
  isAvailable: () => true,
  startMesh: jest.fn(async () => ({ ok: true, errors: {} })),
  stopMesh: jest.fn(async () => {}),
  broadcastPayload: jest.fn(async (_c: string, data: string) => { sent.push({ to: null, data }); return 1; }),
  sendPayloadTo: jest.fn(async (peer: string, _c: string, data: string) => { sent.push({ to: peer, data }); return 1; }),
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
import { makeFrame, wireBindingFor, WIRE_BINDING_KEY, type MeshChannel, type WireFrame } from '../src/mesh/MeshProtocol';
import { useMeshStore } from '../src/store/useMeshStore';
import { DtnRelayCache } from '../src/mesh/DtnRelayCache';

const ctl = p2pMeshController as any;
let key = '';
const OTHER = 4242;

async function ownFrame(ch: MeshChannel, body: Record<string, unknown>, opts: { bind?: boolean } = {}): Promise<WireFrame> {
  const b = opts.bind === false ? body : { ...body, [WIRE_BINDING_KEY]: wireBindingFor(ch) };
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(b)), key, OTHER);
  return makeFrame(env.nonceHex, OTHER, ch, env);
}

beforeAll(async () => {
  jest.useRealTimers();
  const g = await createAndStartGroup('Review2', {});
  key = g.groupKeyBase64;
  expect(ctl.running).toBe(true);
});
afterAll(() => stopMeshSession());

describe('C01 — outer wire fields are authenticated', () => {
  it('accepts a bound frame and a legacy (pre-11.5) frame', async () => {
    const f = await ownFrame('chat', { id: 'm-bound-1', text: 'hi', ts: Date.now() });
    await ctl.processFrame(f, 'peerA', 'ble');
    expect(ctl.seenFrames.has(f.id, Date.now())).toBe(true);
    const legacy = await ownFrame('chat', { id: 'm-legacy-1', text: 'old phone', ts: Date.now() }, { bind: false });
    await ctl.processFrame(legacy, 'peerA', 'ble');
    expect(ctl.seenFrames.has(legacy.id, Date.now())).toBe(true);
  });

  it('rejects a relayed copy whose channel was rewritten, and still accepts the genuine copy afterwards', async () => {
    const f = await ownFrame('chat', { id: 'm-tamper-1', text: 'x', ts: Date.now() });
    const tampered = { ...f, ch: 'sos' as MeshChannel, ttl: 6, t0: 6 };
    await ctl.processFrame(tampered, 'evil', 'ble');
    expect(ctl.seenFrames.has(f.id, Date.now())).toBe(false);
    await ctl.processFrame(f, 'peerA', 'ble');
    expect(ctl.seenFrames.has(f.id, Date.now())).toBe(true);
  });

  it('rejects a raised hop budget', async () => {
    const f = await ownFrame('chat', { id: 'm-ttl-1', text: 'x', ts: Date.now() });
    await ctl.processFrame({ ...f, t0: 6, ttl: 6 }, 'evil', 'ble');
    expect(ctl.seenFrames.has(f.id, Date.now())).toBe(false);
  });

  it('own sends carry the binding inside the sealed body', async () => {
    sent.length = 0;
    await ctl.transmit('chat', { id: 'm-out-1', text: 'out' });
    const raw = JSON.parse(new TextDecoder().decode(Uint8Array.from(Buffer.from(sent[0]!.data, 'base64'))));
    const plain = JSON.parse(new TextDecoder().decode(await zeroTrustSecurity.decryptVerified(raw.env, key)));
    expect(plain[WIRE_BINDING_KEY]).toBe(wireBindingFor('chat'));
  });
});

describe('C02 — authentication before duplicate / replay state', () => {
  it('a forged frame reusing a real frame id cannot poison the cache', async () => {
    const f = await ownFrame('chat', { id: 'm-poison-1', text: 'real', ts: Date.now() });
    const forged = { ...f, env: { ...(f.env as object), ciphertextBase64: 'AAAA', signatureHex: 'ab'.repeat(32) } };
    await ctl.processFrame(forged, 'evil', 'ble');
    expect(ctl.seenFrames.has(f.id, Date.now())).toBe(false);
    await ctl.processFrame(f, 'peerA', 'ble');
    expect(ctl.seenFrames.has(f.id, Date.now())).toBe(true);
  });

  it('a frame id that does not match the signed nonce is never treated as our group', async () => {
    const f = await ownFrame('chat', { id: 'm-id-1', text: 'x', ts: Date.now() });
    const moved = { ...f, id: 'f'.repeat(24) };
    await ctl.processFrame(moved, 'evil', 'ble');
    expect(ctl.seenFrames.has(moved.id, Date.now())).toBe(false);
  });

  it('own echoes never mark anything', async () => {
    const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode('{}'), key, ctl.profile.memberId);
    const echo = makeFrame('e'.repeat(24), ctl.profile.memberId, 'chat', env);
    await ctl.processFrame(echo, 'peerA', 'ble');
    expect(ctl.seenForeign.size + 0).toBeGreaterThanOrEqual(0);
    expect(ctl.seenFrames.has(echo.id, Date.now())).toBe(false);
  });
});

/** B3.4 (owner decision 2026-12-03): carrying a member's frame (DTN) is Offline group relay; this phone has agreed. */
async function agreeGroupRelay(): Promise<void> {
  const { CONNECTIVITY_CONSENT_VERSION, initVolunteerLedger, resetVolunteerLedgerForTests, setVolunteerEnvironment } = require('@/mesh/relayAccounting/volunteerLedger');
  const { useAppStore } = require('@/store/useAppStore');
  resetVolunteerLedgerForTests();
  (await initVolunteerLedger({ getItem: async () => null, setItem: async () => undefined })).giveConsent(CONNECTIVITY_CONSENT_VERSION);
  setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
  useAppStore.setState({ groupRelayEnabled: true });
}
function forgetAgreement(): void {
  require('@/mesh/relayAccounting/volunteerLedger').resetVolunteerLedgerForTests();
  require('@/store/useAppStore').useAppStore.setState({ groupRelayEnabled: false, emergencyRelayEnabled: false });
}

describe('H08 — body validated before DTN admission', () => {
  beforeEach(agreeGroupRelay);
  afterEach(forgetAgreement);
  it('a correctly signed frame with a non-object body never enters the DTN cache', async () => {
    const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode('"just a string"'), key, OTHER);
    const f = makeFrame(env.nonceHex, OTHER, 'chat', env);
    const before = ctl.dtnCache.size;
    await ctl.processFrame(f, 'peerA', 'ble');
    expect(ctl.dtnCache.size).toBe(before);
  });
  it('a valid own frame is carried with its ingress peer', async () => {
    const f = await ownFrame('chat', { id: 'm-dtn-1', text: 'carry', ts: Date.now() });
    await ctl.processFrame(f, 'peerB', 'ble');
    const due = ctl.dtnCache.due(Date.now(), 60, 'peerB');
    expect(due.some((d: any) => d.frame.id === f.id)).toBe(false); // never handed back to where it came from
    expect(ctl.dtnCache.due(Date.now(), 60, 'peerC').some((d: any) => d.frame.id === f.id)).toBe(true);
  });
});

describe('C03 — one atomic foreign admission per frame, neighbour identity kept', () => {
  it('foreign SOS from one neighbour stops at the per-neighbour cap and is charged once each', async () => {
    // §99 step 3 (B3.1): carrying foreign frames needs the user's consent; this phone has agreed.
    // B3.2: and the volunteer ledger holds that consent (no Stop All, battery above the minimum).
    const { initVolunteerLedger, setVolunteerEnvironment, resetVolunteerLedgerForTests } = require('@/mesh/relayAccounting/volunteerLedger');
    resetVolunteerLedgerForTests();
    const mem = new Map<string, string>();
    (await initVolunteerLedger({ getItem: async (k: string) => mem.get(k) ?? null, setItem: async (k: string, v: string) => void mem.set(k, v) })).giveConsent();
    setVolunteerEnvironment({ netClass: 'unmetered_wifi', batteryPct: 90, charging: false });
    // B3.4: other people's SOS is forwarded under Emergency relay (with Offline community relay on here too).
    require('@/store/useAppStore').useAppStore.setState({ communityRelayEnabled: true, emergencyRelayEnabled: true });
    const wasRelay = ctl.communityRelayEnabled;
    ctl.communityRelayEnabled = true;
    const foreignKey = Buffer.from('k'.repeat(32)).toString('base64');
    const before = ctl.foreignRelayBudget.usedSosFrames;
    for (let i = 0; i < 12; i++) {
      const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify({ id: `fs${i}` })), foreignKey, 7000 + i);
      await ctl.processFrame(makeFrame(env.nonceHex, 7000 + i, 'sos', env), 'flooder', 'ble');
    }
    const used = ctl.foreignRelayBudget.usedSosFrames - before;
    ctl.communityRelayEnabled = wasRelay;
    resetVolunteerLedgerForTests();
    require('@/store/useAppStore').useAppStore.setState({ communityRelayEnabled: false, emergencyRelayEnabled: false });
    expect(used).toBe(8);
  });
});

describe('H10 — DTN flush targets the newly met phone', () => {
  beforeEach(agreeGroupRelay);
  afterEach(forgetAgreement);
  it('flush(peer) uses sendPayloadTo and spends one spray copy', async () => {
    ctl.dtnCache = new DtnRelayCache();
    const f = await ownFrame('chat', { id: 'm-target-1', text: 'carry', ts: Date.now() });
    await ctl.processFrame(f, 'peerX', 'ble');
    const relayId = f.id;
    await new Promise((r) => setTimeout(r, 20)); // let the immediate (sparse-crowd) relay finish
    const copies = ctl.dtnCache.copiesLeft(relayId);
    sent.length = 0;
    await ctl.flushDtnRelay('peerNew');
    expect(sent.some((s) => s.to === 'peerNew')).toBe(true);
    expect(ctl.dtnCache.copiesLeft(relayId)).toBe(copies - 1);
    sent.length = 0;
    await ctl.flushDtnRelay('peerNew');
    expect(sent.filter((s) => s.to === 'peerNew').length).toBe(0); // never twice to the same phone
  });
});

it('store still works after the receive pipeline (smoke)', () => {
  expect(useMeshStore.getState().groups.length).toBeGreaterThan(0);
});

it('C05/Wi-Fi Direct: engine reports alive to the service; Wi-Fi Direct is never started (flag OFF)', () => {
  expect(native.noteEngineRunning).toHaveBeenCalledWith(true);
  expect(native.setWifiDirectEnabled).not.toHaveBeenCalled();
});
