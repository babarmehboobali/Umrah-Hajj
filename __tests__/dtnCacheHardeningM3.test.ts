/**
 * Relay audit M3 (RELAY_TECHNOLOGY_STATUS_REPORT.md section 6): DtnRelayCache ports RoamMesh's carry-cache hardening.
 * - Evictions are planned first; a frame that still would not fit is rejected and NOTHING queued is destroyed.
 * - Size is measured in UTF-8 bytes, not string length.
 * - A verbatim duplicate never renews the TTL (or spray credits).
 * - canFlush() rechecks an item after awaits; the mesh flush loop uses it before and after the send.
 */
import * as fs from 'fs';
import * as path from 'path';
import { DtnRelayCache, frameBytes } from '@/mesh/DtnRelayCache';
import type { WireFrame } from '@/mesh/MeshProtocol';

const frame = (id: string, ch: WireFrame['ch'] = 'chat', pad = 'AAAA', ttl = 4): WireFrame =>
  ({ v: 2, id, o: 1, ttl, ch, rt: 'rt1', env: { ciphertextBase64: pad, signatureHex: 'aa', timestampMs: 1 } as never }) as unknown as WireFrame;

describe('M3: evict only when the new frame will fit', () => {
  it('an own frame larger than the whole byte budget is rejected and keeps every queued frame', () => {
    const one = frameBytes(frame('a1'));
    const c = new DtnRelayCache(10, 60_000, 1000, 5, one * 3 + 10);
    const t0 = 1_000_000;
    expect(c.add(frame('own1'), false, t0)).toBe(true);
    expect(c.add(frame('own2'), false, t0)).toBe(true);
    expect(c.add(frame('for1'), true, t0)).toBe(true);
    expect(c.size).toBe(3);
    const huge = frame('huge', 'chat', 'B'.repeat(one * 4));
    expect(c.add(huge, false, t0)).toBe(false);
    expect(c.size).toBe(3);
    expect(c.foreignSize).toBe(1);
  });

  it('a foreign frame that cannot fit does not evict other foreign frames first', () => {
    const one = frameBytes(frame('a1'));
    const c = new DtnRelayCache(10, 60_000, 1000, 5, one * 3 + 10);
    const t0 = 1_000_000;
    c.add(frame('for1'), true, t0);
    c.add(frame('for2'), true, t0);
    expect(c.add(frame('bigfor', 'chat', 'C'.repeat(one * 4)), true, t0)).toBe(false);
    expect(c.foreignSize).toBe(2);
  });

  it('an own chat frame never evicts own SOS', () => {
    const c = new DtnRelayCache(2, 60_000, 1000, 5);
    const t0 = 1_000_000;
    c.add(frame('sos1', 'sos'), false, t0);
    c.add(frame('sos2', 'sos'), false, t0);
    expect(c.add(frame('chat1'), false, t0)).toBe(false);
    expect(c.size).toBe(2);
  });
});

describe('M3: size, duplicates and recheck', () => {
  it('measures UTF-8 bytes', () => {
    const ascii = frameBytes(frame('x', 'chat', 'aaaa'));
    const arabic = frameBytes(frame('x', 'chat', 'ببب' + 'a'));
    expect(arabic).toBeGreaterThan(ascii);
  });

  it('a verbatim duplicate with a higher TTL does not renew the stored TTL', () => {
    const c = new DtnRelayCache();
    const t0 = 1_000_000;
    c.add(frame('d1', 'chat', 'AAAA', 2), false, t0);
    expect(c.add(frame('d1', 'chat', 'AAAA', 6), false, t0 + 1)).toBe(true);
    const due = c.due(t0 + 10, 12, null);
    expect(due.find((d) => d.frame.id === 'd1')?.frame.ttl).toBe(2);
  });

  it('canFlush is false for a dropped or replaced frame and true for a fresh due one', () => {
    const c = new DtnRelayCache();
    const t0 = 1_000_000;
    const f = frame('cf1');
    c.add(f, false, t0);
    const item = c.due(t0, 12, null)[0]!;
    expect(c.canFlush(item.frame, t0, null)).toBe(true);
    c.clearForeign();
    c.add(frame('cf2'), true, t0);
    expect(c.canFlush(frame('cf2'), t0, null)).toBe(false); // not the stored instance
  });

  it('the mesh flush loop rechecks with canFlush', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'src/engines/P2PMeshBridge.ts'), 'utf8');
    const body = src.slice(src.indexOf('private async flushDtnRelay('), src.indexOf('private async flushDtnRelay(') + 4000);
    expect(body).toMatch(/if \(!this\.dtnCache\.canFlush\(item\.frame, Date\.now\(\), peerId\)\) continue;/);
    expect(body).toMatch(/scope === this\.dtnScope && this\.dtnCache\.canFlush\(/);
  });
});

describe('L1: the mailbox 12 h TTL is for own-group frames only', () => {
  it('a foreign frame expires after the normal DTN TTL even in mailbox mode; an own frame is kept', () => {
    const { DTN_TTL_MS } = require('@/mesh/DtnRelayCache');
    const c = new DtnRelayCache();
    c.setMailboxMode(true);
    const t0 = 1_000_000;
    c.add(frame('own1'), false, t0);
    c.add(frame('for1'), true, t0);
    const later = t0 + DTN_TTL_MS + 1000;
    const ids = c.due(later, 12, null).map((d) => d.frame.id);
    expect(ids).toContain('own1');
    expect(ids).not.toContain('for1');
    expect(c.foreignSize).toBe(0);
  });
});
