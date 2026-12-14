import { DtnRelayCache, DTN_TTL_MS, MAILBOX_MAX_FRAMES, MAILBOX_TTL_MS, MAX_DTN_FRAMES } from '../src/mesh/DtnRelayCache';
import type { WireFrame } from '../src/mesh/MeshProtocol';

const frame = (id: string, ch: WireFrame['ch'] = 'chat'): WireFrame =>
  ({ v: 2, id, o: 1, ttl: 4, ch, env: { ciphertextBase64: 'AAAA', signatureHex: 'aa', timestampMs: 1 } as never }) as unknown as WireFrame;

describe('Group mailbox mode (DtnRelayCache)', () => {
  it('normal mode: 20 min TTL and 60 frames', () => {
    const c = new DtnRelayCache();
    const t0 = 1_000_000;
    for (let i = 0; i < 80; i++) c.add(frame(`f${i}`), false, t0 + i);
    expect(c.due(t0 + 100, 500).length).toBeLessThanOrEqual(MAX_DTN_FRAMES);
    expect(c.due(t0 + DTN_TTL_MS + 1000, 500)).toHaveLength(0);
  });

  it('mailbox mode: keeps up to 300 frames for 12 h and hands a returning member exactly what it missed', () => {
    const c = new DtnRelayCache();
    c.setMailboxMode(true);
    const t0 = 1_000_000;
    for (let i = 0; i < 120; i++) c.add(frame(`m${i}`), false, t0 + i);
    const later = t0 + 3 * 3600_000; // 3 h on: normal mode would have dropped everything
    const first = c.due(later, 200, 'returning-phone');
    expect(first.length).toBeGreaterThan(0);
    for (const it of first) c.markFlushed(it.frame.id, later, 'returning-phone');
    const again = c.due(later + 1000, 200, 'returning-phone');
    const seen = new Set(first.map((x) => x.frame.id));
    for (const it of again) expect(seen.has(it.frame.id)).toBe(false); // never twice to the same phone
    expect(c.due(t0 + MAILBOX_TTL_MS + 1000, 500)).toHaveLength(0); // limited in time
    expect(MAILBOX_TTL_MS).toBeLessThan(24 * 3600_000); // below the envelope clock window
  });

  it('mailbox mode is size-limited and own SOS is still never evicted', () => {
    const c = new DtnRelayCache();
    c.setMailboxMode(true);
    const t0 = 1_000_000;
    c.add(frame('sos1', 'sos'), false, t0);
    for (let i = 0; i < MAILBOX_MAX_FRAMES + 50; i++) c.add(frame(`x${i}`), false, t0 + 1 + i);
    const ids = new Set(c.due(t0 + 10_000, 1000).map((x) => x.frame.id));
    expect(ids.has('sos1')).toBe(true);
    expect(ids.size).toBeLessThanOrEqual(MAILBOX_MAX_FRAMES);
  });

  it('switching mailbox mode off lets entries expire under the normal rules', () => {
    const c = new DtnRelayCache();
    c.setMailboxMode(true);
    c.add(frame('keep'), false, 1_000_000);
    c.setMailboxMode(false);
    expect(c.due(1_000_000 + DTN_TTL_MS + 1000, 10)).toHaveLength(0);
  });
});
