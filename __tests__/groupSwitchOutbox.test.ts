/**
 * Stage 1 item 7 (= RoamMesh D3): opening another group cleared the outbox and the delivery ticks of ALL groups.
 * MeshSession.startMeshSession called useMeshLinkStore.resetForNewGroup() on every active-group change, which set
 * outbox: [] and deliveries: {}. A message that was "Delivered" showed "waiting" again after a visit to another group
 * and never recovered, and a queued, unacknowledged message of the old group was dropped without a trace.
 * Now the old group's queue is parked (and sent again when that group is opened) and every group's ticks are kept.
 */
import * as fs from 'fs';
import * as path from 'path';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { makeOutboxItem } from '@/mesh/MeshProtocol';
import { tickState } from '@/mesh/ChatModel';

const NOW = 1_780_000_000_000;
const tick = (id: string) => tickState(useMeshLinkStore.getState().deliveries[id]);

beforeEach(() => {
  useMeshLinkStore.setState({ members: {}, outbox: [], deliveries: {}, outboxGroupId: null, outboxByGroup: {} } as never);
});

describe('Stage 1: switching groups keeps other groups\' ticks and queues', () => {
  it('a delivered message of group A is still delivered after opening group B and coming back', () => {
    const st = useMeshLinkStore.getState();
    st.switchOutboxGroup('A', null, NOW);
    st.enqueueOutbox(makeOutboxItem('a1', 'chat', '{"id":"a1"}', [2], NOW));
    useMeshLinkStore.getState().markOutboxSent('a1', NOW, 1);
    useMeshLinkStore.getState().ack('a1', 2, NOW);
    expect(tick('a1')).toBe('delivered');
    useMeshLinkStore.getState().switchOutboxGroup('B', 'A', NOW + 1);
    expect(tick('a1')).toBe('delivered');
    useMeshLinkStore.getState().switchOutboxGroup('A', 'B', NOW + 2);
    expect(tick('a1')).toBe('delivered');
  });

  it("a queued message of group A is parked while B is open (never sent under B's key) and comes back with A", () => {
    useMeshLinkStore.getState().switchOutboxGroup('A', null, NOW);
    useMeshLinkStore.getState().enqueueOutbox(makeOutboxItem('a2', 'chat', '{"id":"a2"}', [2], NOW));
    useMeshLinkStore.getState().switchOutboxGroup('B', 'A', NOW + 1);
    expect(useMeshLinkStore.getState().outbox.map((i) => i.msgId)).toEqual([]);
    useMeshLinkStore.getState().enqueueOutbox(makeOutboxItem('b1', 'chat', '{"id":"b1"}', [3], NOW + 1));
    useMeshLinkStore.getState().switchOutboxGroup('A', 'B', NOW + 2);
    expect(useMeshLinkStore.getState().outbox.map((i) => i.msgId)).toEqual(['a2']);
    useMeshLinkStore.getState().switchOutboxGroup('B', 'A', NOW + 3);
    expect(useMeshLinkStore.getState().outbox.map((i) => i.msgId)).toEqual(['b1']);
  });

  it('state saved by an older build (no owner recorded) belongs to the group that was active', () => {
    useMeshLinkStore.setState({ outbox: [makeOutboxItem('old', 'chat', '{"id":"old"}', [2], NOW)], outboxGroupId: null } as never);
    useMeshLinkStore.getState().switchOutboxGroup('B', 'A', NOW);
    expect(useMeshLinkStore.getState().outbox).toEqual([]);
    useMeshLinkStore.getState().switchOutboxGroup('A', 'B', NOW + 1);
    expect(useMeshLinkStore.getState().outbox.map((i) => i.msgId)).toEqual(['old']);
  });

  it('re-opening the same group changes nothing; leaving a group drops only its own queue', () => {
    useMeshLinkStore.getState().switchOutboxGroup('A', null, NOW);
    useMeshLinkStore.getState().enqueueOutbox(makeOutboxItem('a3', 'chat', '{"id":"a3"}', [2], NOW));
    useMeshLinkStore.getState().switchOutboxGroup('A', 'A', NOW + 1);
    expect(useMeshLinkStore.getState().outbox.map((i) => i.msgId)).toEqual(['a3']);
    useMeshLinkStore.getState().switchOutboxGroup('B', 'A', NOW + 2);
    useMeshLinkStore.getState().enqueueOutbox(makeOutboxItem('b2', 'chat', '{"id":"b2"}', [3], NOW + 2));
    useMeshLinkStore.getState().forgetGroupOutbox('A');
    expect(useMeshLinkStore.getState().outboxByGroup.A).toBeUndefined();
    expect(useMeshLinkStore.getState().outbox.map((i) => i.msgId)).toEqual(['b2']);
    useMeshLinkStore.getState().forgetGroupOutbox('B');
    expect(useMeshLinkStore.getState().outbox).toEqual([]);
    expect(tick('a3')).not.toBeUndefined();
  });

  // Stage 1 round 2 review (hajj medium): after leaveGroup, forgetGroupOutbox set outboxGroupId to null and the next
  // group (B) was already active, so startMeshSession(B) ran switchOutboxGroup('B', 'B'). The early return set only
  // the owner and never restored B's parked queue; the next switch away then overwrote or deleted it for good.
  it('leaving the open group restores the next group\'s parked queue (and a later switch keeps it)', () => {
    useMeshLinkStore.getState().switchOutboxGroup('B', null, NOW);
    useMeshLinkStore.getState().enqueueOutbox(makeOutboxItem('helloB', 'chat', '{"id":"helloB"}', [], NOW));
    useMeshLinkStore.getState().switchOutboxGroup('A', 'B', NOW + 1); // 'hello B' parked
    expect(useMeshLinkStore.getState().outboxByGroup.B?.map((i) => i.msgId)).toEqual(['helloB']);
    // leaveGroup(A): the owner is forgotten, B becomes active, then startMeshSession(B) with prevActiveId = B.
    useMeshLinkStore.getState().forgetGroupOutbox('A');
    useMeshLinkStore.getState().switchOutboxGroup('B', 'B', NOW + 2);
    expect(useMeshLinkStore.getState().outboxGroupId).toBe('B');
    expect(useMeshLinkStore.getState().outbox.map((i) => i.msgId)).toEqual(['helloB']);
    expect(useMeshLinkStore.getState().outboxByGroup.B).toBeUndefined();
    // Opening C parks it again instead of deleting it.
    useMeshLinkStore.getState().switchOutboxGroup('C', 'B', NOW + 3);
    expect(useMeshLinkStore.getState().outboxByGroup.B?.map((i) => i.msgId)).toEqual(['helloB']);
    useMeshLinkStore.getState().switchOutboxGroup('B', 'C', NOW + 4);
    expect(useMeshLinkStore.getState().outbox.map((i) => i.msgId)).toEqual(['helloB']);
  });

  it('a parked queue for the group that is already the owner merges with its live queue (no duplicates)', () => {
    const a = makeOutboxItem('a1', 'chat', '{"id":"a1"}', [2], NOW);
    const b = makeOutboxItem('a2', 'chat', '{"id":"a2"}', [2], NOW + 1);
    useMeshLinkStore.setState({ outbox: [b], outboxGroupId: null, outboxByGroup: { A: [a, b] } } as never);
    useMeshLinkStore.getState().switchOutboxGroup('A', 'A', NOW + 2);
    expect(useMeshLinkStore.getState().outbox.map((i) => i.msgId)).toEqual(['a1', 'a2']);
    expect(useMeshLinkStore.getState().outboxByGroup.A).toBeUndefined();
  });

  it('MeshSession no longer wipes every group on a switch, and the parked queues are persisted', () => {
    const src = fs.readFileSync(path.join(__dirname, '../src/engines/MeshSession.ts'), 'utf8');
    expect(src).not.toContain('resetForNewGroup()');
    expect(src).toContain('switchOutboxGroup(group.groupId, prevActiveId');
    expect(src).toContain('forgetGroupOutbox(gid)');
    const opts = (useMeshLinkStore as unknown as { persist: { getOptions: () => { partialize: (s: unknown) => Record<string, unknown> } } }).persist.getOptions();
    const kept = opts.partialize(useMeshLinkStore.getState());
    expect(Object.keys(kept)).toEqual(expect.arrayContaining(['outbox', 'deliveries', 'outboxGroupId', 'outboxByGroup']));
  });
});

it('shows failure for an unconfirmed photo evicted at the existing three-photo limit', () => {
  const st = useMeshLinkStore.getState();
  st.switchOutboxGroup('A', null, NOW);
  st.enqueueOutbox(makeOutboxItem('text', 'chat','{}',[2],NOW));
  for (let index = 1; index <= 4; index++) {
    st.enqueueOutbox(makeOutboxItem('photo'+index, 'photo','{}',[2],NOW+index));
  }
  expect(useMeshLinkStore.getState().outbox.map(item => item.msgId)).toEqual(['text','photo2','photo3','photo4']);
  expect(tick('photo1')).toBe('failed');
  expect(tick('photo4')).toBe('clock');
  st.ack('photo1',2,NOW+5);
  expect(tick('photo1')).toBe('delivered');
});
