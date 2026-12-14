/**
 * B3.4 review findings: the DTN carry buffer keeps, with each entry, what decided its relay control at receipt, so the
 * flush and the purge apply the same control later (also after a restart).
 * - emergency: an own-group beacon_relay frame wrapping a member's SOS / stillness beacon (Emergency relay).
 * - sosAdmitted: a foreign SOS label admitted by the foreign SOS limiter (Emergency relay alone; beyond the limiter the
 *   label also needs Offline community relay).
 */
import { DtnRelayCache } from '@/mesh/DtnRelayCache';
import type { WireFrame } from '@/mesh/MeshProtocol';

const frame = (id: string, ch: WireFrame['ch'] = 'chat'): WireFrame =>
  ({ v: 2, id, o: 1, ttl: 1, ch, rt: 'rt1', env: { ciphertextBase64: 'AAAA', signatureHex: 'aa', timestampMs: 1 } as never }) as unknown as WireFrame;

describe('emergency beacon verdict', () => {
  it('is returned by due(), given to dropWhere() and survives serialize / restore', () => {
    const t0 = 1_000_000;
    const c = new DtnRelayCache();
    c.add(frame('sosBeacon', 'beacon_relay'), false, t0, { emergency: true });
    c.add(frame('plainBeacon', 'beacon_relay'), false, t0, { emergency: false });
    const due = c.due(t0, 12);
    expect(due.find((d) => d.frame.id === 'sosBeacon')?.emergency).toBe(true);
    expect(due.find((d) => d.frame.id === 'plainBeacon')?.emergency).toBe(false);
    const seen: Record<string, boolean | undefined> = {};
    c.dropWhere((e) => ((seen[e.frame.id] = e.emergency), false));
    expect(seen).toEqual({ sosBeacon: true, plainBeacon: false });

    const r = new DtnRelayCache();
    expect(r.restore(JSON.parse(JSON.stringify(c.serialize('scope', t0))), 'scope', t0 + 1)).toBe(2);
    expect(r.due(t0 + 1, 12).find((d) => d.frame.id === 'sosBeacon')?.emergency).toBe(true);
  });

  it('an own beacon_relay entry from an older snapshot (no verdict) is not restored; other entries are', () => {
    const t0 = 1_000_000;
    const snap = {
      v: 1,
      scope: 'scope',
      entries: [
        { frame: frame('oldBeacon', 'beacon_relay'), isForeign: false, addedMs: t0, lastFlushedMs: 0, bytes: 10, copiesLeft: 8, sentTo: [] },
        { frame: frame('oldChat', 'chat'), isForeign: false, addedMs: t0, lastFlushedMs: 0, bytes: 10, copiesLeft: 8, sentTo: [] },
      ],
    };
    const r = new DtnRelayCache();
    expect(r.restore(snap, 'scope', t0 + 1)).toBe(1);
    expect(r.copiesLeft('oldBeacon')).toBeUndefined();
    expect(r.copiesLeft('oldChat')).toBe(8);
  });
});

describe('foreign SOS limiter verdict', () => {
  it('is kept per entry, returned by due() and dropWhere(), survives serialize / restore, and is false when absent', () => {
    const t0 = 1_000_000;
    const c = new DtnRelayCache();
    c.add(frame('admitted', 'sos'), true, t0, { sosAdmitted: true });
    c.add(frame('beyond', 'sos'), true, t0, { sosAdmitted: false });
    c.add(frame('unsaid', 'sos_cancel'), true, t0);
    const verdict = (cache: DtnRelayCache, now: number) => Object.fromEntries(cache.due(now, 12).map((d) => [d.frame.id, d.sosAdmitted]));
    expect(verdict(c, t0)).toEqual({ admitted: true, beyond: false, unsaid: false });
    const seen: Record<string, boolean | undefined> = {};
    c.dropWhere((e) => ((seen[e.frame.id] = e.sosAdmitted), false));
    expect(seen).toEqual({ admitted: true, beyond: false, unsaid: false });
    const r = new DtnRelayCache();
    expect(r.restore(JSON.parse(JSON.stringify(c.serialize('scope', t0))), 'scope', t0 + 1)).toBe(3);
    expect(verdict(r, t0 + 1)).toEqual({ admitted: true, beyond: false, unsaid: false });
    // An older snapshot without the verdict restores as not admitted.
    const old = { v: 1, scope: 'scope', entries: [{ frame: frame('oldSos', 'sos'), isForeign: true, addedMs: t0, lastFlushedMs: 0, bytes: 10, copiesLeft: 6, sentTo: [] }] };
    const o = new DtnRelayCache();
    expect(o.restore(old, 'scope', t0 + 1)).toBe(1);
    expect(verdict(o, t0 + 1)).toEqual({ oldSos: false });
  });
});
