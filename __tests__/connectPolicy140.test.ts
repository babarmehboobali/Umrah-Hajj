import * as fs from 'fs';
import * as path from 'path';
import {
  BLE_FALLBACK_INITIATE_MS,
  NEARBY_PENDING_STALE_MS,
  NEARBY_RETRY_MAX_MS,
  bleShouldInitiate,
  nearbyPendingExpired,
  nearbyRetryDelayMs,
  nearbyShouldAskFirst,
} from '@/mesh/connectPolicy';

const kt = fs.readFileSync(
  path.join(__dirname, '..', 'modules', 'umrah-p2p-bridge', 'android', 'src', 'main', 'java', 'com', 'smartpathapps', 'umrahp2p', 'UmrahP2PBridgeModule.kt'),
  'utf8',
);

describe('Nearby / BLE connect rules (found phones must connect)', () => {
  test('exactly one of two phones asks first, for any pair of ids and names', () => {
    const ids = [0, 1000, 1000, 52000];
    const names = ['pa1#1000', 'pb2#1000', 'pc3#52000', 'pa1#0', 'same#0', 'same#0'];
    for (const a of ids) for (const b of ids) for (const an of names) for (const bn of names) {
      const x = nearbyShouldAskFirst(a, an, b, bn);
      const y = nearbyShouldAskFirst(b, bn, a, an);
      if (a !== 0 && b !== 0 && a !== b) expect(x).not.toBe(y);
      else if (an !== bn) expect(x).not.toBe(y); // ids unknown/equal: names decide
      else { expect(x).toBe(false); expect(y).toBe(false); } // identical: both use the delayed fallback
    }
  });
  test('retry never stops: capped exponential back-off, then every 60 s forever', () => {
    expect(nearbyRetryDelayMs(1)).toBe(3_000);
    expect(nearbyRetryDelayMs(3)).toBe(12_000);
    expect(nearbyRetryDelayMs(5)).toBe(48_000);
    for (const n of [6, 7, 50, 5000]) expect(nearbyRetryDelayMs(n)).toBeLessThanOrEqual(NEARBY_RETRY_MAX_MS);
    expect(nearbyRetryDelayMs(60)).toBe(nearbyRetryDelayMs(6));
  });
  test('a request that never resolved stops blocking the endpoint after 30 s', () => {
    expect(nearbyPendingExpired(undefined, 5)).toBe(true);
    expect(nearbyPendingExpired(1000, 1000 + NEARBY_PENDING_STALE_MS - 1)).toBe(false);
    expect(nearbyPendingExpired(1000, 1000 + NEARBY_PENDING_STALE_MS)).toBe(true);
  });
  test('BLE: the designated phone connects at once, the other joins in after the grace period (one-way scan)', () => {
    expect(bleShouldInitiate(1000, 2000, false, 0, 0)).toBe(true);
    expect(bleShouldInitiate(2000, 1000, true, 0, 0)).toBe(false);
    expect(bleShouldInitiate(2000, 1000, true, 0, BLE_FALLBACK_INITIATE_MS + 1)).toBe(true);
    expect(bleShouldInitiate(0, 1000, true, 0, 0)).toBe(true); // an unknown own id no longer disables BLE links
  });
  test('the Kotlin module carries the same rules', () => {
    expect(kt).toMatch(/internal fun nearbyShouldAskFirst\(/);
    expect(kt).toMatch(/NEARBY_RETRY_MAX_MS = 60_000L/);
    expect(kt).toMatch(/NEARBY_PENDING_STALE_MS = 30_000L/);
    expect(kt).toMatch(/BLE_FALLBACK_INITIATE_MS = 12_000L/);
    expect(kt).not.toMatch(/if \(n > 6\) return/); // the old "give up after 6 tries"
    expect(kt).not.toMatch(/if \(localMemberId == 0\) return/); // the old "BLE never connects without an id"
    expect(kt).toMatch(/STATUS_ALREADY_CONNECTED_TO_ENDPOINT\) \{\s*retireUnownedNearby\(endpointId/);
    expect(kt).toMatch(/for \(ep in discoveredEndpoints\.keys\.toList\(\)\)/); // every found phone, not only the first
  });
});
