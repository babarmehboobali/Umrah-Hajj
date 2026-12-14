/** Ported from RoamMesh 5.1 (`02588f7`, `9d327df`) for the Hajj copy of the engine (GAP_ANALYSIS P4). */
const mockCreateAudioPlayer = jest.fn();
const mockSetAudioMode = jest.fn<Promise<void>, [unknown]>();

jest.mock('expo-audio', () => ({
  AudioModule: { AudioStream: undefined },
  createAudioPlayer: mockCreateAudioPlayer,
  requestRecordingPermissionsAsync: jest.fn(async () => ({ granted: false })),
  setAudioModeAsync: mockSetAudioMode,
}));
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: { isOpusAvailable: () => true } }), { virtual: true });

import { audioVoiceEngine } from '@/engines/AudioVoiceEngine';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

function playerFixture() {
  return {
    isLoaded: true,
    volume: 1,
    play: jest.fn(),
    pause: jest.fn(),
    remove: jest.fn(),
    setPlaybackRate: jest.fn(),
    addListener: jest.fn(() => ({ remove: jest.fn() })),
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  audioVoiceEngine.stopPlayback();
  mockCreateAudioPlayer.mockReset();
  mockSetAudioMode.mockReset().mockResolvedValue(undefined);
});

afterEach(() => {
  audioVoiceEngine.stopPlayback();
  jest.clearAllTimers();
  jest.useRealTimers();
});

describe('AudioVoiceEngine playback cancellation', () => {
  it('does not create sound when audio-mode setup finishes after playback was stopped', async () => {
    const mode = deferred<void>();
    const player = playerFixture();
    mockSetAudioMode.mockReturnValue(mode.promise);
    mockCreateAudioPlayer.mockReturnValue(player);

    const playing = audioVoiceEngine.playClipAndWait('file:///cache/call.wav', 1000);
    await Promise.resolve(); // playSource is awaiting the native audio-mode change
    audioVoiceEngine.stopPlayback();
    mode.resolve();
    for (let i = 0; i < 6; i++) await Promise.resolve();

    const playCallsAfterStop = player.play.mock.calls.length;
    jest.advanceTimersByTime(1000);
    await playing;

    expect(playCallsAfterStop).toBe(0);
    expect(mockCreateAudioPlayer).not.toHaveBeenCalled();
  });
});
