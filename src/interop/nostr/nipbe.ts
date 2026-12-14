/**
 * NIP-BE — Nostr over Bluetooth LE (draft, marked `unrecommended` upstream: "only implemented once").
 * Clean-room from the public spec nostr-protocol/nips BE.md and the wire behaviour of its one implementation,
 * KoalaSat/samiz (MIT) @ 31c6d7a9 (util/Compression.kt, bluethooth/BluetoothBle.kt, BluetoothReconciliation.kt).
 * Source suggested by Claude, verified against the repos on 2026-11-24.
 *
 * Wire facts (verified in Samiz, which differs from the spec prose):
 *  - Service 0000180f-0000-1000-8000-00805f9b34fb (NB: this is the SIG Battery Service UUID — collision risk),
 *    write char 87654321-0000-1000-8000-00805f9b34fb, read/notify char 12345678-0000-1000-8000-00805f9b34fb.
 *  - Advertisement service data = 16-byte device UUID; higher UUID becomes GATT server.
 *  - Message = UTF-8 JSON array (NIP-01 style), compressed with java.util.zip.DeflaterOutputStream = ZLIB (RFC 1950).
 *  - Chunk = [index: 1 byte][≤500 data bytes][totalChunks: 1 byte]  (spec text says 2-byte index; Samiz uses 1).
 *  - Samiz sends EVENT as ["EVENT", subId, "<event JSON as a STRING>"]; we accept object or string.
 *  - Max message 64 KB.
 * We emit zlib "stored" blocks (no compression) — valid input for any inflater, and keeps us encoder-free on Hermes.
 * NIP-77 negentropy sync is NOT implemented (deferred); we only do event spread of public kind-1 notes.
 */
import { inflateRaw } from '../bitchat/inflate';
import { verifyEvent, type NostrEvent } from './nip01';

export const NIPBE_SERVICE_UUID = '0000180f-0000-1000-8000-00805f9b34fb';
export const NIPBE_WRITE_CHAR_UUID = '87654321-0000-1000-8000-00805f9b34fb';
export const NIPBE_READ_CHAR_UUID = '12345678-0000-1000-8000-00805f9b34fb';
export const NIPBE_SERVER_ONLY_ID = 'ffffffff-ffff-ffff-ffff-ffffffffffff';
export const NIPBE_CLIENT_ONLY_ID = '00000000-0000-0000-0000-000000000000';
export const NIPBE_CHUNK_DATA = 500;
export const NIPBE_MAX_MESSAGE = 64 * 1024;

export function adler32(b: Uint8Array): number {
  let a = 1;
  let s = 0;
  for (let i = 0; i < b.length; i++) {
    a = (a + b[i]!) % 65521;
    s = (s + a) % 65521;
  }
  return ((s << 16) | a) >>> 0;
}

/** RFC 1950 wrapper around RFC 1951 stored blocks. */
export function zlibStore(data: Uint8Array): Uint8Array {
  const blocks = Math.max(1, Math.ceil(data.length / 65535));
  const out = new Uint8Array(2 + data.length + blocks * 5 + 4);
  out[0] = 0x78;
  out[1] = 0x01;
  let o = 2;
  for (let i = 0; i < blocks; i++) {
    const part = data.subarray(i * 65535, Math.min(data.length, (i + 1) * 65535));
    out[o++] = i === blocks - 1 ? 1 : 0;
    out[o++] = part.length & 255;
    out[o++] = part.length >> 8;
    out[o++] = ~part.length & 255;
    out[o++] = (~part.length >> 8) & 255;
    out.set(part, o);
    o += part.length;
  }
  const ad = adler32(data);
  out.set([ad >>> 24, (ad >>> 16) & 255, (ad >>> 8) & 255, ad & 255], o);
  return out;
}

export function zlibInflate(z: Uint8Array, maxOut = NIPBE_MAX_MESSAGE): Uint8Array {
  if (z.length < 6) throw new Error('nipbe: zlib too short');
  const cmf = z[0]!;
  const flg = z[1]!;
  if ((cmf & 0x0f) !== 8 || (cmf >> 4) > 7 || ((cmf << 8) | flg) % 31 !== 0 || flg & 0x20) throw new Error('nipbe: bad zlib header');
  const out = inflateRaw(z.subarray(2, z.length - 4), maxOut);
  const want = ((z[z.length - 4]! << 24) | (z[z.length - 3]! << 16) | (z[z.length - 2]! << 8) | z[z.length - 1]!) >>> 0;
  if (adler32(out) !== want) throw new Error('nipbe: adler32 mismatch');
  return out;
}

export function splitChunks(message: Uint8Array, chunkData = NIPBE_CHUNK_DATA): Uint8Array[] {
  if (message.length > NIPBE_MAX_MESSAGE) throw new Error('nipbe: message > 64KB');
  const z = zlibStore(message);
  const n = Math.ceil(z.length / chunkData);
  if (n > 255) throw new Error('nipbe: too many chunks');
  const chunks: Uint8Array[] = [];
  for (let i = 0; i < n; i++) {
    const part = z.subarray(i * chunkData, Math.min(z.length, (i + 1) * chunkData));
    const c = new Uint8Array(part.length + 2);
    c[0] = i;
    c.set(part, 1);
    c[c.length - 1] = n;
    chunks.push(c);
  }
  return chunks;
}

/** One assembler per connected peer (Samiz reads exactly one message at a time per peer). */
export class ChunkAssembler {
  private parts = new Map<number, Uint8Array>();
  private total = -1;
  private bytes = 0;

  /** Returns the decompressed message when complete, null if more chunks are needed; throws on a malformed stream. */
  push(chunk: Uint8Array): Uint8Array | null {
    if (chunk.length < 2) return this.fail('short chunk');
    const idx = chunk[0]!;
    const total = chunk[chunk.length - 1]!;
    if (total === 0 || idx >= total) return this.fail('bad index');
    if (this.total !== -1 && total !== this.total) return this.fail('total changed');
    this.total = total;
    if (this.parts.has(idx)) return this.fail('duplicate chunk');
    const data = chunk.subarray(1, chunk.length - 1);
    this.bytes += data.length;
    if (this.bytes > NIPBE_MAX_MESSAGE + 1024) return this.fail('too large');
    this.parts.set(idx, data.slice());
    if (this.parts.size < total) return null;
    const z = new Uint8Array(this.bytes);
    let o = 0;
    for (let i = 0; i < total; i++) {
      z.set(this.parts.get(i)!, o);
      o += this.parts.get(i)!.length;
    }
    this.reset();
    return zlibInflate(z);
  }

  reset(): void {
    this.parts.clear();
    this.total = -1;
    this.bytes = 0;
  }

  private fail(why: string): never {
    this.reset();
    throw new Error(`nipbe: ${why}`);
  }
}

export type NipBeMessage =
  | { type: 'EVENT'; sub: string | null; event: NostrEvent }
  | { type: 'EOSE'; sub: string }
  | { type: 'REQ'; sub: string; filter: unknown }
  | { type: 'NEG-OPEN' | 'NEG-MSG'; sub: string }
  | { type: 'invalid' };

export function encodeNipBe(arr: unknown[]): Uint8Array[] {
  return splitChunks(new TextEncoder().encode(JSON.stringify(arr)));
}

/** Samiz-compatible EVENT: event embedded as a JSON string. */
export function eventMessage(sub: string, e: NostrEvent): unknown[] {
  return ['EVENT', sub, JSON.stringify(e)];
}

export function parseNipBe(bytes: Uint8Array): NipBeMessage {
  let m: unknown;
  try {
    m = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    return { type: 'invalid' };
  }
  if (!Array.isArray(m) || typeof m[0] !== 'string') return { type: 'invalid' };
  switch (m[0]) {
    case 'EVENT': {
      // client→relay form ["EVENT", ev] or Samiz/relay form ["EVENT", sub, ev | "ev-json"]
      const sub = m.length >= 3 && typeof m[1] === 'string' ? m[1] : null;
      let ev: unknown = m.length >= 3 ? m[2] : m[1];
      if (typeof ev === 'string') {
        try {
          ev = JSON.parse(ev);
        } catch {
          return { type: 'invalid' };
        }
      }
      return verifyEvent(ev) ? { type: 'EVENT', sub, event: ev } : { type: 'invalid' };
    }
    case 'EOSE':
      return typeof m[1] === 'string' ? { type: 'EOSE', sub: m[1] } : { type: 'invalid' };
    case 'REQ':
      return typeof m[1] === 'string' ? { type: 'REQ', sub: m[1], filter: m[2] } : { type: 'invalid' };
    case 'NEG-OPEN':
    case 'NEG-MSG':
      return typeof m[1] === 'string' ? { type: m[0], sub: m[1] } : { type: 'invalid' };
    default:
      return { type: 'invalid' };
  }
}

/** Role rule: the device whose 16-byte id is numerically higher is the GATT server. */
export function isGattServer(selfId: Uint8Array, peerId: Uint8Array): boolean {
  for (let i = 0; i < 16; i++) {
    if (selfId[i]! !== peerId[i]!) return selfId[i]! > peerId[i]!;
  }
  return false;
}

/** Only public kind-1 notes cross into our app (as a labelled foreign message); everything else is ignored. */
export function publicNoteFrom(m: NipBeMessage): { id: string; pubkey: string; text: string; createdAt: number } | null {
  if (m.type !== 'EVENT' || m.event.kind !== 1) return null;
  return { id: m.event.id, pubkey: m.event.pubkey, text: m.event.content.slice(0, 500), createdAt: m.event.created_at };
}
