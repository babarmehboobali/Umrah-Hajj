/**
 * NIP-BE (Nostr over BLE). Peer behaviour reproduced from KoalaSat/samiz @ 31c6d7a9 (MIT) util/Compression.kt:
 * java DeflaterOutputStream (= zlib, emulated with node zlib.deflateSync) + [idx 1B][≤500 data][total 1B] chunks.
 * Suggested by Claude; spec and implementation verified 2026-11-24.
 */
import { deflateSync, inflateSync } from 'zlib';
import {
  adler32, zlibStore, zlibInflate, splitChunks, ChunkAssembler, encodeNipBe, parseNipBe, eventMessage, isGattServer, publicNoteFrom,
  NIPBE_SERVICE_UUID, NIPBE_WRITE_CHAR_UUID, NIPBE_READ_CHAR_UUID,
} from '@/interop/nostr/nipbe';
import { finalizeEvent, textNote } from '@/interop/nostr/nip01';
import { DEFAULT_INTEROP_FLAGS, ALL_ON_INTEROP_FLAGS, ALL_OFF_INTEROP_FLAGS, LINKED_NETWORKS, parseInteropFlags, networkActive, withNetwork, HARDWARE_NETWORKS } from '@/interop/flags';

const sec = '0000000000000000000000000000000000000000000000000000000000000003';
const ev = finalizeEvent(textNote('Salam from Samiz', 1_700_000_000), sec, new Uint8Array(32));

/** What Samiz's splitInChunks() puts on the wire. */
function samizChunks(message: Uint8Array): Uint8Array[] {
  const z = new Uint8Array(deflateSync(Buffer.from(message)));
  const n = Math.ceil(z.length / 500);
  return Array.from({ length: n }, (_, i) => {
    const part = z.subarray(i * 500, Math.min(z.length, (i + 1) * 500));
    return Uint8Array.from([i, ...part, n]);
  });
}

test('UUIDs as published (and as used by Samiz)', () => {
  expect([NIPBE_SERVICE_UUID, NIPBE_WRITE_CHAR_UUID, NIPBE_READ_CHAR_UUID]).toEqual([
    '0000180f-0000-1000-8000-00805f9b34fb', '87654321-0000-1000-8000-00805f9b34fb', '12345678-0000-1000-8000-00805f9b34fb',
  ]);
});

test('adler32 known value ("Wikipedia" = 0x11E60398)', () => {
  expect(adler32(new TextEncoder().encode('Wikipedia'))).toBe(0x11e60398);
});

test('our zlib stored stream is accepted by a standard inflater (java Inflater equivalent)', () => {
  for (const len of [0, 1, 500, 65535, 65536, 70000]) {
    const data = Uint8Array.from({ length: len }, (_, i) => (i * 7) & 255);
    expect(Buffer.compare(inflateSync(Buffer.from(zlibStore(data))), Buffer.from(data))).toBe(0);
  }
});

test('we inflate real zlib (levels 1/6/9) and reject corrupt streams', () => {
  const msg = new TextEncoder().encode(JSON.stringify(eventMessage('aabbcc', ev)).repeat(5));
  for (const level of [1, 6, 9]) expect(Buffer.from(zlibInflate(new Uint8Array(deflateSync(Buffer.from(msg), { level }))))).toEqual(Buffer.from(msg));
  const z = new Uint8Array(deflateSync(Buffer.from(msg)));
  z[z.length - 1] = z[z.length - 1]! ^ 1;
  expect(() => zlibInflate(z)).toThrow(/adler/);
  expect(() => zlibInflate(Uint8Array.of(0x78, 0x00, 1, 2, 3, 4))).toThrow(/header/);
});

test('decodes a multi-chunk message produced the Samiz way (out of order too)', () => {
  const big = finalizeEvent(textNote('x'.repeat(3000) + Math.random().toString(36), 1), sec, new Uint8Array(32));
  const bytes = new TextEncoder().encode(JSON.stringify(eventMessage('aabbccddeeff', big)));
  const chunks = samizChunks(bytes);
  const a = new ChunkAssembler();
  const order = chunks.length > 1 ? [chunks.length - 1, ...chunks.keys()].slice(0, chunks.length) : [0];
  const uniq = [...new Set([...order, ...chunks.keys()])];
  let out: Uint8Array | null = null;
  for (const i of uniq) out = a.push(chunks[i]!) ?? out;
  const m = parseNipBe(out!);
  expect(m).toMatchObject({ type: 'EVENT', sub: 'aabbccddeeff' });
  expect(publicNoteFrom(m)!.text).toHaveLength(500);
});

test('our chunks reassemble the Samiz way (sort by first byte, strip first+last, inflate)', () => {
  const msg = new TextEncoder().encode(JSON.stringify(eventMessage('s', ev)).repeat(10));
  const chunks = encodeNipBe(JSON.parse(`[${'0,'.repeat(0)}"EOSE","s"]`));
  expect(chunks).toHaveLength(1);
  const cs = splitChunks(msg);
  expect(cs.length).toBeGreaterThan(1);
  expect(cs.every((c, i) => c[0] === i && c[c.length - 1] === cs.length && c.length <= 502)).toBe(true);
  const joined = Buffer.concat(cs.sort((x, y) => x[0]! - y[0]!).map((c) => Buffer.from(c.subarray(1, c.length - 1))));
  expect(Buffer.from(inflateSync(joined))).toEqual(Buffer.from(msg));
});

test('assembler rejects malformed sequences and resets', () => {
  const a = new ChunkAssembler();
  expect(() => a.push(Uint8Array.of(5))).toThrow();
  expect(() => a.push(Uint8Array.of(3, 1, 2))).toThrow(/bad index/);
  a.push(Uint8Array.of(0, 9, 3));
  expect(() => a.push(Uint8Array.of(0, 9, 3))).toThrow(/duplicate/);
  a.push(Uint8Array.of(0, 9, 3));
  expect(() => a.push(Uint8Array.of(1, 9, 4))).toThrow(/total changed/);
  expect(() => splitChunks(new Uint8Array(64 * 1024 + 1))).toThrow();
});

test('message parsing: Samiz string-embedded EVENT, NIP-01 object EVENT, forged events, other types', () => {
  const enc = (x: unknown) => new TextEncoder().encode(JSON.stringify(x));
  expect(parseNipBe(enc(eventMessage('s', ev)))).toEqual({ type: 'EVENT', sub: 's', event: ev });
  expect(parseNipBe(enc(['EVENT', ev]))).toEqual({ type: 'EVENT', sub: null, event: ev });
  expect(parseNipBe(enc(['EVENT', 's', { ...ev, content: 'forged' }]))).toEqual({ type: 'invalid' });
  expect(parseNipBe(enc(['EOSE', 's']))).toEqual({ type: 'EOSE', sub: 's' });
  expect(parseNipBe(enc(['NEG-OPEN', 's', '{}', 'aa']))).toEqual({ type: 'NEG-OPEN', sub: 's' });
  expect(parseNipBe(Uint8Array.of(0xff))).toEqual({ type: 'invalid' });
  const dm = finalizeEvent({ kind: 4, created_at: 1, tags: [], content: 'x' }, sec, new Uint8Array(32));
  expect(publicNoteFrom(parseNipBe(enc(['EVENT', dm])))).toBeNull();
});

test('role assignment: higher id is GATT server', () => {
  const lo = new Uint8Array(16);
  const hi = new Uint8Array(16).fill(0xff);
  expect(isGattServer(hi, lo)).toBe(true);
  expect(isGattServer(lo, hi)).toBe(false);
});

test('every linked network parses defensively; all-OFF helper is inert; ships OFF until consent (H2)', () => {
  for (const n of LINKED_NETWORKS) expect(networkActive(ALL_OFF_INTEROP_FLAGS, n)).toBe(false);
  for (const n of LINKED_NETWORKS) expect(networkActive(DEFAULT_INTEROP_FLAGS, n)).toBe(false);
  for (const n of LINKED_NETWORKS) expect(networkActive(ALL_ON_INTEROP_FLAGS, n)).toBe(!HARDWARE_NETWORKS.includes(n));
  const f = withNetwork({ ...parseInteropFlags({ enabled: true }) }, 'nipbe', true);
  expect(networkActive(f, 'nipbe')).toBe(true);
  expect(networkActive(f, 'bitchat')).toBe(false);
  // A corrupt/garbage object is parsed defensively to OFF (never silently ON); null/undefined means a fresh install → the OFF default (H2).
  const corrupt = parseInteropFlags({ enabled: 'yes', nipbe: { enabled: 1 } });
  expect(corrupt.enabled).toBe(false);
  expect(corrupt.nipbe.enabled).toBe(false);
  expect(parseInteropFlags(null).enabled).toBe(false);
});
