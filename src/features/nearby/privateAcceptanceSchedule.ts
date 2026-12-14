import type { PendingAck } from './useFriendChatStore';

const SPACING_MS = 900;
const MAX_PER_MINUTE = 18;
const LINK_WAKE_GAP_MS = 750;
const LINK_WAKE_COOLDOWN_MS = 10_000;
const RETRY_DELAYS_MS = [1_500, 5_500, 10_000, 20_000, 30_000];

/** Earliest accelerated attempt that still observes both per-request link-wake limits. */
export function earliestPrivateAcceptanceWake(ack: PendingAck, now: number): number {
  return Math.max(now, (ack.lastAt ?? -Infinity) + LINK_WAKE_GAP_MS,
    (ack.lastWakeAt ?? -Infinity) + LINK_WAKE_COOLDOWN_MS);
}

export function duePrivateAcceptance(ack: PendingAck, now: number, linkUp: boolean): boolean {
  return !!ack.replyKey && !!ack.q && now <= ack.until &&
    (ack.nextAt <= now || (linkUp && earliestPrivateAcceptanceWake(ack, now) <= now));
}

export function nextPrivateAcceptance(ack: PendingAck, now: number, handedOff: boolean, linkWake = false): PendingAck {
  const tries = (ack.tries ?? 0) + Number(handedOff);
  const misses = handedOff ? 0 : (ack.misses ?? 0) + 1;
  const backoff = handedOff ? (RETRY_DELAYS_MS[tries - 1] ?? (tries < 30 ? 30_000 : tries < 60 ? 120_000 : 600_000)) :
    Math.min(60_000, 750 * 2 ** Math.min(7, misses - 1));
  // The persisted random request id separates retries across peers and across process restarts.
  const nonce = Number.parseInt(ack.q?.slice(0, 6) ?? '', 16) || 0;
  return { ...ack, ...(linkWake ? { lastWakeAt: now } : {}), lastAt: now, tries, misses, nextAt: now + backoff + ((nonce ^ (Math.imul(tries + misses, 0x45d9f3b) >>> 0)) >>> 0) % 1_021 };
}

/** Bounds actual local scheduling even when many accepted requests share one radio. */
export class PrivateAcceptanceBudget {
  private sends: number[] = [];

  availableAt(now: number): number {
    this.sends = this.sends.filter(at => at <= now && now - at < 60_000);
    const spaced = (this.sends[this.sends.length - 1] ?? -Infinity) + SPACING_MS;
    return this.sends.length < MAX_PER_MINUTE ? spaced : this.sends[0]! + 60_000;
  }

  take(now: number): boolean {
    if (now < this.availableAt(now)) return false;
    this.sends.push(now);
    return true;
  }
}
