// QA18 (ported from RoamMesh 8ba871f): received call audio streams into one continuous native player
// instead of a new player per clip. Adapted to the Hajj friend-call engine (no group binding).
// Group live voice stays fail-closed here; only the module import needs a stub.
jest.mock('@/config/liveVoice', () => ({ groupLiveVoiceEnabled: () => false }));
const mockNative = {
  encodeOpusFrame: jest.fn<Promise<string>, [string, number, number]>(),
  decodeOpusFrame: jest.fn(),
  isOpusAvailable: jest.fn(() => true),
  startCallPlayout: jest.fn(() => 7),
  writeCallPlayout: jest.fn(() => 100),
  callPlayoutQueuedMs: jest.fn(() => 100),
  stopCallPlayout: jest.fn(),
};
const mockFs = { cacheDirectory: 'file:///cache/', writeAsStringAsync: jest.fn(async () => undefined), deleteAsync: jest.fn(async () => undefined) };
jest.mock('expo-file-system/legacy', () => mockFs);
const mockAudio = {
  startCallCapture: jest.fn(async () => null),
  stopCallCapture: jest.fn(async () => undefined),
  stopPlayback: jest.fn(),
  setCallSpeaker: jest.fn(async () => undefined),
  onPcm: jest.fn(() => jest.fn()),
  playClipAndWait: jest.fn(async () => true),
  playTestChime: jest.fn(async () => true),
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
import { IDLE_CALL } from '@/mesh/CallProtocol';

const engine = callEngine as any;
const transport = {
  send: jest.fn<Promise<number>, [unknown]>(),
  selfId: jest.fn(() => 1001),
  selfName: jest.fn(() => 'Sender'),
};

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

beforeEach(() => {
  jest.useFakeTimers();
  mockNative.encodeOpusFrame.mockReset().mockResolvedValue('b3B1cw==');
  transport.send.mockReset().mockResolvedValue(1);
  callEngine.configure(transport);
  engine.sendChain = Promise.resolve();
  engine.audioLifecycle = Promise.resolve();
  engine.seq = 0;
  engine.audioGeneration = 0;
  engine.pendingAudio = 0;
  engine.timer = null;
  engine.resetTimer = null;
  engine.unsubPcm = null;
  engine.segmenter = null;
  engine.jitter = null;
  engine.pumping = false;
  active();
});

afterEach(async () => {
  await engine.stopAudio();
  await engine.audioLifecycle;
  jest.restoreAllMocks();
  jest.clearAllTimers();
  useCallStore.setState({ call: IDLE_CALL, muted: false, speaker: false, micLevel: 0, hearing: false });
});

describe('CallEngine continuous playout', () => {
  beforeEach(() => {
    // Environment only: the call route is live. Generation, phase, call id and peer checks stay real.
    jest.spyOn(engine, 'routeCurrent').mockReturnValue(true);
    mockNative.decodeOpusFrame.mockReset().mockResolvedValue('cGNtcGNt');
    mockNative.startCallPlayout.mockReset().mockReturnValue(7);
    mockNative.writeCallPlayout.mockReset().mockReturnValue(100);
    mockNative.callPlayoutQueuedMs.mockReset().mockReturnValue(100);
    mockNative.stopCallPlayout.mockReset();
    mockAudio.playClipAndWait.mockClear();
    mockFs.writeAsStringAsync.mockClear();
  });

  it('writes decoded speech to the stream with no WAV file and no per-clip player', async () => {
    const g = engine.audioGeneration;
    await engine.playSegment(1, 'b3B1cw==', 'cabc1', 2002, g);
    await engine.playSegment(2, 'b3B1cw==', 'cabc1', 2002, g);
    expect(mockNative.startCallPlayout).toHaveBeenCalledTimes(1);
    expect(mockNative.startCallPlayout).toHaveBeenCalledWith(16000, 1000);
    expect(mockNative.writeCallPlayout).toHaveBeenNthCalledWith(1, 7, 'cGNtcGNt');
    expect(mockNative.writeCallPlayout).toHaveBeenCalledTimes(2);
    expect(mockAudio.playClipAndWait).not.toHaveBeenCalled();
    expect(mockFs.writeAsStringAsync).not.toHaveBeenCalled();
  });

  it('never writes audio from an older call generation', async () => {
    const stale = engine.audioGeneration;
    await engine.stopAudio();
    await engine.playSegment(1, 'b3B1cw==', 'cabc1', 2002, stale);
    expect(mockNative.writeCallPlayout).not.toHaveBeenCalled();
  });

  it('stops the stream on hang-up and opens a fresh one for the next generation', async () => {
    await engine.playSegment(1, 'b3B1cw==', 'cabc1', 2002, engine.audioGeneration);
    await engine.stopAudio();
    expect(mockNative.stopCallPlayout).toHaveBeenCalled();
    active();
    await engine.playSegment(1, 'b3B1cw==', 'cabc1', 2002, engine.audioGeneration);
    expect(mockNative.startCallPlayout).toHaveBeenCalledTimes(2);
  });

  it('paces by the audio actually waiting so delay cannot build up', async () => {
    mockNative.callPlayoutQueuedMs.mockReturnValue(1500);
    let done = false;
    const p = engine.playSegment(1, 'b3B1cw==', 'cabc1', 2002, engine.audioGeneration).then(() => { done = true; });
    for (let i = 0; i < 5; i++) await Promise.resolve();
    jest.advanceTimersByTime(800);
    for (let i = 0; i < 5; i++) await Promise.resolve();
    expect(done).toBe(false);
    jest.advanceTimersByTime(200);
    await p;
    expect(done).toBe(true);
  });

  it('falls back to the clip path when the native player is unavailable', async () => {
    mockNative.startCallPlayout.mockReturnValue(0);
    await engine.playSegment(1, 'b3B1cw==', 'cabc1', 2002, engine.audioGeneration);
    expect(mockNative.writeCallPlayout).not.toHaveBeenCalled();
    expect(mockAudio.playClipAndWait).toHaveBeenCalledTimes(1);
  });
});
