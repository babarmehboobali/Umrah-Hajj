/** Real disabled-capability boundaries; no production or QA capability is enabled in this file. */
(globalThis as any).__DEV__ = false;
const native = {
  isAvailable: () => true,
  isOpusAvailable: () => true,
  broadcastPayload: jest.fn(async () => 1),
  encodeOpusFrame: jest.fn(async () => 'b3B1cw=='),
  decodeOpusFrame: jest.fn(async () => 'cGNt'),
};
const audio = {
  isVoiceAvailable: () => true,
  isRecording: () => false,
  startCallCapture: jest.fn(async () => null),
  stopCallCapture: jest.fn(async () => undefined),
  stopPlayback: jest.fn(),
  setCallSpeaker: jest.fn(async () => undefined),
  onPcm: jest.fn(() => jest.fn()),
  playClipAndWait: jest.fn(async () => true),
  playTestChime: jest.fn(async () => true),
};
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: native }), { virtual: true });
jest.mock('@/engines/AudioVoiceEngine', () => ({ OPUS_SAMPLE_RATE: 16000, pcm16PeakLevel: () => 1, wrapPcm16AsWav: (p: Uint8Array) => p, audioVoiceEngine: audio }));
jest.mock('@/engines/NotificationEngine', () => ({ notificationEngine: { onIncoming: jest.fn(async () => undefined) } }));
jest.mock('@/utils/haptics', () => ({ Vibration: { vibrate: jest.fn(), cancel: jest.fn() } }));
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-battery', () => ({}), { virtual: true });
jest.mock('expo-network', () => ({ isAirplaneModeEnabledAsync: jest.fn(async () => false) }), { virtual: true });
jest.mock('expo-router', () => ({ router: { push: jest.fn() } }), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { android: { package: 'com.smartpathapps.umrahoffline' }, extra: {} } } }), { virtual: true });

import { Alert } from 'react-native';
import { callEngine, useCallStore } from '@/engines/CallEngine';
import { IDLE_CALL } from '@/mesh/CallProtocol';
import { livePttEngine, useLivePttStore } from '@/engines/LivePttEngine';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';
import { startCallFlow } from '@/features/call/callActions';

const engine = callEngine as any;
const ptt = livePttEngine as any;
const ctl = p2pMeshController as any;
const send = jest.fn(async () => 1);
const invite = () => ({ k: 'call', t: 'invite', cid: 'call123', to: 1001, at: Date.now(), n: 'Group member' });

beforeEach(() => {
  jest.useFakeTimers();
  jest.clearAllMocks();
  useCallStore.setState({ call: IDLE_CALL, muted: false, speaker: false, micLevel: 0, hearing: false });
  useLivePttStore.setState({ talker: null, outgoingLive: false, heardSids: {} });
  engine.timer = null;
  engine.resetTimer = null;
  engine.audioLifecycle = Promise.resolve();
  engine.audioGeneration = 0;
  engine.sendChain = Promise.resolve();
  engine.pendingAudio = 0;
  engine.pendingEnds.clear();
  callEngine.configure({ send, selfId: () => 1001, selfName: () => 'Local' });
  ptt.sid = null;
  ptt.buffers.clear();
  ptt.configure({ send, members: () => [{ transport: 'nearby', lastHeardMs: Date.now() }], selfName: () => 'Local', isQuiet: () => false });
  ctl.profile = { memberId: 1001, displayName: 'Local' };
  ctl.group = { groupId: 'group-A', groupKeyBase64: Buffer.alloc(32, 7).toString('base64') };
  ctl.startGeneration = 20;
});
afterEach(async () => {
  await engine.stopAudio();
  engine.stopRing();
  ptt.buffers.clear();
  jest.restoreAllMocks();
  jest.clearAllTimers();
  jest.useRealTimers();
});

test('disabled group dial never rings, starts microphone capture or sends an invite', () => {
  expect(callEngine.dial(2002, 'Group member')).toBe(false);
  expect(callEngine.state.phase).toBe('idle');
  expect(audio.startCallCapture).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test('disabled group receive consumes call frames without ringing or answering', () => {
  expect(callEngine.accept(2002, invite())).toBe(true);
  expect(callEngine.state.phase).toBe('idle');
  expect(audio.playTestChime).not.toHaveBeenCalled();
  expect(send).not.toHaveBeenCalled();
});

test('an obsolete active call cannot acquire microphone capture while the capability is off', async () => {
  useCallStore.setState({ call: { ...IDLE_CALL, phase: 'active', cid: 'call123', peerId: 2002, direction: 'out' } });
  await engine.startAudio();
  expect(audio.startCallCapture).not.toHaveBeenCalled();
});

test('group live PTT cannot begin even when a fast local link and codec are available', () => {
  expect(livePttEngine.canGoLive()).toEqual({ ok: false, reason: 'unavailable' });
  expect(livePttEngine.begin()).toBeNull();
  expect(audio.onPcm).not.toHaveBeenCalled();
  expect(useLivePttStore.getState().outgoingLive).toBe(false);
});

test('group live PTT receive does not create a talker or decode audio', () => {
  livePttEngine.accept(2002, { k: 'live', sid: 'talk1234', seq: 0, op: 'b3B1cw==', n: 'Group member', at: Date.now() });
  expect(useLivePttStore.getState().talker).toBeNull();
  expect(native.decodeOpusFrame).not.toHaveBeenCalled();
});

test('the final group live send boundary refuses submission before sealing', async () => {
  const seal = jest.spyOn(zeroTrustSecurity, 'sealPayload').mockResolvedValue({ ciphertextBase64: 'opaque' } as any);
  await expect(ctl.sendLiveSegment(invite(), () => true)).resolves.toBe(0);
  expect(seal).not.toHaveBeenCalled();
  expect(native.broadcastPayload).not.toHaveBeenCalled();
});

test('a group-sealed live receive never enters the call reducer while disabled', async () => {
  jest.spyOn(zeroTrustSecurity, 'openPayload').mockResolvedValue({ verified: true, plaintext: new TextEncoder().encode(JSON.stringify(invite())) } as any);
  const accept = jest.spyOn(callEngine, 'accept');
  await ctl.handleLivePayload(Buffer.from(JSON.stringify({ senderId: 2002 })).toString('base64'));
  expect(accept).not.toHaveBeenCalled();
  expect(callEngine.state.phase).toBe('idle');
});

test('the call sheet shows unavailable and keeps the phone and recorded-message alternatives', async () => {
  useMeshLinkStore.setState({ members: { 2002: { memberId: 2002, lastHeardMs: Date.now(), transport: 'nearby', hops: 1 } as any } });
  await startCallFlow(2002, 'Group member', '+923001234567');
  const s = t(useAppStore.getState().language);
  const last = (Alert.alert as jest.Mock).mock.calls.at(-1);
  expect(last?.[1]).toBe(s.callUnavailable);
  const labels = (last?.[2] ?? []).map((button: { text: string }) => button.text);
  expect(labels).toContain(s.callPhone);
  expect(labels).toContain(s.callSendVoiceNote);
  expect(labels).not.toContain(s.callInApp);
  expect(audio.startCallCapture).not.toHaveBeenCalled();
});
