/**
 * 1.4.0 / 11.9.0: pure mirror of the native connection rules in UmrahP2PBridgeModule.kt (the Kotlin side is checked
 * against these constants by __tests__/connectPolicy140.test.ts). Found phones must always become links:
 *  - collision tie-break: the lower member id asks first, names decide when an id is unknown or equal;
 *  - Nearby retries never stop (capped exponential back-off), a request that never resolves expires after 30 s;
 *  - BLE: the designated side connects at once, the other side joins in after a grace period (one-way scans).
 */
export const NEARBY_FALLBACK_MS = 8_000;
export const NEARBY_RETRY_MAX_MS = 60_000;
export const NEARBY_PENDING_STALE_MS = 30_000;
export const BLE_FALLBACK_INITIATE_MS = 12_000;

export function nearbyShouldAskFirst(localId: number, localName: string, remoteId: number, remoteName: string): boolean {
  if (localId !== 0 && remoteId !== 0 && localId !== remoteId) return localId < remoteId;
  return localName < remoteName;
}

/** Back-off before the n-th retry (n >= 1), without the 0–1 s jitter the native side adds. */
export function nearbyRetryDelayMs(n: number): number {
  return Math.min(NEARBY_RETRY_MAX_MS, 1_500 * 2 ** Math.min(Math.max(1, n), 5));
}

export function nearbyPendingExpired(sinceMs: number | undefined, nowMs: number): boolean {
  return sinceMs === undefined || nowMs - sinceMs >= NEARBY_PENDING_STALE_MS;
}

export function bleShouldInitiate(
  localId: number,
  remoteId: number,
  designatedByHash: boolean,
  firstSeenMs: number,
  nowMs: number,
): boolean {
  const designated = localId !== 0 && remoteId !== 0 && localId !== remoteId ? localId < remoteId : designatedByHash;
  return designated || nowMs - firstSeenMs > BLE_FALLBACK_INITIATE_MS;
}
