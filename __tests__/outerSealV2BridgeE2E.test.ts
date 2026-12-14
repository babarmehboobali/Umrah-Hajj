/**
 * GAP_ANALYSIS P5, end to end through the real Hajj receive path (P2PMeshBridge.processFrame): a group chat frame
 * sealed by a RoamMesh 5.1 phone with outer seal v2 (same algorithm as the pinned cross-app vectors in
 * outerSealV2Receiver.test.ts) is shown once; its replay is dropped; a v1 frame is still shown; and every frame Hajj
 * itself sends in the meantime is v1.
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
import * as nodeCrypto from 'crypto';
import { createAndStartGroup, stopMeshSession } from '../src/engines/MeshSession';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '../src/engines/ZeroTrustSecurity';
import { deriveOuterKeysV2, isOuterV2, sealOuterV2, type OuterEnvelope } from '../src/mesh/OuterSealV2';
import { makeFrame, wireBindingFor, WIRE_BINDING_KEY, type WireFrame } from '../src/mesh/MeshProtocol';
import { bytesToBase64 } from '../src/engines/BeaconProtocol';
import { smazCompress } from '../src/engines/SmazCodec';
import type { MeshMessage } from '../src/types';

const ctl = p2pMeshController as any;
const RM_PHONE = 5151;
let key = '';
const shown: MeshMessage[] = [];
const sealSpy = jest.spyOn(zeroTrustSecurity, 'sealPayload');

function chatBody(id: string, text: string): Record<string, unknown> {
  return { id, senderName: 'RoamMesh 5.1', sentMs: Date.now() - 500, smazB64: bytesToBase64(smazCompress(text)), origBytes: text.length, [WIRE_BINDING_KEY]: wireBindingFor('chat') };
}
/** What a RoamMesh 5.1 phone with v2 send enabled puts on the air (sealPayload(…, { v: 2 }) in RoamMesh). */
function roamMeshV2Frame(body: Record<string, unknown>): WireFrame {
  const env = sealOuterV2(new TextEncoder().encode(JSON.stringify(body)), deriveOuterKeysV2(key), RM_PHONE, Date.now(), new Uint8Array(nodeCrypto.randomBytes(24)));
  return makeFrame(env.nonceHex, RM_PHONE, 'chat', env);
}

beforeAll(async () => {
  jest.useRealTimers();
  const g = await createAndStartGroup('SealV2', {});
  key = g.groupKeyBase64;
  const cb = ctl.callbacks;
  const orig = cb.onMessageReceived;
  cb.onMessageReceived = (m: MeshMessage) => { shown.push(m); orig(m); };
});
afterAll(() => stopMeshSession());

describe('P5 — Hajj receives a RoamMesh outer-seal-v2 group frame', () => {
  it('shows a v2 frame once, drops its replay, still shows v1, and sends only v1 itself', async () => {
    const mark = sealSpy.mock.calls.length;
    const v2 = roamMeshV2Frame(chatBody('rm51_v2_1', 'Meet at Bab al-Salam'));
    expect(isOuterV2(v2.env)).toBe(true);
    await ctl.processFrame(v2, 'peerRM', 'ble');
    await ctl.processFrame({ ...v2 }, 'peerRM2', 'nearby'); // the same frame again (replay / second path)
    const v1env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify(chatBody('rm_v1_1', 'v1 still works'))), key, RM_PHONE);
    await ctl.processFrame(makeFrame(v1env.nonceHex, RM_PHONE, 'chat', v1env), 'peerRM', 'ble');

    const v2Shown = shown.filter((m) => m.id === 'rm51_v2_1');
    expect(v2Shown).toHaveLength(1);
    expect(v2Shown[0]!.text).toBe('Meet at Bab al-Salam');
    expect(v2Shown[0]!.senderId).toBe(RM_PHONE);
    expect(shown.find((m) => m.id === 'rm_v1_1')?.text).toBe('v1 still works');

    // Everything Hajj sealed meanwhile (acks, relays, its own message) is v1.
    await p2pMeshController.sendTextMessage('reply from Hajj');
    const sealedByHajj = await Promise.all(sealSpy.mock.results.slice(mark).map((r) => r.value as Promise<{ nonceHex: string; signatureHex: string }>));
    expect(sealedByHajj.length).toBeGreaterThan(0);
    for (const e of sealedByHajj) {
      expect(e.nonceHex).toHaveLength(24);
      expect(e.signatureHex).toHaveLength(64);
    }
  });

  it('a v2 frame sealed under another key, or tampered, is never shown', async () => {
    const other = sealOuterV2(new TextEncoder().encode(JSON.stringify(chatBody('rm51_wrongkey', 'x'))), deriveOuterKeysV2('AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA='), RM_PHONE, Date.now(), new Uint8Array(nodeCrypto.randomBytes(24)));
    await ctl.processFrame(makeFrame(other.nonceHex, RM_PHONE, 'chat', other), 'peerRM', 'ble');
    const good = roamMeshV2Frame(chatBody('rm51_tamper', 'y'));
    const goodEnv = good.env as OuterEnvelope;
    const raw = Buffer.from(goodEnv.ciphertextBase64, 'base64');
    raw[5] = raw[5]! ^ 0x01;
    await ctl.processFrame({ ...good, env: { ...goodEnv, ciphertextBase64: raw.toString('base64') } }, 'peerRM', 'ble');
    expect(shown.some((m) => m.id === 'rm51_wrongkey' || m.id === 'rm51_tamper')).toBe(false);
    // The genuine copy of the tampered frame still arrives afterwards (nothing was marked as seen).
    await ctl.processFrame(good, 'peerRM', 'ble');
    expect(shown.filter((m) => m.id === 'rm51_tamper')).toHaveLength(1);
  });
});
