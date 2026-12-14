/**
 * Stage 1 H1 (= RoamMesh D1): a friend added while the internet bridge was already online was not polled until this
 * phone sent a DM itself; the friend's first DM waited about 6 minutes. refreshFriendBridgeTags() ran only on our own
 * sends and when the bridge came online. Now it also runs when the friends list changes and when the UTC day rolls
 * over (the rendezvous tags are per UTC day).
 */
jest.mock('expo-crypto', () => ({
  getRandomBytes: jest.fn((n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  getRandomBytesAsync: jest.fn(async (n: number) => new Uint8Array(require('crypto').randomBytes(n))),
  digestStringAsync: jest.fn(async () => 'abc'),
  randomUUID: () => require('crypto').randomUUID(),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
}));

import { randomBytes } from 'crypto';
import { x25519 } from '@noble/curves/ed25519';
import { toBase64 } from '@/crypto/bytes';

const DAY = 86_400_000;
const calls: Array<ReadonlyArray<{ tag: string; key: string }>> = [];
const controller = {
  isRunning: () => true,
  getNearbySenderId: () => 1,
  setPublicChannel: () => {},
  setFriendBridgeTags: (entries: ReadonlyArray<{ tag: string; key: string }>) => void calls.push(entries),
  sendPublic: async () => ({ links: 0, frameId: 'f', senderId: 1 }),
};
jest.mock('@/engines/P2PMeshBridge', () => ({ p2pMeshController: controller, isMeshHeadless: () => false, SOLO_GROUP_PREFIX: 'solo:' }));

import { useFriendsStore } from '@/store/useFriendsStore';
import { friendTagsFor } from '@/mesh/FriendBridge';
import { directKeys } from '@/engines/DirectKeys';
import { flushFriendOutbox, refreshFriendBridgeTags } from '@/features/nearby/nearbyFriends';

const settle = async () => {
  for (let i = 0; i < 30; i++) await new Promise((r) => setImmediate(r));
};
const friend = (n: number) => ({
  userId: `HUR-F${n}`,
  memberId: 5000 + n,
  displayName: `F${n}`,
  role: 'pilgrim' as const,
  ed25519PublicKeyHex: randomBytes(32).toString('hex'),
  x25519PublicKey: toBase64(x25519.getPublicKey(new Uint8Array(randomBytes(32)))),
  addedAtMs: Date.now(),
});
const lastTags = () => new Set((calls[calls.length - 1] ?? []).map((e) => e.tag));

describe('Stage 1 H1: friend bridge tags follow the friends list and the UTC day', () => {
  it('a friend added while the bridge is online is polled straight away (no own DM needed)', async () => {
    const f1 = friend(1);
    useFriendsStore.setState({ friends: [f1] });
    await refreshFriendBridgeTags();
    const before = calls.length;
    const f2 = friend(2);
    useFriendsStore.setState((s) => ({ friends: [...s.friends, f2] }));
    await settle();
    expect(calls.length).toBe(before + 1);
    const key2 = directKeys.friendBridgeKey(f2.x25519PublicKey)!;
    for (const t of friendTagsFor(key2, Date.now())) expect(lastTags().has(t)).toBe(true);
    // A change that does not touch the friends list does not recompute anything.
    useFriendsStore.setState({ blocked: [] });
    await settle();
    expect(calls.length).toBe(before + 1);
  });

  it('the tags move to the new UTC day without any send', async () => {
    const f3 = friend(3);
    useFriendsStore.setState({ friends: [f3] });
    const t0 = Math.floor(Date.now() / DAY) * DAY + DAY - 5_000; // 5 s before midnight UTC
    await refreshFriendBridgeTags(t0);
    const key3 = directKeys.friendBridgeKey(f3.x25519PublicKey)!;
    const [todayBefore] = friendTagsFor(key3, t0);
    expect(lastTags().has(todayBefore!)).toBe(true);
    await flushFriendOutbox(t0 + 10_000); // the periodic friend outbox tick, now on the next UTC day
    await settle();
    const [todayAfter, yesterdayAfter] = friendTagsFor(key3, t0 + 10_000);
    expect(lastTags().has(todayAfter!)).toBe(true);
    expect(yesterdayAfter).toBe(todayBefore);
    expect(lastTags().has(yesterdayAfter!)).toBe(true);
  });
});
