/**
 * B3.4 task D (device defect (a), Hajj emulator run 2026-12-03, steps.log 162-165, 176-178, 196-199): cancelled SOSes
 * came back as live full-screen alerts ('last update 0s ago') after an app restart and on joining a group, on the phone
 * with internet only (the Worker keeps sos and sos_cancel frames 72 h and the bridge back-fills the open group's tag).
 *
 * Causes: (1) the bridge injects downloaded frames without awaiting each one, so a short cancel can finish before the
 * longer SOS frame it cancels; a cancel that found no alert was forgotten and the SOS then opened a live alert; (2) a
 * cancel was not remembered across a restart or a group switch; (3) 'last update' used the receive time, so a replayed
 * SOS from hours ago read 'last update 0s ago'.
 *
 * Now: a cancel is remembered (persisted, for longer than the Worker keeps SOS frames) for that SOS id and its sender,
 * and an SOS frame of a cancelled id never opens or re-opens an alert, whatever order the frames arrive in. 'last
 * update' is the sender's time of the newest repeat (never later than now). A cancel from another member does not
 * close or block someone else's SOS.
 */
import * as fs from 'fs';
import * as path from 'path';
import { useMeshLinkStore, type IncomingSos } from '@/store/useMeshLinkStore';
import { sosUpdatedAt, SOS_CANCEL_KEEP_MS } from '@/mesh/MeshProtocol';

const NOW = 1_796_289_000_000;
const ALPHA = 49768;
const OTHER = 27557;

function sos(id: string, over: Partial<IncomingSos> = {}): IncomingSos {
  return { id, name: 'HJ_Alpha', memberId: ALPHA, seq: 0, startedMs: NOW - 60_000, battery: 80, receivedMs: NOW, updatedMs: NOW - 5_000, hops: 1, dismissed: false, ...over };
}

beforeEach(() => {
  useMeshLinkStore.setState({ incomingSos: {}, cancelledSos: {}, members: {}, outbox: [], outboxGroupId: 'G1', outboxByGroup: {} } as never);
});

describe('a cancelled SOS never comes back as a live alert', () => {
  it('a cancel that arrives BEFORE its SOS frame (unordered backlog replay) still keeps the alert closed', () => {
    const st = useMeshLinkStore.getState();
    st.cancelIncomingSos('sos_a', ALPHA, NOW);
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_a'));
    expect(useMeshLinkStore.getState().incomingSos).toEqual({});
    expect(useMeshLinkStore.getState().isSosCancelled('sos_a', ALPHA)).toBe(true);
  });

  it('a cancel after the SOS closes it, and a later replayed copy (any seq) does not re-open it', () => {
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_b'));
    expect(Object.keys(useMeshLinkStore.getState().incomingSos)).toEqual(['sos_b']);
    useMeshLinkStore.getState().cancelIncomingSos('sos_b', ALPHA, NOW);
    expect(useMeshLinkStore.getState().incomingSos).toEqual({});
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_b', { seq: 9, receivedMs: NOW + 3_600_000 }));
    expect(useMeshLinkStore.getState().incomingSos).toEqual({});
  });

  it('the cancel is kept across a restart (persisted) and across joining or switching groups', () => {
    useMeshLinkStore.getState().cancelIncomingSos('sos_c', ALPHA, NOW);
    const opts = (useMeshLinkStore as unknown as { persist: { getOptions: () => { partialize: (s: unknown) => Record<string, unknown> } } }).persist.getOptions();
    const saved = opts.partialize(useMeshLinkStore.getState());
    // B3.4 S1 review: 'heard' is false (this phone had not seen SOS c); such entries are evicted first when the map is full.
    expect(saved.cancelledSos).toEqual({ [`${ALPHA}:sos_c`]: { memberId: ALPHA, atMs: NOW, heard: false } });
    useMeshLinkStore.getState().switchOutboxGroup('G2', 'G1', NOW + 1);
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_c'));
    expect(useMeshLinkStore.getState().incomingSos).toEqual({});
  });

  it('a cancel from another member neither closes nor blocks the SOS of the member who sent it', () => {
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_d'));
    useMeshLinkStore.getState().cancelIncomingSos('sos_d', OTHER, NOW);
    expect(Object.keys(useMeshLinkStore.getState().incomingSos)).toEqual(['sos_d']);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_d', ALPHA)).toBe(false);
  });

  it('a remembered cancel is kept longer than the Worker keeps SOS frames (72 h) plus the clock window, then pruned', () => {
    expect(SOS_CANCEL_KEEP_MS).toBeGreaterThanOrEqual((72 + 24) * 3_600_000);
    useMeshLinkStore.getState().cancelIncomingSos('old', ALPHA, NOW);
    useMeshLinkStore.getState().cancelIncomingSos('new', ALPHA, NOW + SOS_CANCEL_KEEP_MS + 1);
    expect(Object.keys(useMeshLinkStore.getState().cancelledSos)).toEqual([`${ALPHA}:new`]);
  });
});

describe("'last update' is the sender's time, not the receive time", () => {
  it('a replayed SOS repeat stamped 35 min ago reads 35 min ago, never 0 s', () => {
    expect(sosUpdatedAt(NOW - 35 * 60_000, NOW - 40 * 60_000, NOW)).toBe(NOW - 35 * 60_000);
  });

  it('a sender clock ahead of ours is clamped to now; a stamp before the start is raised to the start', () => {
    expect(sosUpdatedAt(NOW + 90_000, NOW - 60_000, NOW)).toBe(NOW);
    expect(sosUpdatedAt(NOW - 10 * 60_000, NOW - 60_000, NOW)).toBe(NOW - 60_000);
    expect(sosUpdatedAt(Number.NaN, NOW - 60_000, NOW)).toBe(NOW - 60_000);
  });

  const bridge = fs.readFileSync(path.join(__dirname, '../src/engines/P2PMeshBridge.ts'), 'utf8');
  const overlay = fs.readFileSync(path.join(__dirname, '../src/components/mesh/SosAlertOverlay.tsx'), 'utf8');

  it('the engine applies a cancel with its sender and checks it before an SOS frame opens an alert', () => {
    expect(bridge).toMatch(/link\.cancelIncomingSos\(body\.id, from, now\)/);
    const sosCase = bridge.slice(bridge.indexOf("case 'sos': {"), bridge.indexOf("case 'ping':"));
    expect(sosCase).toMatch(/if \(link\.isSosCancelled\(body\.id, from\)\)/);
    expect(sosCase.indexOf('isSosCancelled')).toBeLessThan(sosCase.indexOf('upsertIncomingSos'));
    expect(sosCase).toMatch(/updatedMs: sosUpdatedAt\(env\.timestampMs, body\.startedMs, now\)/);
  });

  it('the full-screen alert shows the sender time as last update and orders alerts by it', () => {
    expect(overlay).toMatch(/formatAgo\(Date\.now\(\) - \(active\.updatedMs \?\? active\.receivedMs\), strings\)/);
    expect(overlay).not.toMatch(/formatAgo\(Date\.now\(\) - active\.receivedMs, strings\)/);
  });
});
