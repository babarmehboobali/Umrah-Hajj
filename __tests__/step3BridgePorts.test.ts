/**
 * §99 step 3, P2PMeshBridge sequencing tasks for Hajj (ports of RoamMesh 226ed99, 3d1474d, 122afac):
 * A1 (U015): the SOS note embedded blood type and medical notes for the whole group (and over the bridge), ignoring
 *    profile.shareMedical. sosNoteFor() includes them only with that consent; the emergency phone stays.
 * A16 (U012): broadcastAnchor returned before its only local save without a group, and the relay-only radio's callbacks
 *    drop anchors, so the pin was lost. It is saved on this phone first and shared only with a real group.
 * A22 (U034): an automatic (speech-to-text) voice caption looked like a typed one. sendVoiceCaption takes { auto };
 *    the caption frame carries an additive capAuto: 1 inside the sealed body (older builds ignore it), the message
 *    keeps captionAuto, and the bubble shows "Auto caption, may be inaccurate". A typed caption clears the flag.
 */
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
import * as fs from 'fs';
import * as path from 'path';
import '../src/polyfills';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { useMeshStore } from '../src/store/useMeshStore';
import { sosNoteFor } from '../src/features/profile/memberProfile';
import { captionStrings } from '../src/features/chat/captionStrings';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');

describe('A1: SOS note and medical consent', () => {
  const p = { bloodType: 'O+', medicalNotes: 'diabetic, insulin in bag', emergencyPhone: '+966500000000' };
  it('without shareMedical: only the emergency phone', () => {
    expect(sosNoteFor({ ...p, shareMedical: false })).toBe('Phone +966500000000');
    expect(sosNoteFor({ ...p })).toBe('Phone +966500000000');
    expect(sosNoteFor({ bloodType: 'A-', medicalNotes: 'x', emergencyPhone: '' })).toBeUndefined();
  });
  it('with shareMedical: blood type and notes too, capped at 160 characters', () => {
    expect(sosNoteFor({ ...p, shareMedical: true })).toBe('Blood O+ • diabetic, insulin in bag • Phone +966500000000');
    expect(sosNoteFor({ ...p, medicalNotes: 'y'.repeat(400), shareMedical: true })!.length).toBe(160);
  });
  it('the SOS payload uses it', () => {
    expect(read('src/engines/P2PMeshBridge.ts')).toMatch(/note: sosNoteFor\(this\.profile\),/);
  });
});

describe('A16: a meeting-point pin is saved before the group check', () => {
  it('no group: the pin is kept on this phone and nothing is sent', async () => {
    useMeshStore.setState({ anchors: [] } as never);
    const before = native.broadcastPayload.mock.calls.length;
    await p2pMeshController.broadcastAnchor({ id: 'pin-solo-1', kind: 'meeting_point', label: 'Gate 79', floor: 'G', gateId: 79, pinnedBy: 1, createdAtMs: Date.now() } as never);
    expect((useMeshStore.getState() as any).anchors.map((a: { id: string }) => a.id)).toContain('pin-solo-1');
    expect(native.broadcastPayload.mock.calls.length).toBe(before);
  });
  it('shared only with a real group (never on the relay-only radio)', () => {
    const src = read('src/engines/P2PMeshBridge.ts');
    const body = src.slice(src.indexOf('async broadcastAnchor('), src.indexOf('async requestRollCallCheckIn('));
    expect(body.indexOf('useMeshStore.getState().addAnchor(anchor)')).toBeGreaterThan(-1);
    expect(body.indexOf('useMeshStore.getState().addAnchor(anchor)')).toBeLessThan(body.indexOf('if (!this.group || !this.profile || this.isRelayOnly()) return;'));
    expect(body).not.toMatch(/onAnchorReceived/);
  });
});

describe('A22: automatic voice captions are labelled', () => {
  it('setCaption keeps the auto flag; a typed caption clears it', () => {
    useMeshStore.setState({ messages: [{ id: 'v1', senderId: 1, senderName: 'Me', type: 'voice', timestampMs: 1, hopCount: 0, verifiedSignature: true }] } as never);
    useMeshStore.getState().setCaption('v1', 'meet at gate 79', true);
    expect(useMeshStore.getState().messages[0]).toMatchObject({ text: 'meet at gate 79', captionAuto: true });
    useMeshStore.getState().setCaption('v1', 'meet at gate 79!');
    expect(useMeshStore.getState().messages[0]!.captionAuto).toBe(false);
  });
  it('sendVoiceCaption({ auto }) stores the flag even before the frame goes out', async () => {
    useMeshStore.setState({ messages: [{ id: 'v2', senderId: 1, senderName: 'Me', type: 'voice', timestampMs: 1, hopCount: 0, verifiedSignature: true }] } as never);
    await p2pMeshController.sendVoiceCaption('v2', ' hello ', undefined, { auto: true });
    expect(useMeshStore.getState().messages[0]).toMatchObject({ text: 'hello', captionAuto: true });
  });
  it('wire: additive capAuto: 1 inside the sealed body, read on receive; the speech-to-text path sets auto', () => {
    const src = read('src/engines/P2PMeshBridge.ts');
    expect(src).toMatch(/if \(opts\.capFor && opts\.capAuto\) content\.capAuto = 1;/);
    expect(src).toMatch(/setCaption\(body\.capFor, decompressed, body\.capAuto === 1\)/);
    const thread = read('app/(modals)/thread.tsx');
    expect(thread).toMatch(/sendVoiceCaption\(sent\.id, cap, peerId, \{ auto: true \}\)/);
    expect(thread).toMatch(/m\.text && m\.captionAuto \?/);
    expect(thread).toMatch(/sendVoiceCaption\(m\.id, captionDraft, peerId\)/); // typed: no auto
  });
  it('label in en/ar/ur (same words as RoamMesh) and, since B3.4 DF-3, in every shipped language', () => {
    expect(captionStrings('en').autoCaption).toBe('Auto caption, may be inaccurate');
    expect(captionStrings('ar').autoCaption).toMatch(/[؀-ۿ]/);
    expect(captionStrings('ur').autoCaption).toMatch(/[؀-ۿ]/);
    // B3.4 DF-3: translated in all 26 locales; an unknown language still falls back to English.
    expect(captionStrings('fr').autoCaption).toBe('Sous-titre automatique, peut être inexact');
    expect(captionStrings('xx')).toBe(captionStrings('en'));
  });
});
