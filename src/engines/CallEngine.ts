import { callSpeech, softenCallEdges } from './CallSignalFilter';
import { friendCallChannel, type FriendCallRouteBinding } from '@/features/call/friendCallChannel';
import { captureOperationOrigin, operationOriginCurrent, type OperationOrigin } from './FriendCallOrigin';
import { privateTransmissionBlocked } from './PrivateTransmissionAuthority';
import { useFriendChatStore } from '@/features/nearby/useFriendChatStore';
/**
 * v11.3.0 direct in-app voice call engine. Decisions are in the pure `src/mesh/CallProtocol.ts` reducer;
 * this file only runs effects (send frames, mic, playback, ring, chat log). See CallProtocol for what
 * "call" honestly means here (near-live, ~1 s delay, fast links only).
 */
import * as FileSystem from 'expo-file-system/legacy';
import { groupLiveVoiceEnabled } from '@/config/liveVoice';
import { Vibration } from '@/utils/haptics';
import { create } from 'zustand';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { audioVoiceEngine, OPUS_SAMPLE_RATE, pcm16PeakLevel, wrapPcm16AsWav } from './AudioVoiceEngine';
import { base64ToBytes, bytesToBase64 } from './BeaconProtocol';
import { notificationEngine } from './NotificationEngine';
import { LiveJitterBuffer, PcmSegmenter } from '@/mesh/LivePtt';
import {
  CALL_INVITE_RESEND_MS,
  CALL_KEEPALIVE_MS,
  CALL_MAX_BACKLOG,
  CALL_SEGMENT_MS,
  CALL_TERMINAL_RETRY_DELAYS_MS,
  CALL_TERMINAL_WINDOW_MS,
  IDLE_CALL,
  callReducer,
  isCallAudioBody,
  isCallSignalBody,
  newCallId,
  type CallAudioBody,
  type CallEffect,
  type CallEndReason,
  type CallEvent,
  type CallSignalBody,
  type CallState,
} from '@/mesh/CallProtocol';
import { useAppStore } from '@/store/useAppStore';
import { useMeshStore } from '@/store/useMeshStore';
import { dmThread } from '@/mesh/ChatModel';
import { formatDuration } from '@/mesh/ChatModel';
import { t } from '@/i18n/translations';

interface CallUiState {
  call: CallState;
  muted: boolean;
  speaker: boolean;
  /** smoothed mic level 0..1 for the call screen */
  micLevel: number;
  /** the other side's audio is arriving right now */
  hearing: boolean;
  setUi: (p: Partial<Omit<CallUiState, 'setUi'>>) => void;
}

export const useCallStore = create<CallUiState>()((set) => ({
  call: IDLE_CALL,
  muted: false,
  speaker: false,
  micLevel: 0,
  hearing: false,
  setUi: (p) => set(p),
}));

export interface CallTransport {
  send: (body: CallSignalBody | CallAudioBody, stillAuthorized?: () => boolean) => Promise<number>;
  selfId: () => number;
  selfName: () => string;
}

/** Silence below this peak is not sent (saves airtime; keep-alives hold the call). */
const SEND_PEAK_MIN = 0.012;

interface FriendBinding {
  peer: FriendCallRouteBinding;
  origin: OperationOrigin;
  transport: CallTransport;
}
interface PendingCallEnd {
  type: 'cancel' | 'end' | 'decline';
  cid: string;
  peerId: number;
  lastSent: number;
  timers: ReturnType<typeof setTimeout>[];
}

const FINISHED_CALL_TTL_MS = 10 * 60_000;
const callPeerKey = (cid: string, peerId: number): string => `${peerId}:${cid}`;

class CallEngineService {
  private transport: CallTransport | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private lastInviteMs = 0;
  private lastAliveMs = 0;
  private finished = new Map<string, number>();
  private pendingEnds = new Map<string, PendingCallEnd>();
  // audio out
  private seq = 0;
  private muteGeneration = 0;
  private segmenter: PcmSegmenter | null = null;
  private unsubPcm: (() => void) | null = null;
  private sendChain: Promise<void> = Promise.resolve();
  /** At most two captured segments may await encoding/transport; excess audio is dropped, never accumulated. */
  private readonly maxSendBacklog = 2;
  private pendingAudio = 0;
  /** Invalidates asynchronous audio work as soon as capture stops or a new capture starts. */
  private audioGeneration = 0;
  /** Serializes native capture startup/shutdown so an old request cannot clobber a newer call. */
  private captureStartup: AbortController | null = null;
  private audioLifecycle: Promise<void> = Promise.resolve();
  // audio in
  private jitter: LiveJitterBuffer | null = null;
  private pumping = false;
  // QA18: native continuous playout generation for the current audio generation (0 = clip fallback).
  private playout: { audio: number; native: number } | null = null;
  private lastAudioInMs = 0;
  // ring
  private ringTimer: ReturnType<typeof setInterval> | null = null;
  private resetTimer: ReturnType<typeof setTimeout> | null = null;

  private bindings = new Map<string, FriendBinding>();

  private bind(cid: string, id: number): boolean {
    const peer = friendCallChannel.binding(cid, id);
    const origin = captureOperationOrigin();
    if (!origin || !peer || !this.transport || this.bindings.has(cid)) return false;
    this.bindings.set(cid, { peer, origin, transport: this.transport });
    return true;
  }

  private routeCurrent(cid: string, id: number): boolean {
    const b = this.bindings.get(cid);
    return b ? b.transport === this.transport && operationOriginCurrent(b.origin) &&
      friendCallChannel.binding(cid, id) === b.peer : !friendCallChannel.owns(cid) && groupLiveVoiceEnabled();
  }

  private receiveBinding(cid: string, id: number, route: 'group' | 'friend', invite = false): boolean {
    if (route === 'group') return groupLiveVoiceEnabled() && !this.bindings.has(cid) && !friendCallChannel.owns(cid);
    if (!this.bindings.has(cid)) return invite && cid !== this.state.cid && this.bind(cid, id);
    return this.routeCurrent(cid, id);
  }

  private finishFriend(cid: string): void {
    const binding = this.bindings.get(cid);
    if (!binding) return;
    friendCallChannel.finish(cid);
    setTimeout(() => {
      if (this.bindings.get(cid) === binding) this.bindings.delete(cid);
    }, CALL_TERMINAL_WINDOW_MS);
  }

  dialFriend(userId: string, memberId: number, peerName: string): boolean {
    if (!this.transport || !['idle', 'ended'].includes(this.state.phase)) return false;
    const cid = newCallId();
    if (!friendCallChannel.registerOutgoing(cid, userId, memberId)) return false;
    if (!this.bind(cid, memberId)) { friendCallChannel.forget(cid); return false; }
    this.dispatch({ type: 'dial', cid, peerId: memberId, peerName, now: Date.now() });
    return this.state.cid === cid;
  }

  configure(t: CallTransport): void {
    for (const key of this.pendingEnds.keys()) this.clearPendingEnd(key);
    this.transport = t;
  }

  get state(): CallState {
    return useCallStore.getState().call;
  }

  /** Start a call. Returns false if one is already running or the transport is missing. */
  dial(peerId: number, peerName: string): boolean {
    if (!groupLiveVoiceEnabled() || !this.transport) return false;
    const before = this.state;
    this.dispatch({ type: 'dial', cid: newCallId(), peerId, peerName, now: Date.now() });
    return this.state !== before;
  }

  answer(): void {
    const { cid, peerId } = this.state;
    if (cid && this.bindings.has(cid) && (peerId === null || privateTransmissionBlocked() || !this.routeCurrent(cid, peerId))) return;
    this.dispatch({ type: 'accept', now: Date.now() });
  }
  decline(): void {
    this.dispatch({ type: 'decline', now: Date.now() });
  }
  hangup(): void {
    this.dispatch({ type: 'hangup', now: Date.now() });
  }

  setMuted(muted: boolean): void {
    if (muted) {
      this.muteGeneration++;
      this.segmenter?.flush();
    }
    useCallStore.getState().setUi(muted ? { muted, micLevel: 0 } : { muted });
  }
  async setSpeaker(speaker: boolean): Promise<void> {
    useCallStore.getState().setUi({ speaker });
    await audioVoiceEngine.setCallSpeaker(speaker);
  }

  /** Feed a verified, decrypted body from member `from` (P2PMeshBridge live channel). Returns true if handled. */
  accept(from: number, raw: unknown, route: 'group' | 'friend' = 'group'): boolean {
    if (route === 'group' && !groupLiveVoiceEnabled()) return isCallSignalBody(raw) || isCallAudioBody(raw);
    const selfId = this.transport?.selfId() ?? -1;
    const now = Date.now();
    if (isCallSignalBody(raw)) {
      if (raw.to !== selfId || !this.receiveBinding(raw.cid, from, route, raw.t === 'invite')) return true;
      if (route === 'friend' && privateTransmissionBlocked() && raw.t !== 'end' && raw.t !== 'cancel') return true;
      const key = callPeerKey(raw.cid, from);
      // The live group envelope proves membership. Finish the bounded retry burst without a peer receipt.
      if (raw.t === 'terminal_ack') {
        if (route === 'friend') this.clearPendingEnd(key);
        return true;
      }
      this.gcFinished(now);
      const terminal = raw.t === 'cancel' || raw.t === 'end';
      if (!this.finished.has(key)) {
        // Remember authenticated termination even when it overtakes the invite.
        if (terminal) this.rememberFinished(key, now);
        this.dispatch({ type: 'signal', from, body: raw, selfId, now });
      } else if (raw.t === 'ring' || raw.t === 'accept') {
        this.retryEnd(key);
      }
      if (route === 'friend') {
        if (terminal || raw.t === 'decline') void this.sendSignal('terminal_ack', raw.cid, from);
        if (raw.t === 'invite' && raw.cid !== this.state.cid) this.finishFriend(raw.cid);
      }
      return true;
    }
    if (isCallAudioBody(raw)) {
      if (raw.to !== selfId || !this.receiveBinding(raw.cid, from, route) ||
          (route === 'friend' && privateTransmissionBlocked())) return true;
      const s = this.state;
      if (raw.cid !== s.cid || from !== s.peerId) return true;
      this.dispatch({ type: 'audio', from, cid: raw.cid, now });
      if (this.state.phase === 'active') {
        this.lastAudioInMs = now;
        this.jitter ??= new LiveJitterBuffer(1, 500, 900);
        this.jitter.accept(raw.seq, raw.op, false, now);
        this.jitter.trimTo(CALL_MAX_BACKLOG);
        void this.pump();
      }
      return true;
    }
    return false;
  }

  // ------------------------------------------------------------------ reducer + effects
  private dispatch(ev: CallEvent): void {
    const before = this.state;
    const step = callReducer(before, ev);
    if (step.state !== before) useCallStore.getState().setUi({ call: step.state });
    const ended = step.state;
    if (before.phase !== 'ended' && ended.phase === 'ended' && ended.cid && ended.peerId !== null) {
      this.finishFriend(ended.cid);
      this.rememberFinished(callPeerKey(ended.cid, ended.peerId), Date.now());
    }
    // Port of RoamMesh 01B R7: each effect is isolated, so a failing ring tone / haptic / audio call never blocks the
    // call SIGNAL behind it (a throwing ring tone stopped the callee's 'ring' confirmation from being sent).
    for (const e of step.effects) {
      try {
        this.run(e);
      } catch {
        /* keep going: signalling first */
      }
    }
    this.syncTimers();
  }

  private run(e: CallEffect): void {
    switch (e.kind) {
      case 'send':
        if (e.t === 'invite') this.lastInviteMs = Date.now();
        if (e.t === 'cancel' || e.t === 'end' || (e.t === 'decline' && this.bindings.has(e.cid))) this.sendEnd(e.t, e.cid, e.to);
        else void this.sendSignal(e.t, e.cid, e.to);
        break;
      case 'startAudio':
        void this.startAudio();
        break;
      case 'stopAudio':
        void this.stopAudio();
        break;
      case 'startRing':
        this.startRing();
        break;
      case 'stopRing':
        this.stopRing();
        break;
      case 'log':
        this.logToChat(e.peerId, e.peerName, e.reason, e.durationSec, e.direction);
        break;
    }
  }

  private async sendBound(body: CallSignalBody | CallAudioBody, active = () => true): Promise<number> {
    const b = this.bindings.get(body.cid);
    const authorized = () => active() && this.routeCurrent(body.cid, body.to) && this.bindings.get(body.cid) === b;
    if (!this.transport || !authorized()) return 0;
    return b ? friendCallChannel.send(body, b.peer, authorized) : this.transport.send(body, authorized);
  }

  private async sendSignal(type: CallSignalBody['t'], cid: string, to: number): Promise<void> {
    if (!this.transport) return;
    const body: CallSignalBody = { k: 'call', t: type, cid, to, at: Date.now() };
    if (type === 'invite') body.n = this.transport.selfName().slice(0, 40);
    try {
      await this.sendBound(body, () => {
        if (!this.bindings.has(cid)) return true;
        const s = this.state;
        if (type === 'invite') return s.cid === cid && s.phase === 'calling' && !s.remoteRinging;
        if (type === 'ring') return s.cid === cid && s.phase === 'ringing';
        if (type === 'alive' || type === 'accept') return s.cid === cid && s.phase === 'active';
        return true;
      });
    } catch {
      /* the ring timeout / link drop handles a lost frame */
    }
  }

  private sendEnd(type: PendingCallEnd['type'], cid: string, peerId: number): void {
    const key = callPeerKey(cid, peerId);
    this.clearPendingEnd(key);
    const pending: PendingCallEnd = { type, cid, peerId, lastSent: -Infinity, timers: [] };
    this.pendingEnds.set(key, pending);
    pending.timers = CALL_TERMINAL_RETRY_DELAYS_MS.map((delay) => setTimeout(() => this.retryEnd(key), delay));
    pending.timers.push(setTimeout(() => this.clearPendingEnd(key), CALL_TERMINAL_WINDOW_MS));
    this.retryEnd(key);
  }

  private retryEnd(key: string): void {
    const pending = this.pendingEnds.get(key);
    const now = Date.now();
    if (!pending || now - pending.lastSent < 150) return;
    pending.lastSent = now;
    void this.sendSignal(pending.type, pending.cid, pending.peerId);
  }

  private clearPendingEnd(key: string): void {
    const pending = this.pendingEnds.get(key);
    if (!pending) return;
    for (const timer of pending.timers) clearTimeout(timer);
    this.pendingEnds.delete(key);
  }

  private syncTimers(): void {
    const s = this.state;
    const live = s.phase === 'calling' || s.phase === 'ringing' || s.phase === 'active';
    if (live && !this.timer) this.timer = setInterval(() => this.tick(), 500);
    if (!live && this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
    if (s.phase !== 'ended' && this.resetTimer) {
      clearTimeout(this.resetTimer);
      this.resetTimer = null;
    }
    if (s.phase === 'ended' && !this.resetTimer) {
      this.resetTimer = setTimeout(() => {
        this.resetTimer = null;
        if (this.state.phase === 'ended' && this.state.cid === s.cid) this.dispatch({ type: 'reset' });
      }, 2200);
    }
  }

  private tick(): void {
    const now = Date.now();
    const s = this.state;
    if (s.cid && s.peerId !== null && this.bindings.has(s.cid) &&
        (privateTransmissionBlocked() || !this.routeCurrent(s.cid, s.peerId))) return this.hangup();
    if (s.phase === 'calling' && !s.remoteRinging && s.cid && s.peerId !== null && now - this.lastInviteMs >= CALL_INVITE_RESEND_MS) {
      this.lastInviteMs = now;
      void this.sendSignal('invite', s.cid, s.peerId);
    }
    if (s.phase === 'active' && s.cid && s.peerId !== null && now - this.lastAliveMs >= CALL_KEEPALIVE_MS) {
      this.lastAliveMs = now;
      void this.sendSignal('alive', s.cid, s.peerId);
    }
    const hearing = now - this.lastAudioInMs < 1500;
    if (useCallStore.getState().hearing !== hearing) useCallStore.getState().setUi({ hearing });
    this.dispatch({ type: 'tick', now });
  }

  private rememberFinished(key: string, now: number): void {
    this.gcFinished(now);
    this.finished.set(key, now);
    if (this.finished.size > 64) {
      const oldest = this.finished.keys().next().value;
      if (oldest !== undefined) this.finished.delete(oldest);
    }
  }

  private gcFinished(now: number): void {
    for (const [key, ms] of this.finished) {
      if (now - ms > FINISHED_CALL_TTL_MS) this.finished.delete(key);
    }
  }

  // ------------------------------------------------------------------ audio
  private startAudio(): Promise<void> {
    const s = this.state;
    if (s.phase !== 'active' || !s.cid || s.peerId === null) return this.audioLifecycle;
    const cid = s.cid;
    const to = s.peerId;
    // Invalidate old outgoing/incoming work synchronously, before native permission or capture startup can await.
    const generation = ++this.audioGeneration;
    this.captureStartup?.abort();
    const startup = new AbortController();
    this.captureStartup = startup;
    // A stalled native encode from an obsolete call must not block or count against the next call's audio.
    this.sendChain = Promise.resolve();
    this.pendingAudio = 0;
    this.unsubPcm?.();
    this.unsubPcm = null;
    this.segmenter = null;
    const speaker = useCallStore.getState().speaker;
    const start = async (): Promise<void> => {
      if (!this.audioIsCurrent(cid, to, generation)) return;
      const issue = await audioVoiceEngine.startCallCapture(speaker, startup.signal);
      // Hangup or a newer call won while permission/startup was pending; the queued stop owns native cleanup.
      if (!this.audioIsCurrent(cid, to, generation)) return;
      if (issue) {
        // No mic: stay in the call as listen-only rather than dropping it.
        useCallStore.getState().setUi({ muted: true });
        return;
      }
      this.seq = 0;
      this.lastAliveMs = 0;
      this.segmenter = new PcmSegmenter(OPUS_SAMPLE_RATE, CALL_SEGMENT_MS);
      let level = 0;
      this.unsubPcm = audioVoiceEngine.onPcm((pcm) => {
        if (!this.audioIsCurrent(cid, to, generation) || useCallStore.getState().muted) {
          level = 0;
          return;
        }
        const peak = pcm16PeakLevel(pcm);
        level = Math.max(peak, level * 0.8);
        useCallStore.getState().setUi({ micLevel: level });
        for (const seg of this.segmenter?.push(pcm) ?? []) this.queueSegment(seg);
      });
    };
    this.audioLifecycle = this.audioLifecycle.then(start).catch(() => {
      if (this.audioIsCurrent(cid, to, generation)) useCallStore.getState().setUi({ muted: true });
    });
    return this.audioLifecycle;
  }

  private audioIsCurrent(cid: string, to: number, generation: number): boolean {
    const s = this.state;
    return this.routeCurrent(cid, to) && (!this.bindings.has(cid) || !privateTransmissionBlocked()) && generation === this.audioGeneration && s.phase === 'active' && s.cid === cid && s.peerId === to;
  }

  private queueSegment(pcm: Uint8Array): void {
    const s = this.state;
    const transport = this.transport;
    if (s.phase !== 'active' || !s.cid || s.peerId === null || !transport) return;
    if (useCallStore.getState().muted || pcm16PeakLevel(pcm) < SEND_PEAK_MIN) return;
    // Two-segment backlog: when capture outruns the native encoder or the link, newer audio is dropped, never queued.
    if (this.pendingAudio >= this.maxSendBacklog) return;
    const cid = s.cid;
    const to = s.peerId;
    const generation = this.audioGeneration;
    const muteGeneration = this.muteGeneration;
    const capturedAt = Date.now();
    const canSend = () => this.audioIsCurrent(cid, to, generation) &&
      muteGeneration === this.muteGeneration && !useCallStore.getState().muted &&
      Date.now() - capturedAt <= CALL_SEGMENT_MS * 2;
    const seq = this.seq++;
    this.pendingAudio++;
    this.sendChain = this.sendChain.then(async () => {
      try {
        // The call may have ended or changed while this segment waited behind another encode/send.
        if (!canSend()) return;
        const pcmB64 = bytesToBase64(callSpeech(pcm));
        const op = await UmrahP2PBridge.encodeOpusFrame(pcmB64, OPUS_SAMPLE_RATE, 16000);
        // Native encoding cannot be cancelled; it must not release audio for a call that ended meanwhile.
        if (!op || op === pcmB64 || !canSend()) return;
        await this.sendBound({ k: 'calla', cid, to, seq, op, at: Date.now() }, canSend);
        if (this.audioIsCurrent(cid, to, generation)) this.lastAliveMs = Date.now(); // audio doubles as keep-alive
      } catch {
        /* one lost segment never stops the call */
      } finally {
        // Obsolete-generation work was already discarded from the backlog count when the chain was reset.
        if (generation === this.audioGeneration) this.pendingAudio = Math.max(0, this.pendingAudio - 1);
      }
    });
  }

  private async pump(): Promise<void> {
    if (this.pumping) return;
    this.pumping = true;
    try {
      for (let guard = 0; guard < 100_000; guard++) {
        const s = this.state;
        if (s.phase !== 'active' || !s.cid || s.peerId === null || !this.jitter) break;
        const next = this.jitter.pull(Date.now());
        if (next.kind !== 'play') {
          if (Date.now() - this.lastAudioInMs > 2500) break;
          await new Promise((r) => setTimeout(r, 60));
          continue;
        }
        await this.playSegment(next.seq, next.data, s.cid, s.peerId, this.audioGeneration);
      }
    } finally {
      this.pumping = false;
    }
  }

  private async playSegment(seq: number, opusB64: string, cid: string, to: number, generation: number): Promise<void> {
    try {
      if (!this.audioIsCurrent(cid, to, generation)) return;
      const pcm = await UmrahP2PBridge.decodeOpusFrame(opusB64, OPUS_SAMPLE_RATE);
      if (!pcm || pcm === opusB64 || !this.audioIsCurrent(cid, to, generation)) return;
      if (this.streamSegment(pcm, generation)) {
        // Pace by what is actually waiting: keep about one segment queued, never a growing backlog.
        const waiting = UmrahP2PBridge.callPlayoutQueuedMs?.() ?? 0;
        if (waiting > CALL_SEGMENT_MS) await new Promise(r => setTimeout(r, waiting - CALL_SEGMENT_MS));
        return;
      }
      const uri = `${FileSystem.cacheDirectory ?? ''}call_${seq % 4}.wav`;
      await FileSystem.writeAsStringAsync(uri, bytesToBase64(wrapPcm16AsWav(softenCallEdges(base64ToBytes(pcm)), OPUS_SAMPLE_RATE, 1)), { encoding: 'base64' });
      // Native decode and file I/O cannot be cancelled; neither may resurrect playback after hangup.
      if (!this.audioIsCurrent(cid, to, generation)) return;
      await audioVoiceEngine.playClipAndWait(uri, CALL_SEGMENT_MS * 3);
    } catch {
      /* skip */
    }
  }

  /** QA18: write one decoded segment to the continuous native player; false means use the clip path. */
  private streamSegment(pcm: string, generation: number): boolean {
    if (!UmrahP2PBridge.startCallPlayout || !UmrahP2PBridge.writeCallPlayout) return false;
    if (this.playout?.audio !== generation) {
      if (this.playout) UmrahP2PBridge.stopCallPlayout?.();
      const native = UmrahP2PBridge.startCallPlayout(OPUS_SAMPLE_RATE, 1000);
      this.playout = native > 0 ? { audio: generation, native } : { audio: generation, native: 0 };
    }
    if (!this.playout.native) return false;
    return UmrahP2PBridge.writeCallPlayout(this.playout.native, pcm) >= 0;
  }

  private stopAudio(): Promise<void> {
    // Increment synchronously before the first await so every gated segment becomes stale immediately.
    this.audioGeneration++;
    if (this.playout) { this.playout = null; UmrahP2PBridge.stopCallPlayout?.(); }
    this.captureStartup?.abort();
    this.captureStartup = null;
    // A stalled native encode from an obsolete call must not block or count against the next call's audio.
    this.sendChain = Promise.resolve();
    this.pendingAudio = 0;
    this.unsubPcm?.();
    this.unsubPcm = null;
    this.segmenter = null;
    this.jitter = null;
    useCallStore.getState().setUi({ micLevel: 0, hearing: false, muted: false });
    audioVoiceEngine.stopPlayback();
    const stop = async (): Promise<void> => {
      await audioVoiceEngine.stopCallCapture();
      // A delayed playSource may have completed while native capture shutdown was queued.
      audioVoiceEngine.stopPlayback();
    };
    this.audioLifecycle = this.audioLifecycle.then(stop).catch(() => undefined);
    return this.audioLifecycle;
  }

  // ------------------------------------------------------------------ ring
  private startRing(): void {
    this.stopRing();
    const quiet = useAppStore.getState().quietMode;
    Vibration.vibrate([0, 700, 900], true);
    if (quiet) return;
    void audioVoiceEngine.playTestChime();
    this.ringTimer = setInterval(() => void audioVoiceEngine.playTestChime(), 2400);
  }

  private stopRing(): void {
    if (this.ringTimer) clearInterval(this.ringTimer);
    this.ringTimer = null;
    Vibration.cancel();
  }

  // ------------------------------------------------------------------ chat log
  private logToChat(peerId: number, peerName: string, reason: CallEndReason, durationSec: number, direction: 'out' | 'in'): void {
    const app = useAppStore.getState();
    const s = t(app.language);
    const selfId = app.profile.memberId;
    let text: string;
    if (durationSec > 0) text = s.callLogDuration.replace('{d}', formatDuration(durationSec));
    else if (reason === 'missed') text = s.callLogMissed.replace('{name}', peerName);
    else if (reason === 'no_answer' || reason === 'cancelled') text = s.callLogNoAnswer;
    else if (reason === 'declined' || reason === 'rejected_local') text = s.callLogDeclined;
    else if (reason === 'busy') text = s.callLogBusy;
    else if (reason === 'link_lost') text = s.callLogLinkLost;
    else text = s.callLogEnded;
    const now = Date.now();
    try {
      const cid = this.state.cid;
      const binding = cid && this.bindings.get(cid);
      if (cid && binding) {
        if (!privateTransmissionBlocked() && this.routeCurrent(cid, peerId)) {
          useFriendChatStore.getState().add(binding.peer.userId, { id: 'call_' + cid, mine: direction === 'out', ts: now, text });
        }
        return;
      }
      useMeshStore.getState().addMessage({
        id: `call_${now}_${peerId}`,
        senderId: direction === 'in' ? peerId : selfId,
        senderName: direction === 'in' ? peerName : app.profile.displayName,
        toId: direction === 'in' ? selfId : peerId,
        type: 'system',
        text,
        timestampMs: now,
        hopCount: 0,
        verifiedSignature: true,
      });
    } catch {
      /* chat log is best-effort */
    }
    if (reason === 'missed') {
      void notificationEngine
        .onIncoming({ thread: dmThread(peerId), isMine: false, kind: 'text', senderName: peerName, text })
        .catch(() => undefined);
    }
  }
}

export const callEngine = new CallEngineService();
