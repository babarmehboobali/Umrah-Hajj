/** 1.1.3 RichChatEngine incoming-control authority (votes, live, view-once, pins, statuses) with a fake bridge port. */
jest.mock('expo-crypto', () => ({ getRandomBytes: (n: number) => new Uint8Array(n).fill(7) }));
jest.mock('@/engines/MediaStore', () => ({ mediaStore: { saveBinary: jest.fn(async () => 'file:///x'), saveB64: jest.fn(), remove: jest.fn() } }));

import type { MeshMessage } from '@/types';
import { richChatEngine, type RichBridgePort } from '@/engines/RichChatEngine';
import { useMeshStore } from '@/store/useMeshStore';
import { useStatusStore } from '@/store/useStatusStore';
import { useChatPrefsStore } from '@/store/useChatPrefsStore';

const SELF = 1001;
const NOW = Date.now();
const sent: Array<{ ch: string; body: Record<string, unknown> }> = [];
const port: RichBridgePort = {
  selfId: () => SELF,
  selfName: () => 'Me',
  group: () => ({ groupId: 'g1', groupName: 'G', admins: [1001] }) as never,
  isRunning: () => true,
  newId: (p) => `${p}_${Math.random().toString(36).slice(2, 10)}`,
  buildChatBody: (id, content) => ({ body: { id, ...content }, e2e: false }),
  localBase: (id, type, to) => ({ id, type, senderId: SELF, senderName: 'Me', timestampMs: NOW, toId: to, groupId: 'g1' }) as MeshMessage,
  emitLocal: (m) => useMeshStore.getState().addMessage?.(m),
  sendReliable: async (ch, body) => (sent.push({ ch, body }), 1),
  transmit: async (ch, body) => (sent.push({ ch, body }), 1),
  sendLive: async () => 1,
  hasFastLink: async () => false,
  quickLocation: async () => ({ lat: 21.4, lng: 39.8 }),
  kidAllows: () => true,
  kidMode: () => false,
};

const put = (m: Partial<MeshMessage>) => {
  const full = { type: 'text', senderName: 'X', timestampMs: NOW, groupId: 'g1', ...m } as MeshMessage;
  useMeshStore.setState((s) => ({ messages: [full, ...s.messages.filter((x) => x.id !== full.id)] }));
};
const get = (id: string) => useMeshStore.getState().messages.find((m) => m.id === id)!;
const ctrl = (b: Record<string, unknown>) => ({ id: `ctrl_${Math.random().toString(36).slice(2, 8)}`, at: NOW, ...b });

beforeAll(() => richChatEngine.attach(port));

test('votes: one ballot per verified sender, invalid ballots ignored', () => {
  put({ id: 'msg_poll', senderId: 1002, poll: { q: 'Q', o: ['a', 'b'], votes: {} } as MeshMessage['poll'] });
  expect(richChatEngine.handleCtrl(ctrl({ k: 'vote', tid: 'msg_poll', ch: [0] }), 1003, NOW)).toBe(true);
  richChatEngine.handleCtrl(ctrl({ k: 'vote', tid: 'msg_poll', ch: [1] }), 1003, NOW);
  richChatEngine.handleCtrl(ctrl({ k: 'vote', tid: 'msg_poll', ch: [0, 1] }), 1004, NOW); // multi not allowed
  expect(get('msg_poll').poll!.votes).toEqual({ 1003: [1] });
});

test('live updates only from the author', () => {
  put({ id: 'msg_live', senderId: 1002, location: { lat: 1, lng: 1 }, live: { until: NOW + 3_600_000, lat: 1, lng: 1, updatedMs: NOW - 1000 } as MeshMessage['live'] });
  richChatEngine.handleCtrl(ctrl({ k: 'live', tid: 'msg_live', lat: 5, lng: 5 }), 1003, NOW);
  expect(get('msg_live').live!.lat).toBe(1);
  richChatEngine.handleCtrl(ctrl({ k: 'live', tid: 'msg_live', lat: 5, lng: 6 }), 1002, NOW);
  expect(get('msg_live').location).toMatchObject({ lat: 5, lng: 6 });
  richChatEngine.handleCtrl(ctrl({ k: 'live', tid: 'msg_live', end: true }), 1002, NOW);
  expect(get('msg_live').live!.ended).toBe(true);
});

test('view-once "opened" accepted only from the recipient of my photo', () => {
  put({ id: 'msg_vo', senderId: SELF, toId: 1002, viewOnce: { w: 1, h: 1 } as MeshMessage['viewOnce'] });
  richChatEngine.handleCtrl(ctrl({ k: 'vo_open', tid: 'msg_vo' }), 1003, NOW);
  expect(get('msg_vo').viewOnce!.openedBy).toBeUndefined();
  richChatEngine.handleCtrl(ctrl({ k: 'vo_open', tid: 'msg_vo' }), 1002, NOW);
  expect(get('msg_vo').viewOnce!.openedBy).toEqual([1002]);
});

test('pin for everyone in a group with admins: non-admin ignored', () => {
  useMeshStore.setState((s) => ({ groups: [{ groupId: 'g1', groupName: 'G', admins: [1001] } as never, ...s.groups.filter((g) => g.groupId !== 'g1')] }));
  put({ id: 'msg_pin', senderId: 1002 });
  richChatEngine.handleCtrl(ctrl({ k: 'pin', tid: 'msg_pin' }), 1005, NOW);
  expect(get('msg_pin').pinnedBy).toBeUndefined();
  richChatEngine.handleCtrl(ctrl({ k: 'pin', tid: 'msg_pin' }), 1001, NOW);
  expect(get('msg_pin').pinnedBy).toBe(1001);
});

test('statuses: stale rejected, only the author can delete, seen-by only for my status', () => {
  richChatEngine.handleCtrl(ctrl({ k: 'status', sid: 'st_a', txt: 'hello', bg: 2 }), 1002, NOW);
  richChatEngine.handleCtrl(ctrl({ k: 'status', sid: 'st_old', txt: 'old', at: NOW - 25 * 3_600_000 }), 1002, NOW);
  expect(useStatusStore.getState().items.map((s) => s.sid)).toEqual(['st_a']);
  richChatEngine.handleCtrl(ctrl({ k: 'status', sid: 'st_a', rm: true }), 1009, NOW);
  expect(useStatusStore.getState().items).toHaveLength(1);
  richChatEngine.handleCtrl(ctrl({ k: 'st_seen', sid: 'st_a' }), 1003, NOW);
  expect(useStatusStore.getState().seenBy.st_a).toBeUndefined();
  richChatEngine.handleCtrl(ctrl({ k: 'status', sid: 'st_a', rm: true }), 1002, NOW);
  expect(useStatusStore.getState().items).toHaveLength(0);
});

test('unknown kinds are not consumed; blocked senders are filtered', () => {
  expect(richChatEngine.handleCtrl({ k: 'edit', id: 'ctrl_1', tid: 'x', at: NOW }, 1002, NOW)).toBe(false);
  useChatPrefsStore.getState().setBlocked('g1', 1066, true);
  expect(richChatEngine.isBlockedSender(1066, 'chat')).toBe(true);
  expect(richChatEngine.isBlockedSender(1066, 'sos')).toBe(false);
  expect(richChatEngine.isBlockedSender(1067, 'chat')).toBe(false);
});

test('kid mode: engine refuses live location and big media to groups or unapproved people', async () => {
  const kidPort: RichBridgePort = { ...port, kidMode: () => true, kidAllows: (from) => from === 1002 };
  richChatEngine.attach(kidPort);
  expect(richChatEngine.liveLocationAllowed(undefined)).toBe(false);
  expect(richChatEngine.liveLocationAllowed(1003)).toBe(false);
  expect(richChatEngine.liveLocationAllowed(1002)).toBe(true);
  expect(await richChatEngine.startLiveLocation(900_000, { to: 1003, label: 'L' })).toBeNull();
  expect(await richChatEngine.sendBulkFile({ uri: 'file:///v.mp4', name: 'v.mp4', mime: 'video/mp4', size: 1000, k: 'video' }, { hint: 'h' })).toBeNull();
  richChatEngine.attach(port);
});
