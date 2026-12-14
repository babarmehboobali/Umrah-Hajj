import { useFriendsStore } from '../src/store/useFriendsStore';
/**
 * B3.4 task A (B3.3 device defect): a text of 21,329 characters was accepted, shown Delivered to the LAN neighbour,
 * and never uploaded (the bridge refuses frames over 32 KB) and never reached the remote members, with no error. The
 * thread now refuses a text over CHAT_TEXT_MAX_CHARS with a visible reason and keeps the draft (nothing truncated);
 * the limit is chosen so that even the worst case (3-byte characters, a private end-to-end sealed message) fits the
 * bridge's frame limit, measured here through the real send path.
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
import type { WireFrame } from '../src/mesh/MeshProtocol';
import * as fs from 'fs';
import * as path from 'path';
import { encodeFrame } from '../src/mesh/MeshProtocol';
import { CHAT_TEXT_MAX_CHARS } from '../src/mesh/ChatModel';
import { useMeshLinkStore } from '../src/store/useMeshLinkStore';
import { directKeys } from '../src/engines/DirectKeys';
import { publicKeyFromPrivate } from '../src/mesh/DirectCrypto';

const ctl = p2pMeshController as any;
const offered: WireFrame[] = [];
let realBridge: unknown;
const BRIDGE_MAX_FRAME_BYTES = 32 * 1024;
const PEER = 4321;

beforeAll(async () => {
  jest.useRealTimers();
  await createAndStartGroup('Long', {});
  await directKeys.ensure();
  const peerPk = publicKeyFromPrivate(new Uint8Array(32).fill(7));
  await useFriendsStore.persist.rehydrate();
  const verifiedKey = 'ab'.repeat(32);
  useFriendsStore.setState({ friends: [{
    userId: 'HUR-QA01', memberId: PEER, displayName: 'Verified test peer', role: 'pilgrim',
    addedAtMs: Date.now(), ed25519PublicKeyHex: verifiedKey,
    verified: true, verifiedEd25519Hex: verifiedKey, x25519PublicKey: peerPk,
  }] });
  useMeshLinkStore.setState((st: any) => ({ members: { ...st.members, [PEER]: { memberId: PEER, name: 'Peer', lastHeardMs: Date.now(), hops: 1, pk: peerPk } } }));
  realBridge = ctl.internetBridge;
  const fake: Record<string, unknown> = {
    isUsable: () => true,
    currentOwnTag: () => 'a'.repeat(32),
    offer: (frame: WireFrame) => {
      offered.push(frame);
      return true;
    },
  };
  ctl.internetBridge = new Proxy(fake, { get: (t, k) => (k in t ? t[k as string] : () => undefined) });
});
afterAll(() => {
  ctl.internetBridge = realBridge;
  stopMeshSession();
});

const bytes = (f: WireFrame) => new TextEncoder().encode(encodeFrame(f)).length;

describe('a chat text always fits the internet bridge', () => {
  it('the worst case at the limit (3-byte characters) fits as a group message and as a sealed private message', async () => {
    const worst = '\uFDFD'.repeat(CHAT_TEXT_MAX_CHARS); // 3 bytes in UTF-8, not compressible
    offered.length = 0;
    const groupMessage = await p2pMeshController.sendTextMessage(worst);
    const privateMessage = await p2pMeshController.sendTextMessage(worst, { to: PEER });
    expect(groupMessage?.text).toBe(worst);
    expect(privateMessage).toMatchObject({ text: worst, toId: PEER, e2e: true });
    const chats = offered.filter((f) => f.ch === 'chat');
    expect(chats).toHaveLength(2);
    for (const f of chats) expect(bytes(f)).toBeLessThanOrEqual(BRIDGE_MAX_FRAME_BYTES);
  });

  it('the device case (21,329 characters) did not fit: the limit is what keeps it off the composer', async () => {
    offered.length = 0;
    let seed = 7;
    const text = Array.from({ length: 21_329 }, () => String.fromCharCode(97 + ((seed = (seed * 1103515245 + 12345) % 2147483648) % 26))).join('');
    await p2pMeshController.sendTextMessage(text);
    const f = offered.find((x) => x.ch === 'chat');
    expect(f && bytes(f)).toBeGreaterThan(BRIDGE_MAX_FRAME_BYTES);
    expect(CHAT_TEXT_MAX_CHARS).toBeLessThan(21_329);
  });

  it('the thread refuses a longer text (the draft is kept, nothing truncated) and says why, in en, ar and ur', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'app/(modals)/thread.tsx'), 'utf8');
    const send = src.slice(src.indexOf('const sendText = async'), src.indexOf('const sendText = async') + 600);
    expect(send).toMatch(/if \(body\.length > CHAT_TEXT_MAX_CHARS\) \{\s*Alert\.alert\(copy\.notSentTitle, chatTooLongText\(body\.length\)\);\s*return;/);
    expect(send.indexOf('CHAT_TEXT_MAX_CHARS')).toBeLessThan(send.indexOf("setDraft('')"));
    expect(src).toContain('testID="chat-too-long"');
    expect(src).not.toMatch(/maxLength=\{CHAT_TEXT_MAX_CHARS\}/);
    const { step3Strings } = require('../src/i18n/step3Strings');
    const en = step3Strings('en').chatTooLong as string;
    expect(en).toContain('{n}');
    for (const lang of ['ar', 'ur']) {
      const v = step3Strings(lang).chatTooLong as string;
      expect(v).not.toBe(en);
      expect(v).toContain('{n}');
      expect(v).toContain('{max}');
      expect(v.replace('{max}', '')).not.toMatch(/[A-Za-z]{3,}/); // translated (the placeholder is not text)
    }
  });
});
