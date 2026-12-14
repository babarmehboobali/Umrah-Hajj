/**
 * Stage 1 round 2 (port of the RoamMesh review finding on D3): P2PMeshController.flushOutbox iterated a snapshot of
 * the old group's due items with an await on each transmit and never re-checked the group. Once start(G2) set
 * this.group, the remaining G1 bodies were sealed with G2's key and sent to G2 members, and because delivery records
 * now survive a switch, a G2 member's ACK for a parked G1 message turned its tick to "Delivered" although no G1 member
 * had it. Now the loop stops as soon as the radio stops or the group (id or key) changes, and an ACK for a message
 * parked under another group is ignored (an ACK that reaches us now was sealed with the open group's key).
 */
jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
jest.mock('expo-battery', () => ({}));
jest.mock('expo-network', () => ({}));
jest.mock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { extra: {} } } }));

import { P2PMeshController } from '@/engines/P2PMeshBridge';
import { useMeshLinkStore } from '@/store/useMeshLinkStore';
import { makeOutboxItem } from '@/mesh/MeshProtocol';
import { tickState } from '@/mesh/ChatModel';

const NOW = Date.now();
const G1 = { groupId: 'G1', groupKeyBase64: 'a2V5MQ==' };
const G2 = { groupId: 'G2', groupKeyBase64: 'a2V5Mg==' };

beforeEach(() => {
  useMeshLinkStore.setState({ members: {}, outbox: [], deliveries: {}, outboxGroupId: null, outboxByGroup: {} } as never);
});

describe('flushOutbox stops at a group switch', () => {
  it('the rest of the old group\'s snapshot is not sent under the new group', async () => {
    useMeshLinkStore.getState().switchOutboxGroup('G1', null, NOW);
    for (const id of ['m1', 'm2', 'm3']) useMeshLinkStore.getState().enqueueOutbox(makeOutboxItem(id, 'chat', JSON.stringify({ id, t: id }), [], NOW - 60_000));
    const sentUnder: Array<[string, string]> = [];
    let release!: () => void;
    const fake: Record<string, unknown> = {
      running: true,
      flushing: false,
      lastFlushMs: 0,
      localBatteryPct: 80,
      group: G1,
      isRelayOnly: () => false,
      transmit: async (_ch: string, body: { id: string }) => {
        sentUnder.push([body.id, (fake.group as { groupId: string }).groupId]);
        if (body.id === 'm1') await new Promise<void>((r) => (release = r)); // a slow BLE transmit
        return 1;
      },
    };
    const flushing = (P2PMeshController.prototype.flushOutbox as (this: unknown, f: boolean) => Promise<void>).call(fake, true);
    await Promise.resolve();
    // The user opens G2 while m1 is still being transmitted: stop()+start(G2).
    useMeshLinkStore.getState().switchOutboxGroup('G2', 'G1', NOW);
    fake.group = G2;
    release();
    await flushing;
    expect(sentUnder).toEqual([['m1', 'G1']]);
    expect(fake.flushing).toBe(false);
    expect(useMeshLinkStore.getState().outboxByGroup.G1?.map((i) => i.msgId)).toEqual(['m1', 'm2', 'm3']);
  });

  it('a stopped radio also ends the loop', async () => {
    useMeshLinkStore.getState().switchOutboxGroup('G1', null, NOW);
    for (const id of ['s1', 's2']) useMeshLinkStore.getState().enqueueOutbox(makeOutboxItem(id, 'chat', JSON.stringify({ id }), [], NOW - 60_000));
    const sent: string[] = [];
    const fake: Record<string, unknown> = {
      running: true, flushing: false, lastFlushMs: 0, localBatteryPct: 80, group: G1, isRelayOnly: () => false,
      transmit: async (_ch: string, body: { id: string }) => {
        sent.push(body.id);
        fake.running = false;
        return 1;
      },
    };
    await (P2PMeshController.prototype.flushOutbox as (this: unknown, f: boolean) => Promise<void>).call(fake, true);
    expect(sent).toEqual(['s1']);
  });
});

describe('ACKs for a message parked under another group are ignored', () => {
  it('a G2 member cannot mark a parked G1 message delivered', () => {
    useMeshLinkStore.getState().switchOutboxGroup('G1', null, NOW);
    useMeshLinkStore.getState().enqueueOutbox(makeOutboxItem('p1', 'chat', '{"id":"p1"}', [], NOW)); // open recipients
    useMeshLinkStore.getState().markOutboxSent('p1', NOW, 1);
    useMeshLinkStore.getState().switchOutboxGroup('G2', 'G1', NOW + 1);
    expect(useMeshLinkStore.getState().ack('p1', 42, NOW + 2)).toBe(false);
    expect(useMeshLinkStore.getState().deliveries.p1?.ackedBy ?? []).toEqual([]);
    expect(tickState(useMeshLinkStore.getState().deliveries.p1)).not.toBe('delivered');
  });

  it('a late ACK for a message that left the queue (not parked) still counts', () => {
    useMeshLinkStore.getState().switchOutboxGroup('G1', null, NOW);
    useMeshLinkStore.getState().enqueueOutbox(makeOutboxItem('d1', 'chat', '{"id":"d1"}', [5], NOW));
    useMeshLinkStore.getState().markOutboxSent('d1', NOW, 1);
    useMeshLinkStore.getState().removeOutbox('d1');
    expect(useMeshLinkStore.getState().ack('d1', 5, NOW + 1)).toBe(true);
    expect(useMeshLinkStore.getState().deliveries.d1?.ackedBy).toEqual([5]);
  });
});
