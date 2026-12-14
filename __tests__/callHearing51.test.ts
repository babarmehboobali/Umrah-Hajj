/**
 * Port of RoamMesh 5.1 (GAP_ANALYSIS P4): a malformed or future "last heard" time must not offer an in-app call.
 * Fails on the previous `now - lastHeardMs > 30_000` check (false for NaN and for any future time).
 */
import { callOptions, validCallHearing } from '@/mesh/CallProtocol';
import { LIVE_TRANSPORTS } from '@/mesh/LivePtt';

const base = { now: 100_000, fastTransports: LIVE_TRANSPORTS, nativeAvailable: true, sharedPhone: null, hasCellular: false };

describe('validCallHearing / callOptions (port of RoamMesh 5.1)', () => {
  it('a fresh, past hearing on a fast link still offers the in-app call', () => {
    expect(validCallHearing(100_000, 99_000)).toBe(true);
    expect(validCallHearing(100_000, 70_000)).toBe(true);
    expect(callOptions({ ...base, peer: { transport: 'nearby', lastHeardMs: 99_000 } }).inApp).toBe('ok');
  });

  it('NaN, infinite, negative or future hearing times are out of range, never "ok"', () => {
    for (const last of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY, -1, 100_001, 5_000_000]) {
      expect(validCallHearing(100_000, last)).toBe(false);
      expect(callOptions({ ...base, peer: { transport: 'nearby', lastHeardMs: last } }).inApp).toBe('out_of_range');
    }
    expect(validCallHearing(Number.NaN, 1)).toBe(false);
  });

  it('older than 30 s is out of range (unchanged)', () => {
    expect(validCallHearing(100_000, 69_999)).toBe(false);
    expect(callOptions({ ...base, peer: { transport: 'nearby', lastHeardMs: 69_999 } }).inApp).toBe('out_of_range');
  });
});
