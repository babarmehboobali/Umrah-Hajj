import { activeGroupDmMemberIds } from '@/features/chat/chatListOrder';
import { friendThreadRows } from '@/features/nearby/friendThreads';
import { friendUserIdForPerson } from '@/features/profile/personProfile';
import { groupDmThreadId, resolveMessageGroupAndThread } from '@/mesh/ChatModel';

describe('private conversations in Chats', () => {
  it('keeps sent and received legacy private messages, and excludes a colliding member from another group', () => {
    const sent = resolveMessageGroupAndThread({ thread: 'dm:7', senderId: 1, toId: 7 }, 'G1', 1).thread;
    const received = resolveMessageGroupAndThread({ groupId: 'G1', senderId: 8, toId: 1 }, 'G1', 1).thread;
    const otherGroup = groupDmThreadId('G2', 7);
    const draft = groupDmThreadId('G1', 9);
    const own = groupDmThreadId('G1', 1);
    const keys = ['g:G1', sent, received, otherGroup, draft, own, sent];
    expect([...activeGroupDmMemberIds(keys, 'G1', 1)]).toEqual([7, 8, 9]);
    expect([...activeGroupDmMemberIds(keys, 'G2', 1)]).toEqual([7]);
    expect([...activeGroupDmMemberIds(['g:G1'], 'G1', 1)]).toEqual([]);
  });

  it('keeps a friend row visible even when the group conversation has the same numeric member number', () => {
    const groupThreads = activeGroupDmMemberIds([groupDmThreadId('G1', 7)], 'G1', 1);
    expect(groupThreads.has(7)).toBe(true);
    const rows = friendThreadRows(
      [{ userId: 'friend-uid', memberId: 7, displayName: 'Ali', addedAtMs: 10 }],
      {},
      {},
      { empty: 'Private', added: 'Friend added', you: 'You: ' },
    );
    expect(rows.map((row) => row.id)).toEqual(['f:friend-uid']);
  });

  it('only resolves a friend profile through a user identity, never through a group member number', () => {
    expect(friendUserIdForPerson({ kind: 'member', groupId: 'G1', memberId: 7 }, 'friend-uid')).toBeUndefined();
    expect(friendUserIdForPerson({ kind: 'nearby', nearbyId: 7 })).toBeUndefined();
    expect(friendUserIdForPerson({ kind: 'nearby', nearbyId: 7 }, 'friend-uid')).toBe('friend-uid');
    expect(friendUserIdForPerson({ kind: 'friend', userId: 'explicit-uid' }, 'friend-uid')).toBe('explicit-uid');
  });
});
