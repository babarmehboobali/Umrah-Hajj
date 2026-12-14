/** 1.1.3 video/document transfer over the fast link: per-file AEAD, deterministic nonce, chunking, reassembly. */
import { randomBytes } from 'crypto';
import {
  BULK_ASSEMBLE_IDLE_MS, BULK_CHUNK_CHARS, BulkAssembler, b64ToBytes, bytesToB64, bulkNonce, chunkBulk, isAssembled,
  isBulkChunk, openBulk, safeExtension, sealBulk,
} from '@/mesh/bulkMedia';

const rnd = (n: number) => new Uint8Array(randomBytes(n));

test('base64 round-trips binary of any length', () => {
  for (const n of [0, 1, 2, 3, 100, 65_537]) {
    const b = rnd(n);
    expect(Array.from(b64ToBytes(bytesToB64(b)) ?? [])).toEqual(Array.from(b));
  }
  expect(bytesToB64(new TextEncoder().encode('hello'))).toBe(Buffer.from('hello').toString('base64'));
  expect(b64ToBytes('@@@')).toBeNull();
});

test('seal/open round-trip; wrong key or tampering fails closed', () => {
  const plain = rnd(50_000);
  const s = sealBulk(plain, 'msg_abc', rnd)!;
  expect(s.keyB64).toMatch(/^[A-Za-z0-9+/]{43}=$/);
  expect(Array.from(openBulk(s.blobB64, s.keyB64)!)).toEqual(Array.from(plain));
  const other = sealBulk(plain, 'msg_abc', rnd)!;
  expect(openBulk(s.blobB64, other.keyB64)).toBeNull();
  const bytes = b64ToBytes(s.blobB64)!;
  bytes[bytes.length - 1] = (bytes[bytes.length - 1] ?? 0) ^ 1;
  expect(openBulk(bytesToB64(bytes), s.keyB64)).toBeNull();
});

test('re-sending with the same key gives identical chunks (receivers can merge partial transfers)', () => {
  const plain = rnd(30_000);
  const a = sealBulk(plain, 'msg_same', rnd)!;
  const b = sealBulk(plain, 'msg_same', rnd, a.keyB64)!;
  expect(b.blobB64).toBe(a.blobB64);
  expect(Array.from(bulkNonce('msg_x'))).not.toEqual(Array.from(bulkNonce('msg_y')));
});

test('chunk + reassemble out of order, duplicates ignored', () => {
  const s = sealBulk(rnd(45_000), 'msg_vid1', rnd)!;
  const chunks = chunkBulk('msg_vid1', s.blobB64);
  expect(chunks.length).toBe(Math.ceil(s.blobB64.length / BULK_CHUNK_CHARS));
  expect(chunks.every(isBulkChunk)).toBe(true);
  const asm = new BulkAssembler();
  const order = [...chunks].reverse();
  let done: ReturnType<BulkAssembler['accept']> = null;
  asm.accept(1001, order[0]!, 0);
  for (const c of order) done = asm.accept(1001, c, 1);
  expect(isAssembled(done)).toBe(true);
  if (isAssembled(done)) expect(done.blobB64).toBe(s.blobB64);
  expect(asm.size()).toBe(0);
});

test('assembler bounds memory: 3 parallel transfers, idle ones pruned', () => {
  const asm = new BulkAssembler();
  const mk = (mid: string) => ({ k: 'bulk' as const, v: 1 as const, mid, i: 0, n: 2, d: 'AAAA' });
  expect(asm.accept(1, mk('msg_a1'), 0)).not.toBeNull();
  expect(asm.accept(1, mk('msg_a2'), 0)).not.toBeNull();
  expect(asm.accept(1, mk('msg_a3'), 0)).not.toBeNull();
  expect(asm.accept(1, mk('msg_a4'), 0)).toBeNull();
  expect(asm.accept(1, mk('msg_a4'), BULK_ASSEMBLE_IDLE_MS + 1)).not.toBeNull();
  expect(asm.size()).toBe(1);
});

test('isBulkChunk rejects malformed frames', () => {
  expect(isBulkChunk({ k: 'bulk', v: 1, mid: 'msg_1', i: 2, n: 2, d: 'x' })).toBe(false);
  expect(isBulkChunk({ k: 'bulk', v: 2, mid: 'msg_1', i: 0, n: 2, d: 'x' })).toBe(false);
  expect(isBulkChunk({ k: 'bulk', v: 1, mid: 'msg_1', i: 0, n: 2, d: 'x'.repeat(BULK_CHUNK_CHARS + 1) })).toBe(false);
});

test('received files never get an executable extension', () => {
  expect(safeExtension('trip.pdf', 'application/pdf')).toBe('pdf');
  expect(safeExtension('evil.apk', 'application/vnd.android.package-archive')).toBe('bin');
  expect(safeExtension('clip', 'video/mp4')).toBe('mp4');
  expect(safeExtension('run.sh', 'text/plain')).toBe('txt');
});
