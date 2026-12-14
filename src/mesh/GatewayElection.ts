/**
 * Range: internet-bridge gateway election (phone-only, no hardware).
 * Phones that currently have internet say so in their hello (`gw: 1`). Among the group members heard recently, ONE
 * phone with internet is elected to upload frames it RELAYS for others to our own E2EE bridge Worker, so a crowd of
 * phones with data does not upload every frame N times. The election rotates every epoch (spreads data/battery use)
 * and needs no coordination: every phone computes the same winner from the same member ids.
 * - A phone always uploads its OWN messages itself (LinkRouter fan-out).
 * - SOS is always uploaded by every phone with internet (redundancy beats bandwidth for life-safety).
 * - Relayed uploads are rate limited (token bucket) on top of InternetBridge's own queue and budgets.
 */

export const GATEWAY_FRESH_MS = 90_000;
export const GATEWAY_EPOCH_MS = 10 * 60_000;
export const GATEWAY_MAX_TRACKED = 256;
export const RELAYED_UPLOADS_PER_MIN = 30;

function mix(memberId: number, epoch: number): number {
  // 32-bit integer hash (deterministic on every phone).
  let h = (memberId ^ Math.imul(epoch | 0, 0x9e3779b1)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  return (h ^ (h >>> 16)) >>> 0;
}

export class GatewayElection {
  private gateways = new Map<number, number>();
  private uploads: number[] = [];

  constructor(
    private readonly freshMs = GATEWAY_FRESH_MS,
    private readonly epochMs = GATEWAY_EPOCH_MS,
    private readonly maxRelayedPerMin = RELAYED_UPLOADS_PER_MIN,
  ) {}

  /** From a member's hello: does that phone have a usable internet bridge right now? */
  noteMember(memberId: number, hasInternet: boolean, now: number): void {
    if (!Number.isInteger(memberId) || memberId <= 0) return;
    this.gateways.delete(memberId);
    if (!hasInternet) return;
    this.gateways.set(memberId, now);
    while (this.gateways.size > GATEWAY_MAX_TRACKED) {
      const oldest = this.gateways.keys().next().value;
      if (oldest === undefined) break;
      this.gateways.delete(oldest);
    }
  }

  candidates(selfId: number, selfHasInternet: boolean, now: number): number[] {
    const out: number[] = [];
    for (const [id, ts] of this.gateways) if (now - ts <= this.freshMs && id !== selfId) out.push(id);
    if (selfHasInternet) out.push(selfId);
    return out;
  }

  electedGateway(selfId: number, selfHasInternet: boolean, now: number): number | null {
    const c = this.candidates(selfId, selfHasInternet, now);
    if (c.length === 0) return null;
    const epoch = Math.floor(now / this.epochMs);
    let best = c[0]!;
    let bestH = mix(best, epoch);
    for (const id of c.slice(1)) {
      const h = mix(id, epoch);
      if (h < bestH || (h === bestH && id < best)) {
        best = id;
        bestH = h;
      }
    }
    return best;
  }

  /** Should this phone upload a frame it is RELAYING for someone else? (Own frames never ask.) */
  shouldUploadRelayed(selfId: number, selfHasInternet: boolean, isSos: boolean, now: number): boolean {
    if (!selfHasInternet) return false;
    if (!isSos && this.electedGateway(selfId, true, now) !== selfId) return false;
    const cutoff = now - 60_000;
    while (this.uploads.length > 0 && (this.uploads[0] ?? Infinity) <= cutoff) this.uploads.shift();
    // SOS gets 2x headroom but is still bounded.
    const cap = isSos ? this.maxRelayedPerMin * 2 : this.maxRelayedPerMin;
    if (this.uploads.length >= cap) return false;
    this.uploads.push(now);
    return true;
  }

  get trackedGateways(): number {
    return this.gateways.size;
  }
}
