import { Alert, Linking, Platform } from 'react-native';
import * as Haptics from '@/utils/haptics';
import { audioVoiceEngine, type VoiceIssue } from '@/engines/AudioVoiceEngine';
import { p2pMeshController } from '@/engines/P2PMeshBridge';
import { livePttEngine } from '@/engines/LivePttEngine';
import { useAppStore } from '@/store/useAppStore';
import { t } from '@/i18n/translations';

export type PttTriggerSource = 'button' | 'elderly_button' | 'volume_key';

export interface PttDecisionInput {
  isAlreadyRecording: boolean;
  source: PttTriggerSource;
  volumeButtonPttEnabled: boolean;
  voiceAvailable: boolean;
}

export type PttStartDecision =
  | { allowed: true }
  | { allowed: false; reason: 'already_recording' | 'volume_ptt_disabled' | 'codec_unavailable' };

export interface PttStopDecisionInput {
  isRecording: boolean;
  clipOk: boolean;
  issue?: VoiceIssue;
  durationSec?: number;
  opusBase64?: string;
}

export type PttStopDecision =
  | { shouldSend: true; durationSec: number; opusBase64: string }
  | { shouldSend: false; reason: 'not_recording' | 'encode_failed' | 'empty_clip'; issue?: VoiceIssue };

export interface PttStateSnapshot {
  isTalking: boolean;
  source: PttTriggerSource | null;
  targetPeerId?: string;
  lastError: string | null;
}

type PttListener = (state: PttStateSnapshot) => void;

function getStrings() {
  const language = useAppStore.getState().language;
  return t(language);
}

function getLocalizedVoiceIssueText(issue: VoiceIssue): string {
  const strings = getStrings();
  switch (issue) {
    case 'mic_denied':
      return strings.pttVoiceIssueMicDenied;
    case 'codec_unavailable':
      return strings.pttVoiceIssueCodecUnavailable;
    case 'too_short':
      return strings.pttVoiceIssueTooShort;
    case 'silent':
      return strings.pttVoiceIssueSilent;
    case 'encode_failed':
      return strings.pttVoiceIssueEncodeFailed;
    case 'decode_failed':
      return strings.pttVoiceIssueDecodeFailed;
    case 'playback_failed':
      return strings.pttVoiceIssuePlaybackFailed;
    case 'recorder_failed':
    default:
      return strings.pttVoiceIssueRecorderFailed;
  }
}

/**
 * Pure decision logic for starting a Push-to-Talk transmission.
 * Unit-testable without React Native runtime dependencies.
 */
export function evaluatePttStart(input: PttDecisionInput): PttStartDecision {
  if (input.isAlreadyRecording) {
    return { allowed: false, reason: 'already_recording' };
  }
  if (input.source === 'volume_key' && !input.volumeButtonPttEnabled) {
    return { allowed: false, reason: 'volume_ptt_disabled' };
  }
  if (!input.voiceAvailable) {
    return { allowed: false, reason: 'codec_unavailable' };
  }
  return { allowed: true };
}

/**
 * Pure decision logic for stopping and dispatching a Push-to-Talk clip.
 */
export function evaluatePttStop(input: PttStopDecisionInput): PttStopDecision {
  if (!input.isRecording) {
    return { shouldSend: false, reason: 'not_recording' };
  }
  if (!input.clipOk) {
    return { shouldSend: false, reason: 'encode_failed', issue: input.issue ?? 'recorder_failed' };
  }
  if (!input.opusBase64 || (input.durationSec ?? 0) <= 0) {
    return { shouldSend: false, reason: 'empty_clip', issue: 'too_short' };
  }
  return {
    shouldSend: true,
    durationSec: input.durationSec ?? 1,
    opusBase64: input.opusBase64,
  };
}

function showVoiceErrorWithSettingsOption(issue: VoiceIssue): void {
  const strings = getStrings();
  const message = getLocalizedVoiceIssueText(issue);
  if (issue === 'mic_denied') {
    Alert.alert(strings.pttMicRequiredTitle, message, [
      { text: strings.cancel, style: 'cancel' },
      {
        text: strings.pttOpenSettings,
        onPress: () => {
          void Linking.openSettings().catch(() => {});
        },
      },
    ]);
    return;
  }
  Alert.alert(strings.pttWalkieTalkieTitle, message);
}

class PttControllerService {
  private state: PttStateSnapshot = {
    isTalking: false,
    source: null,
    targetPeerId: undefined,
    lastError: null,
  };

  private listeners = new Set<PttListener>();

  getState(): PttStateSnapshot {
    return { ...this.state };
  }

  isPtting(): boolean {
    return this.state.isTalking;
  }

  subscribe(listener: PttListener): () => void {
    this.listeners.add(listener);
    listener(this.getState());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snapshot = this.getState();
    this.listeners.forEach((fn) => fn(snapshot));
  }

  /**
   * Ensures AudioVoiceEngine matches persisted store flags before any playback or recording.
   */
  syncAudioRoutingFromStore(): void {
    const { voiceEarpiece, voiceSlow } = useAppStore.getState();
    audioVoiceEngine.setEarpiece(Boolean(voiceEarpiece));
    audioVoiceEngine.setPlaybackRate(voiceSlow ? 0.75 : 1.0);
  }

  /**
   * Begins Push-to-Talk capture. Quiet mode still allows outgoing PTT alerts/voice.
   */
  async startPtt(options?: { source?: PttTriggerSource; targetPeerId?: string; silentAlert?: boolean }): Promise<boolean> {
    const source: PttTriggerSource = options?.source ?? 'button';
    const storeState = useAppStore.getState();

    const decision = evaluatePttStart({
      isAlreadyRecording: this.state.isTalking || audioVoiceEngine.isRecording(),
      source,
      volumeButtonPttEnabled: Boolean(storeState.volumeButtonPtt),
      voiceAvailable: audioVoiceEngine.isVoiceAvailable(),
    });

    if (!decision.allowed) {
      if (decision.reason === 'codec_unavailable') {
        this.state = { ...this.state, lastError: getLocalizedVoiceIssueText('codec_unavailable') };
        this.emit();
        if (!options?.silentAlert) {
          showVoiceErrorWithSettingsOption('codec_unavailable');
        }
      }
      return false;
    }

    this.syncAudioRoutingFromStore();

    const issue = await audioVoiceEngine.startRecording();
    if (issue) {
      this.state = {
        isTalking: false,
        source: null,
        targetPeerId: undefined,
        lastError: getLocalizedVoiceIssueText(issue),
      };
      this.emit();
      if (!options?.silentAlert) {
        showVoiceErrorWithSettingsOption(issue);
      }
      return false;
    }

    this.state = {
      isTalking: true,
      source,
      targetPeerId: options?.targetPeerId,
      lastError: null,
    };
    this.emit();
    // v11.2.0 live walkie: group talk also streams near-live when a fast link (Nearby/Wi-Fi/LAN) is up.
    if (!options?.targetPeerId) livePttEngine.begin();

    void Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy).catch(() => {});
    return true;
  }

  /**
   * Stops Push-to-Talk capture, encodes Opus, and broadcasts to the group (or target peer).
   */
  async stopPtt(options?: { silentAlert?: boolean }): Promise<boolean> {
    const wasRecording = this.state.isTalking || audioVoiceEngine.isRecording();
    const targetPeerId = this.state.targetPeerId;
    const strings = getStrings();

    this.state = {
      ...this.state,
      isTalking: false,
      source: null,
      targetPeerId: undefined,
    };
    this.emit();

    if (!wasRecording) {
      return false;
    }

    const clip = await audioVoiceEngine.stopAndEncodeOpus();
    const liveSid = await livePttEngine.end().catch(() => null);
    const stopDecision = evaluatePttStop({
      isRecording: true,
      clipOk: clip.ok,
      issue: clip.ok ? undefined : clip.issue,
      durationSec: clip.ok ? clip.durationSec : undefined,
      opusBase64: clip.ok ? clip.opusBase64 : undefined,
    });

    if (!stopDecision.shouldSend) {
      const issue = stopDecision.issue ?? 'recorder_failed';
      this.state = { ...this.state, lastError: getLocalizedVoiceIssueText(issue) };
      this.emit();
      if (!options?.silentAlert && issue !== 'too_short') {
        showVoiceErrorWithSettingsOption(issue);
      }
      return false;
    }

    this.syncAudioRoutingFromStore();
    // v11.2.0 fix: targetPeerId used to be passed as the local file uri (DMs went to the whole group).
    const to = targetPeerId !== undefined && Number.isFinite(Number(targetPeerId)) ? Number(targetPeerId) : undefined;
    const sent = await p2pMeshController.sendOpusVoiceNote(stopDecision.durationSec, undefined, stopDecision.opusBase64, {
      to,
      liveSid: liveSid ?? undefined,
    });

    if (!sent) {
      const noGroupMsg = strings.pttNotSentJoinGroupFirst;
      this.state = { ...this.state, lastError: noGroupMsg };
      this.emit();
      if (!options?.silentAlert) {
        Alert.alert(strings.pttWalkieTalkieTitle, noGroupMsg);
      }
      return false;
    }

    this.state = { ...this.state, lastError: null };
    this.emit();
    void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => {});
    return true;
  }

  /**
   * Cancels an active recording without sending.
   */
  async cancelPtt(): Promise<void> {
    this.state = {
      isTalking: false,
      source: null,
      targetPeerId: undefined,
      lastError: null,
    };
    this.emit();
    livePttEngine.cancel();
    if (audioVoiceEngine.isRecording()) {
      await audioVoiceEngine.cancelRecording();
    }
  }
}

export const pttController = new PttControllerService();

export interface VolumeKeyPttNativeBridge {
  onVolumeKeyDown: () => Promise<boolean>;
  onVolumeKeyUp: () => Promise<boolean>;
  isSupportedOnPlatform: boolean;
}

/**
 * JS entry point prepared for a future native hardware volume-key listener.
 * Currently returns a no-op listener registration because native volume interception is excluded.
 */
export function registerVolumeKeyPttBridge(): {
  bridge: VolumeKeyPttNativeBridge;
  unregister: () => void;
} {
  const bridge: VolumeKeyPttNativeBridge = {
    onVolumeKeyDown: () => pttController.startPtt({ source: 'volume_key', silentAlert: true }),
    onVolumeKeyUp: () => pttController.stopPtt({ silentAlert: true }),
    isSupportedOnPlatform: Platform.OS === 'android' && false,
  };

  return {
    bridge,
    unregister: () => {
      void pttController.cancelPtt();
    },
  };
}
