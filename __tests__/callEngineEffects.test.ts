// Protocol fixture only: production group live voice remains disabled unless independently qualified.
jest.mock('@/config/liveVoice', () => ({ groupLiveVoiceEnabled: () => true }));
/**
 * Port of RoamMesh 5.1 / 01B R7 to Hajj (GAP_ANALYSIS P4): a throwing side effect (ring tone, haptics) must never
 * abort the effect loop, or the call SIGNAL queued behind it is never sent. Behavioural (not a source match): fails
 * on the old `for (const e of step.effects) this.run(e);` loop.
 */
const mockNative = {
  encodeOpusFrame: jest.fn(async () => 'b3B1cw=='),
  decodeOpusFrame: jest.fn(async () => 'AQIA'),
  isOpusAvailable: jest.fn(() => true),
};
const mockAudio = {
  startCallCapture: jest.fn(async () => null),
  stopCallCapture: jest.fn(async () => undefined),
  stopPlayback: jest.fn(),
  setCallSpeaker: jest.fn(async () => undefined),
  onPcm: jest.fn(() => jest.fn()),
  playClipAndWait: jest.fn(async () => true),
  playTestChime: jest.fn(async () => true),
};
const mockVibration = { vibrate: jest.fn(), cancel: jest.fn() };

jest.mock('@modules/umrah-p2p-bridge', () => ({ UmrahP2PBridge: mockNative }), { virtual: true });
jest.mock('@/engines/AudioVoiceEngine', () => ({
  OPUS_SAMPLE_RATE: 16000,
  pcm16PeakLevel: jest.fn(() => 1),
  wrapPcm16AsWav: jest.fn((pcm: Uint8Array) => pcm),
  audioVoiceEngine: mockAudio,
}));
jest.mock('@/engines/NotificationEngine', () => ({ notificationEngine: { onIncoming: jest.fn(async () => undefined) } }));
jest.mock('@/utils/haptics', () => ({ Vibration: mockVibration }));

import { callEngine, useCallStore } from '@/engines/CallEngine';
import { IDLE_CALL } from '@/mesh/CallProtocol';

const engine = callEngine as any;
const transport = {
  send: jest.fn<Promise<number>, [unknown]>(),
  selfId: jest.fn(() => 1001),
  selfName: jest.fn(() => 'Callee'),
};

function signals(): Array<{ t: string; cid: string; to: number }> {
  return transport.send.mock.calls.map(([b]) => b as { k: string; t: string; cid: string; to: number }).filter((b) => b.k === 'call');
}

beforeEach(() => {
  jest.useFakeTimers();
  transport.send.mockReset().mockResolvedValue(1);
  mockVibration.vibrate.mockReset();
  mockVibration.cancel.mockReset();
  engine.transport = transport;
  engine.finished = new Map();
  engine.audioLifecycle = Promise.resolve();
  engine.sendChain = Promise.resolve();
  engine.audioGeneration = 0;
  engine.pendingAudio = 0;
  engine.timer = null;
  engine.resetTimer = null;
  engine.ringTimer = null;
  useCallStore.setState({ call: IDLE_CALL, muted: false, speaker: false, micLevel: 0, hearing: false });
});

afterEach(async () => {
  mockVibration.cancel.mockReset();
  try {
    callEngine.hangup();
  } catch {
    /* already idle */
  }
  await engine.audioLifecycle;
  if (engine.timer) clearInterval(engine.timer);
  engine.timer = null;
  jest.clearAllTimers();
  useCallStore.setState({ call: IDLE_CALL, muted: false, speaker: false, micLevel: 0, hearing: false });
});

describe('CallEngine effect isolation (port of RoamMesh 01B R7)', () => {
  it('a throwing ring stop does not keep the accept signal off the air', async () => {
    expect(callEngine.accept(2002, { k: 'call', t: 'invite', cid: 'cring1', to: 1001, at: Date.now(), n: 'Ali' })).toBe(true);
    expect(useCallStore.getState().call.phase).toBe('ringing');

    mockVibration.cancel.mockImplementation(() => {
      throw new Error('haptics unavailable');
    });
    expect(() => callEngine.answer()).not.toThrow();
    await Promise.resolve();

    expect(useCallStore.getState().call.phase).toBe('active');
    expect(signals()).toEqual([
      expect.objectContaining({ t: 'ring', cid: 'cring1', to: 2002 }),
      expect.objectContaining({ t: 'accept', cid: 'cring1', to: 2002 }),
    ]);
    // The effect after the accept (audio start) still ran.
    await engine.audioLifecycle;
    expect(mockAudio.startCallCapture).toHaveBeenCalled();
  });

  it('a throwing ring start still leaves the call ringing (and the timers armed)', () => {
    mockVibration.vibrate.mockImplementation(() => {
      throw new Error('haptics unavailable');
    });
    expect(() => callEngine.accept(2003, { k: 'call', t: 'invite', cid: 'cring2', to: 1001, at: Date.now(), n: 'Omar' })).not.toThrow();
    expect(useCallStore.getState().call.phase).toBe('ringing');
    expect(engine.timer).not.toBeNull();
  });
});
