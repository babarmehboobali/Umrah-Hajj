/**
 * B3.4 policy fixes, D16 (SDK research-integration/gemini-2026-12-03/05_CORRECTIONS_AUDIT.md D16): the foreign-frame
 * duplicate caches (seenForeign, courierSeen, friendLaneRejected) compared the ciphertext only by a 32-bit FNV-1a, and
 * seenForeign was checked BEFORE own-group verification. A forged copy (same id, signature, nonce, time and sender,
 * a different ciphertext with the same FNV-1a) failed verification, was marked as a foreign frame, and the genuine
 * own-group frame arriving later was dropped as its duplicate.
 *
 * Now the fingerprint carries the first 128 bits of SHA-256 over the ciphertext (@noble/hashes, already a dependency),
 * and a seenForeign hit can never pre-empt own-group verification. Local only: nothing on the wire changes.
 */
delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
(globalThis as any).__DEV__ = false;
const native = {
  isAvailable: () => true,
  startMesh: jest.fn(async () => ({ ok: true, errors: {} })),
  stopMesh: jest.fn(async () => {}),
  broadcastPayload: jest.fn(async (_c: string, _d: string) => 1),
  sendPayloadTo: jest.fn(async (_p: string, _c: string, _d: string) => 1),
  noteEngineRunning: jest.fn(async () => {}),
  setWifiDirectEnabled: jest.fn(async () => ({ ok: true })),
  addBeaconListener: () => ({ remove: () => {} }),
  addPayloadListener: () => ({ remove: () => {} }),
  addPeerStateListener: () => ({ remove: () => {} }),
  addRadioErrorListener: () => ({ remove: () => {} }),
  addRadioStateListener: () => ({ remove: () => {} }),
  updateBeaconPayload: jest.fn(async () => {}),
  setDutyCycleMode: jest.fn(async () => {}),
  setCommunityRelayEnabled: jest.fn(async (_e: boolean) => {}),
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
import { envelopeFingerprint, fnv1a32, makeFrame, wireBindingFor, WIRE_BINDING_KEY } from '../src/mesh/MeshProtocol';
import { routingTagFor, utcDayIndex } from '../src/mesh/InternetBridge';
import { useMeshStore } from '../src/store/useMeshStore';
import type { MeshGroup } from '../src/types';

const ctl = p2pMeshController as any;
let group: MeshGroup;

/** Two different base64 strings of the same length with the same 32-bit FNV-1a (birthday search, deterministic). */
function fnvCollision(len: number): [string, string] {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const seen = new Map<number, string>();
  let x = 0x12345678;
  for (let i = 0; i < 2_000_000; i += 1) {
    let s = '';
    for (let k = 0; k < len; k += 1) {
      x = (Math.imul(x, 1103515245) + 12345) >>> 0;
      s += alphabet[(x >>> 16) & 63];
    }
    const h = fnv1a32(s);
    const prev = seen.get(h);
    if (prev !== undefined && prev !== s) return [prev, s];
    seen.set(h, s);
  }
  throw new Error('no collision found');
}

/**
 * A different string of the same length with the same 32-bit FNV-1a as `target`: meet in the middle over a 6-character
 * window starting at `at` (FNV-1a steps are invertible, so the window is searched from both ends, about 2^18 each).
 */
function fnvSecondPreimage(target: string, at: number): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  const P = 0x01000193;
  let inv = P;
  for (let i = 0; i < 5; i += 1) inv = Math.imul(inv, (2 - Math.imul(P, inv)) >>> 0) >>> 0;
  const step = (h: number, c: number) => Math.imul((h ^ c) >>> 0, P) >>> 0;
  const back = (h: number, c: number) => (Math.imul(h, inv) >>> 0 ^ c) >>> 0;
  let start = 0x811c9dc5;
  for (let i = 0; i < at; i += 1) start = step(start, target.charCodeAt(i));
  let end = start;
  for (let i = at; i < at + 6; i += 1) end = step(end, target.charCodeAt(i));
  const window = target.slice(at, at + 6);
  const fwd = new Map<number, string>();
  for (const a of alphabet) for (const b of alphabet) for (const c of alphabet) {
    const h = step(step(step(start, a.charCodeAt(0)), b.charCodeAt(0)), c.charCodeAt(0));
    if (!fwd.has(h)) fwd.set(h, a + b + c);
  }
  for (const f of alphabet) for (const e of alphabet) for (const d of alphabet) {
    const mid = back(back(back(end, f.charCodeAt(0)), e.charCodeAt(0)), d.charCodeAt(0));
    const first = fwd.get(mid);
    if (first !== undefined && first + d + e + f !== window) return target.slice(0, at) + first + d + e + f + target.slice(at + 6);
  }
  throw new Error('no second preimage in this window');
}

beforeAll(async () => {
  jest.useRealTimers();
  group = await createAndStartGroup('D16B34P', {});
});
afterAll(() => stopMeshSession());

describe('D16: a forged copy can never make this phone drop the genuine frame', () => {
  it('two ciphertexts with the same FNV-1a (and length) get different fingerprints (>= 128-bit digest)', () => {
    const [a, b] = fnvCollision(12);
    expect(fnv1a32(a)).toBe(fnv1a32(b));
    const base = { signatureHex: 'ab'.repeat(32), nonceHex: '0'.repeat(24), timestampMs: 1, senderId: 7 };
    const fa = envelopeFingerprint({ ...base, ciphertextBase64: a });
    const fb = envelopeFingerprint({ ...base, ciphertextBase64: b });
    expect(fa).not.toBe(fb);
    // the digest part is at least 128 bits (32 hex characters)
    expect(fa).toMatch(/:[0-9a-f]{32,}:/);
  });

  it('a seenForeign entry for the genuine id and fingerprint does not pre-empt own-group verification', async () => {
    const bodyId = `d16-${Date.now()}`;
    const body = { id: bodyId, senderName: 'A', sentMs: Date.now(), text: 'genuine', [WIRE_BINDING_KEY]: wireBindingFor('chat') };
    const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), group.groupKeyBase64, 4242);
    const frame = { ...makeFrame(env.nonceHex, 4242, 'chat', env), rt: routingTagFor(group.groupKeyBase64, utcDayIndex(Date.now())) };
    // As if a crafted copy had matched the genuine frame's fingerprint and been marked as a foreign frame first.
    ctl.seenForeign.add(frame.id, envelopeFingerprint(env), Date.now());
    await ctl.processFrame(frame, 'peerA', 'ble');
    await new Promise((r) => setTimeout(r, 100));
    expect(useMeshStore.getState().messages.some((m) => m.id === bodyId)).toBe(true);
  });

  it('end to end: a forged copy whose ciphertext has the genuine FNV-1a (same length), heard first, does not cause the genuine frame to be dropped', async () => {
    // Review of D16: a copy with a merely different ciphertext never matched the old FNV-1a fingerprint either, so it
    // proved nothing. This copy is the attack itself: the same id, signature, nonce, time and sender, and a different
    // ciphertext of the same length and the same 32-bit FNV-1a as the genuine one, injected before the genuine frame.
    const bodyId = `d16f-${Date.now()}`;
    const body = { id: bodyId, senderName: 'A', sentMs: Date.now(), text: 'genuine 2', [WIRE_BINDING_KEY]: wireBindingFor('chat') };
    const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), group.groupKeyBase64, 4242);
    const frame = { ...makeFrame(env.nonceHex, 4242, 'chat', env), rt: routingTagFor(group.groupKeyBase64, utcDayIndex(Date.now())) };
    const forgedCiphertext = fnvSecondPreimage(env.ciphertextBase64, 8);
    expect(forgedCiphertext).not.toBe(env.ciphertextBase64);
    expect(forgedCiphertext).toHaveLength(env.ciphertextBase64.length);
    expect(fnv1a32(forgedCiphertext)).toBe(fnv1a32(env.ciphertextBase64));
    const forged = { ...frame, env: { ...env, ciphertextBase64: forgedCiphertext } };
    await ctl.processFrame(forged, 'peerX', 'ble');
    await ctl.processFrame(frame, 'peerA', 'ble');
    await new Promise((r) => setTimeout(r, 100));
    expect(useMeshStore.getState().messages.some((m) => m.id === bodyId)).toBe(true);
  });
});

/**
 * Review of D16 (low, efficiency): own-group verification runs before the seenForeign duplicate check, so in a crowd
 * every repeated copy of another group's frame cost one verification. An envelope that already failed verification
 * under the current group key is not verified again (verification is deterministic over the fields the fingerprint
 * covers); the cache is never trusted for a copy whose fields are not strictly typed, so a forged copy cannot make the
 * genuine frame skip verification.
 */
describe('D16 review: a repeated foreign copy is verified against the own group key once', () => {
  const STRANGER_KEY = 'U1RSQU5HRVJTVFJBTkdFUlNUUkFOR0VSU1RSQU5HRVI=';
  afterEach(() => jest.restoreAllMocks());

  it('three copies of another group\'s frame cost one own-group verification', async () => {
    const body = { id: `d16v-${Date.now()}`, senderName: 'S', sentMs: Date.now(), text: 'other group', [WIRE_BINDING_KEY]: wireBindingFor('chat') };
    const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), STRANGER_KEY, 5151);
    const frame = { ...makeFrame(env.nonceHex, 5151, 'chat', env), rt: routingTagFor(STRANGER_KEY, utcDayIndex(Date.now())), ttl: 0 };
    const spy = jest.spyOn(zeroTrustSecurity, 'verifySignatureOnly');
    for (const peer of ['peerA', 'peerB', 'peerC']) await ctl.processFrame({ ...frame }, peer, 'ble');
    expect(spy.mock.calls.filter((c) => c[1] === group.groupKeyBase64)).toHaveLength(1);
  });

  it('a forged copy whose time is a string (same fingerprint text), heard first, does not make the genuine frame skip verification', async () => {
    const bodyId = `d16t-${Date.now()}`;
    const body = { id: bodyId, senderName: 'A', sentMs: Date.now(), text: 'genuine 3', [WIRE_BINDING_KEY]: wireBindingFor('chat') };
    const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(body)), group.groupKeyBase64, 4242);
    const frame = { ...makeFrame(env.nonceHex, 4242, 'chat', env), rt: routingTagFor(group.groupKeyBase64, utcDayIndex(Date.now())) };
    const forged = { ...frame, env: { ...env, timestampMs: String(env.timestampMs) } };
    expect(envelopeFingerprint(forged.env)).toBe(envelopeFingerprint(env));
    await ctl.processFrame(forged, 'peerX', 'ble');
    await ctl.processFrame(frame, 'peerA', 'ble');
    await new Promise((r) => setTimeout(r, 100));
    expect(useMeshStore.getState().messages.some((m) => m.id === bodyId)).toBe(true);
  });
});
