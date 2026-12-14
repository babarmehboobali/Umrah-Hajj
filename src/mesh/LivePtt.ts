/**
 * v11.2.0 "Live walkie" — PURE logic (no React Native), unit-tested in __tests__/livePtt.test.ts.
 *
 * What it really is (honest description):
 *  - While the talk button is held, the microphone PCM is cut into short segments (LIVE_SEGMENT_MS),
 *    each segment is Opus-encoded natively and sent at once, sealed with the group key, on the native
 *    side-channel "live" (Nearby / Wi-Fi Direct / LAN UDP / Multipeer only — never BLE GATT, which is
 *    too slow for streaming).
 *  - Receivers keep a small jitter buffer and play the segments back-to-back, so the group hears the
 *    speaker roughly 1-1.5 s behind real time ("near-live"), not a full-duplex phone call.
 *  - When the button is released the complete clip is ALSO sent as the normal voice message (with
 *    `liveSid`), so v11.1 phones, BLE-only phones and the chat history still get it; phones that already
 *    heard it live do not play it a second time.
 *  - One talker at a time: a phone that hears someone live shows "Ahmed is talking" and its own live
 *    button waits (SOS is never blocked).
 */

export const LIVE_SEGMENT_MS = 800;
export const LIVE_SAMPLE_RATE = 16000;
/** Start playing once this many segments are buffered (or LIVE_START_WAIT_MS passed). */
export const LIVE_PREBUFFER = 2;
export const LIVE_START_WAIT_MS = 900;
/** A missing segment is skipped after this long, so one lost packet never stalls the stream. */
export const LIVE_GAP_SKIP_MS = 1200;
/** Talker indicator clears if nothing is heard for this long (lost "end" packet). */
export const LIVE_TALKER_TIMEOUT_MS = 3000;
/** Hard cap per talk spurt (matches MAX_PTT_SECONDS of recorded notes). */
export const LIVE_MAX_SEQ = Math.ceil((25 * 1000) / LIVE_SEGMENT_MS) + 2;
/** Fast links only. */
export const LIVE_TRANSPORTS: ReadonlySet<string> = new Set(['nearby', 'lan_udp', 'multipeer', 'wifi_aware']);

export interface LiveSegmentBody {
  k: 'live';
  /** talk-spurt id */
  sid: string;
  seq: number;
  /** Opus base64 (absent on the final "end" packet) */
  op?: string;
  /** final packet */
  end?: true;
  /** speaker display name */
  n?: string;
  /** sender wall time (ms) */
  at: number;
}

export function isLiveSegmentBody(raw: unknown): raw is LiveSegmentBody {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Record<string, unknown>;
  if (b.k !== 'live') return false;
  if (typeof b.sid !== 'string' || b.sid.length < 4 || b.sid.length > 40) return false;
  if (typeof b.seq !== 'number' || !Number.isInteger(b.seq) || b.seq < 0 || b.seq > LIVE_MAX_SEQ) return false;
  if (typeof b.at !== 'number' || !Number.isFinite(b.at)) return false;
  if (b.end !== undefined && b.end !== true) return false;
  if (b.op !== undefined && (typeof b.op !== 'string' || b.op.length > 12_000)) return false;
  if (b.end !== true && typeof b.op !== 'string') return false;
  if (b.n !== undefined && typeof b.n !== 'string') return false;
  return true;
}

/** Is there at least one group member heard recently over a fast (non-BLE) link? */
export function hasFastLink(members: Array<{ transport?: string; lastHeardMs: number }>, now: number, windowMs = 30_000): boolean {
  return members.some((m) => !!m.transport && LIVE_TRANSPORTS.has(m.transport) && now - m.lastHeardMs <= windowMs);
}

/** Accumulates PCM16 mono bytes and emits fixed-size segments (bytes = rate * ms/1000 * 2). */
export class PcmSegmenter {
  private parts: Uint8Array[] = [];
  private size = 0;
  readonly segmentBytes: number;
  constructor(sampleRate = LIVE_SAMPLE_RATE, segmentMs = LIVE_SEGMENT_MS) {
    this.segmentBytes = Math.max(2, Math.round((sampleRate * segmentMs) / 1000) * 2);
  }
  push(chunk: Uint8Array): Uint8Array[] {
    if (chunk.byteLength === 0) return [];
    this.parts.push(chunk);
    this.size += chunk.byteLength;
    const out: Uint8Array[] = [];
    while (this.size >= this.segmentBytes) out.push(this.take(this.segmentBytes));
    return out;
  }
  /** Remaining audio (even-length) at the end of a talk spurt, or null if under 100 ms. */
  flush(minBytes = Math.round(this.segmentBytes / 8)): Uint8Array | null {
    const n = this.size - (this.size % 2);
    if (n < minBytes) {
      this.parts = [];
      this.size = 0;
      return null;
    }
    const seg = this.take(n);
    this.parts = [];
    this.size = 0;
    return seg;
  }
  private take(n: number): Uint8Array {
    const out = new Uint8Array(n);
    let off = 0;
    while (off < n) {
      const head = this.parts[0]!;
      const need = n - off;
      if (head.byteLength <= need) {
        out.set(head, off);
        off += head.byteLength;
        this.parts.shift();
      } else {
        out.set(head.subarray(0, need), off);
        this.parts[0] = head.subarray(need);
        off += need;
      }
    }
    this.size -= n;
    return out;
  }
}

export type JitterPull =
  | { kind: 'play'; seq: number; data: string }
  | { kind: 'wait' }
  | { kind: 'done' };

/** Reorders segments of ONE talk spurt and decides what to play next. */
export class LiveJitterBuffer {
  private segs = new Map<number, string>();
  private nextSeq = 0;
  private started = false;
  private firstMs: number | null = null;
  private gapSinceMs = 0;
  private endSeq: number | null = null;
  constructor(private readonly prebuffer = LIVE_PREBUFFER, private readonly startWaitMs = LIVE_START_WAIT_MS, private readonly gapSkipMs = LIVE_GAP_SKIP_MS) {}

  accept(seq: number, data: string | undefined, end: boolean, now: number): void {
    if (this.firstMs === null) this.firstMs = now;
    if (end) this.endSeq = seq; // seq of the end packet = number of audio segments
    if (data !== undefined && seq >= this.nextSeq && !this.segs.has(seq)) this.segs.set(seq, data);
  }

  pull(now: number): JitterPull {
    if (this.endSeq !== null && this.nextSeq >= this.endSeq) return { kind: 'done' };
    if (!this.started) {
      const ready = this.segs.size >= this.prebuffer || this.endSeq !== null || (this.firstMs !== null && now - this.firstMs >= this.startWaitMs);
      if (!ready || this.segs.size === 0) return { kind: 'wait' };
      this.started = true;
      this.nextSeq = Math.min(...this.segs.keys());
    }
    const data = this.segs.get(this.nextSeq);
    if (data !== undefined) {
      this.segs.delete(this.nextSeq);
      const seq = this.nextSeq++;
      this.gapSinceMs = 0;
      return { kind: 'play', seq, data };
    }
    // Missing segment: wait a little, then skip ahead to the next one we have.
    if (this.segs.size === 0) return { kind: 'wait' };
    if (this.gapSinceMs === 0) this.gapSinceMs = now;
    if (now - this.gapSinceMs >= this.gapSkipMs) {
      this.nextSeq = Math.min(...this.segs.keys());
      this.gapSinceMs = 0;
      return this.pull(now);
    }
    return { kind: 'wait' };
  }

  get pending(): number {
    return this.segs.size;
  }

  /**
   * v11.3.0 calls: keep latency bounded. If more than `maxPending` segments wait (playback fell behind),
   * drop the oldest ones and continue from the newest `maxPending`. Returns how many were dropped.
   */
  trimTo(maxPending: number): number {
    if (this.segs.size <= maxPending) return 0;
    const keys = [...this.segs.keys()].sort((a, b) => a - b);
    const drop = keys.slice(0, keys.length - maxPending);
    for (const k of drop) this.segs.delete(k);
    this.nextSeq = Math.max(this.nextSeq, keys[keys.length - maxPending]!);
    this.started = true;
    this.gapSinceMs = 0;
    return drop.length;
  }
}

export interface LiveTalker {
  memberId: number;
  name: string;
  sid: string;
  lastMs: number;
}

/** One-talker-at-a-time floor: who is talking right now (null = free). */
export function activeTalker(t: LiveTalker | null, now: number): LiveTalker | null {
  return t && now - t.lastMs <= LIVE_TALKER_TIMEOUT_MS ? t : null;
}

export function newTalkSid(rand: () => number = Math.random): string {
  return `l${Date.now().toString(36)}${Math.floor(rand() * 0xffffff).toString(36)}`;
}
