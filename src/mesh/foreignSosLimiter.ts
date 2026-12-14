/**
 * B3.3 item 11 (review finding P2PMeshBridge.ts:2572, owner decision 2026-12-02 "apply authentication, deduplication,
 * rate limits and abuse protection"): SOS priority for OTHER groups' frames.
 *
 * A relay cannot authenticate a foreign SOS. The payload is sealed with a group key this phone does not have, and the
 * outer channel name ('sos') and origin id are plaintext anyone can write. So a foreign frame labelled SOS gets SOS
 * treatment (first in the upload queue and the radio relay queue, exempt from the 'low battery' refusal, and over the
 * internet the separate emergency reserve after the 100 MB allowance) ONLY while it fits:
 *
 *   - a size limit: at most FOREIGN_SOS_MAX_BYTES on the wire (a real SOS, with location and a short note, is about
 *     1.5 KB);
 *   - a per-origin rate: a burst of FOREIGN_SOS_ORIGIN_BURST, then one every FOREIGN_SOS_ORIGIN_REFILL_MS (a real SOS
 *     repeats every 10 s until acked, then every 60 s);
 *   - a global rate over all origins, because the origin id is not authenticated and can be rotated.
 *
 * Anything over a limit is NOT dropped here: it is handled as ordinary volunteer traffic (no priority, counted against
 * the normal 100 MB allowance and the fairness budgets, refused at low battery). Abuse is therefore bounded: at most
 * FOREIGN_SOS_GLOBAL_REFILL frames a minute can jump the queue, and the emergency reserve itself is capped (5 MB/day by
 * default). Consent, Stop All, the 40 % battery minimum and the radio state still apply to every SOS, ours excepted.
 * Own-group SOS is authenticated by the group key and is not limited here.
 */
export const FOREIGN_SOS_MAX_BYTES = 4096;
export const FOREIGN_SOS_ORIGIN_BURST = 6;
export const FOREIGN_SOS_ORIGIN_REFILL_MS = 20_000;
export const FOREIGN_SOS_GLOBAL_BURST = 20;
export const FOREIGN_SOS_GLOBAL_REFILL_MS = 6_000;
const MAX_ORIGINS = 256;

interface Bucket {
  tokens: number;
  at: number;
}

function refill(b: Bucket, burst: number, refillMs: number, now: number): void {
  const elapsed = Math.max(0, now - b.at);
  b.tokens = Math.min(burst, b.tokens + elapsed / refillMs);
  b.at = now;
}

export class ForeignSosLimiter {
  private readonly origins = new Map<string, Bucket>();
  private readonly global: Bucket;

  constructor(now = 0) {
    this.global = { tokens: FOREIGN_SOS_GLOBAL_BURST, at: now };
  }

  /** True when this foreign SOS-labelled frame may have SOS priority and the reserve; consumes one token. */
  admit(origin: string | number, wireBytes: number, now: number): boolean {
    if (!Number.isFinite(wireBytes) || wireBytes <= 0 || wireBytes > FOREIGN_SOS_MAX_BYTES) return false;
    const key = String(origin);
    let b = this.origins.get(key);
    if (!b) {
      if (this.origins.size >= MAX_ORIGINS) {
        const oldest = this.origins.keys().next().value;
        if (oldest !== undefined) this.origins.delete(oldest);
      }
      b = { tokens: FOREIGN_SOS_ORIGIN_BURST, at: now };
      this.origins.set(key, b);
    }
    refill(b, FOREIGN_SOS_ORIGIN_BURST, FOREIGN_SOS_ORIGIN_REFILL_MS, now);
    refill(this.global, FOREIGN_SOS_GLOBAL_BURST, FOREIGN_SOS_GLOBAL_REFILL_MS, now);
    if (b.tokens < 1 || this.global.tokens < 1) return false;
    b.tokens -= 1;
    this.global.tokens -= 1;
    return true;
  }
}
