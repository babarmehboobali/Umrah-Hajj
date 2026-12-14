const mockPermission = jest.fn();
const mockPermissionState = jest.fn();
const mockMode = jest.fn();
const mockStream = jest.fn();

jest.mock('expo-audio', () => ({
  AudioModule: { AudioStream: function () { return mockStream(); } },
  getRecordingPermissionsAsync: () => mockPermissionState(),
  requestRecordingPermissionsAsync: () => mockPermission(),
  setAudioModeAsync: (mode: unknown) => mockMode(mode),
}));
jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: { isOpusAvailable: () => true } }), { virtual: true });

import { audioVoiceEngine as audio } from '@/engines/AudioVoiceEngine';

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>(r => { resolve = r; });
  return { promise, resolve };
}

function recorder() {
  let status: ((s: { isStreaming: boolean }) => void) | undefined;
  return {
    isStreaming: false,
    start: jest.fn(async function (this: { isStreaming: boolean }) { this.isStreaming = true; }),
    stop: jest.fn(function (this: { isStreaming: boolean }) { this.isStreaming = false; }),
    startFileRecordingAsync: jest.fn(async () => ({ uri: 'file:///cache/test.pcm' })),
    stopFileRecordingAsync: jest.fn(async () => ({ uri: 'file:///cache/test.pcm', duration: 0, sampleRate: 16000, channels: 1 })),
    addListener: jest.fn((event: string, fn: (s: { isStreaming: boolean }) => void) => {
      if (event === 'audioStreamStatus') status = fn;
      return { remove: () => { if (event === 'audioStreamStatus') status = undefined; } };
    }),
    notifyStarted() { this.isStreaming = true; status?.({ isStreaming: true }); },
  };
}

beforeEach(() => {
  jest.useFakeTimers();
  mockPermission.mockReset().mockResolvedValue({ granted: true });
  mockPermissionState.mockReset().mockResolvedValue({ granted: true, canAskAgain: true });
  mockMode.mockReset().mockResolvedValue(undefined);
  mockStream.mockReset().mockImplementation(recorder);
});
afterEach(async () => {
  await audio.cancelRecording();
  await audio.stopCallCapture();
  jest.useRealTimers();
});

it('releases the microphone and restores playback mode when voice note file startup rejects', async () => {
  const failed = recorder();
  failed.startFileRecordingAsync.mockRejectedValueOnce(new Error('Cannot create recording file'));
  const retry = recorder();
  retry.start.mockImplementationOnce(async () => {
    if (failed.isStreaming) throw new Error('Microphone still occupied');
    retry.isStreaming = true;
  });
  mockStream.mockReturnValueOnce(failed).mockReturnValueOnce(retry);
  expect(await audio.startRecording()).toBe('recorder_failed');
  expect(failed.stop).toHaveBeenCalledTimes(1);
  expect(failed.isStreaming).toBe(false);
  expect(mockMode).toHaveBeenLastCalledWith(expect.objectContaining({ allowsRecording: false }));
  expect(audio.isRecording()).toBe(false);
  expect(await audio.startRecording()).toBeNull();
  expect(retry.isStreaming).toBe(true);
});

it('cleans up a failing recorder without resetting audio mode for an active call', async () => {
  const recording = recorder();
  const call = recorder();
  const fileReady = deferred<void>();
  recording.startFileRecordingAsync.mockImplementationOnce(async () => {
    await fileReady.promise;
    throw new Error('Cannot create recording file');
  });
  mockStream.mockReturnValueOnce(recording).mockReturnValueOnce(call);
  const opening = audio.startRecording();
  await jest.advanceTimersByTimeAsync(0);
  expect(recording.startFileRecordingAsync).toHaveBeenCalledTimes(1);
  expect(await audio.startCallCapture(false, new AbortController().signal)).toBeNull();
  const modeRequests = mockMode.mock.calls.length;
  fileReady.resolve();
  expect(await opening).toBe('recorder_failed');
  expect(recording.stop).toHaveBeenCalledTimes(1);
  expect(call.stop).not.toHaveBeenCalled();
  expect(mockMode).toHaveBeenCalledTimes(modeRequests);
  expect(audio.isInCall()).toBe(true);
});

it('cancels an unanswered permission prompt and ignores its grant after the next call opens', async () => {
  const permission = deferred<{ granted: boolean }>();
  mockPermission.mockReturnValueOnce(permission.promise);
  const old = new AbortController();
  const opening = audio.startCallCapture(false, old.signal);
  old.abort();
  expect(await opening).toBe('recorder_failed');
  for (let attempt = 0; attempt < 3; attempt++) {
    expect(await audio.startCallCapture(false, new AbortController().signal)).toBeNull();
    await audio.stopCallCapture();
  }
  permission.resolve({ granted: true });
  await Promise.resolve();
  expect(mockStream).toHaveBeenCalledTimes(3);
  expect(audio.isInCall()).toBe(false);
});

it('times out native startup and closes only the obsolete recorder when it activates late', async () => {
  const pending = deferred<void>();
  const first = recorder();
  first.start.mockImplementationOnce(() => pending.promise);
  const second = recorder();
  mockStream.mockReturnValueOnce(first).mockReturnValueOnce(second);
  const opening = audio.startCallCapture(false, new AbortController().signal);
  await jest.advanceTimersByTimeAsync(15_000);
  expect(first.start).toHaveBeenCalled();
  expect(await opening).toBe('recorder_failed');
  expect(await audio.startCallCapture(false, new AbortController().signal)).toBeNull();
  first.notifyStarted();
  expect(first.stop).toHaveBeenCalledTimes(1);
  pending.resolve();
  await Promise.resolve();
  expect(first.addListener.mock.calls.map(c => c[0])).toEqual(['audioStreamStatus']);
  expect(second.stop).not.toHaveBeenCalled();
  expect(second.isStreaming).toBe(true);
});

it('recovers from a permission denial then a stalled audio-mode response', async () => {
  mockPermission.mockResolvedValueOnce({ granted: false });
  expect(await audio.startCallCapture(false, new AbortController().signal)).toBe('mic_denied');
  const pending = deferred<void>();
  mockMode.mockReturnValueOnce(pending.promise);
  const obsolete = recorder();
  mockStream.mockReturnValueOnce(obsolete);
  const opening = audio.startCallCapture(false, new AbortController().signal);
  await jest.advanceTimersByTimeAsync(15_000);
  expect(await opening).toBe('recorder_failed');
  expect(await audio.startCallCapture(false, new AbortController().signal)).toBeNull();
  pending.resolve();
  await Promise.resolve();
  expect(obsolete.start).not.toHaveBeenCalled();
});

it('releases capture immediately and bounds teardown if audio mode reset stalls', async () => {
  expect(await audio.startCallCapture(false, new AbortController().signal)).toBeNull();
  mockMode.mockReturnValueOnce(new Promise(() => {}));
  const stopping = audio.stopCallCapture();
  expect(audio.isInCall()).toBe(false);
  await jest.advanceTimersByTimeAsync(2_000);
  await stopping;
  expect(await audio.startCallCapture(false, new AbortController().signal)).toBeNull();
});


it('does not request already granted voice-note microphone access again', async () => {
  expect(await audio.startRecording()).toBeNull();
  expect(mockPermissionState).toHaveBeenCalledTimes(1);
  expect(mockPermission).not.toHaveBeenCalled();
  expect(mockStream).toHaveBeenCalledTimes(1);
});

it('requests available permission explicitly and never starts capture after denial', async () => {
  mockPermissionState.mockResolvedValueOnce({ granted: false, canAskAgain: true });
  mockPermission.mockResolvedValueOnce({ granted: false });
  expect(await audio.startRecording()).toBe('mic_denied');
  expect(mockPermission).toHaveBeenCalledTimes(1);
  expect(mockStream).not.toHaveBeenCalled();

  mockPermission.mockClear();
  mockPermissionState.mockResolvedValueOnce({ granted: false, canAskAgain: false });
  expect(await audio.startRecording()).toBe('mic_denied');
  expect(mockPermission).not.toHaveBeenCalled();
  expect(mockStream).not.toHaveBeenCalled();
});
