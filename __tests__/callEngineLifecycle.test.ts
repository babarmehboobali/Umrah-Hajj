// Protocol fixture only: production group live voice remains disabled unless independently qualified.
jest.mock('@/config/liveVoice', () => ({ groupLiveVoiceEnabled: () => true }));
/** Ported from RoamMesh 5.1 (`02588f7`, `9d327df`) for the Hajj copy of the engine (GAP_ANALYSIS P4). */
const mockNative = {
  encodeOpusFrame: jest.fn<Promise<string>, [string, number, number]>(),
  decodeOpusFrame: jest.fn<Promise<string>, [string, number]>(),
  isOpusAvailable: jest.fn(() => true),
};
const mockAudio = {
  startCallCapture: jest.fn<Promise<null>, [boolean, AbortSignal]>(),
  stopCallCapture: jest.fn<Promise<void>, []>(),
  stopPlayback: jest.fn<void, []>(),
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
import { IDLE_CALL, type CallSignalBody } from '@/mesh/CallProtocol';

const engine = callEngine as any;
const transport = {
  send: jest.fn<Promise<number>, [unknown]>(),
  selfId: jest.fn(() => 1001),
  selfName: jest.fn(() => 'Sender'),
};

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

beforeEach(() => {
  jest.useFakeTimers();
  mockNative.encodeOpusFrame.mockReset().mockResolvedValue('b3B1cw==');
  mockNative.decodeOpusFrame.mockReset().mockResolvedValue('AQIA');
  mockAudio.startCallCapture.mockReset().mockResolvedValue(null);
  mockAudio.stopCallCapture.mockReset().mockResolvedValue(undefined);
  mockAudio.stopPlayback.mockReset();
  mockAudio.onPcm.mockReset().mockReturnValue(jest.fn());
  mockAudio.playClipAndWait.mockReset().mockResolvedValue(true);
  transport.send.mockReset().mockResolvedValue(1);
  callEngine.configure(transport);
  engine.finished.clear();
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
  jest.clearAllTimers();
  useCallStore.setState({ call: IDLE_CALL, muted: false, speaker: false, micLevel: 0, hearing: false });
});

describe('CallEngine asynchronous audio lifecycle', () => {
  it('stops capture that finishes starting after hangup without subscribing PCM', async () => {
    const startingCapture = deferred<null>();
    mockAudio.startCallCapture.mockReturnValue(startingCapture.promise);
    const starting = engine.startAudio();
    await Promise.resolve(); // native permission/startup is now pending

    callEngine.hangup();
    mockAudio.stopCallCapture.mockClear();
    startingCapture.resolve(null);
    await starting;
    await engine.audioLifecycle;

    expect(mockAudio.stopCallCapture).toHaveBeenCalledTimes(1);
    expect(mockAudio.onPcm).not.toHaveBeenCalled();
    expect(engine.unsubPcm).toBeNull();
  });

  it('aborts pending microphone startup on hangup before the replacement call starts', async () => {
    mockAudio.startCallCapture.mockImplementationOnce((_speaker, signal) =>
      new Promise(resolve => signal.addEventListener('abort', () => resolve(null))),
    );
    const opening = engine.startAudio();
    await Promise.resolve();
    const signal = mockAudio.startCallCapture.mock.calls[0]?.[1];
    callEngine.hangup();
    expect(signal?.aborted).toBe(true);
    active('cnew2');
    await engine.startAudio();
    await opening;
    expect(mockAudio.startCallCapture).toHaveBeenCalledTimes(2);
    expect(mockAudio.onPcm).toHaveBeenCalledTimes(1);
  });

  it('does not let an obsolete capture startup overwrite a newer call', async () => {
    const startingCapture = deferred<null>();
    mockAudio.startCallCapture.mockReturnValueOnce(startingCapture.promise).mockResolvedValue(null);
    const oldStart = engine.startAudio();
    await Promise.resolve(); // obsolete native startup must actually be in flight
    callEngine.hangup();

    active('cnew2');
    const newStart = engine.startAudio();
    startingCapture.resolve(null);
    await Promise.all([oldStart, newStart]);
    await engine.audioLifecycle;

    expect(mockAudio.startCallCapture).toHaveBeenCalledTimes(2);
    expect(mockAudio.stopCallCapture).toHaveBeenCalledTimes(1);
    expect(mockAudio.onPcm).toHaveBeenCalledTimes(1);
    expect(engine.unsubPcm).not.toBeNull();
    expect(engine.audioGeneration).toBe(3);
  });

  it('does not let a stalled old-call encode block replacement-call audio', async () => {
    const stalledEncode = deferred<string>();
    mockNative.encodeOpusFrame.mockReturnValueOnce(stalledEncode.promise).mockResolvedValue('bmV3LW9wdXM=');
    engine.queueSegment(new Uint8Array([1]));
    const oldChain = engine.sendChain;
    await Promise.resolve();
    expect(mockNative.encodeOpusFrame).toHaveBeenCalledTimes(1);

    callEngine.hangup();
    active('cnew2');
    await engine.startAudio();
    engine.queueSegment(new Uint8Array([2]));
    const newChain = engine.sendChain;

    try {
      await Promise.resolve();
      await Promise.resolve();
      expect(mockNative.encodeOpusFrame).toHaveBeenCalledTimes(2);
      expect(transport.send.mock.calls.map(([body]: [any]) => body).filter((body: any) => body.k === 'calla' && body.cid === 'cnew2')).toHaveLength(1);
      // The replacement chain settles completely while the obsolete encode is still stalled.
      await newChain;
      expect(engine.pendingAudio).toBe(0);
    } finally {
      stalledEncode.resolve('b2xkLW9wdXM=');
      await oldChain;
      await newChain;
    }

    const audioBodies = transport.send.mock.calls.map(([body]: [any]) => body).filter((body: any) => body.k === 'calla');
    expect(audioBodies).toHaveLength(1);
    expect(audioBodies[0]).toMatchObject({ cid: 'cnew2', op: 'bmV3LW9wdXM=' });
    expect(engine.pendingAudio).toBe(0);
  });

  it('does not start playback when a delayed decode resolves after hangup', async () => {
    const decoding = deferred<string>();
    mockNative.decodeOpusFrame.mockReturnValue(decoding.promise);
    const playing = engine.playSegment(7, 'b3B1cw==', 'cabc1', 2002, engine.audioGeneration);
    await Promise.resolve();

    callEngine.hangup();
    mockAudio.playClipAndWait.mockClear();
    decoding.resolve('AQIA');
    await playing;

    expect(mockAudio.playClipAndWait).not.toHaveBeenCalled();
  });

  it('stops current playback synchronously on hangup', () => {
    callEngine.hangup();
    expect(mockAudio.stopPlayback).toHaveBeenCalled();
  });
});


describe('CallEngine terminal signalling', () => {
  const self = 1001;
  const peer = 2002;
  const receive = (type: CallSignalBody['t'], cid: string, sender = peer): void => {
    callEngine.accept(sender, { k: 'call', t: type, cid, to: self, at: Date.now() });
  };
  const countSignal = (type: CallSignalBody['t'], cid: string): number =>
    transport.send.mock.calls.filter(([body]) => {
      const signal = body as CallSignalBody;
      return signal.k === 'call' && signal.cid === cid && signal.t === type;
    }).length;

  beforeEach(() => useCallStore.setState({ call: IDLE_CALL }));

  it('finishes its bounded group retries despite an apparent group acknowledgement', () => {
    expect(callEngine.dial(peer, 'Ali')).toBe(true);
    const cid = callEngine.state.cid!;
    callEngine.hangup();
    expect(callEngine.state.endReason).toBe('cancelled');
    expect(countSignal('cancel', cid)).toBe(1);
    receive('terminal_ack', cid, 3003);
    jest.advanceTimersByTime(250);
    expect(countSignal('cancel', cid)).toBe(2);
    receive('terminal_ack', cid);
    jest.advanceTimersByTime(1800);
    expect(countSignal('cancel', cid)).toBe(4);
  });

  it('suppresses an invite that arrives after its cancel and keeps repeated cancels idempotent', () => {
    receive('cancel', 'cold1');
    receive('invite', 'cold1');
    receive('cancel', 'cold1');
    expect(callEngine.state.phase).toBe('idle');
    expect(countSignal('terminal_ack', 'cold1')).toBe(0);
    receive('invite', 'cnew2');
    expect(callEngine.state).toMatchObject({ phase: 'ringing', cid: 'cnew2' });
  });

  it('terminates when cancellation crosses accept and a second call connects normally', async () => {
    receive('invite', 'cold1');
    callEngine.answer();
    expect(callEngine.state.phase).toBe('active');
    receive('cancel', 'cold1');
    expect(callEngine.state).toMatchObject({ phase: 'ended', endReason: 'remote_hangup' });
    expect(countSignal('terminal_ack', 'cold1')).toBe(0);

    expect(callEngine.dial(peer, 'Ali')).toBe(true);
    const nextId = callEngine.state.cid!;
    receive('accept', nextId);
    receive('cancel', 'cold1');
    expect(callEngine.state).toMatchObject({ phase: 'active', cid: nextId });
    await engine.audioLifecycle;
    expect(mockAudio.stopCallCapture).toHaveBeenCalledTimes(1);
    expect(mockAudio.onPcm).toHaveBeenCalledTimes(1);
  });

  it('resends terminal control when a delayed remote ring follows the initial retries', () => {
    expect(callEngine.dial(peer, 'Ali')).toBe(true);
    const cid = callEngine.state.cid!;
    callEngine.hangup();
    jest.advanceTimersByTime(5000);
    expect(countSignal('cancel', cid)).toBe(4);
    receive('ring', cid);
    expect(countSignal('cancel', cid)).toBe(5);
    expect(callEngine.state.phase).toBe('idle');
  });
});
