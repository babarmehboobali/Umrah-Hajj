// Protocol fixture only: production group live voice remains disabled unless independently qualified.
jest.mock('@/config/liveVoice', () => ({ groupLiveVoiceEnabled: () => true }));
/** Ported from RoamMesh 5.1 (`02588f7`, `9d327df`) for the Hajj copy of the engine (GAP_ANALYSIS P4). */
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
  onPcm: jest.fn(() => jest.fn()),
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
import { IDLE_CALL } from '@/mesh/CallProtocol';

const SEND_BACKLOG_LIMIT = 2;
const engine = callEngine as any;
const transport = {
  send: jest.fn<Promise<number>, [unknown]>(),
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
  await engine.stopAudio();
  jest.clearAllTimers();
  useCallStore.setState({ call: IDLE_CALL, muted: false, speaker: false, micLevel: 0, hearing: false });
});

describe('CallEngine outgoing audio backpressure and lifecycle', () => {
  it('does not transmit gated or queued audio after hangup', async () => {
    const gate = deferred<string>();
    mockNative.encodeOpusFrame.mockImplementation(() => gate.promise);
    engine.queueSegment(pcm);
    engine.queueSegment(pcm);
    await Promise.resolve();
    expect(mockNative.encodeOpusFrame).toHaveBeenCalledTimes(1);

    callEngine.hangup();
    gate.resolve('b3B1cw==');
    await engine.sendChain;

    expect(audioSends()).toHaveLength(0);
    expect(mockAudio.stopCallCapture).toHaveBeenCalled();
  });

  it('bounds encoding and transport backlog when capture outruns the native encoder', async () => {
    const gate = deferred<string>();
    mockNative.encodeOpusFrame.mockImplementation(() => gate.promise);
    for (let i = 0; i < 10; i++) engine.queueSegment(pcm);
    await Promise.resolve();

    gate.resolve('b3B1cw==');
    await engine.sendChain;

    expect(mockNative.encodeOpusFrame).toHaveBeenCalledTimes(SEND_BACKLOG_LIMIT);
    expect(audioSends()).toHaveLength(SEND_BACKLOG_LIMIT);
    expect(engine.pendingAudio).toBe(0);
  });
});
