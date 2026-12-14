/**
 * File transfer over a MeshSession: resumable, and complete only when the receiver has verified the exact SHA-256
 * of what it stored.
 *
 * This is the plain, standard engine (chunks + bitmap + digests). The applications' research engines (FastWindow,
 * FastReceiver, QuantumPack, MeshShield, MeshResume) are not used here: they plug in behind the same two interfaces
 * (`ChunkSource`, `ChunkSink`) once they have passed their own security and scientific acceptance.
 *
 *   control stream:  MANIFEST → HAVE (bitmap; also the resume request) → … → DONE(digest) | ABORT
 *   bulk stream:     CHUNK(index, bytes)
 *
 * Every chunk travels inside an authenticated session record, so corruption in transit cannot be accepted. The
 * final pass re-reads what was actually written, compares per-segment digests to find a damaged region (a crash
 * during an earlier attempt, a bad disk write), re-requests only that region, and compares the whole-file digest.
 * The sender reports success only after DONE with the right digest arrives.
 */
import { Reader, UmeshFormatError, Writer, ctEqual, fromUtf8, toHex, utf8 } from './bytes';
import { randomBytes, sha256Stream } from './crypto';

export const F_MANIFEST = 0x10;
export const F_HAVE = 0x11;
export const F_DONE = 0x12;
export const F_ABORT = 0x13;
export const F_CHUNK = 0x20;

export const TRANSFER = {
  defaultChunkBytes: 32 * 1024,
  maxChunkBytes: 256 * 1024,
  /** Chunks per verification segment. */
  segmentChunks: 64,
  maxFileBytes: 64 * 1024 * 1024 * 1024,
  maxSegments: 4096,
  haveEveryChunks: 64,
  maxRepairRounds: 3,
} as const;

export interface ChunkSource {
  size: number;
  /** Returns exactly the bytes of chunk `index` (the last one may be shorter). */
  readChunk(index: number, chunkBytes: number): Promise<Uint8Array>;
}

export interface ChunkSink {
  writeChunk(index: number, offset: number, data: Uint8Array): Promise<void>;
  readChunk(index: number, offset: number, length: number): Promise<Uint8Array>;
}

export interface Manifest {
  fileId: string;
  size: number;
  chunkBytes: number;
  digest: Uint8Array;
  name: string;
  /** SHA-256 of each segment of `segmentChunks` chunks, in order. */
  segments: Uint8Array[];
}

export function chunkCount(size: number, chunkBytes: number): number {
  return size === 0 ? 0 : Math.ceil(size / chunkBytes);
}

function chunkLength(m: Pick<Manifest, 'size' | 'chunkBytes'>, index: number): number {
  const n = chunkCount(m.size, m.chunkBytes);
  return index === n - 1 ? m.size - index * m.chunkBytes : m.chunkBytes;
}

/** One sequential pass over the source: whole-file digest and segment digests. */
export async function buildManifest(source: ChunkSource, name: string, chunkBytes: number = TRANSFER.defaultChunkBytes, fileId?: Uint8Array): Promise<Manifest> {
  if (!Number.isSafeInteger(source.size) || source.size < 0 || source.size > TRANSFER.maxFileBytes) throw new UmeshFormatError('bad file size');
  let cb = Math.max(1024, Math.min(TRANSFER.maxChunkBytes, Math.floor(chunkBytes)));
  // Keep the manifest small: at most maxSegments segment digests, by growing the chunk size for huge files.
  while (chunkCount(source.size, cb) > TRANSFER.maxSegments * TRANSFER.segmentChunks && cb < TRANSFER.maxChunkBytes) cb *= 2;
  const n = chunkCount(source.size, cb);
  if (n > TRANSFER.maxSegments * TRANSFER.segmentChunks) throw new UmeshFormatError('file too large for this engine');
  const whole = sha256Stream();
  const segments: Uint8Array[] = [];
  let seg = sha256Stream();
  for (let i = 0; i < n; i++) {
    const data = await source.readChunk(i, cb);
    const want = i === n - 1 ? source.size - i * cb : cb;
    if (data.length !== want) throw new UmeshFormatError('source returned a wrong chunk length');
    whole.update(data);
    seg.update(data);
    if ((i + 1) % TRANSFER.segmentChunks === 0 || i === n - 1) {
      segments.push(seg.digest());
      seg = sha256Stream();
    }
  }
  return { fileId: toHex(fileId ?? randomBytes(16)), size: source.size, chunkBytes: cb, digest: whole.digest(), name: name.slice(0, 120), segments };
}

function hexBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

export function encodeManifest(m: Manifest): Uint8Array {
  const w = new Writer().u8(F_MANIFEST).fixed(hexBytes(m.fileId), 16).u48(m.size).u32(m.chunkBytes).fixed(m.digest, 32).var16(utf8(m.name)).u16(m.segments.length);
  for (const s of m.segments) w.fixed(s, 32);
  return w.done();
}

export function decodeManifest(bytes: Uint8Array): Manifest | null {
  try {
    const r = new Reader(bytes);
    if (r.u8() !== F_MANIFEST) return null;
    const fileId = toHex(r.bytes(16));
    const size = r.u48();
    const chunkBytes = r.u32();
    const digest = r.bytes(32);
    const name = fromUtf8(r.var16());
    const nseg = r.u16();
    const segments: Uint8Array[] = [];
    for (let i = 0; i < nseg; i++) segments.push(r.bytes(32));
    r.end();
    if (size > TRANSFER.maxFileBytes || chunkBytes < 1024 || chunkBytes > TRANSFER.maxChunkBytes || nseg > TRANSFER.maxSegments) return null;
    if (nseg !== Math.ceil(chunkCount(size, chunkBytes) / TRANSFER.segmentChunks)) return null;
    return { fileId, size, chunkBytes, digest, name: name.slice(0, 120), segments };
  } catch (e) {
    if (e instanceof UmeshFormatError || e instanceof TypeError) return null;
    throw e;
  }
}

// ------------------------------------------------------------------ bitmap
export class Bitmap {
  readonly bits: Uint8Array;
  readonly length: number;
  private setCount = 0;

  constructor(length: number, bits?: Uint8Array) {
    this.length = length;
    this.bits = new Uint8Array(Math.ceil(length / 8));
    if (bits) {
      if (bits.length !== this.bits.length) throw new UmeshFormatError('bad bitmap length');
      this.bits.set(bits);
      const spare = this.bits.length * 8 - length;
      if (spare > 0) this.bits[this.bits.length - 1] = this.bits[this.bits.length - 1]! & (0xff >> spare);
      for (let i = 0; i < length; i++) if (this.get(i)) this.setCount++;
    }
  }
  get(i: number): boolean {
    return i >= 0 && i < this.length && (this.bits[i >> 3]! & (0x80 >> (i & 7))) !== 0;
  }
  set(i: number): void {
    if (i < 0 || i >= this.length || this.get(i)) return;
    this.bits[i >> 3] = this.bits[i >> 3]! | (0x80 >> (i & 7));
    this.setCount++;
  }
  clear(i: number): void {
    if (!this.get(i)) return;
    this.bits[i >> 3] = this.bits[i >> 3]! & ~(0x80 >> (i & 7));
    this.setCount--;
  }
  get count(): number {
    return this.setCount;
  }
  get full(): boolean {
    return this.setCount === this.length;
  }
}

function encodeHave(fileId: string, bm: Bitmap): Uint8Array {
  return new Writer().u8(F_HAVE).fixed(hexBytes(fileId), 16).u32(bm.length).raw(bm.bits).done();
}

// ------------------------------------------------------------------ sender
export type SenderState = 'offered' | 'sending' | 'verifying' | 'complete' | 'aborted';

export interface FileSenderOptions {
  manifest: Manifest;
  source: ChunkSource;
  sendControl: (bytes: Uint8Array) => boolean;
  /** Returns false when the path cannot take more right now (back-pressure); the chunk is offered again later. */
  sendBulk: (bytes: Uint8Array) => boolean;
  onState?: (s: SenderState, detail?: string) => void;
}

export class FileSender {
  readonly manifest: Manifest;
  private readonly o: FileSenderOptions;
  private peerHas: Bitmap;
  private next = 0;
  private stateNow: SenderState = 'offered';
  private pumping = false;
  /** Chunks sent since the receiver last reported, to avoid resending what is merely in flight. */
  private sentSinceHave = new Set<number>();
  bytesSent = 0;

  constructor(o: FileSenderOptions) {
    this.o = o;
    this.manifest = o.manifest;
    this.peerHas = new Bitmap(chunkCount(o.manifest.size, o.manifest.chunkBytes));
  }

  get state(): SenderState {
    return this.stateNow;
  }
  private setState(s: SenderState, detail?: string): void {
    if (this.stateNow === s) return;
    this.stateNow = s;
    if (this.o.onState) this.o.onState(s, detail);
  }

  /** Announces the file. Call again after a reconnect to resume. */
  offer(): boolean {
    return this.o.sendControl(encodeManifest(this.manifest));
  }

  /** A control message from the receiver. */
  onControl(bytes: Uint8Array): void {
    if (this.stateNow === 'complete' || this.stateNow === 'aborted' || bytes.length < 17) return;
    try {
      const r = new Reader(bytes);
      const type = r.u8();
      if (toHex(r.bytes(16)) !== this.manifest.fileId) return;
      if (type === F_HAVE) {
        const len = r.u32();
        if (len !== this.peerHas.length) return;
        const before = this.peerHas.count;
        this.peerHas = new Bitmap(len, r.rest());
        // Chunks above the highest one the receiver reports are still on their way; a hole below it was lost.
        // A report without progress means everything outstanding was lost.
        let highest = -1;
        for (let i = len - 1; i >= 0; i--) {
          if (this.peerHas.get(i)) {
            highest = i;
            break;
          }
        }
        const stalled = this.peerHas.count === before;
        for (const i of Array.from(this.sentSinceHave)) if (stalled || i <= highest) this.sentSinceHave.delete(i);
        this.next = 0;
        this.setState(this.peerHas.full ? 'verifying' : 'sending');
      } else if (type === F_DONE) {
        const digest = r.bytes(32);
        if (ctEqual(digest, this.manifest.digest)) this.setState('complete');
        else this.setState('aborted', 'receiver_digest_mismatch');
      } else if (type === F_ABORT) {
        this.setState('aborted', `receiver_abort_${r.u8()}`);
      }
    } catch (e) {
      if (!(e instanceof UmeshFormatError)) throw e;
    }
  }

  /**
   * Sends missing chunks until `budgetBytes` is used or the path pushes back. Call it from the scheduler (and when
   * the path drains). Returns the number of bytes handed to the path.
   */
  async pump(budgetBytes: number): Promise<number> {
    if (this.stateNow !== 'sending' || this.pumping) return 0;
    this.pumping = true;
    let used = 0;
    try {
      const n = this.peerHas.length;
      while (used < budgetBytes && this.stateNow === 'sending') {
        while (this.next < n && (this.peerHas.get(this.next) || this.sentSinceHave.has(this.next))) this.next++;
        if (this.next >= n) break; // everything is sent or in flight: wait for the receiver's next HAVE
        const index = this.next;
        // The budget is a ceiling, not a hint: a chunk that does not fit waits for the next round.
        if (used + chunkLength(this.manifest, index) + 21 > budgetBytes) break;
        const data = await this.o.source.readChunk(index, this.manifest.chunkBytes);
        const frame = new Writer().u8(F_CHUNK).fixed(hexBytes(this.manifest.fileId), 16).u32(index).raw(data).done();
        if (!this.o.sendBulk(frame)) break;
        this.sentSinceHave.add(index);
        this.next = index + 1;
        used += frame.length;
        this.bytesSent += data.length;
      }
    } finally {
      this.pumping = false;
    }
    return used;
  }

  get progress(): number {
    return this.peerHas.length === 0 ? 1 : this.peerHas.count / this.peerHas.length;
  }

  abort(): void {
    if (this.stateNow === 'complete' || this.stateNow === 'aborted') return;
    this.o.sendControl(new Writer().u8(F_ABORT).fixed(hexBytes(this.manifest.fileId), 16).u8(1).done());
    this.setState('aborted', 'sender_abort');
  }
}

// ------------------------------------------------------------------ receiver
export type ReceiverState = 'receiving' | 'verifying' | 'complete' | 'aborted';

export interface FileReceiverOptions {
  manifest: Manifest;
  sink: ChunkSink;
  sendControl: (bytes: Uint8Array) => boolean;
  /** Chunks already on disk from an earlier attempt (resume). They are verified in the final pass like all others. */
  resumeBitmap?: Uint8Array;
  onState?: (s: ReceiverState, detail?: string) => void;
  onProgress?: (received: number, total: number) => void;
}

export class FileReceiver {
  readonly manifest: Manifest;
  private readonly o: FileReceiverOptions;
  private have: Bitmap;
  private stateNow: ReceiverState = 'receiving';
  private sinceHave = 0;
  private writing = 0;
  private repairRounds = 0;
  private verifying = false;
  bytesReceived = 0;

  constructor(o: FileReceiverOptions) {
    this.o = o;
    this.manifest = o.manifest;
    const n = chunkCount(o.manifest.size, o.manifest.chunkBytes);
    let bm: Bitmap;
    try {
      bm = new Bitmap(n, o.resumeBitmap);
    } catch {
      bm = new Bitmap(n);
    }
    this.have = bm;
  }

  get state(): ReceiverState {
    return this.stateNow;
  }
  private setState(s: ReceiverState, detail?: string): void {
    if (this.stateNow === s) return;
    this.stateNow = s;
    if (this.o.onState) this.o.onState(s, detail);
  }

  /** Tells the sender what is already here (start, resume, periodic progress, repair request). */
  announce(): boolean {
    this.sinceHave = 0;
    return this.o.sendControl(encodeHave(this.manifest.fileId, this.have));
  }

  /** Bitmap to persist so a later session can resume. */
  snapshotBitmap(): Uint8Array {
    return this.have.bits.slice();
  }

  async onBulk(bytes: Uint8Array): Promise<void> {
    if (this.stateNow !== 'receiving' || bytes.length < 21 || bytes[0] !== F_CHUNK) return;
    let index: number;
    let data: Uint8Array;
    try {
      const r = new Reader(bytes);
      r.u8();
      if (toHex(r.bytes(16)) !== this.manifest.fileId) return;
      index = r.u32();
      data = r.rest();
    } catch {
      return;
    }
    if (index >= this.have.length || this.have.get(index)) return;
    if (data.length !== chunkLength(this.manifest, index)) return; // wrong size: not a chunk of this file
    this.writing++;
    try {
      await this.o.sink.writeChunk(index, index * this.manifest.chunkBytes, data);
    } catch {
      this.writing--;
      return; // not marked: it will be requested again
    }
    this.writing--;
    this.have.set(index);
    this.bytesReceived += data.length;
    this.sinceHave++;
    if (this.o.onProgress) this.o.onProgress(this.have.count, this.have.length);
    if (this.have.full && this.writing === 0) void this.verify();
    else if (this.sinceHave >= TRANSFER.haveEveryChunks) this.announce();
  }

  /** Call when the sender's control stream says nothing more is coming, or periodically: re-requests what is missing. */
  nudge(): void {
    if (this.stateNow !== 'receiving') return;
    if (this.have.full && this.writing === 0) void this.verify();
    else this.announce();
  }

  /** Empty files and already-complete resumes have nothing to wait for. */
  start(): void {
    if (this.have.full) void this.verify();
    else this.announce();
  }

  private async verify(): Promise<void> {
    if (this.verifying || this.stateNow !== 'receiving') return;
    this.verifying = true;
    this.setState('verifying');
    try {
      const m = this.manifest;
      const n = this.have.length;
      const whole = sha256Stream();
      const bad: number[] = [];
      let seg = sha256Stream();
      for (let i = 0; i < n; i++) {
        const len = chunkLength(m, i);
        const data = await this.o.sink.readChunk(i, i * m.chunkBytes, len);
        if (data.length !== len) {
          bad.push(Math.floor(i / TRANSFER.segmentChunks));
          seg.update(new Uint8Array(0));
        } else {
          whole.update(data);
          seg.update(data);
        }
        if ((i + 1) % TRANSFER.segmentChunks === 0 || i === n - 1) {
          const s = Math.floor(i / TRANSFER.segmentChunks);
          const expected = m.segments[s];
          if (!expected || !ctEqual(seg.digest(), expected)) bad.push(s);
          seg = sha256Stream();
        }
      }
      const digest = whole.digest();
      if (bad.length === 0 && ctEqual(digest, m.digest)) {
        this.o.sendControl(new Writer().u8(F_DONE).fixed(hexBytes(m.fileId), 16).fixed(digest, 32).done());
        this.setState('complete');
        return;
      }
      if (bad.length === 0 || this.repairRounds >= TRANSFER.maxRepairRounds) {
        // Segments match but the whole does not (a manifest that contradicts itself), or repairs keep failing.
        this.o.sendControl(new Writer().u8(F_ABORT).fixed(hexBytes(m.fileId), 16).u8(2).done());
        this.setState('aborted', 'digest_mismatch');
        return;
      }
      this.repairRounds++;
      for (const s of new Set(bad)) for (let i = s * TRANSFER.segmentChunks; i < Math.min(n, (s + 1) * TRANSFER.segmentChunks); i++) this.have.clear(i);
      this.stateNow = 'receiving';
      if (this.o.onState) this.o.onState('receiving', `repair_${new Set(bad).size}_segments`);
      this.announce();
    } catch {
      this.o.sendControl(new Writer().u8(F_ABORT).fixed(hexBytes(this.manifest.fileId), 16).u8(3).done());
      this.setState('aborted', 'storage_error');
    } finally {
      this.verifying = false;
    }
  }

  onControl(bytes: Uint8Array): void {
    if (bytes.length >= 18 && bytes[0] === F_ABORT && toHex(bytes.subarray(1, 17)) === this.manifest.fileId && this.stateNow !== 'complete') {
      this.setState('aborted', 'sender_abort');
    }
  }
}

// ------------------------------------------------------------------ priority scheduler
export type TrafficClass = 'realtime' | 'control' | 'message' | 'bulk';

/**
 * What may be sent in one scheduling round. Calls and control traffic are never held back; bulk data gets what is
 * left, and while a call is active it is capped so a file cannot starve the voice stream on the same path.
 */
export interface SchedulerPolicy {
  /** Bulk bytes per second while a real-time stream is active. */
  bulkBytesPerSecDuringCall: number;
  /** Bulk bytes per second otherwise (still bounded so one round cannot monopolise the event loop). */
  bulkBytesPerSecIdle: number;
  /** A real-time stream counts as active for this long after its last frame. */
  realtimeHoldMs: number;
  /** Credit may always accumulate to this much, so one whole chunk can be sent even at a low rate. Set ≥ chunk size + 21. */
  burstBytes: number;
}

export const DEFAULT_SCHEDULER: Readonly<SchedulerPolicy> = Object.freeze({
  bulkBytesPerSecDuringCall: 150 * 1024,
  bulkBytesPerSecIdle: 64 * 1024 * 1024,
  realtimeHoldMs: 1500,
  burstBytes: 96 * 1024,
});

export class BulkGovernor {
  private readonly policy: SchedulerPolicy;
  private lastRealtimeMs = -1e12;
  private lastRoundMs = 0;
  private credit = 0;

  constructor(policy: Partial<SchedulerPolicy> = {}) {
    this.policy = { ...DEFAULT_SCHEDULER, ...policy };
  }

  noteRealtime(nowMs: number): void {
    this.lastRealtimeMs = nowMs;
  }

  callActive(nowMs: number): boolean {
    return nowMs - this.lastRealtimeMs <= this.policy.realtimeHoldMs;
  }

  /** Bytes of bulk data that may be sent now (token bucket, at most 250 ms of credit). */
  budget(nowMs: number): number {
    const rate = this.callActive(nowMs) ? this.policy.bulkBytesPerSecDuringCall : this.policy.bulkBytesPerSecIdle;
    const dt = this.lastRoundMs === 0 ? 20 : Math.max(0, Math.min(250, nowMs - this.lastRoundMs));
    this.lastRoundMs = nowMs;
    this.credit = Math.min(Math.max(rate / 4, this.policy.burstBytes), this.credit + (rate * dt) / 1000);
    return Math.floor(this.credit);
  }

  spend(bytes: number): void {
    this.credit = Math.max(0, this.credit - bytes);
  }
}
