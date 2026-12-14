/**
 * B3.4 task D (device defect (b), Hajj emulator run 2026-12-03, steps.log 13:36:10): four group messages A sent while B
 * (the only phone linking A and C) was paused or stopped read 'Read by (1) HJ_Bravo · Waiting for (0) · All members
 * reached' on A, but none of them ever reached C, and A never retried them.
 *
 * Causes: (1) opening another group wiped the member list of the open group ('members: {}'), so after A came back to
 * the group it knew only the members it heard again; with B not passing C's hellos on, C was missing, the message was
 * queued for B alone, B's ack made it 'fully acknowledged', and it was dropped from the outbox (no retry, no wait for
 * C); (2) Message info listed as 'Waiting' only the message's queued recipients, so a known group member missing from
 * them was neither waiting nor reached, and the empty list read 'All members reached'.
 *
 * Now: each group's member list is kept (parked and restored) when another group is opened, so a message waits for C
 * and is retried; Message info lists every known group member without a receipt as 'Waiting' (never 'reached'), and
 * 'All members reached' is shown only when someone was reached and no one is waiting.
 */
import * as fs from 'fs';
import * as path from 'path';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { messageInfoBuckets } from '@/features/chat/messageInfoModel';

const NOW = 1_796_286_000_000;
const A = 49768;
const B = 27557;
const C = 17230;
const people = [
  { memberId: B, displayName: 'HJ_Bravo' },
  { memberId: C, displayName: 'HJ_Charlie' },
];
const person = (id: number) => people.find((p) => p.memberId === id) ?? { memberId: id, displayName: `#${id}` };
const names = (l: Array<{ member: { displayName: string } } | { displayName: string }>) => l.map((x) => ('member' in x ? x.member.displayName : x.displayName));

describe('Message info: a member without a receipt is waiting, never reached', () => {
  it('a group message queued for B only (C not heard at send time): C is Waiting, not reached', () => {
    const b = messageInfoBuckets({
      message: { id: 'm1', senderId: A, timestampMs: NOW },
      members: people, myId: A, readAt: { [B]: NOW + 1000 }, readIds: [B], acked: [B], recipients: [B], person,
    });
    expect(names(b.readList)).toEqual(['HJ_Bravo']);
    expect(names(b.waitingList)).toEqual(['HJ_Charlie']);
    expect(b.allReached).toBe(false);
  });

  it("'All members reached' only when someone was reached and no known member is waiting", () => {
    const all = messageInfoBuckets({
      message: { id: 'm2', senderId: A, timestampMs: NOW },
      members: people, myId: A, readAt: {}, readIds: [], acked: [B, C], recipients: [B, C], person,
    });
    expect(all.waitingList).toEqual([]);
    expect(all.allReached).toBe(true);
    const nobody = messageInfoBuckets({
      message: { id: 'm3', senderId: A, timestampMs: NOW },
      members: [], myId: A, readAt: {}, readIds: [], acked: [], recipients: [], person,
    });
    expect(nobody.allReached).toBe(false);
  });

  it('a private message waits only for its one recipient, never for the rest of the group', () => {
    const dm = messageInfoBuckets({
      message: { id: 'd1', senderId: A, timestampMs: NOW, toId: B },
      members: people, myId: A, readAt: {}, readIds: [], acked: [], recipients: [B], person,
    });
    expect(names(dm.waitingList)).toEqual(['HJ_Bravo']);
    const dmNoRecord = messageInfoBuckets({
      message: { id: 'd2', senderId: A, timestampMs: NOW, toId: C },
      members: people, myId: A, readAt: {}, readIds: [], acked: [], recipients: [], person,
    });
    expect(names(dmNoRecord.waitingList)).toEqual(['HJ_Charlie']);
  });

  it('the modal uses the model, and shows All members reached only from allReached', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/components/chat/MessageInfoModal.tsx'), 'utf8');
    expect(src).toMatch(/messageInfoBuckets(<ChatPerson>)?\(/);
    expect(src).toMatch(/buckets\.allReached \? strings\.i18nAllReached : strings\.infoNoneYet/);
  });
});

describe("opening another group keeps this group's members (a held message keeps waiting for C)", () => {
  beforeEach(() => {
    useMeshLinkStore.setState({ members: {}, outbox: [], deliveries: {}, outboxGroupId: null, outboxByGroup: {}, membersByGroup: {} } as never);
  });

  it("G1's members come back with G1, and G2 does not see them", () => {
    const st = useMeshLinkStore.getState();
    st.switchOutboxGroup('G1', null, NOW);
    useMeshLinkStore.getState().heardMember({ memberId: B, name: 'HJ_Bravo', lastHeardMs: NOW });
    useMeshLinkStore.getState().heardMember({ memberId: C, name: 'HJ_Charlie', lastHeardMs: NOW });
    useMeshLinkStore.getState().switchOutboxGroup('G2', 'G1', NOW + 1);
    expect(useMeshLinkStore.getState().members).toEqual({});
    useMeshLinkStore.getState().switchOutboxGroup('G1', 'G2', NOW + 2);
    expect(Object.keys(useMeshLinkStore.getState().members).map(Number).sort()).toEqual([C, B].sort());
  });

  it('the parked member lists survive a restart, and a left group forgets its members', () => {
    useMeshLinkStore.getState().switchOutboxGroup('G1', null, NOW);
    useMeshLinkStore.getState().heardMember({ memberId: C, name: 'HJ_Charlie', lastHeardMs: NOW });
    useMeshLinkStore.getState().switchOutboxGroup('G2', 'G1', NOW + 1);
    const opts = (useMeshLinkStore as unknown as { persist: { getOptions: () => { partialize: (s: unknown) => Record<string, unknown> } } }).persist.getOptions();
    expect(Object.keys((opts.partialize(useMeshLinkStore.getState()).membersByGroup ?? {}) as object)).toEqual(['G1']);
    useMeshLinkStore.getState().forgetGroupOutbox('G1');
    expect(useMeshLinkStore.getState().membersByGroup).toEqual({});
  });
});
