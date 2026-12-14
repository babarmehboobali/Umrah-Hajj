/**
 * T-R6 (SmartPath SDK SECURE_TRANSPORT_ADAPTER.md, section 13.2) and the "this build, flag off" column of 13.3, Hajj:
 * with EXPO_PUBLIC_SMARTPATH_ENGINE unset, the real bridge never loads the engine module, the kit or the sidecar
 * runtime; hello and chat bodies have exactly the keys Hajj 11.9.1 sends; a received body with `_ie` has the same
 * deliver effects as the same body without it (the key is ignored, as on Hajj 11.9.1); the send mode is 'off' in
 * every Hajj build, whatever EXPO_PUBLIC_SMARTPATH_ENGINE_SEND says (stage H1 has no send path).
 */
delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND;
(globalThis as any).__DEV__ = false;
const mockLoaded: string[] = [];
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
// Spies: any require of these from the flag-off app path is recorded.
jest.mock('@modules/smartpath-infoengine', () => { mockLoaded.push('@modules/smartpath-infoengine'); return {}; });
jest.mock('@modules/smartpath-infoengine/src/group', () => { mockLoaded.push('@modules/smartpath-infoengine/src/group'); return {}; });
jest.mock('@/features/smartpath/ieGroupRuntime', () => { mockLoaded.push('ieGroupRuntime'); return {}; });
jest.mock('@/features/smartpath/ieGroupCrypto', () => { mockLoaded.push('ieGroupCrypto'); return {}; });
jest.mock('@/mesh/EngineFramePolicy', () => { mockLoaded.push('EngineFramePolicy'); return {}; });

import '../src/polyfills';
import { createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { richChatEngine } from '../src/engines/RichChatEngine';
import { makeFrame, wireBindingFor, WIRE_BINDING_KEY, type MeshChannel, type WireFrame } from '../src/mesh/MeshProtocol';
import { useMeshStore } from '../src/store/useMeshStore';
import { bytesToBase64 } from '../src/engines/BeaconProtocol';
import { smazCompress } from '../src/engines/SmazCodec';
import * as flags from '../src/config/featureFlags';
import type { MeshMessage } from '../src/types';

const ctl = p2pMeshController as any;
let key = '';
const OTHER = 4242;
const sealSpy = jest.spyOn(zeroTrustSecurity, 'sealPayload');
const bodiesSince = (mark: number) => sealSpy.mock.calls.slice(mark).map((c) => JSON.parse(new TextDecoder().decode(c[0])) as Record<string, any>);
// A §5.7-shaped field (no runtime exists to check it: it is just an unknown key here).
const FIELD = { e: 'AaDEUGwAoKGio6Slpqeo', q: 1, w: 'gY0WnbRoqHWjHt8l81y/qj71gWAp' };

async function ownFrame(ch: MeshChannel, body: Record<string, unknown>): Promise<WireFrame> {
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify({ ...body, [WIRE_BINDING_KEY]: wireBindingFor(ch) })), key, OTHER);
  return makeFrame(env.nonceHex, OTHER, ch, env);
}

beforeAll(async () => {
  jest.useRealTimers();
  const g = await createAndStartGroup('FlagOff', {});
  key = g.groupKeyBase64;
  expect(ctl.running).toBe(true);
});
afterAll(() => stopMeshSession());

describe('T-R6 flag off', () => {
  it('counts a single Bluetooth peer in both roles once and keeps distinct addresses separate', async () => {
    native.getLinks.mockResolvedValueOnce({gattClient: ['AA:BB:CC:DD:EE:01'], gattServer: ['aa:bb:cc:dd:ee:01'], nearby: []});
    await ctl.pollRadioLinks();
    expect(ctl.getRadioLinkCount()).toBe(1);
    native.getLinks.mockResolvedValueOnce({gattClient: ['AA:BB:CC:DD:EE:01'], gattServer: ['AA:BB:CC:DD:EE:02'], nearby: ['one']});
    await ctl.pollRadioLinks();
    expect(ctl.getRadioLinkCount()).toBe(2);
    await ctl.pollRadioLinks();
  });
  it('flags: engine off, send mode off, both marks off; no variable combination turns sending on in Hajj', () => {
    expect(flags.SMARTPATH_ENGINE_ENABLED).toBe(false);
    expect(flags.SMARTPATH_ENGINE_SEND_MODE).toBe('off');
    expect(flags.SMARTPATH_ENGINE_BUILD_MARK).toBe('smartpath-engine-build:off');
    expect(flags.SMARTPATH_ENGINE_SEND_BUILD_MARK).toBe('smartpath-engine-send:off');
    const before = { ...process.env };
    try {
      for (const [engine, send, mode, mark] of [
        [undefined, 'force', 'off', 'smartpath-engine-send:force'], // flag off: never sends, and the release check fails on the mark
        [undefined, 'gated', 'off', 'smartpath-engine-send:gated'],
        ['1', undefined, 'off', 'smartpath-engine-send:off'],
        ['1', 'yes', 'off', 'smartpath-engine-send:off'],
        ['1', 'gated', 'off', 'smartpath-engine-send:gated'], // H1: still off; the mark makes every build check refuse it
        ['1', 'force', 'off', 'smartpath-engine-send:force'],
      ] as const) {
        if (engine === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
        else process.env.EXPO_PUBLIC_SMARTPATH_ENGINE = engine;
        if (send === undefined) delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND;
        else process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND = send;
        jest.isolateModules(() => {
          const f = jest.requireActual('../src/config/featureFlags') as typeof flags;
          expect([f.SMARTPATH_ENGINE_SEND_MODE, f.SMARTPATH_ENGINE_SEND_BUILD_MARK]).toEqual([mode, mark]);
        });
      }
    } finally {
      delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE;
      delete process.env.EXPO_PUBLIC_SMARTPATH_ENGINE_SEND;
      Object.assign(process.env, before);
    }
  });

  it('no runtime exists', () => {
    expect(ctl.ie).toBeNull();
    expect(ctl.ieStarting).toBeNull();
    expect(ctl.engineCaps).toBeNull();
    expect(p2pMeshController.engineCounters()).toBeNull();
  });

  it('hello and group chat bodies have exactly the Hajj 11.9.1 keys (no `_ie`, no `ief`)', async () => {
    const reference = await p2pMeshController.sendTextMessage('public reply source');
    expect(reference).not.toBeNull();
    const mark = sealSpy.mock.calls.length;
    for (let i = 0; i < 3; i++) await ctl.sendHello();
    const m = await p2pMeshController.sendTextMessage('plain group text', { mentions: [OTHER], forwarded: true, replyTo: { id: reference!.id, senderName: 'K', preview: 'ok' } });
    const bodies = bodiesSince(mark);
    const HELLO_6CD1F8C = ['name', 'role', 'batt', 'gate', 'sos', 'pk', 'rpk', 'rver', 'av', 'online', 'ph', 'med', 'jm', 'jat', 'gw', '_wb']; // Hajj 11.9.1 (no `sv`)
    const hellos = bodies.filter((b) => b._wb === wireBindingFor('hello'));
    expect(hellos).toHaveLength(3);
    for (const h of hellos) {
      expect(Object.keys(h).every((k) => HELLO_6CD1F8C.includes(k))).toBe(true);
      expect(h).not.toHaveProperty('ief');
    }
    const chat = bodies.find((b) => b.id === m!.id)!;
    expect(Object.keys(chat).sort()).toEqual(['_wb', 'fwd', 'id', 'mentions', 'origBytes', 're', 'senderName', 'sentMs', 'smazB64'].sort());
  });

  it('a received body with `_ie` has the same deliver effects as without it; an engine-only body is an empty bubble', async () => {
    const shown: MeshMessage[] = [];
    const cb = ctl.callbacks;
    const orig = cb.onMessageReceived;
    cb.onMessageReceived = (msg: MeshMessage) => { shown.push(msg); orig(msg); };
    const decorated: Record<string, unknown>[] = [];
    const deco = jest.spyOn(richChatEngine, 'decorateIncoming').mockImplementation(async (body: Record<string, unknown>, msg: MeshMessage) => { decorated.push({ ...body }); return msg; });
    const base = (id: string) => ({ id, senderName: 'Other', sentMs: Date.now() - 1000, smazB64: bytesToBase64(smazCompress('same text')), origBytes: 9 });
    await ctl.processFrame(await ownFrame('chat', base('m_off_plain')), 'peerA', 'ble');
    await ctl.processFrame(await ownFrame('chat', { ...base('m_off_ie'), _ie: FIELD }), 'peerA', 'ble');
    await ctl.processFrame(await ownFrame('chat', { id: 'm_off_engine', senderName: 'Other', sentMs: Date.now() - 1000, _ie: FIELD }), 'peerA', 'ble');
    cb.onMessageReceived = orig;
    deco.mockRestore();
    const strip = (m: MeshMessage) => ({ ...m, id: '', timestampMs: 0, receivedMs: 0 });
    const plain = shown.find((m) => m.id === 'm_off_plain')!;
    const withIe = shown.find((m) => m.id === 'm_off_ie')!;
    expect(strip(withIe)).toEqual(strip(plain));
    expect(plain.text).toBe('same text');
    expect(decorated[1]).toHaveProperty('_ie'); // left in the body and ignored, exactly as Hajj 11.9.1 does
    const engineOnly = shown.find((m) => m.id === 'm_off_engine')!;
    expect(engineOnly.text).toBe('');
    expect(shown.some((m) => m.id.startsWith('ienodec_'))).toBe(false);
    expect(useMeshStore.getState().messages.find((m) => m.id === 'm_off_ie')?.text).toBe('same text');
  });

  it('neither the engine module, the kit nor the sidecar runtime was ever required', () => {
    expect(mockLoaded).toEqual([]);
  });
});
