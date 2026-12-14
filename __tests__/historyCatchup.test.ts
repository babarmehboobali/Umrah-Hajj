import {
  HISTORY_MAX_AGE_MS,
  HISTORY_MAX_IDS,
  HISTORY_MAX_MEDIA_B64,
  HISTORY_MAX_REPLIES_PER_BATCH,
  HISTORY_MAX_WANT_IDS,
  GroupHistoryCache,
  HistoryReplyBudget,
  canSendOffer,
  collectOfferIds,
  findMissingIds,
  isCatchupEligible,
  parseHistSyncBody,
} from '@/mesh/historyCatchup';
import {
  MESH_WIRE_VERSION,
  initialTtlFor,
  parseFrame,
} from '@/mesh/MeshProtocol';
import { shouldRelayChannel, shouldRelayForeignChannel } from '@/mesh/RelayPolicy';
import { BRIDGE_CHANNELS } from '@/mesh/InternetBridge';
import { DtnRelayCache } from '@/mesh/DtnRelayCache';
import { DELETE_WINDOW_MS, canApplyDeleteForAll } from '@/mesh/ChatControl';

const env = { v: 1, nonceHex: 'aa'.repeat(16), senderId: 3, ts: 1, sig: 'sig', box: 'box' };

function frame(id: string, ch: 'chat' | 'photo' | 'voice' | 'media_hd' | 'hist_sync' = 'chat', ttl = 1) {
  return parseFrame({ v: MESH_WIRE_VERSION, id, o: 3, ttl, t0: ttl, ch, env })!;
}

describe('delete-for-everyone window', () => {
  it('is 24 hours, not 48, and still allows a slightly early clock', () => {
    expect(DELETE_WINDOW_MS).toBe(24 * 3600_000);
    const orig = { senderId: 7, ts: 1_000 };
    expect(canApplyDeleteForAll(orig, 7, orig.ts + DELETE_WINDOW_MS)).toBe(true);
    expect(canApplyDeleteForAll(orig, 7, orig.ts + DELETE_WINDOW_MS + 1)).toBe(false);
    expect(canApplyDeleteForAll(orig, 99, orig.ts + 1000)).toBe(false);
  });
});

describe('DTN purge by body id', () => {
  it('indexes a carried frame and drops it on delete-for-everyone', () => {
    const c = new DtnRelayCache();
    const f = frame('wireframe-abc-1', 'chat', 4);
    expect(c.add(f, false, 10_000)).toBe(true);
    c.indexBody(f.id, 'msg_hello_1');
    expect(c.size).toBe(1);
    expect(c.removeByBodyId('msg_hello_1')).toBe(1);
    expect(c.size).toBe(0);
    expect(c.removeByBodyId('msg_hello_1')).toBe(0);
  });

  it('indexBody is a no-op for frames that are not in the cache', () => {
    const c = new DtnRelayCache();
    c.indexBody('missing-frame', 'msg_hello_1');
    expect(c.removeByBodyId('msg_hello_1')).toBe(0);
  });
});

describe('history catch-up selection', () => {
  const now = 48 * 3600_000 + 10_000;

  it('offers at most 200 recent non-HD ids inside 48 h', () => {
    const items = [];
    for (let i = 0; i < 250; i++) {
      items.push({ id: `msg_${String(i).padStart(4, '0')}_xx`, ts: now - i * 1000, ch: 'chat' as const });
    }
    items.push({ id: 'msg_old_outside', ts: now - HISTORY_MAX_AGE_MS - 1, ch: 'chat' });
    items.push({ id: 'msg_hd_photo_1', ts: now - 100, ch: 'photo', mediaQuality: 'hd' });
    items.push({ id: 'msg_big_photo_1', ts: now - 200, ch: 'photo', payloadBytes: HISTORY_MAX_MEDIA_B64 + 1 });
    const ids = collectOfferIds(items, now);
    expect(ids).toHaveLength(HISTORY_MAX_IDS);
    expect(ids[0]).toBe('msg_0000_xx');
    expect(ids).not.toContain('msg_old_outside');
    expect(ids).not.toContain('msg_hd_photo_1');
    expect(ids).not.toContain('msg_big_photo_1');
  });

  it('finds missing ids up to the want cap and skips junk', () => {
    const have = new Set(['msg_have_01', 'msg_have_02']);
    const offered = ['msg_have_01', 'short', 'msg_need_01', 'msg_need_01', 'msg_need_02'];
    expect(findMissingIds(have, offered)).toEqual(['msg_need_01', 'msg_need_02']);
    const many = Array.from({ length: 80 }, (_, i) => `msg_need_${String(i).padStart(3, '0')}`);
    expect(findMissingIds(new Set(), many)).toHaveLength(HISTORY_MAX_WANT_IDS);
  });

  it('rejects HD and oversize media', () => {
    expect(isCatchupEligible({ ch: 'chat' })).toBe(true);
    expect(isCatchupEligible({ ch: 'media_hd' })).toBe(false);
    expect(isCatchupEligible({ ch: 'photo', mediaQuality: 'hd' })).toBe(false);
    expect(isCatchupEligible({ ch: 'photo', payloadBytes: HISTORY_MAX_MEDIA_B64 })).toBe(true);
    expect(isCatchupEligible({ ch: 'photo', payloadBytes: HISTORY_MAX_MEDIA_B64 + 1 })).toBe(false);
    expect(isCatchupEligible({ ch: 'chat', deletedForAll: true })).toBe(false);
  });

  it('rate-limits offers and replies', () => {
    expect(canSendOffer(0, 14_999)).toBe(false);
    expect(canSendOffer(0, 15_000)).toBe(true);
    const budget = new HistoryReplyBudget(5);
    expect(budget.allow(20, 1000)).toBe(5);
    expect(budget.allow(20, 1000)).toBe(0);
    expect(budget.allow(20, 1000 + 60_000)).toBe(5);
    const batch = new HistoryReplyBudget(80);
    expect(batch.allow(80, 1)).toBe(HISTORY_MAX_REPLIES_PER_BATCH);
  });
});

describe('hist_sync wire', () => {
  it('new builds accept hist_sync with a one-hop TTL; typo channels still drop', () => {
    expect(initialTtlFor('hist_sync')).toBe(1);
    const ok = parseFrame({ v: MESH_WIRE_VERSION, id: 'abcdef012345', o: 3, ttl: 1, t0: 1, ch: 'hist_sync', env });
    expect(ok?.ch).toBe('hist_sync');
    expect(parseFrame({ v: MESH_WIRE_VERSION, id: 'abcdef012345', o: 3, ttl: 1, ch: 'hist_sync_v2', env })).toBeNull();
  });

  it('is never relayed, never bridged, and never carried as foreign DTN', () => {
    const ctx = { batteryPct: 90, charging: true, sosActive: false, batterySaver: false, stationary: false, groupAlarm: false };
    expect(shouldRelayChannel('hist_sync', ctx)).toBe(false);
    expect(shouldRelayForeignChannel('hist_sync', { batteryPct: 90, communityRelayEnabled: true })).toBe(false);
    expect(BRIDGE_CHANNELS.has('hist_sync')).toBe(false);
    const dtn = new DtnRelayCache();
    const f = frame('histframe-abc-1', 'hist_sync', 1);
    // hist_sync is not in the foreign skip list by name, but we never add it as own-group carry either
    // (P2PMeshBridge treats it like media_hd). The cache itself still accepts an explicit add.
    expect(dtn.add(f, false, 1)).toBe(false); // 11.5.0: hist_sync is direct-only, never carried
  });

  it('parses offer/want bodies and drops malformed ones (older builds ignore the channel)', () => {
    expect(parseHistSyncBody({ k: 'offer', ids: ['msg_abcd_01', 'msg_efgh_02'], at: 10 })).toEqual({
      k: 'offer',
      ids: ['msg_abcd_01', 'msg_efgh_02'],
      at: 10,
    });
    expect(parseHistSyncBody({ k: 'want', ids: ['short', 'msg_abcd_01', 'msg_abcd_01'], at: 10 })?.ids).toEqual(['msg_abcd_01']);
    expect(parseHistSyncBody({ k: 'del', ids: ['msg_abcd_01'], at: 10 })).toBeNull();
    expect(parseHistSyncBody({ k: 'offer', ids: 'msg_abcd_01', at: 10 })).toBeNull();
  });
});

describe('GroupHistoryCache', () => {
  it('stores signed frames, evicts oldest, expires after 48 h, and serves a want list', () => {
    const c = new GroupHistoryCache(3, HISTORY_MAX_AGE_MS);
    const now = 1000;
    expect(c.add(frame('wire-a-00001'), 'msg_body_aaa', now, { ts: now, bytes: 10 })).toBe(true);
    expect(c.add(frame('wire-b-00001'), 'msg_body_bbb', now + 1, { ts: now + 1, bytes: 10 })).toBe(true);
    expect(c.add(frame('wire-c-00001'), 'msg_body_ccc', now + 2, { ts: now + 2, bytes: 10 })).toBe(true);
    expect(c.add(frame('wire-d-00001'), 'msg_body_ddd', now + 3, { ts: now + 3, bytes: 10 })).toBe(true);
    expect(c.size).toBe(3);
    expect(c.get('msg_body_aaa')).toBeUndefined();
    expect(c.recentIds(now + 3)).toEqual(['msg_body_ddd', 'msg_body_ccc', 'msg_body_bbb']);
    const taken = c.take(['msg_body_ddd', 'msg_body_missing', 'msg_body_ccc'], 20, 80_000, now + 3);
    expect(taken.map((f) => f.id)).toEqual(['wire-d-00001', 'wire-c-00001']);
    expect(c.add(frame('wire-hd-0001', 'media_hd'), 'msg_body_hd1', now + 4, { ts: now + 4 })).toBe(false);
    expect(c.remove('msg_body_ddd')).toBe(true);
    expect(c.size).toBe(2);
    // expired
    expect(c.recentIds(now + 3 + HISTORY_MAX_AGE_MS)).toEqual([]);
    expect(c.size).toBe(0);
  });

  it('refuses a reply that would exceed the byte budget once one frame is already chosen', () => {
    const c = new GroupHistoryCache();
    const now = 50;
    c.add(frame('wire-small-01'), 'msg_body_sml', now, { ts: now, bytes: 10 });
    c.add(frame('wire-large-01'), 'msg_body_lrg', now, { ts: now, bytes: 100 });
    const taken = c.take(['msg_body_sml', 'msg_body_lrg'], 20, 50, now);
    expect(taken.map((f) => f.id)).toEqual(['wire-small-01']);
  });
});
