import { communicationQa, communicationQaEnabled } from '@/features/nearby/communicationQa';
import { Platform } from 'react-native';
import * as FileSystem from 'expo-file-system/legacy';
import { currentAlertPolicy } from '@/utils/haptics';
import {
  AudioModule,
  createAudioPlayer,
  getRecordingPermissionsAsync,
  requestRecordingPermissionsAsync,
  setAudioModeAsync,
  type AudioPlayer,
  type AudioStatus,
} from 'expo-audio';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { base64ToBytes, bytesToBase64 } from './BeaconProtocol';

export function wrapPcm16AsWav(pcmBytes: Uint8Array, sampleRate = 16000, channels = 1): Uint8Array {
  const header = new Uint8Array(44);
  const view = new DataView(header.buffer);
  const writeAscii = (offset: number, str: string) => {
    for (let i = 0; i < str.length; i++) header[offset + i] = str.charCodeAt(i);
  };
  writeAscii(0, 'RIFF');
  view.setUint32(4, 36 + pcmBytes.length, true);
  writeAscii(8, 'WAVE');
  writeAscii(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, channels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * channels * 2, true);
  view.setUint16(32, channels * 2, true);
  view.setUint16(34, 16, true);
  writeAscii(36, 'data');
  view.setUint32(40, pcmBytes.length, true);
  const out = new Uint8Array(44 + pcmBytes.length);
  out.set(header, 0);
  out.set(pcmBytes, 44);
  return out;
}

export function stripWavHeaderIfPresent(bytes: Uint8Array): Uint8Array {
  if (bytes.length > 44 && bytes[0] === 0x52 && bytes[1] === 0x49 && bytes[2] === 0x46 && bytes[3] === 0x46) {
    return bytes.subarray(44);
  }
  return bytes;
}

/* eslint-disable @typescript-eslint/no-var-requires */
const DUA_AUDIO: Record<string, number> = {
  'tawaf-yemeni': require('../../assets/audio/quran_002201.mp3'), // Al-Baqarah 2:201
  'maqam-ibrahim-ayah': require('../../assets/audio/quran_002125.mp3'), // Al-Baqarah 2:125
  'sai-safa': require('../../assets/audio/quran_002158.mp3'), // Al-Baqarah 2:158
};
/* eslint-enable @typescript-eslint/no-var-requires */


/** v10: Opus wants 16 kHz mono PCM16. AudioStream may deliver the hardware rate, so resample linearly. */
export function resamplePcm16(pcm: Uint8Array, fromRate: number, toRate = 16000): Uint8Array {
  if (fromRate === toRate || fromRate <= 0) return pcm;
  const inView = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  const inSamples = Math.floor(pcm.byteLength / 2);
  const outSamples = Math.max(0, Math.floor((inSamples * toRate) / fromRate));
  const out = new Uint8Array(outSamples * 2);
  const outView = new DataView(out.buffer);
  const ratio = fromRate / toRate;
  for (let i = 0; i < outSamples; i++) {
    const pos = i * ratio;
    const i0 = Math.floor(pos);
    const i1 = Math.min(inSamples - 1, i0 + 1);
    const frac = pos - i0;
    const a = inView.getInt16(i0 * 2, true);
    const b = inView.getInt16(i1 * 2, true);
    outView.setInt16(i * 2, Math.round(a + (b - a) * frac), true);
  }
  return out;
}

/** Peak level 0..1 of PCM16 — used to tell "mic captured silence" apart from a real recording. */
/** Interleaved L/R int16 → mono int16 (average). */
export function downmixStereoPcm16(pcm: Uint8Array): Uint8Array {
  const frames = Math.floor(pcm.byteLength / 4);
  const src = new DataView(pcm.buffer, pcm.byteOffset, frames * 4);
  const out = new Uint8Array(frames * 2);
  const dst = new DataView(out.buffer);
  for (let i = 0; i < frames; i++) dst.setInt16(i * 2, Math.round((src.getInt16(i * 4, true) + src.getInt16(i * 4 + 2, true)) / 2), true);
  return out;
}

export function pcm16PeakLevel(pcm: Uint8Array): number {
  const view = new DataView(pcm.buffer, pcm.byteOffset, pcm.byteLength);
  let peak = 0;
  for (let i = 0; i + 1 < pcm.byteLength; i += 2) {
    const v = Math.abs(view.getInt16(i, true));
    if (v > peak) peak = v;
  }
  return peak / 32768;
}

export const MAX_PTT_SECONDS = 25;
export const OPUS_SAMPLE_RATE = 16000;

export type VoiceIssue =
  | 'mic_denied'
  | 'recorder_failed'
  | 'too_short'
  | 'silent'
  | 'codec_unavailable'
  | 'encode_failed'
  | 'decode_failed'
  | 'playback_failed';

/** Plain-language reason shown to the user (no codec jargon). */
export const VOICE_ISSUE_TEXT: Record<VoiceIssue, string> = {
  mic_denied: 'Microphone permission is off. Allow it in Settings so your family can hear you.',
  recorder_failed: 'The microphone could not start. Close other apps using the mic and try again.',
  too_short: 'Hold the button a little longer while you speak.',
  silent: 'Nothing was heard. Speak closer to the phone and try again.',
  codec_unavailable: 'Voice is not available on this build. Text messages still work.',
  encode_failed: 'Your voice could not be prepared for sending. Try again.',
  decode_failed: 'This voice message could not be opened.',
  playback_failed: 'The phone could not play the sound. Check the volume and silent mode.',
};

export type RecordResult =
  | { ok: true; durationSec: number; opusBase64: string; byteLength: number; peak: number; wavUri?: string }
  | { ok: false; issue: VoiceIssue };

type StreamLike = {
  start: () => Promise<void>;
  stop: () => void;
  readonly isStreaming: boolean;
  release?: () => void;
  startFileRecordingAsync: (o?: { format?: 'wav' | 'pcm'; directory?: 'cache' | 'document' }) => Promise<{ uri: string }>;
  stopFileRecordingAsync: () => Promise<{ uri: string; duration: number; sampleRate: number; channels: number }>;
  addListener?: {
    (ev: 'audioStreamBuffer', cb: (b: { data: ArrayBuffer; sampleRate: number; channels: number }) => void): { remove: () => void };
    (ev: 'audioStreamStatus', cb: (status: { isStreaming: boolean }) => void): { remove: () => void };
  };
};

/**
 * QA18: call microphone through the bridge's VOICE_COMMUNICATION recorder with platform echo
 * cancellation, noise suppression and gain control. Same StreamLike contract as AudioStream, so the
 * call lifecycle (timeouts, obsolete-stream cleanup, PCM tap) is unchanged.
 */
export class NativeCallStream implements StreamLike {
  private on = false;
  effects: string | null = null;
  get isStreaming(): boolean { return this.on; }
  async start(): Promise<void> {
    const effects = UmrahP2PBridge.startCallCapture(OPUS_SAMPLE_RATE);
    if (effects === null) throw new Error('native call capture unavailable');
    this.effects = effects;
    this.on = true;
  }
  stop(): void {
    if (!this.on) return;
    this.on = false;
    UmrahP2PBridge.stopCallCapture();
  }
  startFileRecordingAsync(): Promise<{ uri: string }> { return Promise.reject(new Error('not a recording stream')); }
  stopFileRecordingAsync(): Promise<{ uri: string; duration: number; sampleRate: number; channels: number }> { return Promise.reject(new Error('not a recording stream')); }
  addListener = ((ev: string, cb: (b: { data: ArrayBuffer; sampleRate: number; channels: number }) => void) => {
    if (ev !== 'audioStreamBuffer') return { remove: () => undefined };
    return UmrahP2PBridge.addCallPcmListener((e) => {
      if (!this.on || typeof e?.data !== 'string') return;
      const b = base64ToBytes(e.data);
      cb({ data: b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, sampleRate: OPUS_SAMPLE_RATE, channels: 1 });
    });
  }) as unknown as StreamLike['addListener'];
}

/** v11.2.0 live walkie: 16 kHz mono PCM16 chunks delivered while recording. */
export type PcmChunkListener = (pcm16k: Uint8Array) => void;

/** v11.2.0 dua player: playback id used in PlaybackState for a dua. */
export function duaPlaybackId(duaId: string): string {
  return `dua:${duaId}`;
}

export type PlaybackState = { id: string | null; playing: boolean; positionSec: number; durationSec: number };

class AudioVoiceEngineService {
  private recordingStartMs = 0;
  private syntheticVoiceQa = false;
  private heldPcm: Uint8Array | null = null;
  private stream: StreamLike | null = null;
  private activePlayer: AudioPlayer | null = null;
  /** Invalidates pending audio-mode/player startup when playback is stopped or replaced. */
  private playbackGeneration = 0;
  private pcmListeners = new Set<PcmChunkListener>();
  private streamSub: { remove: () => void } | null = null;
  private playerSub: { remove: () => void } | null = null;
  lastIssue: VoiceIssue | null = null;

  /** Is the native voice codec in this build? (v9 silently passed raw bytes through when it was not.) */
  isVoiceAvailable(): boolean {
    return UmrahP2PBridge.isOpusAvailable();
  }

  /** v10.2: elderly "hold phone to ear" option routes voice through the earpiece (clearer in traffic). */
  private earpiece = false;
  setEarpiece(on: boolean) {
    this.earpiece = on;
  }
  isEarpiece(): boolean {
    return this.earpiece;
  }
  private rate = 1;
  /** v10.2: slow playback (0.75×) for elderly listeners. */
  setPlaybackRate(rate: number) {
    this.rate = Math.max(0.5, Math.min(2.0, rate));
    try {
      if (!this.callStream) this.activePlayer?.setPlaybackRate(this.rate, 'high');
    } catch {
      /* ignore */
    }
  }
  getPlaybackRate(): number {
    return this.rate;
  }

  // v11.3.0 in-app call: mic stays open (no file) while segments play; earpiece by default to limit echo.
  private callStream: StreamLike | null = null;
  private callSpeaker = false;

  private async setMode(recording: boolean): Promise<void> {
    const inCall = this.callStream !== null;
    // QA18: an echo-cancelled call keeps communication mode on speaker too; the bridge picks the device.
    const nativeCall = inCall && this.callStream instanceof NativeCallStream;
    try {
      await setAudioModeAsync({
        playsInSilentMode: true,
        allowsRecording: inCall || recording,
        interruptionMode: inCall ? 'doNotMix' : 'duckOthers',
        shouldPlayInBackground: inCall,
        shouldRouteThroughEarpiece: nativeCall ? true : inCall ? !this.callSpeaker : !recording && this.earpiece,
      });
      if (nativeCall) UmrahP2PBridge.routeCallAudio(this.callSpeaker);
    } catch (err) {
      console.warn('[voice] setAudioModeAsync failed', err);
    }
  }

  /** v11.3.0: is an in-app call holding the microphone? */
  isInCall(): boolean {
    return this.callStream !== null;
  }

  /** v11.3.0: open the mic for a call — PCM tap only, nothing written to disk. */
  async startCallCapture(speaker: boolean, signal: AbortSignal): Promise<VoiceIssue | null> {
    this.lastIssue = null;
    if (signal.aborted) return 'recorder_failed';
    if (this.callStream) return null;
    if (this.stream) return (this.lastIssue = 'recorder_failed');
    if (!this.isVoiceAvailable()) return (this.lastIssue = 'codec_unavailable');

    let expired = false;
    let cancel!: () => void;
    const cancelled = new Promise<VoiceIssue>((resolve) => {
      cancel = () => {
        expired = true;
        resolve('recorder_failed');
      };
    });
    const timer = setTimeout(() => {
      console.warn('[voice] call capture startup timed out');
      cancel();
    }, 15_000);
    signal.addEventListener('abort', cancel);
    let stream: StreamLike | null = null;
    let released = false;

    // Native start can complete after a timeout or hangup. Only touch the object
    // created by this attempt, including when its status precedes the JS promise.
    const stopObsoleteStream = () => {
      if (!stream || released || !stream.isStreaming) return;
      try {
        if (Platform.OS === 'ios' && stream.release) {
          // Expo's JS stop also requests global AVAudioSession deactivation.
          // Releasing the obsolete SharedObject tears down its own AVAudioEngine.
          stream.release();
          released = true;
        } else {
          stream.stop();
        }
      } catch (err) {
        console.warn('[voice] obsolete call stream cleanup failed', err);
      }
    };
    const initialize = async (): Promise<VoiceIssue | null> => {
      let granted: boolean;
      try {
        granted = (await requestRecordingPermissionsAsync()).granted;
      } catch {
        return 'mic_denied';
      }
      if (expired || this.stream) return 'recorder_failed';
      if (!granted) return 'mic_denied';
      this.stopPlayback();
      this.callSpeaker = speaker;
      const Ctor = (AudioModule as unknown as { AudioStream: new (o: { sampleRate: number; channels: number; encoding: string }) => StreamLike }).AudioStream;
      stream = Platform.OS === 'android' && UmrahP2PBridge.hasCallCapture?.() ? new NativeCallStream()
        : new Ctor({ sampleRate: OPUS_SAMPLE_RATE, channels: 1, encoding: 'int16' });
      this.callStream = stream;
      await this.setMode(true);
      if (expired) return 'recorder_failed';
      const sub = stream.addListener?.('audioStreamStatus', ({ isStreaming }) => {
        if (expired && isStreaming) stopObsoleteStream();
      });
      try {
        try {
          await stream.start();
        } catch (err) {
          // The echo-cancelled recorder could not start on this phone: use the generic stream instead.
          if (!(stream instanceof NativeCallStream) || expired) throw err;
          stream = new Ctor({ sampleRate: OPUS_SAMPLE_RATE, channels: 1, encoding: 'int16' });
          this.callStream = stream;
          await this.setMode(true);
          if (expired) return 'recorder_failed';
          await stream.start();
        }
        if (expired) return 'recorder_failed';
        this.attachPcmTap(stream);
        return null;
      } finally {
        if (!released) sub?.remove();
        if (expired) stopObsoleteStream();
      }
    };
    let issue: VoiceIssue | null;
    try {
      issue = await Promise.race([initialize(), cancelled]);
    } catch (err) {
      console.warn('[voice] call capture failed', err);
      issue = 'recorder_failed';
    } finally {
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
    }
    if (issue && stream && this.callStream === stream) {
      expired = true;
      this.callStream = null;
      stopObsoleteStream();
      await this.resetCallMode();
    }
    this.lastIssue = issue;
    return issue;
  }

  private async resetCallMode(): Promise<void> {
    // A lost bridge response during teardown must not hold the next startup.
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([this.setMode(false), new Promise<void>((resolve) => {
        timer = setTimeout(() => {
          console.warn('[voice] audio mode reset timed out');
          resolve();
        }, 2_000);
      })]);
    } finally {
      clearTimeout(timer);
    }
  }

  async stopCallCapture(): Promise<void> {
    const stream = this.callStream;
    if (!stream) return;
    this.detachPcmTap();
    try {
      stream.stop();
    } catch (err) {
      console.warn('[voice] call capture stop failed', err);
    }
    this.callStream = null;
    this.stopPlayback();
    await this.resetCallMode();
  }

  async setCallSpeaker(on: boolean): Promise<void> {
    this.callSpeaker = on;
    if (this.callStream) await this.setMode(true);
  }

  /** Starts 16 kHz mono PCM16 capture. Returns an issue instead of pretending to record. */
  async startRecording(): Promise<VoiceIssue | null> {
    this.lastIssue = null;
    if (this.callStream) return (this.lastIssue = 'recorder_failed'); // the call owns the mic
    if (!this.isVoiceAvailable()) return (this.lastIssue = 'codec_unavailable');
    if (process.env.EXPO_PUBLIC_SMARTPATH_QA_SYNTHETIC_VOICE === '1' && UmrahP2PBridge.isCommunicationQaEmulator?.() === true) {
      this.stopPlayback();
      this.syntheticVoiceQa = true;
      this.recordingStartMs = Date.now();
      communicationQa('voice_start',undefined,0,1);
      return null;
    }
    try {
      // Android can pause this activity even when a redundant permission request
      // returns granted. The composer cancels on real focus loss.
      const permission = await getRecordingPermissionsAsync();
      if (!permission.granted && (!permission.canAskAgain || !(await requestRecordingPermissionsAsync()).granted)) {
        return (this.lastIssue = 'mic_denied');
      }
    } catch {
      return (this.lastIssue = 'mic_denied');
    }
    let startingStream: StreamLike | undefined;
    try {
      this.stopPlayback();
      await this.setMode(true);
      const Ctor = (AudioModule as unknown as { AudioStream: new (o: { sampleRate: number; channels: number; encoding: string }) => StreamLike }).AudioStream;
      startingStream = new Ctor({ sampleRate: OPUS_SAMPLE_RATE, channels: 1, encoding: 'int16' });
      await startingStream.start();
      await startingStream.startFileRecordingAsync({ format: 'pcm', directory: 'cache' });
      this.attachPcmTap(startingStream);
      this.stream = startingStream;
      this.recordingStartMs = Date.now();
      communicationQa('voice_start',undefined,0);
      return null;
    } catch (err) {
      console.warn('[voice] start capture failed', err);
      // File setup can fail after native capture has started, before this.stream owns it.
      try {
        if (startingStream?.isStreaming) {
          if (Platform.OS === 'ios' && (this.stream || this.callStream) && startingStream.release) startingStream.release();
          else startingStream.stop();
        }
      } catch (cleanupError) {
        console.warn('[voice] capture startup cleanup failed', cleanupError);
      }
      if (!this.stream && !this.callStream) await this.resetCallMode();
      return (this.lastIssue = 'recorder_failed');
    }
  }

  /** v11.2.0: subscribe to live 16 kHz mono PCM16 while the mic records (used by the live walkie). */
  onPcm(cb: PcmChunkListener): () => void {
    this.pcmListeners.add(cb);
    return () => {
      this.pcmListeners.delete(cb);
    };
  }

  private attachPcmTap(stream: StreamLike): void {
    this.detachPcmTap();
    if (typeof stream.addListener !== 'function') return;
    try {
      this.streamSub = stream.addListener('audioStreamBuffer', (b) => {
        if (this.pcmListeners.size === 0 || !b?.data) return;
        try {
          let pcm: Uint8Array = new Uint8Array(b.data);
          if (b.channels === 2) pcm = downmixStereoPcm16(pcm);
          pcm = resamplePcm16(pcm, b.sampleRate || OPUS_SAMPLE_RATE, OPUS_SAMPLE_RATE);
          this.pcmListeners.forEach((l) => {
            try {
              l(pcm);
            } catch {
              /* a listener never breaks recording */
            }
          });
        } catch {
          /* malformed buffer: the full clip is still recorded to file */
        }
      });
    } catch {
      this.streamSub = null;
    }
  }

  private detachPcmTap(): void {
    try {
      this.streamSub?.remove();
    } catch {
      /* ignore */
    }
    this.streamSub = null;
  }

  isRecording(): boolean {
    return this.stream !== null || this.syntheticVoiceQa;
  }

  /** Optional encode limits. `holdMaxSec` keeps a longer PCM so an HD upgrade can be encoded next. */
  async stopAndEncodeOpus(opts?: { maxSec?: number; bitrate?: number; holdMaxSec?: number }): Promise<RecordResult> {
    if (this.syntheticVoiceQa) {
      this.syntheticVoiceQa = false;
      if (Date.now() - this.recordingStartMs < 600) return {ok:false,issue:'too_short'};
      // Explicit emulator fixture. Feed the normal PCM-to-Opus boundary without accessing a microphone.
      const samples = new Int16Array(OPUS_SAMPLE_RATE * 3);
      const frequency = 503;
      for (let i=0;i<samples.length;i++) samples[i] = Math.round(9_000 * Math.sin(2*Math.PI*frequency*i/OPUS_SAMPLE_RATE));
      this.heldPcm = new Uint8Array(samples.buffer);
      communicationQa('voice_pcm',undefined,this.heldPcm.length,OPUS_SAMPLE_RATE);
      return this.encodeHeldPcm({maxSec:opts?.maxSec ?? MAX_PTT_SECONDS,bitrate:opts?.bitrate ?? 16_000,makeWav:true});
    }
    const stream = this.stream;
    this.stream = null;
    this.detachPcmTap();
    this.heldPcm = null;
    if (!stream) return { ok: false, issue: this.lastIssue ?? 'recorder_failed' };
    const elapsedMs = Date.now() - this.recordingStartMs;
    let fileUri = '';
    let rate = OPUS_SAMPLE_RATE;
    let channels = 1;
    try {
      const res = await stream.stopFileRecordingAsync();
      fileUri = res.uri;
      rate = res.sampleRate || OPUS_SAMPLE_RATE;
      channels = res.channels || 1;
    } catch (err) {
      console.warn('[voice] stop capture failed', err);
    } finally {
      try {
        stream.stop();
      } catch {
        /* already stopped */
      }
      await this.setMode(false);
    }
    if (!fileUri) return { ok: false, issue: 'recorder_failed' };
    if (elapsedMs < 600) return { ok: false, issue: 'too_short' };
    try {
      let raw = base64ToBytes(await FileSystem.readAsStringAsync(fileUri, { encoding: 'base64' }));
      communicationQa('voice_pcm',undefined,raw.length,rate);
      if (channels === 2) raw = downmixStereoPcm16(raw);
      void FileSystem.deleteAsync(fileUri, { idempotent: true });
      const holdSec = opts?.holdMaxSec ?? opts?.maxSec ?? MAX_PTT_SECONDS;
      const holdBytes = holdSec * rate * 2;
      const heldNative = raw.byteLength > holdBytes ? raw.subarray(0, holdBytes) : raw;
      const pcm = resamplePcm16(heldNative, rate, OPUS_SAMPLE_RATE);
      if (pcm.byteLength < OPUS_SAMPLE_RATE) return { ok: false, issue: 'too_short' };
      const peak = pcm16PeakLevel(pcm);
      if (peak < 0.01) return { ok: false, issue: 'silent' };
      this.heldPcm = pcm;
      return await this.encodeHeldPcm({ maxSec: opts?.maxSec ?? MAX_PTT_SECONDS, bitrate: opts?.bitrate ?? 16_000, makeWav: true });
    } catch (err) {
      console.warn('[voice] encode failed', err);
      return { ok: false, issue: 'encode_failed' };
    }
  }

  heldDurationSec(): number {
    if (!this.heldPcm) return 0;
    return Math.max(1, Math.round(this.heldPcm.byteLength / 2 / OPUS_SAMPLE_RATE));
  }

  clearHeldPcm(): void {
    this.heldPcm = null;
  }

  /** Re-encodes the last captured PCM (for a normal fallback and an HD upgrade from one take). */
  async encodeHeldPcm(opts?: { maxSec?: number; bitrate?: number; makeWav?: boolean }): Promise<RecordResult> {
    if (!this.heldPcm) return { ok: false, issue: 'encode_failed' };
    try {
      const maxSec = opts?.maxSec ?? MAX_PTT_SECONDS;
      const maxBytes = maxSec * OPUS_SAMPLE_RATE * 2;
      const pcm = this.heldPcm.byteLength > maxBytes ? this.heldPcm.subarray(0, maxBytes) : this.heldPcm;
      if (pcm.byteLength < OPUS_SAMPLE_RATE) return { ok: false, issue: 'too_short' };
      const peak = pcm16PeakLevel(pcm);
      if (peak < 0.01) return { ok: false, issue: 'silent' };
      const pcmB64 = bytesToBase64(pcm);
      const bitrate = opts?.bitrate ?? 16_000;
      const opusBase64 = await UmrahP2PBridge.encodeOpusFrame(pcmB64, OPUS_SAMPLE_RATE, bitrate);
      if (communicationQaEnabled && opusBase64 && opusBase64 !== pcmB64) {
        communicationQa('voice_opus',undefined,base64ToBytes(opusBase64).length,bitrate);
      }
      if (!opusBase64 || opusBase64 === pcmB64) return { ok: false, issue: 'encode_failed' };
      const durationSec = Math.max(1, Math.round(pcm.byteLength / 2 / OPUS_SAMPLE_RATE));
      let wavUri: string | undefined;
      if (opts?.makeWav) {
        try {
          wavUri = `${FileSystem.cacheDirectory ?? ''}cap_${Date.now()}.wav`;
          await FileSystem.writeAsStringAsync(wavUri, bytesToBase64(wrapPcm16AsWav(pcm, OPUS_SAMPLE_RATE, 1)), { encoding: 'base64' });
        } catch {
          wavUri = undefined;
        }
      }
      return { ok: true, durationSec, opusBase64, byteLength: Math.round((opusBase64.length * 3) / 4), peak, wavUri };
    } catch (err) {
      console.warn('[voice] encode failed', err);
      return { ok: false, issue: 'encode_failed' };
    }
  }

  /** Cancels an in-progress capture without sending. */
  async cancelRecording(): Promise<void> {
    this.syntheticVoiceQa = false;
    const stream = this.stream;
    this.stream = null;
    this.detachPcmTap();
    this.heldPcm = null;
    if (!stream) return;
    try {
      const res = await stream.stopFileRecordingAsync();
      void FileSystem.deleteAsync(res.uri, { idempotent: true });
    } catch {
      /* ignore */
    }
    try {
      stream.stop();
    } catch {
      /* ignore */
    }
    await this.setMode(false);
  }

  stopPlayback(): void {
    this.playbackGeneration++;
    try {
      this.playerSub?.remove();
      this.activePlayer?.pause();
      this.activePlayer?.remove();
    } catch {
      /* ignore */
    }
    this.playerSub = null;
    this.activePlayer = null;
    if (this.pb.id) this.emitPlayback({ id: null, playing: false, positionSec: 0, durationSec: 0 });
  }

  // ---------------------------------------------------------------- v10.2 chat voice bubbles (play / pause / progress)
  private pb: PlaybackState = { id: null, playing: false, positionSec: 0, durationSec: 0 };
  private pbListeners = new Set<(s: PlaybackState) => void>();

  private emitPlayback(s: PlaybackState) {
    this.pb = s;
    this.pbListeners.forEach((l) => {
      try {
        l(s);
      } catch {
        /* a listener never breaks playback */
      }
    });
  }

  subscribePlayback(cb: (s: PlaybackState) => void): () => void {
    this.pbListeners.add(cb);
    cb(this.pb);
    return () => {
      this.pbListeners.delete(cb);
    };
  }

  getPlayback(): PlaybackState {
    return this.pb;
  }

  /** "Play again": restarts the given message from the beginning. */
  async replayMessage(id: string, src: { voiceUri?: string; opusUri?: string; opusBase64?: string; durationSec?: number }): Promise<boolean> {
    this.stopPlayback();
    return this.toggleMessage(id, src);
  }

  /**
   * Tap on a voice bubble: play it; tap again to pause / resume. Never called automatically —
   * v10.2 removed auto-play of incoming voice (only the SOS alert makes sound by itself).
   */
  async toggleMessage(id: string, src: { voiceUri?: string; opusUri?: string; opusBase64?: string; durationSec?: number }): Promise<boolean> {
    if (this.pb.id === id && this.activePlayer) {
      try {
        if (this.pb.playing) {
          this.activePlayer.pause();
          this.emitPlayback({ ...this.pb, playing: false });
        } else {
          this.activePlayer.play();
          this.emitPlayback({ ...this.pb, playing: true });
        }
        return true;
      } catch {
        return false;
      }
    }
    let uri = src.voiceUri;
    if (!uri) {
      const cached = `${FileSystem.cacheDirectory ?? ''}msg_${id.replace(/[^a-zA-Z0-9_-]/g, '_')}.wav`;
      const info = await FileSystem.getInfoAsync(cached).catch(() => ({ exists: false }));
      if (info.exists) uri = cached;
      else {
        let opus = src.opusBase64;
        if (!opus && src.opusUri) opus = await FileSystem.readAsStringAsync(src.opusUri).catch(() => undefined);
        if (!opus) {
          this.lastIssue = 'decode_failed';
          return false;
        }
        try {
          const pcm = await UmrahP2PBridge.decodeOpusFrame(opus, OPUS_SAMPLE_RATE);
          if (communicationQaEnabled && pcm) communicationQa('voice_decode',undefined,base64ToBytes(pcm).length,OPUS_SAMPLE_RATE);
          if (!pcm || pcm === opus) {
            this.lastIssue = 'decode_failed';
            return false;
          }
          await FileSystem.writeAsStringAsync(cached, bytesToBase64(wrapPcm16AsWav(base64ToBytes(pcm), OPUS_SAMPLE_RATE, 1)), { encoding: 'base64' });
          uri = cached;
        } catch {
          this.lastIssue = 'decode_failed';
          return false;
        }
      }
    }
    const durationHint = src.durationSec ?? 0;
    const ok = await this.playSource({ uri }, (st) => {
      if (st.didJustFinish) return; // stopPlayback emits the stop
      this.emitPlayback({
        id,
        playing: !!st.playing,
        positionSec: st.currentTime ?? 0,
        durationSec: st.duration && st.duration > 0 ? st.duration : durationHint,
      });
    });
    if (ok) this.emitPlayback({ id, playing: true, positionSec: 0, durationSec: durationHint });
    return ok;
  }

  /** Plays once the source has loaded (v9 called play() immediately, which could be silent). */
  private async playSource(source: number | { uri: string }, onStatus?: (st: AudioStatus) => void): Promise<boolean> {
    this.stopPlayback();
    const generation = this.playbackGeneration;
    await this.setMode(false);
    // A call hangup or newer playback may have cancelled us while native audio routing was changing.
    if (generation !== this.playbackGeneration) return false;
    try {
      const player = createAudioPlayer(source);
      this.activePlayer = player;
      const isCurrent = () => generation === this.playbackGeneration && this.activePlayer === player;
      player.volume = 1; // maximum app volume (system volume is the user's)
      if (!this.callStream && this.rate !== 1) {
        try {
          player.shouldCorrectPitch = true;
          player.setPlaybackRate(this.rate, 'high');
        } catch {
          /* ignore */
        }
      }
      const started = await new Promise<boolean>((resolve) => {
        let done = false;
        const finish = (v: boolean) => {
          if (!done) {
            done = true;
            resolve(v);
          }
        };
        const go = () => {
          if (!isCurrent()) {
            finish(false);
            return;
          }
          try {
            player.play();
            finish(true);
          } catch {
            finish(false);
          }
        };
        this.playerSub = player.addListener('playbackStatusUpdate', (st: AudioStatus) => {
          if (!isCurrent()) return;
          if (st.isLoaded && !done) go();
          onStatus?.(st);
          if (st.didJustFinish) this.stopPlayback();
        });
        if (player.isLoaded) go();
        setTimeout(() => {
          if (!done) go();
        }, 1500);
      });
      if (!isCurrent()) {
        try {
          player.pause();
          player.remove();
        } catch {
          /* already released by stopPlayback or a replacement */
        }
        return false;
      }
      if (!started) this.lastIssue = 'playback_failed';
      return started;
    } catch (err) {
      if (generation === this.playbackGeneration) {
        console.warn('[voice] playback failed', err);
        this.lastIssue = 'playback_failed';
      }
      return false;
    }
  }

  /** Decodes an Opus voice note to a WAV in cache and plays it. */
  async playVoiceNote(localUri?: string, opusBase64?: string): Promise<boolean> {
    let targetUri = localUri;
    if (!targetUri && opusBase64) {
      try {
        const decodedPcmB64 = await UmrahP2PBridge.decodeOpusFrame(opusBase64, OPUS_SAMPLE_RATE);
        if (!decodedPcmB64 || decodedPcmB64 === opusBase64) {
          this.lastIssue = 'decode_failed';
          return false;
        }
        const pcm = base64ToBytes(decodedPcmB64);
        communicationQa('voice_decode',undefined,pcm.length,OPUS_SAMPLE_RATE);
        const wavBytes = wrapPcm16AsWav(pcm, OPUS_SAMPLE_RATE, 1);
        const path = `${FileSystem.cacheDirectory ?? ''}ptt_${Date.now()}.wav`;
        await FileSystem.writeAsStringAsync(path, bytesToBase64(wavBytes), { encoding: 'base64' });
        targetUri = path;
      } catch (err) {
        console.warn('[voice] decode failed', err);
        this.lastIssue = 'decode_failed';
        return false;
      }
    }
    if (!targetUri) return false;
    return this.playSource({ uri: targetUri });
  }

  /**
   * "Test my voice": record -> Opus encode -> Opus decode -> play back on this phone.
   * Proves mic, codec and speaker without a second phone.
   */
  async runLoopback(seconds = 3, onStage?: (stage: 'recording' | 'playing') => void): Promise<{ ok: boolean; issue?: VoiceIssue; peak?: number }> {
    const startIssue = await this.startRecording();
    if (startIssue) return { ok: false, issue: startIssue };
    onStage?.('recording');
    await new Promise((r) => setTimeout(r, seconds * 1000));
    const clip = await this.stopAndEncodeOpus();
    if (!clip.ok) return { ok: false, issue: clip.issue };
    onStage?.('playing');
    const played = await this.playVoiceNote(undefined, clip.opusBase64);
    return played ? { ok: true, peak: clip.peak } : { ok: false, issue: this.lastIssue ?? 'playback_failed' };
  }

  /**
   * v9: bundled Quran recitations (Mahmoud Khalil Al-Husary, 64 kbps, via everyayah.com) for the
   * du'as that are Quranic ayat. Non-Quranic du'as stay text-only on purpose (no TTS for religious text).
   * Each file plays the complete ayah.
   */
  hasDuaAudio(duaId: string): boolean {
    return Boolean(DUA_AUDIO[duaId]);
  }

  async playWhisperDua(duaId: string): Promise<boolean> {
    return this.toggleDua(duaId);
  }

  /**
   * v11.2.0 dua player: play → pause → resume on the same dua; a different dua stops the current one
   * (single active dua). State comes from the player's own status events (no timers).
   */
  async toggleDua(duaId: string): Promise<boolean> {
    const asset = DUA_AUDIO[duaId];
    if (!asset) return false;
    const id = duaPlaybackId(duaId);
    if (this.pb.id === id && this.activePlayer) {
      try {
        if (this.pb.playing) {
          this.activePlayer.pause();
          this.emitPlayback({ ...this.pb, playing: false });
        } else {
          this.activePlayer.play();
          this.emitPlayback({ ...this.pb, playing: true });
        }
        return true;
      } catch {
        return false;
      }
    }
    const ok = await this.playSource(asset, (st) => {
      if (st.didJustFinish) return; // stopPlayback emits the stop
      this.emitPlayback({
        id,
        playing: !!st.playing,
        positionSec: st.currentTime ?? 0,
        durationSec: st.duration && st.duration > 0 ? st.duration : this.pb.durationSec,
      });
    });
    if (ok) this.emitPlayback({ id, playing: true, positionSec: 0, durationSec: 0 });
    return ok;
  }

  /** Stops the dua only if a dua is what is playing (never cuts a voice message). */
  stopDua(duaId?: string): void {
    const cur = this.pb.id;
    if (!cur || !cur.startsWith('dua:')) return;
    if (duaId && cur !== duaPlaybackId(duaId)) return;
    this.stopPlayback();
  }

  /**
   * v11.2.0 live walkie: plays one short WAV clip and resolves when it has finished (or failed),
   * so segments can be played back-to-back. Never throws.
   */
  async playClipAndWait(uri: string, maxMs = 4000): Promise<boolean> {
    let finish: (v: boolean) => void = () => undefined;
    const done = new Promise<boolean>((resolve) => {
      finish = resolve;
    });
    const timer = setTimeout(() => finish(true), maxMs);
    const ok = await this.playSource({ uri }, (st) => {
      if (st.didJustFinish) finish(true);
    });
    if (!ok) {
      clearTimeout(timer);
      return false;
    }
    const res = await done;
    clearTimeout(timer);
    return res;
  }

  /**
   * Generates a crisp 250ms 880 Hz PCM chime WAV for the Pre-Crowd "Test Group Chime" check.
   */
  /** v10.1: 2.4 s two-tone siren for an incoming SOS (generated, no asset file). */
  async playSosSiren(): Promise<boolean> {
    try {
      const sampleRate = 16000;
      const samples = Math.round(sampleRate * 2.4);
      const pcm = new Uint8Array(samples * 2);
      const view = new DataView(pcm.buffer);
      let phase = 0;
      for (let i = 0; i < samples; i++) {
        const t = i / sampleRate;
        const freq = Math.floor(t / 0.3) % 2 === 0 ? 1400 : 950;
        phase += (2 * Math.PI * freq) / sampleRate;
        const env = Math.min(1, i / 300) * Math.min(1, (samples - i) / 600);
        view.setInt16(i * 2, Math.round(Math.sin(phase) * 26000 * env), true);
      }
      const wav = wrapPcm16AsWav(pcm, sampleRate, 1);
      const path = `${FileSystem.cacheDirectory ?? ''}sos_siren.wav`;
      await FileSystem.writeAsStringAsync(path, bytesToBase64(wav), { encoding: 'base64' });
      return await this.playVoiceNote(path);
    } catch {
      return false;
    }
  }

  async playTestChime(): Promise<boolean> {
    // v11.5.0 Settings → Alerts → Sound off (or quiet hours) → no chime / ring tone. The SOS siren is never gated.
    if (!currentAlertPolicy().sound) return false;
    try {
      const sampleRate = 16000;
      const samples = 4000;
      const pcm = new Uint8Array(samples * 2);
      const view = new DataView(pcm.buffer);
      for (let i = 0; i < samples; i++) {
        const env = Math.min(1, i / 200) * Math.min(1, (samples - i) / 400);
        const val = Math.round(Math.sin((2 * Math.PI * 880 * i) / sampleRate) * 18000 * env);
        view.setInt16(i * 2, val, true);
      }
      const wav = wrapPcm16AsWav(pcm, sampleRate, 1);
      const path = `${FileSystem.cacheDirectory ?? ''}group_chime.wav`;
      await FileSystem.writeAsStringAsync(path, bytesToBase64(wav), { encoding: 'base64' });
      return await this.playVoiceNote(path);
    } catch {
      return false;
    }
  }
}

export const audioVoiceEngine = new AudioVoiceEngineService();
