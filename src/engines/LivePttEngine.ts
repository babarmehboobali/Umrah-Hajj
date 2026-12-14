/**
 * v11.2.0 Live walkie engine (sender + receiver). Pure decisions live in `src/mesh/LivePtt.ts`.
 * See that file for exactly what "live" means here (near-live ~1 s segments, fast links only).
 */
import * as FileSystem from 'expo-file-system/legacy';
import { groupLiveVoiceEnabled } from '@/config/liveVoice';
import { create } from 'zustand';
import { UmrahP2PBridge } from '@modules/umrah-p2p-bridge';
import { audioVoiceEngine, OPUS_SAMPLE_RATE, wrapPcm16AsWav } from './AudioVoiceEngine';
import { base64ToBytes, bytesToBase64 } from './BeaconProtocol';
import {
  LiveJitterBuffer,
  PcmSegmenter,
  activeTalker,
  hasFastLink,
  isLiveSegmentBody,
  newTalkSid,
  LIVE_MAX_SEQ,
  type LiveSegmentBody,
  type LiveTalker,
} from '@/mesh/LivePtt';

interface LivePttState {
  /** Someone else talking live right now (cleared on end packet or timeout). */
  talker: LiveTalker | null;
  /** We are streaming live right now. */
  outgoingLive: boolean;
  /** Talk-spurt ids we already heard live (the follow-up voice note is then marked played, not replayed). */
  heardSids: Record<string, number>;
  setTalker: (t: LiveTalker | null) => void;
  setOutgoingLive: (v: boolean) => void;
  markHeard: (sid: string, now: number) => void;
}

export const useLivePttStore = create<LivePttState>()((set) => ({
  talker: null,
  outgoingLive: false,
  heardSids: {},
  setTalker: (talker) => set({ talker }),
  setOutgoingLive: (outgoingLive) => set({ outgoingLive }),
  markHeard: (sid, now) =>
    set((s) => {
      const entries = Object.entries(s.heardSids).filter(([, ms]) => now - ms < 30 * 60_000).slice(-80);
      return { heardSids: { ...Object.fromEntries(entries), [sid]: now } };
    }),
}));

export interface LiveTransport {
  send: (body: LiveSegmentBody) => Promise<number>;
  /** members currently known (for the fast-link check) */
  members: () => Array<{ transport?: string; lastHeardMs: number }>;
  selfName: () => string;
  isQuiet: () => boolean;
}

class LivePttEngineService {
  private transport: LiveTransport | null = null;
  // sender
  private sid: string | null = null;
  private seq = 0;
  private segmenter: PcmSegmenter | null = null;
  private unsubPcm: (() => void) | null = null;
  private sendChain: Promise<void> = Promise.resolve();
  private sentAudio = 0;
  // receiver
  private buffers = new Map<string, { buf: LiveJitterBuffer; from: number; name: string; lastMs: number }>();
  private playing = false;
  private talkerTimer: ReturnType<typeof setTimeout> | null = null;

  configure(t: LiveTransport): void {
    this.transport = t;
  }

  /** Can we stream live now? (fast link to someone + nobody else holding the floor) */
  canGoLive(now = Date.now()): { ok: true } | { ok: false; reason: 'no_fast_link' | 'busy' | 'unavailable'; talker?: LiveTalker } {
    if (!groupLiveVoiceEnabled() || !this.transport || !UmrahP2PBridge.isAvailable() || !audioVoiceEngine.isVoiceAvailable()) return { ok: false, reason: 'unavailable' };
    const t = activeTalker(useLivePttStore.getState().talker, now);
    if (t) return { ok: false, reason: 'busy', talker: t };
    if (!hasFastLink(this.transport.members(), now)) return { ok: false, reason: 'no_fast_link' };
    return { ok: true };
  }

  /** Call right AFTER audioVoiceEngine.startRecording() succeeded. Returns the talk-spurt id or null. */
  begin(): string | null {
    if (this.sid || !this.transport) return null;
    if (!this.canGoLive().ok) return null;
    this.sid = newTalkSid();
    this.seq = 0;
    this.sentAudio = 0;
    this.segmenter = new PcmSegmenter();
    this.unsubPcm = audioVoiceEngine.onPcm((pcm) => {
      const segs = this.segmenter?.push(pcm) ?? [];
      for (const seg of segs) this.queueSegment(seg, false);
    });
    useLivePttStore.getState().setOutgoingLive(true);
    return this.sid;
  }

  /** Call when the button is released (before or after stopAndEncodeOpus). Returns the sid if any audio went out live. */
  async end(): Promise<string | null> {
    const sid = this.sid;
    if (!sid) return null;
    this.unsubPcm?.();
    this.unsubPcm = null;
    const rest = this.segmenter?.flush();
    if (rest) this.queueSegment(rest, false);
    this.queueSegment(null, true);
    await this.sendChain.catch(() => undefined);
    const any = this.sentAudio > 0;
    this.sid = null;
    this.segmenter = null;
    useLivePttStore.getState().setOutgoingLive(false);
    return any ? sid : null;
  }

  /** Abort without the end packet (cancelled recording). */
  cancel(): void {
    this.unsubPcm?.();
    this.unsubPcm = null;
    if (this.sid) this.queueSegment(null, true);
    this.sid = null;
    this.segmenter = null;
    useLivePttStore.getState().setOutgoingLive(false);
  }

  private queueSegment(pcm: Uint8Array | null, end: boolean): void {
    const sid = this.sid;
    const transport = this.transport;
    if (!sid || !transport) return;
    if (this.seq > LIVE_MAX_SEQ) return;
    const seq = this.seq++;
    this.sendChain = this.sendChain.then(async () => {
      try {
        let op: string | undefined;
        if (pcm) {
          const pcmB64 = bytesToBase64(pcm);
          const enc = await UmrahP2PBridge.encodeOpusFrame(pcmB64, OPUS_SAMPLE_RATE, 16000);
          if (!enc || enc === pcmB64) return; // codec missing: the recorded note still goes out
          op = enc;
        }
        const body: LiveSegmentBody = { k: 'live', sid, seq, at: Date.now(), n: transport.selfName().slice(0, 40) };
        if (op) body.op = op;
        if (end) body.end = true;
        const links = await transport.send(body);
        const lan = transport.members().some((m) => m.transport === 'lan_udp' && Date.now() - m.lastHeardMs <= 30_000);
        if (op && (links > 0 || lan)) this.sentAudio++; // UDP broadcast does not report a link count
      } catch {
        /* one lost segment never stops the talk */
      }
    });
  }

  // ------------------------------------------------------------------ receiver
  /** Feed a verified, decrypted body from member `from`. */
  accept(from: number, raw: unknown, now = Date.now()): void {
    if (!groupLiveVoiceEnabled() || !isLiveSegmentBody(raw)) return;
    const b = raw;
    const store = useLivePttStore.getState();
    const current = activeTalker(store.talker, now);
    // One talker at a time: a second simultaneous talker is ignored until the floor is free.
    if (current && current.sid !== b.sid) return;
    let entry = this.buffers.get(b.sid);
    if (!entry) {
      if (this.buffers.size > 4) this.buffers.clear();
      entry = { buf: new LiveJitterBuffer(), from, name: b.n || `Member #${from}`, lastMs: now };
      this.buffers.set(b.sid, entry);
    }
    if (entry.from !== from) return;
    entry.lastMs = now;
    entry.buf.accept(b.seq, b.op, b.end === true, now);
    store.setTalker(b.end ? null : { memberId: from, name: entry.name, sid: b.sid, lastMs: now });
    store.markHeard(b.sid, now);
    this.armTalkerTimeout();
    void this.pump(b.sid);
  }

  private armTalkerTimeout(): void {
    if (this.talkerTimer) clearTimeout(this.talkerTimer);
    this.talkerTimer = setTimeout(() => {
      const t = useLivePttStore.getState().talker;
      if (t && !activeTalker(t, Date.now())) useLivePttStore.getState().setTalker(null);
    }, 3100);
  }

  private async pump(sid: string): Promise<void> {
    if (this.playing) return;
    this.playing = true;
    try {
      for (let guard = 0; guard < LIVE_MAX_SEQ * 4; guard++) {
        const entry = this.buffers.get(sid);
        if (!entry) break;
        const next = entry.buf.pull(Date.now());
        if (next.kind === 'done') {
          this.buffers.delete(sid);
          break;
        }
        if (next.kind === 'wait') {
          if (Date.now() - entry.lastMs > 3500) {
            this.buffers.delete(sid);
            break;
          }
          await new Promise((r) => setTimeout(r, 120));
          continue;
        }
        if (this.transport?.isQuiet() || audioVoiceEngine.isRecording()) continue; // prayer quiet / we are talking
        await this.playSegment(sid, next.seq, next.data);
      }
    } finally {
      this.playing = false;
    }
  }

  private async playSegment(sid: string, seq: number, opusB64: string): Promise<void> {
    try {
      const pcm = await UmrahP2PBridge.decodeOpusFrame(opusB64, OPUS_SAMPLE_RATE);
      if (!pcm || pcm === opusB64) return;
      const uri = `${FileSystem.cacheDirectory ?? ''}live_${sid}_${seq % 4}.wav`;
      await FileSystem.writeAsStringAsync(uri, bytesToBase64(wrapPcm16AsWav(base64ToBytes(pcm), OPUS_SAMPLE_RATE, 1)), { encoding: 'base64' });
      await audioVoiceEngine.playClipAndWait(uri, 2500);
    } catch {
      /* skip this segment */
    }
  }
}

export const livePttEngine = new LivePttEngineService();
