jest.mock('@/config/liveVoice', () => ({ groupLiveVoiceEnabled: () => false }));
const mockNative = {
  encodeOpusFrame: jest.fn<Promise<string>, [string, number, number]>(),
  decodeOpusFrame: jest.fn(),
  isOpusAvailable: jest.fn(() => true),
};
const mockAudio = {
  startCallCapture: jest.fn(async () => null),
  stopCallCapture: jest.fn(async () => undefined),
  stopPlayback: jest.fn(),
  setCallSpeaker: jest.fn(async () => undefined),
  onPcm: jest.fn((_listener: (pcm: Uint8Array) => void) => jest.fn()),
  playClipAndWait: jest.fn(async () => undefined),
  playTestChime: jest.fn(async () => undefined),
};

jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: mockNative }), { virtual: true });
jest.mock('@/engines/AudioVoiceEngine', () => ({
  OPUS_SAMPLE_RATE: 16000,
  pcm16PeakLevel: jest.fn(() => 1),
  wrapPcm16AsWav: jest.fn((pcm: Uint8Array) => pcm),
  audioVoiceEngine: mockAudio,
}));
jest.mock('@/engines/NotificationEngine', () => ({ notificationEngine: { onIncoming: jest.fn(async () => undefined) } }));
jest.mock('@/utils/haptics', () => ({ Vibration: { vibrate: jest.fn(), cancel: jest.fn() } }));

import { callEngine, useCallStore } from '@/engines/CallEngine';
import { friendCallChannel } from '@/features/call/friendCallChannel';
import { randomBytes } from 'crypto';

let mockGeneration = 1;
let mockLocked = false;
jest.mock('@/engines/IdentityRestoreJournal', () => ({
  identityRestoreRunning: () => false, identityRestoreGeneration: () => mockGeneration,
}));
jest.mock('@/engines/ProfileIdentity', () => ({ profileIdentity: {
  publicKeyHex: () => 'test-profile', recoveryState: () => null,
} }));
jest.mock('@/store/secureKv', () => ({
  secureStorageStatus: () => ({ mode: mockLocked ? 'locked' : 'encrypted' }),
}));
jest.mock('@/features/nearby/useFriendChatStore', () => ({
  useFriendChatStore: {getState: () => ({add: jest.fn()})},
}));

it('binds a no-group call to the authenticated friend and stops delayed sends across restore', async () => {
  jest.useFakeTimers();
  const groupSend = jest.fn(async () => 1);
  callEngine.configure({ selfId: () => 11, selfName: () => 'Local', send: groupSend });
  let allowed = true;
  const sendLive = jest.fn(async () => 1);
  friendCallChannel.configure({
    now: Date.now, random: n => new Uint8Array(randomBytes(n)), selfMemberId: () => 11,
    myUserId: () => 'HUR-AAAA', peerAllowed: (id, member) => allowed && id === 'HUR-BBBB' && member === 22,
    sendLive, deliver: (id, body) => callEngine.accept(id, body, 'friend'),
  });
  let current = () => false;
  friendCallChannel.setInviteSender(async (_, __, check) => { current = check; return check(); });
  expect(callEngine.dialFriend('HUR-BBBB', 23, 'Peer')).toBe(false);
  expect(callEngine.dialFriend('HUR-BBBB', 22, 'Peer')).toBe(true);
  const cid = callEngine.state.cid!;
  const frame = {k: 'call', t: 'ring', cid, to: 11, at: Date.now()};
  expect(current()).toBe(true);
  callEngine.accept(22, frame);
  callEngine.accept(23, frame, 'friend');
  expect(callEngine.state.remoteRinging).toBeFalsy();
  callEngine.accept(22, frame, 'friend');
  expect(callEngine.state.remoteRinging).toBe(true);
  allowed = false;
  expect(friendCallChannel.binding(cid, 22)).toBeNull();
  allowed = true;
  mockGeneration++;
  callEngine.accept(22, {...frame, t:'accept'}, 'friend');
  expect(callEngine.state.phase).toBe('calling');
  jest.advanceTimersByTime(501);
  expect(callEngine.state.phase).toBe('ended');
  expect(sendLive).not.toHaveBeenCalled();
  expect(groupSend).not.toHaveBeenCalled();
  jest.advanceTimersByTime(46000);
  expect(friendCallChannel.owns(cid)).toBe(false);
  mockLocked = true;
  expect(callEngine.dialFriend('HUR-BBBB', 22, 'Peer')).toBe(false);
  jest.useRealTimers();
});
jest.mock('@/store/useAppStore', () => ({ useAppStore: {getState: () => ({language:'en', profile:{memberId:11}})}}));
jest.mock('@/store/useMeshStore', () => ({ useMeshStore: {getState: () => ({})}}));
