// @ts-nocheck — array index + fixture typings; logic still exercised by Jest
import {
  GROUP_THREAD,
  dmThread,
  groupDmThreadId,
  groupThreadId,
  notifyDecision,
  parseThreadId,
  resolveMessageGroupAndThread,
} from '../src/mesh/ChatModel';
import {
  isUserGroupAdmin,
  migrateMeshPersistedState,
  useMeshStore,
} from '../src/store/useMeshStore';
import { useChatStore } from '../src/store/useChatStore';
import { findGroupByInviteCode, generateInviteCode, INVITE_CODE_TTL_MS } from '../src/engines/GroupInvite';
import type { MeshGroup, MeshMessage } from '../src/types';

function makeGroup(id: string, name: string, admins: number[] = [101]): MeshGroup {
  return {
    groupId: id,
    groupName: name,
    groupKeyBase64: `key_${id}`,
    groupHashHex: `hash_${id}`,
    referencePressureHpa: 1010,
    createdAtMs: 1_700_000_000_000,
    admins,
    hotel: {
      name: 'Hotel A',
      city: 'Makkah',
      addressArabic: '',
      roomNumber: '101',
      leaderPhone: '',
      coord: { lat: 21.4225, lng: 39.8262 },
    },
  };
}

describe('multi-group thread parsing, notifications, migration & store lifecycle', () => {
  beforeEach(() => {
    useMeshStore.setState({
      groups: [],
      activeGroupId: null,
      group: null,
      meshActive: false,
      isSosActive: false,
      peers: {},
      messages: [],
      groupCapHit: false,
    });
    useChatStore.setState({
      lastReadMs: {},
      mutedThreads: {},
      notificationsMuted: false,
      played: {},
      readSent: {},
      readBy: {},
      activeThread: null,
      appActive: true,
      typing: {},
    });
  });

  it('parses both group-scoped and legacy thread IDs accurately', () => {
    expect(parseThreadId(GROUP_THREAD)).toEqual({ isGroup: true });
    expect(parseThreadId(dmThread(42))).toEqual({ isGroup: false, memberId: 42 });
    expect(parseThreadId(groupThreadId('grpA'))).toEqual({ groupId: 'grpA', isGroup: true });
    expect(parseThreadId(groupDmThreadId('grpA', 77))).toEqual({
      groupId: 'grpA',
      isGroup: false,
      memberId: 77,
    });
  });

  it('honours per-group and per-thread mutes in notifyDecision', () => {
    const base = {
      selfId: 101,
      isMine: false,
      kind: 'text' as const,
      appActive: false,
      activeThread: null,
      globalMute: false,
      quiet: false,
    };

    expect(
      notifyDecision({
        ...base,
        thread: groupThreadId('grpA'),
        mutedThreads: {},
      })
    ).toEqual({ show: true, channel: 'messages', silent: false });

    // Muting grpA suppresses both group chat and DMs inside grpA
    expect(
      notifyDecision({
        ...base,
        thread: groupThreadId('grpA'),
        mutedThreads: { [groupThreadId('grpA')]: true },
      })
    ).toEqual({ show: false });

    expect(
      notifyDecision({
        ...base,
        thread: groupDmThreadId('grpA', 202),
        mutedThreads: { [groupThreadId('grpA')]: true },
      })
    ).toEqual({ show: false });
  });

  it('migrates v10.2 single-group state and assigns old messages without groupId to the migrated group', () => {
    const legacyGroup = makeGroup('legacy-1', 'Family 2025', []);
    const legacyMessages: MeshMessage[] = [
      {
        id: 'old-1',
        senderId: 202,
        senderName: 'Amina',
        type: 'text',
        thread: 'group',
        text: 'At Gate 79',
        timestampMs: 1000,
        hopCount: 1,
        verifiedSignature: true,
      },
      {
        id: 'old-dm',
        senderId: 202,
        senderName: 'Amina',
        type: 'text',
        thread: 'dm:202',
        text: 'Private ping',
        timestampMs: 1100,
        hopCount: 1,
        verifiedSignature: true,
      },
    ];

    const migrated = migrateMeshPersistedState(
      {
        group: legacyGroup,
        messages: legacyMessages,
        anchors: [],
        activeWayfinderPinId: null,
      },
      101
    );

    expect(migrated.groups).toHaveLength(1);
    expect(migrated.activeGroupId).toBe('legacy-1');
    expect(migrated.groups[0].admins).toEqual([101]);
    expect(migrated.messages[0].groupId).toBe('legacy-1');
    expect(migrated.messages[0].thread).toBe('g:legacy-1');
    expect(migrated.messages[1].groupId).toBe('legacy-1');
    expect(migrated.messages[1].thread).toBe('g:legacy-1:dm:202');
  });

  it('keeps both groups and their separate histories when adding, switching, leaving, and deleting', () => {
    const store = useMeshStore.getState();
    const gA = makeGroup('gA', 'Makkah Family', [101]);
    const gB = makeGroup('gB', 'Madinah Bus', [101, 202]);

    store.setGroup(gA, 101);
    store.addMessage({
      id: 'msg-a',
      senderId: 202,
      senderName: 'Omar',
      type: 'text',
      text: 'Hello A',
      timestampMs: 2000,
      hopCount: 1,
      verifiedSignature: true,
    });

    store.setGroup(gB, 101);
    store.addMessage({
      id: 'msg-b',
      senderId: 303,
      senderName: 'Zayd',
      type: 'text',
      text: 'Hello B',
      timestampMs: 3000,
      hopCount: 1,
      verifiedSignature: true,
    });

    expect(useMeshStore.getState().groups.map((g) => g.groupId)).toEqual(['gB', 'gA']);
    expect(useMeshStore.getState().activeGroupId).toBe('gB');
    expect(useMeshStore.getState().messages).toHaveLength(2);

    // Switch back to gA ' neither group's messages are wiped
    const switched = useMeshStore.getState().selectActiveGroup('gA');
    expect(switched?.groupId).toBe('gA');
    expect(useMeshStore.getState().activeGroupId).toBe('gA');
    expect(useMeshStore.getState().messages.map((m) => m.id)).toEqual(['msg-b', 'msg-a']);

    // Cannot demote the last admin on gA
    expect(useMeshStore.getState().setGroupAdmin('gA', 101, false)).toBe(false);
    expect(isUserGroupAdmin(useMeshStore.getState().group, 101)).toBe(true);

    // Can promote 202 and then step down
    expect(useMeshStore.getState().setGroupAdmin('gA', 202, true)).toBe(true);
    expect(useMeshStore.getState().setGroupAdmin('gA', 101, false)).toBe(true);

    // Remove gA locally ' gB remains intact with its messages
    const next = useMeshStore.getState().removeGroupLocal('gA');
    expect(next?.groupId).toBe('gB');
    expect(useMeshStore.getState().groups.map((g) => g.groupId)).toEqual(['gB']);
    expect(useMeshStore.getState().messages.map((m) => m.id)).toEqual(['msg-b']);
  });

  it('validates 6-character invite code expiration and lookup', () => {
    const code = generateInviteCode('seed-123');
    expect(code).toHaveLength(6);
    const now = 1_700_000_000_000;
    const g = {
      ...makeGroup('g1', 'Test'),
      inviteCode: code,
      inviteCodeExpiresMs: now + INVITE_CODE_TTL_MS,
    };

    expect(findGroupByInviteCode([g], code.toLowerCase(), now + 1000).group?.groupId).toBe('g1');
    expect(findGroupByInviteCode([g], code, now + INVITE_CODE_TTL_MS + 1).expired).toBe(true);
  });

  it('resolves legacy message without groupId to fallbackGroupId', () => {
    const res = resolveMessageGroupAndThread(
      { senderId: 5, thread: 'group' },
      'active-99'
    );
    expect(res).toEqual({ groupId: 'active-99', thread: 'g:active-99' });
  });
});
