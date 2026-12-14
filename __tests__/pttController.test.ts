// Host fixture supplies the real release-default policy input; group live voice stays off.
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { android: { package: 'com.smartpathapps.umrahoffline' }, extra: {} } } }), { virtual: true });

import {
  evaluatePttStart,
  evaluatePttStop,
  pttController,
  registerVolumeKeyPttBridge,
} from '../src/engines/PttController';
import { audioVoiceEngine } from '../src/engines/AudioVoiceEngine';
import { p2pMeshController } from '../src/engines/P2PMeshBridge';
import { useAppStore } from '../src/store/useAppStore';

jest.mock('react-native', () => ({
  Alert: { alert: jest.fn() },
  Linking: { openSettings: jest.fn(() => Promise.resolve()) },
  Platform: { OS: 'android' },
}));

jest.mock('expo-haptics', () => ({
  impactAsync: jest.fn(() => Promise.resolve()),
  notificationAsync: jest.fn(() => Promise.resolve()),
  selectionAsync: jest.fn(() => Promise.resolve()),
  ImpactFeedbackStyle: { Heavy: 'heavy' },
  NotificationFeedbackType: { Success: 'success' },
}));

jest.mock('../src/engines/AudioVoiceEngine', () => ({
  VOICE_ISSUE_TEXT: {
    codec_unavailable: 'Voice codec unavailable',
    mic_denied: 'Microphone permission denied',
    recorder_failed: 'Recorder failed',
    too_short: 'Clip too short',
  },
  audioVoiceEngine: {
    isVoiceAvailable: jest.fn(() => true),
    isRecording: jest.fn(() => false),
    startRecording: jest.fn(() => Promise.resolve(null)),
    stopAndEncodeOpus: jest.fn(() =>
      Promise.resolve({ ok: true, durationSec: 2.5, opusBase64: 'T3B1c0RhdGE=' }),
    ),
    cancelRecording: jest.fn(() => Promise.resolve()),
    setEarpiece: jest.fn(),
    setPlaybackRate: jest.fn(),
  },
}));

jest.mock('../src/engines/P2PMeshBridge', () => ({
  p2pMeshController: {
    sendOpusVoiceNote: jest.fn(() => Promise.resolve(true)),
  },
}));

describe('PttController pure decisions', () => {
  it('blocks start when already recording', () => {
    expect(
      evaluatePttStart({
        isAlreadyRecording: true,
        source: 'button',
        volumeButtonPttEnabled: true,
        voiceAvailable: true,
      }),
    ).toEqual({ allowed: false, reason: 'already_recording' });
  });

  it('honours volumeButtonPtt=false for volume_key source while allowing on-screen button', () => {
    expect(
      evaluatePttStart({
        isAlreadyRecording: false,
        source: 'volume_key',
        volumeButtonPttEnabled: false,
        voiceAvailable: true,
      }),
    ).toEqual({ allowed: false, reason: 'volume_ptt_disabled' });

    expect(
      evaluatePttStart({
        isAlreadyRecording: false,
        source: 'button',
        volumeButtonPttEnabled: false,
        voiceAvailable: true,
      }),
    ).toEqual({ allowed: true });
  });

  it('blocks start when voice codec is unavailable', () => {
    expect(
      evaluatePttStart({
        isAlreadyRecording: false,
        source: 'elderly_button',
        volumeButtonPttEnabled: true,
        voiceAvailable: false,
      }),
    ).toEqual({ allowed: false, reason: 'codec_unavailable' });
  });

  it('prevents sending when stop is called while not recording or when clip is missing', () => {
    expect(
      evaluatePttStop({
        isRecording: false,
        clipOk: true,
        durationSec: 2,
        opusBase64: 'abc',
      }),
    ).toEqual({ shouldSend: false, reason: 'not_recording' });

    expect(
      evaluatePttStop({
        isRecording: true,
        clipOk: false,
        issue: 'recorder_failed',
      }),
    ).toEqual({ shouldSend: false, reason: 'encode_failed', issue: 'recorder_failed' });

    expect(
      evaluatePttStop({
        isRecording: true,
        clipOk: true,
        durationSec: 0,
        opusBase64: '',
      }),
    ).toEqual({ shouldSend: false, reason: 'empty_clip', issue: 'too_short' });
  });

  it('approves valid encoded clip for broadcast', () => {
    expect(
      evaluatePttStop({
        isRecording: true,
        clipOk: true,
        durationSec: 3,
        opusBase64: 'T3B1c0RhdGE=',
      }),
    ).toEqual({ shouldSend: true, durationSec: 3, opusBase64: 'T3B1c0RhdGE=' });
  });
});

describe('PttController runtime orchestration', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    await pttController.cancelPtt();
    useAppStore.setState({
      volumeButtonPtt: true,
      voiceEarpiece: true,
      voiceSlow: true,
      quietMode: true,
    });
  });

  it('starts and stops PTT, syncing earpiece/slow settings and sending Opus audio even in quietMode', async () => {
    const started = await pttController.startPtt({ source: 'button', silentAlert: true });
    expect(started).toBe(true);
    expect(pttController.isPtting()).toBe(true);
    expect(audioVoiceEngine.setEarpiece).toHaveBeenCalledWith(true);
    expect(audioVoiceEngine.setPlaybackRate).toHaveBeenCalledWith(0.75);

    // Second start while active is ignored
    const duplicate = await pttController.startPtt({ source: 'button', silentAlert: true });
    expect(duplicate).toBe(false);

    const sent = await pttController.stopPtt({ silentAlert: true });
    expect(sent).toBe(true);
    expect(pttController.isPtting()).toBe(false);
    expect(p2pMeshController.sendOpusVoiceNote).toHaveBeenCalledWith(2.5, undefined, 'T3B1c0RhdGE=', { to: undefined, liveSid: undefined });
  });

  it('v11.2.0: a direct PTT goes to the target member (not as a file uri)', async () => {
    (p2pMeshController.sendOpusVoiceNote as jest.Mock).mockClear();
    await pttController.startPtt({ source: 'button', targetPeerId: '42' });
    await pttController.stopPtt({ silentAlert: true });
    expect(p2pMeshController.sendOpusVoiceNote).toHaveBeenCalledWith(2.5, undefined, 'T3B1c0RhdGE=', { to: 42, liveSid: undefined });
  });

  it('routes future native volume-key bridge events through PttController and respects store toggle', async () => {
    useAppStore.setState({ volumeButtonPtt: false });
    const { bridge, unregister } = registerVolumeKeyPttBridge();

    const rejected = await bridge.onVolumeKeyDown();
    expect(rejected).toBe(false);
    expect(pttController.isPtting()).toBe(false);

    useAppStore.setState({ volumeButtonPtt: true });
    const accepted = await bridge.onVolumeKeyDown();
    expect(accepted).toBe(true);
    expect(pttController.isPtting()).toBe(true);

    const sent = await bridge.onVolumeKeyUp();
    expect(sent).toBe(true);
    unregister();
  });
});
