/**
 * B3.4 policy fixes, item S1 (SDK documentation/research-integration/gemini-2026-12-03/05_CORRECTIONS_AUDIT.md, S1/D17):
 * an SOS cancel is remembered keyed by the cancel's sender AND the SOS id ('from:id'), never by the id alone.
 *
 * Before: `cancelledSos` was keyed by the SOS id and the first cancel heard for an id took the slot. A cancel from
 * another member (anyone holding the group key can produce one) arriving first therefore blocked the genuine sender's
 * cancel from being remembered, so after a restart the backlog replay re-opened the genuinely cancelled SOS. Persisted
 * entries of the older shape (id -> { memberId }) are migrated to 'memberId:id', so they never suppress another
 * member's SOS after the upgrade.
 */
import { useMeshLinkStore, type IncomingSos } from '@/store/useMeshLinkStore';

const NOW = 1_796_289_000_000;
const ALPHA = 49768;
const OTHER = 27557;

function sos(id: string, memberId = ALPHA): IncomingSos {
  return { id, name: 'HJ_Alpha', memberId, seq: 0, startedMs: NOW - 60_000, battery: 80, receivedMs: NOW, updatedMs: NOW - 5_000, hops: 1, dismissed: false };
}

type PersistApi = { persist: { getOptions: () => { version?: number; migrate?: (s: unknown, v: number) => unknown; partialize: (s: unknown) => Record<string, unknown> } } };
const persistOpts = () => (useMeshLinkStore as unknown as PersistApi).persist.getOptions();

beforeEach(() => {
  useMeshLinkStore.setState({ incomingSos: {}, cancelledSos: {}, members: {}, outbox: [], outboxGroupId: 'G1', outboxByGroup: {} } as never);
});

describe('S1: an SOS cancel is remembered per sender and SOS id', () => {
  it("another member's cancel heard first does not stop the genuine sender's cancel from being remembered", () => {
    const st = useMeshLinkStore.getState();
    st.cancelIncomingSos('sos_x', OTHER, NOW);
    st.cancelIncomingSos('sos_x', ALPHA, NOW + 1);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_x', ALPHA)).toBe(true);
    // A later replay of the genuinely cancelled SOS does not open an alert.
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_x'));
    expect(useMeshLinkStore.getState().incomingSos).toEqual({});
  });

  it("a forged cancel never suppresses the real sender's SOS", () => {
    useMeshLinkStore.getState().cancelIncomingSos('sos_y', OTHER, NOW);
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_y'));
    expect(Object.keys(useMeshLinkStore.getState().incomingSos)).toEqual(['sos_y']);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_y', ALPHA)).toBe(false);
  });

  it("the persisted map is keyed 'from:id'", () => {
    useMeshLinkStore.getState().cancelIncomingSos('sos_z', ALPHA, NOW);
    expect(Object.keys(persistOpts().partialize(useMeshLinkStore.getState()).cancelledSos as object)).toEqual([`${ALPHA}:sos_z`]);
  });

  it('older persisted id-only keys migrate to from:id and never suppress another member with the same id', () => {
    const o = persistOpts();
    expect(o.version).toBeGreaterThanOrEqual(1);
    const migrated = o.migrate!({ outbox: [], deliveries: { d1: { x: 1 } }, cancelledSos: { sos_old: { memberId: OTHER, atMs: NOW } } }, 0) as Record<string, unknown>;
    expect(migrated.cancelledSos).toEqual({ [`${OTHER}:sos_old`]: { memberId: OTHER, atMs: NOW } });
    // Everything else saved is kept as it was.
    expect(migrated.deliveries).toEqual({ d1: { x: 1 } });
    useMeshLinkStore.setState({ cancelledSos: migrated.cancelledSos } as never);
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_old', ALPHA));
    expect(Object.keys(useMeshLinkStore.getState().incomingSos)).toEqual(['sos_old']);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_old', OTHER)).toBe(true);
  });

  it('an id-only entry still in memory (not yet migrated) is honoured only for its own sender', () => {
    useMeshLinkStore.setState({ cancelledSos: { sos_legacy: { memberId: OTHER, atMs: NOW } } } as never);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_legacy', OTHER)).toBe(true);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_legacy', ALPHA)).toBe(false);
    useMeshLinkStore.getState().cancelIncomingSos('other', ALPHA, NOW);
    expect(Object.keys(useMeshLinkStore.getState().cancelledSos).sort()).toEqual([`${ALPHA}:other`, `${OTHER}:sos_legacy`].sort());
  });
});

/**
 * Review of S1 (low): the map is capped (200) with oldest-first eviction, so any group-key holder could send 200
 * cancels for made-up ids, evict the SOS sender's genuine cancel, and a later backlog replay would reopen a genuinely
 * cancelled SOS. Eviction now removes cancels that never matched an SOS this phone saw first, from the sender holding
 * the most of them, and the cancel of an SOS this phone saw last.
 */
describe('S1 review: a flood of cancels for made-up ids never evicts a genuine cancel', () => {
  const flood = (from: (i: number) => number, n = 200) => {
    for (let i = 0; i < n; i += 1) useMeshLinkStore.getState().cancelIncomingSos(`fake_${i}`, from(i), NOW + 10 + i);
  };

  it('the cancel of an SOS this phone showed survives 200 newer cancels from another member', () => {
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_x'));
    useMeshLinkStore.getState().cancelIncomingSos('sos_x', ALPHA, NOW);
    flood(() => OTHER);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_x', ALPHA)).toBe(true);
    expect(Object.keys(useMeshLinkStore.getState().cancelledSos).length).toBeLessThanOrEqual(200);
    // After a restart the unordered replay delivers SOS X again: no alert.
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_x'));
    expect(useMeshLinkStore.getState().incomingSos).toEqual({});
  });

  it('it also survives 200 cancels spread over 200 made-up senders', () => {
    useMeshLinkStore.getState().upsertIncomingSos(sos('sos_x'));
    useMeshLinkStore.getState().cancelIncomingSos('sos_x', ALPHA, NOW);
    flood((i) => 70_000 + i);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_x', ALPHA)).toBe(true);
    expect(Object.keys(useMeshLinkStore.getState().cancelledSos).length).toBeLessThanOrEqual(200);
  });

  it('a cancel heard before its SOS survives a flood from one other member, and counts as shown once the SOS is suppressed', () => {
    useMeshLinkStore.getState().cancelIncomingSos('sos_early', ALPHA, NOW);
    flood(() => OTHER);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_early', ALPHA)).toBe(true);
    useMeshLinkStore.getState().noteCancelledSosHeard('sos_early', ALPHA);
    flood((i) => 70_000 + i);
    expect(useMeshLinkStore.getState().isSosCancelled('sos_early', ALPHA)).toBe(true);
  });

  it('the engine marks a suppressed SOS as heard', () => {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const src = require('fs').readFileSync(require('path').join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8') as string;
    expect(src).toMatch(/if \(link\.isSosCancelled\(body\.id, from\)\) \{\s*link\.noteCancelledSosHeard\(body\.id, from\);/);
  });
});
