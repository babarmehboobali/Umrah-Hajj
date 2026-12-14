/**
 * §99 step 3, RichChatEngine group (Hajj): A6 (U020), A11 (U032), A13 (U023), A19 (U027), with a fake bridge port.
 *
 * A6  resumeLiveShares runs at engine start (not only when a thread mounts) and only for my shares in the active group.
 * A11 the bulk stream yields chunk by chunk while an SOS (own or a member's) is active, and gives up after 90 s so the
 *     receiver's 2-minute assembly window is not outlived; the receiver then asks again (resume, A13).
 * A13 "Download when nearby" with a partial transfer asks only for the missing chunks: mreq carries an additive `rs`
 *     (makeBulkResume) that older builds ignore (they re-stream everything, which the assembler de-duplicates). A new
 *     sender serves chunksForResume; an invalid or foreign `rs` falls back to the full stream.
 * A19 below about 2 × size + margin of free storage the receiver neither requests nor keeps a file; the card shows
 *     "Not enough storage". The sender is told nothing.
 */
jest.mock('@/engines/MediaStore', () => ({
  mediaStore: { saveBinary: jest.fn(async () => 'file:///saved'), readBase64: jest.fn(async () => null), remove: jest.fn() },
}));
const freeBytes = { value: Number.NaN };
jest.mock('@/features/files/storageGuard', () => {
  const actual = jest.requireActual('@/features/files/storageGuard');
  return { ...actual, freeDiskBytes: jest.fn(async () => freeBytes.value) };
});

import * as fs from 'fs';
import * as path from 'path';
import type { MeshMessage } from '@/types';
import { richChatEngine, type RichBridgePort } from '@/engines/RichChatEngine';
import { mediaStore } from '@/engines/MediaStore';
import { useMeshStore } from '@/store/useMeshStore';
import { useAppStore } from '@/store/useAppStore';
import { LIVE_UPDATE_EVERY_MS } from '@/mesh/ChatRich';
import { BULK_CHUNK_CHARS, bytesToB64, chunkBulk, sealBulk, type BulkChunk } from '@/mesh/bulkMedia';
import { BULK_STORAGE_MARGIN_BYTES, hasRoomForBulk } from '@/features/files/storageGuard';

const SELF = 1001;
const PEER = 1002;
const KEY = bytesToB64(new Uint8Array(32).fill(9));
const transmitted: Array<{ ch: string; body: Record<string, unknown> }> = [];
const live: BulkChunk[] = [];
let fast = true;
let groupId = 'g1';
const port: RichBridgePort = {
  selfId: () => SELF,
  selfName: () => 'Me',
  group: () => ({ groupId, groupName: 'G', admins: [] }) as never,
  isRunning: () => true,
  newId: (p) => `${p}_${Math.random().toString(36).slice(2, 10)}`,
  buildChatBody: (id, content) => ({ body: { id, ...content }, e2e: false }),
  localBase: (id, type, to) => ({ id, type, senderId: SELF, senderName: 'Me', timestampMs: Date.now(), toId: to }) as MeshMessage,
  emitLocal: (m) => useMeshStore.getState().addMessage?.(m),
  sendReliable: async (ch, body) => (transmitted.push({ ch, body }), 1),
  transmit: async (ch, body) => (transmitted.push({ ch, body }), 1),
  sendLive: async (b) => (live.push(b as BulkChunk), 1),
  hasFastLink: async () => fast,
  quickLocation: async () => ({ lat: 21.42, lng: 39.82 }),
  kidAllows: () => true,
  kidMode: () => false,
};

const put = (m: Partial<MeshMessage>) => {
  const full = { type: 'text', senderName: 'X', timestampMs: Date.now(), groupId: 'g1', ...m } as MeshMessage;
  useMeshStore.setState((s) => ({ messages: [full, ...s.messages.filter((x) => x.id !== full.id)] }));
};
const get = (id: string) => useMeshStore.getState().messages.find((m) => m.id === id)!;
const flush = async (n = 5) => {
  for (let i = 0; i < n; i++) await Promise.resolve();
};

/** A file of `chunks` bulk chunks, sealed with KEY for message `mid`. */
function fileOf(mid: string, chunks: number): { plain: Uint8Array; all: BulkChunk[] } {
  const bytes = Math.floor(((chunks - 1) * BULK_CHUNK_CHARS * 3) / 4) + 100;
  const plain = new Uint8Array(bytes).map((_, i) => i % 251);
  const sealed = sealBulk(plain, mid, () => new Uint8Array(32), KEY)!;
  const all = chunkBulk(mid, sealed.blobB64);
  expect(all.length).toBe(chunks);
  return { plain, all };
}

beforeAll(() => richChatEngine.attach(port));
beforeEach(() => {
  transmitted.length = 0;
  live.length = 0;
  fast = true;
  groupId = 'g1';
  freeBytes.value = Number.NaN;
  useMeshStore.setState({ isSosActive: false, peers: {} } as never);
  useAppStore.setState({ continuityMode: false } as never);
});
afterEach(() => jest.useRealTimers());

describe('A6: live shares resume at engine start', () => {
  it('P2PMeshBridge.start() resumes my live shares right after attaching the rich chat port', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
    const start = src.slice(src.indexOf('  async start(group: MeshGroup'), src.indexOf('await directKeys.ensure();'));
    expect(start).toMatch(/this\.configureVoiceHelpers\(\);\s*\n(\s*\/\/.*\n)*\s*richChatEngine\.resumeLiveShares\(\);/);
  });

  it('resumes only my own active shares in the active group; another group\'s share sends nothing', async () => {
    jest.useFakeTimers();
    const now = Date.now();
    put({ id: 'live_mine_g1', senderId: SELF, groupId: 'g1', location: { lat: 1, lng: 1 }, live: { until: now + 3600_000, lat: 1, lng: 1, updatedMs: now } });
    put({ id: 'live_mine_g2', senderId: SELF, groupId: 'g2', location: { lat: 1, lng: 1 }, live: { until: now + 3600_000, lat: 1, lng: 1, updatedMs: now } });
    put({ id: 'live_theirs', senderId: PEER, groupId: 'g1', location: { lat: 1, lng: 1 }, live: { until: now + 3600_000, lat: 1, lng: 1, updatedMs: now } });
    richChatEngine.resumeLiveShares();
    await jest.advanceTimersByTimeAsync(LIVE_UPDATE_EVERY_MS + 10);
    const tids = transmitted.filter((t) => t.body.k === 'live').map((t) => t.body.tid);
    expect(tids).toEqual(['live_mine_g1']);
    await richChatEngine.stopLiveLocation('live_mine_g1');
    await richChatEngine.stopLiveLocation('live_mine_g2');
  });

  it('a running share started in another group sends no position while a different group is active', async () => {
    jest.useFakeTimers();
    const now = Date.now();
    put({ id: 'live_switch', senderId: SELF, groupId: 'g1', location: { lat: 1, lng: 1 }, live: { until: now + 3600_000, lat: 1, lng: 1, updatedMs: now } });
    richChatEngine.resumeLiveShares();
    groupId = 'g2';
    await jest.advanceTimersByTimeAsync(LIVE_UPDATE_EVERY_MS + 10);
    expect(transmitted.filter((t) => t.body.k === 'live')).toHaveLength(0);
    groupId = 'g1';
    await jest.advanceTimersByTimeAsync(LIVE_UPDATE_EVERY_MS + 10);
    expect(transmitted.filter((t) => t.body.k === 'live').map((t) => t.body.tid)).toEqual(['live_switch']);
    await richChatEngine.stopLiveLocation('live_switch');
  });
});

/** Sender side: my bulk message `mid`, saved locally, ready to be served. */
function myBulk(mid: string, chunks: number) {
  const f = fileOf(mid, chunks);
  (mediaStore.readBase64 as jest.Mock).mockResolvedValue(bytesToB64(f.plain));
  put({ id: mid, senderId: SELF, bulk: { k: 'doc', name: 'a.pdf', mime: 'application/pdf', size: f.plain.length, n: chunks, key: KEY, uri: 'file:///mine' } });
  return f;
}
const mreq = (tid: string, extra: Record<string, unknown> = {}) => ({ k: 'mreq', id: `ctrl_${Math.random().toString(36).slice(2, 8)}`, tid, at: Date.now(), ...extra });

describe('A13: bulk resume (sender)', () => {
  // Drain the real paced stream on a controlled clock. A wall-clock sleep can expire
  // before a loaded worker sends the last chunk, leaking that chunk into the next case.
  beforeEach(() => jest.useFakeTimers());
  it('an mreq with a valid rs re-sends only the missing chunks', async () => {
    const f = myBulk('doc_rs_ok', 6);
    richChatEngine.handleCtrl(mreq('doc_rs_ok', { rs: { k: 'bulk_rs', v: 1, mid: 'doc_rs_ok', idx: [1, 4] } }), PEER, Date.now());
    await jest.advanceTimersByTimeAsync(150);
    expect(live.map((c) => c.i)).toEqual([1, 4]);
    expect(live).toEqual([f.all[1], f.all[4]]); // byte-identical to the first stream (same key, nonce from the id)
  });

  it('an mreq from an older build (no rs) re-streams the whole file', async () => {
    myBulk('doc_rs_old', 3);
    richChatEngine.handleCtrl(mreq('doc_rs_old'), PEER, Date.now());
    await jest.advanceTimersByTimeAsync(150);
    expect(live.map((c) => c.i)).toEqual([0, 1, 2]);
  });

  it('an rs naming another message, or malformed, falls back to the full stream', async () => {
    myBulk('doc_rs_bad', 3);
    richChatEngine.handleCtrl(mreq('doc_rs_bad', { rs: { k: 'bulk_rs', v: 1, mid: 'other_mid', idx: [1] } }), PEER, Date.now());
    await jest.advanceTimersByTimeAsync(150);
    expect(live.map((c) => c.i)).toEqual([0, 1, 2]);
    live.length = 0;
    myBulk('doc_rs_bad2', 3);
    richChatEngine.handleCtrl(mreq('doc_rs_bad2', { rs: { k: 'bulk_rs', v: 1, mid: 'doc_rs_bad2', idx: ['x'] } }), PEER, Date.now());
    await jest.advanceTimersByTimeAsync(150);
    expect(live.map((c) => c.i)).toEqual([0, 1, 2]);
  });
});

/** Receiver side: PEER's bulk announce `mid`, not downloaded yet. */
function theirBulk(mid: string, chunks: number) {
  const f = fileOf(mid, chunks);
  put({ id: mid, senderId: PEER, bulk: { k: 'doc', name: 'b.pdf', mime: 'application/pdf', size: f.plain.length, n: chunks, key: KEY, got: 0 } });
  return f;
}

describe('A13: bulk resume (receiver)', () => {
  it('a partial transfer asks only for the missing chunks and keeps the progress', async () => {
    const f = theirBulk('doc_part', 5);
    for (const i of [0, 2, 3]) richChatEngine.acceptLiveBody(PEER, f.all[i]);
    await flush(10);
    await richChatEngine.requestBulk(get('doc_part'));
    const req = transmitted.find((t) => t.body.k === 'mreq')!;
    expect(req.body.tid).toBe('doc_part');
    expect(req.body.rs).toEqual({ k: 'bulk_rs', v: 1, mid: 'doc_part', idx: [1, 4] });
    expect(get('doc_part').bulk!.got).toBe(3);
    // The missing chunks complete the file.
    richChatEngine.acceptLiveBody(PEER, f.all[1]);
    richChatEngine.acceptLiveBody(PEER, f.all[4]);
    await new Promise((r) => setTimeout(r, 20));
    expect(get('doc_part').bulk!.uri).toBe('file:///saved');
  });

  it('with no partial transfer the request is a plain mreq (full stream, as before)', async () => {
    theirBulk('doc_fresh', 3);
    await richChatEngine.requestBulk(get('doc_fresh'));
    const req = transmitted.find((t) => t.body.k === 'mreq')!;
    expect(req.body.rs).toBeUndefined();
    expect(get('doc_fresh').bulk!.got).toBe(0);
  });

  it('a partial transfer older than the assembly window is not resumed (it would never complete)', async () => {
    jest.useFakeTimers();
    const f = theirBulk('doc_stale', 4);
    richChatEngine.acceptLiveBody(PEER, f.all[0]);
    await jest.advanceTimersByTimeAsync(2 * 60_000 + 1_000);
    await richChatEngine.requestBulk(get('doc_stale'));
    const req = transmitted.find((t) => t.body.k === 'mreq')!;
    expect(req.body.rs).toBeUndefined();
  });
});

describe('A11: the bulk stream yields to SOS', () => {
  it('pauses while an SOS is active and continues when it ends', async () => {
    jest.useFakeTimers();
    myBulk('doc_sos', 6);
    richChatEngine.handleCtrl(mreq('doc_sos'), PEER, Date.now());
    await jest.advanceTimersByTimeAsync(45); // first chunks go out
    const before = live.length;
    expect(before).toBeGreaterThan(0);
    expect(before).toBeLessThan(6);
    useMeshStore.setState({ isSosActive: true } as never);
    await jest.advanceTimersByTimeAsync(30_000);
    expect(live.length).toBeLessThanOrEqual(before + 1); // at most the chunk already in flight
    const paused = live.length;
    useMeshStore.setState({ isSosActive: false } as never);
    await jest.advanceTimersByTimeAsync(5_000);
    expect(live.length).toBe(6);
    expect(paused).toBeLessThan(6);
  });

  it("a member's SOS pauses it too", async () => {
    jest.useFakeTimers();
    myBulk('doc_peer_sos', 4);
    useMeshStore.setState({ peers: { [PEER]: { memberId: PEER, isSos: true } } } as never);
    richChatEngine.handleCtrl(mreq('doc_peer_sos'), PEER, Date.now());
    await jest.advanceTimersByTimeAsync(10_000);
    expect(live).toHaveLength(0); // checked before the first chunk too
  });

  it('gives up after 90 s of SOS so the receiver can ask again for the rest', async () => {
    jest.useFakeTimers();
    myBulk('doc_sos_long', 6);
    richChatEngine.handleCtrl(mreq('doc_sos_long'), PEER, Date.now());
    await jest.advanceTimersByTimeAsync(25);
    useMeshStore.setState({ isSosActive: true } as never);
    await jest.advanceTimersByTimeAsync(95_000);
    const sent = live.length;
    useMeshStore.setState({ isSosActive: false } as never);
    await jest.advanceTimersByTimeAsync(10_000);
    expect(live.length).toBe(sent);
    expect(sent).toBeLessThan(6);
  });
});

describe('A19: receiver storage guard', () => {
  it('pure rule: about 2 × size plus a margin; an unknown figure allows', () => {
    const size = 3 * 1024 * 1024;
    expect(hasRoomForBulk(2 * size + BULK_STORAGE_MARGIN_BYTES, size)).toBe(true);
    expect(hasRoomForBulk(2 * size + BULK_STORAGE_MARGIN_BYTES - 1, size)).toBe(false);
    expect(hasRoomForBulk(Number.NaN, size)).toBe(true);
  });

  it('low storage: no mreq is sent and the card says so; with room again the request goes out', async () => {
    const f = theirBulk('doc_low', 3);
    freeBytes.value = f.plain.length; // far below 2 × size + margin
    await richChatEngine.requestBulk(get('doc_low'));
    expect(transmitted.filter((t) => t.body.k === 'mreq')).toHaveLength(0);
    expect(get('doc_low').bulk!.lowStorage).toBe(true);
    freeBytes.value = 1024 * 1024 * 1024;
    await richChatEngine.requestBulk(get('doc_low'));
    expect(transmitted.filter((t) => t.body.k === 'mreq')).toHaveLength(1);
    expect(get('doc_low').bulk!.lowStorage).toBeFalsy();
  });

  it('a file streamed unasked is dropped when storage is low, and nothing is saved', async () => {
    (mediaStore.saveBinary as jest.Mock).mockClear();
    const f = theirBulk('doc_low_push', 3);
    freeBytes.value = 1024;
    for (const c of f.all) richChatEngine.acceptLiveBody(PEER, c);
    await new Promise((r) => setTimeout(r, 20));
    expect(mediaStore.saveBinary).not.toHaveBeenCalled();
    expect(get('doc_low_push').bulk!.uri).toBeUndefined();
    expect(get('doc_low_push').bulk!.lowStorage).toBe(true);
  });

  it('the card shows the localised "Not enough storage" state', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/components/chat/RichBubbles.tsx'), 'utf8');
    expect(src).toMatch(/b\.lowStorage \? s3\.bulkNoStorage/);
  });
});
