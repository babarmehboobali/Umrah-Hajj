jest.mock('expo-battery', () => ({}));
/** GROUP-001 receiver. Exercise real wire sealing, ingress, delete verification and persisted Zustand state. */
(globalThis as any).__DEV__ = false;
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-network', () => ({ getNetworkStateAsync: jest.fn(async () => ({ isConnected: false })) }), { virtual: true });
jest.mock('expo-constants', () => ({ __esModule: true, default: {} }), { virtual: true });
jest.mock('@modules/umrah-p2p-bridge', () => ({
  UmrahP2PBridge: { isAvailable: () => false },
}), { virtual: true });

const mockDisk = new Map<string, string>();
let mockWriteFailed = false;
let mockAfterEncryptedRead: (() => void) | undefined;
let mockNextWriteGate: Promise<boolean> | undefined;
let mockMeshWrites = 0;
let mockWriteTail: Promise<unknown> = Promise.resolve();
jest.mock('@/store/secureKv', () => ({
  ...jest.requireActual('@/store/secureKv'),
  secureGetEncryptedItem: async (key: string) => {
    await mockWriteTail;
    const value = mockDisk.get(key) ?? null;
    const hook = mockAfterEncryptedRead;
    mockAfterEncryptedRead = undefined;
    hook?.();
    return value;
  },
}));
jest.mock('@/store/persistStorage', () => ({
  ...jest.requireActual('@/store/persistStorage'),
  persistStateStorage: {
    getItem: async (key: string) => { await mockWriteTail; return mockDisk.get(key) ?? null; },
    setItem: (key: string, value: string) => {
      const isMesh = key === 'umrah-mesh-store-v8';
      const gate = isMesh ? mockNextWriteGate : undefined;
      const failed = isMesh && mockWriteFailed;
      if (isMesh) { mockNextWriteGate = undefined; mockMeshWrites++; }
      const write = async () => {
        if ((gate && !await gate) || failed) return false;
        mockDisk.set(key, value);
        return true;
      };
      if (!isMesh) return write();
      const queued = mockWriteTail.then(write);
      mockWriteTail = queued;
      return queued;
    },
    removeItem: async (key: string) => void mockDisk.delete(key),
  },
}));

import '../src/polyfills';
import { ed25519 } from '@noble/curves/ed25519';
import { bytesToHex } from '@noble/hashes/utils';
import { P2PMeshController } from '@/engines/P2PMeshBridge';
import { zeroTrustSecurity } from '@/engines/ZeroTrustSecurity';
import { smazCompress } from '@/engines/SmazCodec';
import { bytesToBase64 } from '@/engines/BeaconProtocol';
import { signAdminDelete } from '@/mesh/AdminDelete';
import { rosterSyncBridge } from '@/engines/RosterSyncBridge';
import { makeFrame, WIRE_BINDING_KEY, wireBindingFor, type MeshChannel } from '@/mesh/MeshProtocol';
import { useMeshStore } from '@/store/useMeshStore';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import type { MeshGroup, MeshMessage } from '@/types';

const AUTHOR = 1101;
const ADMIN = 1102;
const OTHER = 1103;
const SELF = 1104;
const secret = '42'.repeat(32); // deterministic, disposable test identity
const adminKey = bytesToHex(ed25519.getPublicKey(new Uint8Array(32).fill(0x42)));
const key = Buffer.alloc(32, 19).toString('base64');
const g1 = { groupId: 'suite-group-one', groupKeyBase64: key, admins: [ADMIN], groupName: 'One' } as MeshGroup;
const g2 = { groupId: 'suite-group-two', groupKeyBase64: Buffer.alloc(32, 20).toString('base64'), admins: [ADMIN], groupName: 'Two' } as MeshGroup;
const st = useMeshStore.getState;
const current = () => Date.now() - 3000;
let notifications: jest.SpyInstance;
let ctl: any;
let group: MeshGroup;
let authorSent: number;

function openGroup(next = g1) {
  group = next;
  ctl = new P2PMeshController();
  ctl.group = next;
  ctl.running = true;
  ctl.profile = { memberId: SELF };
  ctl.callbacks = { onMessageReceived: (m: MeshMessage) => st().addMessage({ ...m, groupId: next.groupId }) };
  useMeshLinkStore.setState((s) => ({ members: { ...s.members, [ADMIN]: { memberId: ADMIN, rpk: adminKey } as typeof s.members[number] } }));
}

async function receive(ch: MeshChannel, body: object, from: number, wireGroup = group) {
  const env = await zeroTrustSecurity.sealPayload(new TextEncoder().encode(JSON.stringify({
    ...body, [WIRE_BINDING_KEY]: wireBindingFor(ch),
  })), wireGroup.groupKeyBase64, from);
  await ctl.processFrame(makeFrame(env.nonceHex, from, ch, env), 'test-local-peer', 'ble');
}

const post = (id: string, text = 'original', from = AUTHOR, extra: object = {}) => receive('chat', {
  id, sentMs: authorSent, smazB64: bytesToBase64(smazCompress(text)), ...extra,
}, from);
const edit = (id: string, text: string, at: number) => receive('chat_ctrl', { k: 'edit', id: 'edit-control', tid: id, txt: text, at }, AUTHOR);
const del = (id: string, from = ADMIN, byGroup = group) => {
  const at = authorSent + 1000;
  const proof = from === ADMIN ? {
    gid: byGroup.groupId, ...signAdminDelete({ gid: byGroup.groupId, tid: id, at, adminId: ADMIN }, secret, adminKey),
  } : {};
  return receive('chat_ctrl', { k: 'del', id: 'del-control', tid: id, at, ...proof }, from);
};
const row = (id: string) => st().messages.find((m) => m.id === id);
const plain = (id: string): MeshMessage => ({
  id, senderId: AUTHOR, senderName: 'Synthetic', type: 'text', text: 'filler', timestampMs: authorSent,
  groupId: group.groupId, hopCount: 1, verifiedSignature: true,
});

beforeEach(async () => {
  jest.useFakeTimers({ doNotFake: ['Date'] });
  await mockWriteTail;
  mockWriteFailed = false;
  mockAfterEncryptedRead = undefined;
  mockNextWriteGate = undefined;
  mockWriteTail = Promise.resolve();
  mockDisk.clear();
  useMeshStore.setState({ group: g1, activeGroupId: g1.groupId, groups: [g1, g2], messages: [], tombstones: {} });
  useMeshLinkStore.setState({ members: {} });
  authorSent = current();
  notifications = jest.spyOn(require('@/engines/NotificationEngine').notificationEngine, 'onIncoming').mockResolvedValue(undefined);
  openGroup();
});
afterEach(() => {
  jest.clearAllTimers();
  jest.useRealTimers();
  notifications.mockRestore();
});

it('rechecks a signed admin claim against the known group key and current admin role', async () => {
  await post('revoked-target');
  await del('revoked-target', OTHER);
  expect(row('revoked-target')?.text).toBe('original');
  const revoked = { ...g1, admins: [] };
  useMeshStore.setState({ groups: [revoked, g2], group: revoked });
  openGroup(revoked);
  await del('revoked-target');
  expect(row('revoked-target')?.text).toBe('original');
});

it('keeps an authorized pending delete across disk rehydration and rejects later edit and duplicate create', async () => {
  await del('early');
  await mockWriteTail;
  const committed = new Map(mockDisk);
  useMeshStore.setState({ messages: [], tombstones: {} }, false);
  await mockWriteTail;
  for (const [name, value] of committed) mockDisk.set(name, value);
  // Rehydrate the captured persisted snapshot, simulating loss of all process-local message state.
  await useMeshStore.persist.rehydrate();
  await post('early');
  await edit('early', 'late edit', authorSent + 2000);
  await post('early', 'stale duplicate');
  expect(row('early')).toMatchObject({ deletedForAll: true, deletedById: ADMIN });
  expect(row('early')?.text).toBeUndefined();
});

it('keeps a delete terminal after local row removal and a fresh authenticated retransmission', async () => {
  await post('removed-row');
  await del('removed-row');
  expect(row('removed-row')?.deletedForAll).toBe(true);
  st().deleteMessage('removed-row');
  openGroup();
  await post('removed-row', 'restored by stale copy');
  expect(row('removed-row')?.text).toBeUndefined();
});

it('preserves the replay barrier when normal history reaches its 800-row cap', async () => {
  await post('aged-out');
  await del('aged-out');
  for (let i = 0; i < 800; i++) st().addMessage(plain(`filler-${i}`));
  expect(row('aged-out')).toBeUndefined();
  expect(st().messages).toHaveLength(800);
  openGroup();
  await post('aged-out');
  expect(row('aged-out')?.text).toBeUndefined();
});

it('does not leak a delete-before-create through the incoming notification', async () => {
  await del('secret-replay');
  await post('secret-replay', 'removed content');
  expect(row('secret-replay')?.text).toBeUndefined();
  expect(notifications).not.toHaveBeenCalledWith(expect.objectContaining({ text: 'removed content' }));
});

it('does not let an admin proof for one group delete a colliding ID in a second group', async () => {
  await del('collision');
  useMeshStore.setState({ group: g2, activeGroupId: g2.groupId });
  openGroup(g2);
  await post('collision', 'other group original');
  expect(row('collision')?.text).toBe('other group original');
});

it('does not replace a newer accepted edit with an older arriving edit', async () => {
  await post('edited');
  await edit('edited', 'newer', authorSent + 2000);
  await edit('edited', 'older', authorSent + 1000);
  expect(row('edited')?.text).toBe('newer');
});

it('strips the preview from a delayed quote of a known deleted message', async () => {
  await post('quoted');
  await del('quoted');
  await post('late-reply', 'reply text', OTHER, { re: { id: 'quoted', senderName: 'Synthetic', preview: 'original' } });
  expect(row('late-reply')?.replyTo?.preview).toBe('');
});

it('reloads an applied barrier from the persisted snapshot after the row is gone', async () => {
  await post('durable-barrier');
  await del('durable-barrier');
  st().deleteMessage('durable-barrier');
  await mockWriteTail;
  const committed = new Map(mockDisk);
  useMeshStore.setState({ messages: [], tombstones: {}, deleteBarriers: {} });
  await mockWriteTail;
  for (const [name, value] of committed) mockDisk.set(name, value);
  await useMeshStore.persist.rehydrate();
  openGroup();
  await post('durable-barrier', 'stale content');
  expect(row('durable-barrier')).toBeUndefined();
  expect(notifications).not.toHaveBeenCalledWith(expect.objectContaining({ text: 'stale content' }));
});

it('binds a confirmed barrier to its group and original member rather than the display name or ID alone', async () => {
  await post('same-id');
  await del('same-id');
  st().deleteMessage('same-id');
  // Isolate the persisted barrier from the existing controller's live-session ID deduplication.
  openGroup();
  await post('same-id', 'another member', OTHER);
  expect(row('same-id')?.text).toBe('another member');
  st().deleteMessage('same-id');
  useMeshStore.setState({ group: g2, activeGroupId: g2.groupId });
  openGroup(g2);
  await post('same-id', 'another group');
  expect(row('same-id')?.text).toBe('another group');
});

it('rejects new pending admissions at capacity and retains the oldest verified claim', async () => {
  useMeshStore.setState({ tombstones: {} });
  await del('reserved-oldest');
  for (let i = 0; i < 199; i++) st().deleteMessageForEveryone(`reserved-${i}`, ADMIN, authorSent + 1000, { adminVerified: true });
  expect(st().deleteMessageForEveryone('excess', ADMIN, authorSent + 1000, { adminVerified: true })).toBe('rejected');
  expect(Object.keys(st().tombstones)).toHaveLength(200);
  await post('reserved-oldest');
  expect(row('reserved-oldest')?.deletedForAll).toBe(true);
});

it('rejects a deletion at confirmed barrier capacity without dropping a protected message identity', async () => {
  useMeshStore.setState({ deleteBarriers: {} });
  await post('protected-oldest');
  await del('protected-oldest');
  st().deleteMessage('protected-oldest');
  for (let i = 0; i < 799; i++) {
    const id = `confirmed-${i}`;
    st().addMessage(plain(id));
    expect(st().deleteMessageForEveryone(id, AUTHOR, authorSent + 1000)).toBe('applied');
    st().deleteMessage(id);
  }
  await post('at-capacity');
  await del('at-capacity');
  expect(row('at-capacity')?.text).toBe('original');
  expect(Object.keys(st().deleteBarriers)).toHaveLength(800);
  await post('protected-oldest', 'must stay hidden');
  expect(row('protected-oldest')).toBeUndefined();
});

it('shows the pre-commit interruption boundary when the storage adapter rejects the deletion write', async () => {
  useMeshStore.setState({ deleteBarriers: {} });
  await post('interrupted');
  mockWriteFailed = true;
  await del('interrupted');
  await mockWriteTail;
  const committed = new Map(mockDisk);
  mockWriteFailed = false;
  useMeshStore.setState({ messages: [], tombstones: {}, deleteBarriers: {} });
  await mockWriteTail;
  for (const [name, value] of committed) mockDisk.set(name, value);
  await useMeshStore.persist.rehydrate();
  // The last confirmed snapshot remains recoverable. A fresh delivery can retry.
  expect(row('interrupted')?.text).toBe('original');
  openGroup();
  await del('interrupted');
  expect(row('interrupted')?.deletedForAll).toBe(true);
});

it('discards an unscoped legacy pending record without suppressing a different group', async () => {
  useMeshStore.setState({ tombstones: { 'old-pending': { by: ADMIN, at: authorSent + 1000, admin: true } } });
  await post('old-pending');
  expect(row('old-pending')?.text).toBe('original');
});

describe('GROUP-001 deletion ACK boundary', () => {
  beforeEach(() => {
    useMeshStore.setState({ deleteBarriers: {} });
  });

  it('does not acknowledge at receiver ingress before the tombstone commit', async () => {
    await post('ack-before-commit');
    const ack = jest.spyOn(ctl, 'sendAck').mockResolvedValue(undefined);
    let releaseWrite!: (commit: boolean) => void;
    mockNextWriteGate = new Promise<boolean>(resolve => { releaseWrite = resolve; });
    const receiving = del('ack-before-commit');
    try {
      for (let i = 0; i < 30 && !row('ack-before-commit')?.deletedForAll; i++) await Promise.resolve();
      expect(row('ack-before-commit')?.deletedForAll).toBe(true);
      expect(ack).not.toHaveBeenCalled();
    } finally {
      releaseWrite(true);
      await receiving;
    }
    expect(ack).toHaveBeenCalledTimes(1);
  });

  it('does not acknowledge a failed write and retries the same logical command after storage recovery', async () => {
    await post('ack-failed-write');
    const ack = jest.spyOn(ctl, 'sendAck').mockResolvedValue(undefined);
    mockWriteFailed = true;
    await del('ack-failed-write');
    expect(ack).not.toHaveBeenCalled();
    mockWriteFailed = false;
    await del('ack-failed-write');
    expect(ack).toHaveBeenCalledTimes(1);
  });

  it('re-acknowledges a committed command after restart if the first return attempt failed', async () => {
    await post('ack-lost');
    const first = jest.spyOn(ctl, 'sendAck').mockImplementation(async () => {});
    await del('ack-lost');
    expect(first).toHaveBeenCalledTimes(1);
    await mockWriteTail;
    const committed = new Map(mockDisk);
    useMeshStore.setState({ messages: [], tombstones: {}, deleteBarriers: {} });
    await mockWriteTail;
    for (const [name, value] of committed) mockDisk.set(name, value);
    await useMeshStore.persist.rehydrate();
    expect(row('ack-lost')?.deletedForAll).toBe(true);
    openGroup();
    const retry = jest.spyOn(ctl, 'sendAck').mockResolvedValue(undefined);
    const writes = mockMeshWrites;
    await del('ack-lost');
    expect(retry).toHaveBeenCalledTimes(1);
    expect(mockMeshWrites).toBe(writes);
    expect(st().messages.filter(m => m.id === 'ack-lost')).toHaveLength(1);
  });

  it('does not acknowledge a pending or unauthorized deletion as applied', async () => {
    const ack = jest.spyOn(ctl, 'sendAck').mockResolvedValue(undefined);
    await del('ack-target-pending');
    expect(ack).not.toHaveBeenCalled();
    await post('ack-target-known');
    ack.mockClear();
    await del('ack-target-known', OTHER);
    expect(ack).not.toHaveBeenCalled();
    expect(row('ack-target-known')?.text).toBe('original');
  });
});

function signedRosterFixture(groupId: string) {
  const fixture = { ...g1, groupId };
  useMeshStore.setState({ group: fixture, activeGroupId: groupId, groups: [fixture, g2] });
  openGroup(fixture);
  const signer = {
    privateKeyHex: '57'.repeat(32),
    publicKeyHex: bytesToHex(ed25519.getPublicKey(new Uint8Array(32).fill(0x57))),
  };
  rosterSyncBridge.createGroupRoster(groupId, 'Synthetic signed roster', { signer });
  rosterSyncBridge.createAdminAddEvent(groupId, adminKey, { signer, role: 'mutawwif' });
  return signer;
}

it('rejects a delayed signed delete from an administrator whose key is now removed from the verified roster', async () => {
  const signer = signedRosterFixture('suite-roster-revoked');
  await post('post-before-revocation');
  // Leave the numeric compatibility admin list stale. The signed log is authoritative.
  const removed = rosterSyncBridge.createAdminRemoveEvent(group.groupId, adminKey, { signer });
  expect(removed.state.members[adminKey]).toBeUndefined();
  const ack = jest.spyOn(ctl, 'sendAck').mockResolvedValue(undefined);
  await del('post-before-revocation');
  expect(row('post-before-revocation')?.text).toBe('original');
  expect(ack).not.toHaveBeenCalled();
});

it('revalidates pending signed deletes against a demotion before the original message arrives', async () => {
  const signer = signedRosterFixture('suite-roster-pending');
  await del('pending-before-demotion');
  const demoted = rosterSyncBridge.createDemoteEvent(group.groupId, adminKey, { signer });
  expect(demoted.state.members[adminKey]?.role).toBe('pilgrim');
  await post('pending-before-demotion');
  expect(row('pending-before-demotion')?.text).toBe('original');
});

it('invalidates the old receive session after commit but before sending an ACK', async () => {
  await post('ack-restart-cutoff');
  const first = jest.spyOn(ctl, 'sendAck').mockResolvedValue(undefined);
  const old = ctl;
  mockAfterEncryptedRead = () => { old.running = false; };
  await del('ack-restart-cutoff');
  expect(first).not.toHaveBeenCalled();
  const committed = new Map(mockDisk);
  useMeshStore.setState({ messages: [], tombstones: {}, deleteBarriers: {} });
  await mockWriteTail;
  for (const [name, value] of committed) mockDisk.set(name, value);
  await useMeshStore.persist.rehydrate();
  expect(row('ack-restart-cutoff')?.deletedForAll).toBe(true);
  openGroup();
  const retry = jest.spyOn(ctl, 'sendAck').mockResolvedValue(undefined);
  await del('ack-restart-cutoff');
  expect(retry).toHaveBeenCalledTimes(1);
});

it('discards a pre-commit process interruption and retries the same logical command after restart', async () => {
  await post('ack-crash-before-write');
  await mockWriteTail;
  const old = ctl;
  const ack = jest.spyOn(old, 'sendAck').mockResolvedValue(undefined);
  let finishWrite!: (commit: boolean) => void;
  mockNextWriteGate = new Promise<boolean>(resolve => { finishWrite = resolve; });
  const receiving = del('ack-crash-before-write');
  try {
    for (let i = 0; i < 30 && !row('ack-crash-before-write')?.deletedForAll; i++) await Promise.resolve();
    expect(row('ack-crash-before-write')?.deletedForAll).toBe(true);
    old.running = false;
  } finally {
    finishWrite(false);
    await receiving;
  }
  expect(ack).not.toHaveBeenCalled();
  const committed = new Map(mockDisk);
  useMeshStore.setState({ messages: [], tombstones: {}, deleteBarriers: {} });
  await mockWriteTail;
  for (const [name, value] of committed) mockDisk.set(name, value);
  await useMeshStore.persist.rehydrate();
  expect(row('ack-crash-before-write')?.text).toBe('original');
  openGroup();
  const retry = jest.spyOn(ctl, 'sendAck').mockResolvedValue(undefined);
  await del('ack-crash-before-write');
  expect(row('ack-crash-before-write')?.deletedForAll).toBe(true);
  expect(retry).toHaveBeenCalledTimes(1);
});

it('keeps the durable deletion but withdraws ACK authority when a restore reservation begins during read-back', async () => {
  const { reserveIdentityRestore } = require('@/engines/IdentityRestoreJournal') as typeof import('@/engines/IdentityRestoreJournal');
  await post('restore-fenced-delete');
  const ack = jest.spyOn(ctl, 'sendAck').mockResolvedValue(undefined);
  let reservation: Promise<() => void> | undefined;
  mockAfterEncryptedRead = () => { reservation = reserveIdentityRestore(); };
  try {
    await del('restore-fenced-delete');
    expect(reservation).toBeDefined();
    expect(row('restore-fenced-delete')?.deletedForAll).toBe(true);
    expect(ack).not.toHaveBeenCalled();
  } finally {
    if (reservation) (await reservation)();
  }
  await del('restore-fenced-delete');
  expect(ack).toHaveBeenCalledTimes(1);
});
