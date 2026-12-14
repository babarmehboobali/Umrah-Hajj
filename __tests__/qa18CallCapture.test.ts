// QA18 (ported from RoamMesh 182e196): calls record through the echo-cancelled VOICE_COMMUNICATION recorder on Android, keep
// communication mode on speakerphone, and fall back to the generic stream if it cannot start.
const mockMode = jest.fn();
const mockStream = jest.fn();
let pcmCb: ((e: { data: string }) => void) | undefined;
const mockBridge = {
  isOpusAvailable: () => true,
  hasCallCapture: jest.fn(() => true),
  startCallCapture: jest.fn((): string | null => 'aec,ns,agc'),
  stopCallCapture: jest.fn(),
  routeCallAudio: jest.fn(),
  addCallPcmListener: jest.fn((cb: (e: { data: string }) => void) => { pcmCb = cb; return { remove: () => { pcmCb = undefined; } }; }),
};
jest.mock('expo-audio', () => ({
  AudioModule: { AudioStream: function () { return mockStream(); } },
  getRecordingPermissionsAsync: async () => ({ granted: true, canAskAgain: true }),
  requestRecordingPermissionsAsync: async () => ({ granted: true }),
  setAudioModeAsync: (mode: unknown) => mockMode(mode),
}));
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: mockBridge }), { virtual: true });
import { Platform } from 'react-native';
import { audioVoiceEngine as audio, NativeCallStream } from '@/engines/AudioVoiceEngine';

// Hajj's startCallCapture takes (speaker, signal); authorization is enforced by CallEngine.audioIsCurrent.
const start = (speaker = false) => audio.startCallCapture(speaker, new AbortController().signal);
const generic = () => ({ isStreaming: false, start: jest.fn(async function (this: { isStreaming: boolean }) { this.isStreaming = true; }),
  stop: jest.fn(), startFileRecordingAsync: jest.fn(), stopFileRecordingAsync: jest.fn(), addListener: jest.fn(() => ({ remove: jest.fn() })) });

beforeAll(() => { Object.defineProperty(Platform, 'OS', { get: () => 'android', configurable: true }); });
beforeEach(() => {
  mockMode.mockReset().mockResolvedValue(undefined);
  mockStream.mockReset().mockImplementation(generic);
  Object.values(mockBridge).forEach(f => typeof f === 'function' && 'mockClear' in f && (f as jest.Mock).mockClear());
  mockBridge.startCallCapture.mockImplementation(() => 'aec,ns,agc');
});
afterEach(async () => { await audio.stopCallCapture(); });

it('uses the echo-cancelled recorder and delivers its PCM to call listeners', async () => {
  const got: Uint8Array[] = [];
  const off = audio.onPcm((p) => got.push(p));
  expect(await start()).toBeNull();
  expect(mockBridge.startCallCapture).toHaveBeenCalledWith(16000);
  expect(mockStream).not.toHaveBeenCalled();
  expect((audio as unknown as { callStream: unknown }).callStream).toBeInstanceOf(NativeCallStream);
  pcmCb?.({ data: 'AQACAA==' });
  expect(Array.from(got[0]!)).toEqual([1, 0, 2, 0]);
  off();
  await audio.stopCallCapture();
  expect(mockBridge.stopCallCapture).toHaveBeenCalledTimes(1);
  pcmCb?.({ data: 'AQACAA==' });
  expect(got).toHaveLength(1);
});

it('keeps communication mode on speakerphone and lets the bridge choose the speaker', async () => {
  expect(await start(true)).toBeNull();
  expect(mockMode).toHaveBeenCalledWith(expect.objectContaining({ shouldRouteThroughEarpiece: true, allowsRecording: true }));
  expect(mockBridge.routeCallAudio).toHaveBeenLastCalledWith(true);
  await audio.setCallSpeaker(false);
  expect(mockBridge.routeCallAudio).toHaveBeenLastCalledWith(false);
});

it('falls back to the generic stream when the recorder cannot start', async () => {
  mockBridge.startCallCapture.mockImplementation(() => null);
  expect(await start()).toBeNull();
  expect(mockStream).toHaveBeenCalledTimes(1);
  expect((audio as unknown as { callStream: unknown }).callStream).not.toBeInstanceOf(NativeCallStream);
});
