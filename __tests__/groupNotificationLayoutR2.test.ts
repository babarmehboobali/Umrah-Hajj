/**
 * Step 3 round 2 review (Hajj medium, ChatModel.ts:94): f7b4852 passes the canonical group thread id ('g:<gid>') into
 * notificationContent, which only recognised the legacy 'group' id, so every group message got the DM layout (sender
 * as title, no group name, no 'Sender: ' prefix). Canonical group ids must get the group layout; group DMs keep the DM
 * layout.
 */
import { notificationContent, groupThreadId, groupDmThreadId, GROUP_THREAD, dmThread } from '@/mesh/ChatModel';

const base = { senderName: 'Amina', groupName: 'Family', kind: 'text' as const, text: 'at gate 3', unread: 1 };

describe('group notification layout for canonical thread ids', () => {
  it('g:<gid> uses the group layout like the legacy id', () => {
    for (const thread of [GROUP_THREAD, groupThreadId('G1')]) {
      const n = notificationContent({ ...base, thread });
      expect(n.title).toBe('Family');
      expect(n.body).toBe('Amina: at gate 3');
    }
  });
  it('group DMs and legacy DMs keep the DM layout', () => {
    for (const thread of [groupDmThreadId('G1', 7), dmThread(7)]) {
      const n = notificationContent({ ...base, thread });
      expect(n.title).toBe('Amina');
      expect(n.body).toBe('at gate 3');
    }
  });
});
