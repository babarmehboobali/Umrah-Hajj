// Protocol fixture only: production group live voice remains disabled unless independently qualified.
jest.mock('@/config/liveVoice', () => ({ groupLiveVoiceEnabled: () => true }));
/** Hajj stale/muted audio regressions using the existing call-queue fixture and controlled native encoding. */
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

import * as signal from '@/engines/CallSignalFilter';
import { callEngine, useCallStore } from '@/engines/CallEngine';
import { IDLE_CALL } from '@/mesh/CallProtocol';

const SEND_BACKLOG_LIMIT = 2;
const engine = callEngine as any;
const transport = {
  send: jest.fn<Promise<number>, [unknown, (() => boolean)?]>(),
  selfId: jest.fn(() => 1001),
  selfName: jest.fn(() => 'Sender'),
};
const pcm = new Uint8Array([1, 0, 2, 0]);

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

function active(cid = 'cabc1'): void {
  useCallStore.setState({
    call: {
      ...IDLE_CALL,
      phase: 'active',
      cid,
      peerId: 2002,
      peerName: 'Ali',
      direction: 'out',
      startedMs: 1,
      connectedMs: 1,
      lastHeardMs: Date.now(),
    },
    muted: false,
    speaker: false,
    micLevel: 0,
    hearing: false,
  });
}

function audioSends(): unknown[] {
  return transport.send.mock.calls.map(([body]) => body).filter((body) => (body as { k?: string }).k === 'calla');
}

beforeEach(() => {
  jest.useFakeTimers();
  mockNative.encodeOpusFrame.mockReset().mockResolvedValue('b3B1cw==');
  transport.send.mockReset().mockResolvedValue(1);
  engine.transport = transport;
  engine.sendChain = Promise.resolve();
  engine.seq = 0;
  engine.muteGeneration = 0;
  engine.audioLifecycle = Promise.resolve();
  mockAudio.onPcm.mockClear();
  engine.audioGeneration = 0;
  engine.pendingAudio = 0;
  engine.timer = null;
  engine.resetTimer = null;
  engine.unsubPcm = null;
  engine.segmenter = null;
  engine.jitter = null;
  active();
});

afterEach(async () => {
  jest.restoreAllMocks();
  await engine.stopAudio();
  jest.clearAllTimers();
  useCallStore.setState({ call: IDLE_CALL, muted: false, speaker: false, micLevel: 0, hearing: false });
});

describe('release: mute and stale audio stop at the current capture epoch', () => {
  it('drops obsolete encoded and queued segments after a stall, then accepts live speech', async () => {
    const gate = deferred<string>();
    mockNative.encodeOpusFrame.mockImplementationOnce(() => gate.promise);
    engine.queueSegment(pcm);
    engine.queueSegment(pcm);
    await Promise.resolve();
    expect(mockNative.encodeOpusFrame).toHaveBeenCalledTimes(1);
    jest.advanceTimersByTime(1_201);
    gate.resolve('b3B1cw==');
    await engine.sendChain;
    expect(audioSends()).toHaveLength(0);
    expect(engine.pendingAudio).toBe(0);
    engine.queueSegment(pcm);
    await engine.sendChain;
    expect(audioSends()).toHaveLength(1);
  });

  it.each([false, true])('mute while encoding invalidates audio even when unmute=%s', async (unmute) => {
    const gate = deferred<string>();
    mockNative.encodeOpusFrame.mockImplementationOnce(() => gate.promise);
    engine.queueSegment(pcm);
    await Promise.resolve();
    callEngine.setMuted(true);
    if (unmute) callEngine.setMuted(false);
    gate.resolve('b3B1cw==');
    await engine.sendChain;
    expect(audioSends()).toHaveLength(0);
  });

  it('muting discards a partial segment and never feeds muted PCM into the next unmuted segment', async () => {
    // A DC input is deliberately removed by the live speech filter. Check every raw
    // byte at its input, then compare every encoder byte with fresh-only filtering.
    const filter = signal.callSpeech;
    const capture = jest.spyOn(signal, 'callSpeech');
    await engine.startAudio();
    expect(mockAudio.onPcm).toHaveBeenCalledTimes(1);
    const listener = mockAudio.onPcm.mock.calls[mockAudio.onPcm.mock.calls.length - 1]![0];
    listener(new Uint8Array(10_000).fill(1));
    callEngine.setMuted(true);
    listener(new Uint8Array(15_000).fill(2));
    callEngine.setMuted(false);
    const fresh = new Uint8Array(19_200).fill(3);
    listener(fresh);
    await engine.sendChain;
    expect(mockNative.encodeOpusFrame).toHaveBeenCalledTimes(1);
    const encodedInput = Buffer.from(mockNative.encodeOpusFrame.mock.calls[0]![0], 'base64');
    expect(encodedInput.length).toBe(fresh.length);
    expect(capture).toHaveBeenCalledTimes(1);
    const raw = capture.mock.calls[0]![0];
    expect(raw.length).toBe(fresh.length);
    expect(raw.every((byte) => byte === 3)).toBe(true);
    expect(encodedInput.equals(Buffer.from(filter(new Uint8Array(19_200).fill(3))))).toBe(true);
  });

  it('filters only fresh nonconstant speech after unmute and sends exactly one segment', async () => {
    const filter = signal.callSpeech;
    const capture = jest.spyOn(signal, 'callSpeech');
    await engine.startAudio();
    const listener = mockAudio.onPcm.mock.calls[0]![0];
    listener(Uint8Array.from({length: 10_000}, (_,i) => i % 241));
    callEngine.setMuted(true);
    listener(Uint8Array.from({length: 15_000}, (_,i) => 255 - i % 139));
    callEngine.setMuted(false);
    const fresh = Uint8Array.from({length: 19_200}, (_,i) => (i * 37 + 89) & 255);
    const expected = new Uint8Array(fresh);
    listener(fresh);
    await engine.sendChain;
    expect(capture).toHaveBeenCalledTimes(1);
    expect(Buffer.from(capture.mock.calls[0]![0]).equals(Buffer.from(expected))).toBe(true);
    expect(mockNative.encodeOpusFrame).toHaveBeenCalledTimes(1);
    const encodedInput = Buffer.from(mockNative.encodeOpusFrame.mock.calls[0]![0], 'base64');
    const speech = Buffer.from(filter(expected));
    expect(speech.some(byte => byte !== 0)).toBe(true);
    expect(encodedInput.equals(speech)).toBe(true);
    expect(audioSends()).toHaveLength(1);
  });

  it('hands the transport an authorization callback that fails after mute/unmute', async () => {
    engine.queueSegment(pcm);
    await engine.sendChain;
    const authorize = transport.send.mock.calls[0]?.[1];
    expect(typeof authorize).toBe('function');
    expect(authorize?.()).toBe(true);
    callEngine.setMuted(true);
    callEngine.setMuted(false);
    expect(authorize?.()).toBe(false);
  });
});
