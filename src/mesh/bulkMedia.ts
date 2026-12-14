/**
 * 1.1.3 big media (video clips, documents) for the offline mesh. PURE logic, unit-tested in __tests__/bulkMedia.test.ts.
 *
 * - Never over BLE or the internet bridge: chunks go only on the native fast `live` channel (Nearby Connections /
 *   Wi-Fi, direct neighbours, never relayed). The engine enforces that; this module only builds and checks chunks.
 * - Each file is sealed with a fresh random 32-byte key using the ChaCha20-Poly1305 primitive already used for 1:1 chats.
 *   The key travels inside the (group- or end-to-end-encrypted) announce message, so a neighbour that only hears the
 *   chunks learns nothing, and the AEAD tag proves the reassembled file is intact.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { sha256 } from '@noble/hashes/sha256';
import { BULK_MAX_BYTES_META, BULK_MAX_CHUNKS_META } from './ChatRich';

export const BULK_CHUNK_CHARS = 10_000;
export const BULK_MAX_BYTES = BULK_MAX_BYTES_META;
export const BULK_MAX_CHUNKS = BULK_MAX_CHUNKS_META;
/** Assembly is dropped if no chunk arrived for this long. */
export const BULK_ASSEMBLE_IDLE_MS = 2 * 60_000;
/** Files up to this size still go inline in a normal chat message (works over BLE and on older app versions). */
export const INLINE_DOC_MAX_BYTES = 36 * 1024;
export const BULK_MAX_PARALLEL = 3;
const NONCE_LEN = 12;

export interface BulkChunk {
  k: 'bulk';
  v: 1;
  mid: string;
  i: number;
  n: number;
  d: string;
}

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const B64_LOOKUP: Record<string, number> = Object.fromEntries(B64.split('').map((c, i) => [c, i]));

/** Typed-array base64 (multi-MB files; the beacon helper builds a number[] and is too slow for 3 MB). */
export function bytesToB64(bytes: Uint8Array): string {
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]! + B64[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + '==';
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + B64[(n >> 6) & 63]! + '=';
  }
  return out;
}

export function b64ToBytes(b64: string): Uint8Array | null {
  const clean = b64.replace(/\s+/g, '');
  if (clean.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(clean)) return null;
  const pad = clean.endsWith('==') ? 2 : clean.endsWith('=') ? 1 : 0;
  const out = new Uint8Array((clean.length / 4) * 3 - pad);
  let o = 0;
  for (let i = 0; i < clean.length; i += 4) {
    const a = B64_LOOKUP[clean[i]!] ?? 0;
    const b = B64_LOOKUP[clean[i + 1]!] ?? 0;
    const c = clean[i + 2] === '=' ? 0 : (B64_LOOKUP[clean[i + 2]!] ?? 0);
    const d = clean[i + 3] === '=' ? 0 : (B64_LOOKUP[clean[i + 3]!] ?? 0);
    const n = (a << 18) | (b << 12) | (c << 6) | d;
    if (o < out.length) out[o++] = (n >> 16) & 255;
    if (o < out.length) out[o++] = (n >> 8) & 255;
    if (o < out.length) out[o++] = n & 255;
  }
  return out;
}

/**
 * Seals plaintext. Output blob = nonce(12) || ciphertext+tag. The nonce is derived from the message id, so re-sealing
 * the SAME file with the SAME per-file key (a re-send after "Download when nearby") gives byte-identical chunks that mix
 * safely with chunks a receiver already has. Nonce reuse is harmless here because key+plaintext are identical.
 */
export function sealBulk(plain: Uint8Array, mid: string, randomBytes: (n: number) => Uint8Array, keyB64?: string): { keyB64: string; blobB64: string } | null {
  if (plain.length === 0 || plain.length > BULK_MAX_BYTES || !mid) return null;
  const key = keyB64 ? b64ToBytes(keyB64) : randomBytes(32);
  if (!key || key.length !== 32) return null;
  const nonce = bulkNonce(mid);
  const ct = chacha20poly1305(key, nonce).encrypt(plain);
  const blob = new Uint8Array(NONCE_LEN + ct.length);
  blob.set(nonce, 0);
  blob.set(ct, NONCE_LEN);
  return { keyB64: bytesToB64(key), blobB64: bytesToB64(blob) };
}

export function bulkNonce(mid: string): Uint8Array {
  return sha256(new TextEncoder().encode(`roam-bulk-v1:${mid}`)).slice(0, NONCE_LEN);
}

/** Opens a reassembled blob; null on a wrong key or any tampering. */
export function openBulk(blobB64: string, keyB64: string): Uint8Array | null {
  try {
    const blob = b64ToBytes(blobB64);
    const key = b64ToBytes(keyB64);
    if (!blob || !key || key.length !== 32 || blob.length <= NONCE_LEN + 16) return null;
    return chacha20poly1305(key, blob.subarray(0, NONCE_LEN)).decrypt(blob.subarray(NONCE_LEN));
  } catch {
    return null;
  }
}

export function chunkCountFor(blobB64Len: number): number {
  return Math.ceil(blobB64Len / BULK_CHUNK_CHARS);
}

export function chunkBulk(mid: string, blobB64: string): BulkChunk[] {
  if (!mid || !blobB64) return [];
  const n = chunkCountFor(blobB64.length);
  if (n < 1 || n > BULK_MAX_CHUNKS) return [];
  const out: BulkChunk[] = [];
  for (let i = 0; i < n; i++) {
    out.push({ k: 'bulk', v: 1, mid, i, n, d: blobB64.slice(i * BULK_CHUNK_CHARS, (i + 1) * BULK_CHUNK_CHARS) });
  }
  return out;
}

export function isBulkChunk(raw: unknown): raw is BulkChunk {
  if (!raw || typeof raw !== 'object') return false;
  const c = raw as Record<string, unknown>;
  return (
    c.k === 'bulk' &&
    c.v === 1 &&
    typeof c.mid === 'string' && c.mid.length >= 4 && c.mid.length <= 96 &&
    typeof c.n === 'number' && Number.isInteger(c.n) && c.n >= 1 && c.n <= BULK_MAX_CHUNKS &&
    typeof c.i === 'number' && Number.isInteger(c.i) && c.i >= 0 && c.i < c.n &&
    typeof c.d === 'string' && c.d.length > 0 && c.d.length <= BULK_CHUNK_CHARS
  );
}

interface Pending {
  from: number;
  n: number;
  parts: (string | undefined)[];
  got: number;
  lastMs: number;
}

export interface BulkProgress {
  mid: string;
  got: number;
  n: number;
}

/**
 * Reassembles chunks per (sender, message). Only the original sender of the message may supply its chunks
 * (`expectedFrom` check is done by the engine against the announce message's author). Bounded memory.
 */
export class BulkAssembler {
  private pending = new Map<string, Pending>();

  accept(from: number, c: BulkChunk, now: number): { mid: string; from: number; blobB64: string } | BulkProgress | null {
    this.prune(now);
    const key = `${from}:${c.mid}`;
    let p = this.pending.get(key);
    if (!p) {
      if (this.pending.size >= BULK_MAX_PARALLEL) return null;
      p = { from, n: c.n, parts: new Array(c.n).fill(undefined), got: 0, lastMs: now };
      this.pending.set(key, p);
    }
    if (p.n !== c.n) return null;
    p.lastMs = now;
    if (p.parts[c.i] === undefined) {
      p.parts[c.i] = c.d;
      p.got++;
    }
    if (p.got < p.n) return { mid: c.mid, got: p.got, n: p.n };
    this.pending.delete(key);
    return { mid: c.mid, from, blobB64: p.parts.join('') };
  }

  prune(now: number): void {
    for (const [k, p] of this.pending) if (now - p.lastMs > BULK_ASSEMBLE_IDLE_MS) this.pending.delete(k);
  }

  size(): number {
    return this.pending.size;
  }

  /** §99 step 3, A19: forget a partial transfer (receiver has no room for it). */
  drop(from: number, mid: string): void {
    this.pending.delete(`${from}:${mid}`);
  }

  /**
   * 1.3.0 / 11.8.0 resume (Gemini batch-2 "resumable Wi-Fi Direct transfer", built on our existing sealed chunks):
   * indices still missing for (sender, message), so a re-request only asks for those. Null = unknown transfer.
   */
  missing(from: number, mid: string, max = 64): number[] | null {
    const p = this.pending.get(`${from}:${mid}`);
    if (!p) return null;
    const out: number[] = [];
    for (let i = 0; i < p.n && out.length < max; i++) if (p.parts[i] === undefined) out.push(i);
    return out;
  }
}

/** Resume request (receiver -> original sender): re-send only these chunk indices of `mid`. */
export interface BulkResumeRequest {
  k: 'bulk_rs';
  v: 1;
  mid: string;
  idx: number[];
}
export function makeBulkResume(mid: string, idx: number[]): BulkResumeRequest {
  return { k: 'bulk_rs', v: 1, mid: mid.slice(0, 64), idx: [...new Set(idx)].filter((i) => Number.isInteger(i) && i >= 0 && i < BULK_MAX_CHUNKS).slice(0, 64) };
}
export function parseBulkResume(raw: unknown): BulkResumeRequest | null {
  const r = raw as BulkResumeRequest;
  if (!r || r.k !== 'bulk_rs' || r.v !== 1 || typeof r.mid !== 'string' || !r.mid || r.mid.length > 64 || !Array.isArray(r.idx)) return null;
  if (r.idx.length === 0 || r.idx.length > 64 || !r.idx.every((i) => Number.isInteger(i) && i >= 0 && i < BULK_MAX_CHUNKS)) return null;
  return { k: 'bulk_rs', v: 1, mid: r.mid, idx: [...new Set(r.idx)] };
}
/** Sender side: which cached chunks to re-send (only for a message we sent, only indices that exist). */
export function chunksForResume(all: readonly BulkChunk[], req: BulkResumeRequest): BulkChunk[] {
  const want = new Set(req.idx);
  return all.filter((c) => c.mid === req.mid && want.has(c.i));
}

export function isAssembled(r: ReturnType<BulkAssembler['accept']>): r is { mid: string; from: number; blobB64: string } {
  return !!r && 'blobB64' in r;
}

/** Safe file extension for a received file (never executable-looking). */
export function safeExtension(name: string, mime: string): string {
  const fromName = /\.([a-zA-Z0-9]{1,8})$/.exec(name)?.[1]?.toLowerCase();
  const blocked = new Set(['apk', 'exe', 'bat', 'cmd', 'sh', 'js', 'msi', 'dex', 'jar', 'scr', 'com', 'vbs', 'ps1']);
  if (fromName && !blocked.has(fromName)) return fromName;
  if (mime.startsWith('video/')) return mime === 'video/webm' ? 'webm' : mime === 'video/3gpp' ? '3gp' : 'mp4';
  if (mime === 'application/pdf') return 'pdf';
  if (mime.startsWith('text/')) return 'txt';
  return 'bin';
}
