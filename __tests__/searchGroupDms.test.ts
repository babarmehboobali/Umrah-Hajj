/**
 * Stage 1 round 4 (device, Hajj): "Search all chats" listed the two group messages for 'Q6hj' but not the Q6hj-dm-*
 * messages. Those DMs were friend chats (People > Friends; they travel over the friend bridge and live in the friend
 * chat store), sent while Bluetooth was off and the roster showed no members. Search covers the messages of every group
 * thread on this phone, member DMs inside a group included; friend chats are not in it. RoamMesh behaves the same
 * (its chat-search reads only the group message store). This pins what IS covered, so the R3-HJ1 "search -> DM result"
 * path stays reachable: a member DM is found and its result opens the DM thread.
 */
import { searchMessages } from '@/features/chat/chatSearch';
import { resolveMessageGroupAndThread } from '@/mesh/ChatModel';
import type { MeshMessage } from '@/types';

const G = 'grpQ';
const SELF = 11;
const msg = (o: Partial<MeshMessage>): MeshMessage => ({ id: 'x', senderId: 7, senderName: 'B', type: 'text', timestamp: 1, ...o }) as MeshMessage;

describe('R4: search covers group member DMs', () => {
  const all = [
    msg({ id: 'g1', text: 'Q6hj-grp-A2B', thread: `g:${G}`, groupId: G }),
    msg({ id: 'd1', text: 'Q6hj-dm-B2A', thread: 'dm:7', groupId: G, toId: SELF }), // stored as threadFor() makes it
    msg({ id: 'd2', text: 'Q6hj-dm-A2B', senderId: SELF, senderName: 'A', thread: 'dm:7', groupId: G, toId: 7 }),
  ];

  it('finds group messages and member DMs alike', () => {
    expect(searchMessages(all, 'q6hj', 'all').map((m) => m.id)).toEqual(['g1', 'd1', 'd2']);
  });

  it('a DM result opens the DM thread with the other member (both directions)', () => {
    const dms = searchMessages(all, 'q6hj-dm', 'all');
    expect(dms).toHaveLength(2);
    const [d1, d2] = dms;
    expect(resolveMessageGroupAndThread(d1!, G, SELF).thread).toBe(`g:${G}:dm:7`);
    expect(resolveMessageGroupAndThread(d2!, G, SELF).thread).toBe(`g:${G}:dm:7`);
  });
});
