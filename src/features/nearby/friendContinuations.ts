import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, utf8ToBytes } from '@noble/hashes/utils';

const BINDING = /^[0-9a-f]{64}$/;
const TAG = /^[0-9a-f]{24}$/;

/** The nonce makes tags unlinkable between frames. Empty request ID gives ordinary directed controls a cover tag. */
export function friendContinuationTag(binding: string, frameId: string, requestId = '', receiptSignature = ''): string | undefined {
  if (!BINDING.test(binding)) return;
  return bytesToHex(hmac(sha256,hexToBytes(binding),utf8ToBytes('smartpath-nearby-continuation-v1|'+frameId+'|'+requestId+'|'+receiptSignature)).subarray(0,12));
}

function matchesTag(row: FriendContinuation, frameId: string, tag: string): boolean {
  if (!TAG.test(tag)) return false;
  const expected = friendContinuationTag(row.binding,frameId,row.requestId,row.receiptSignature);
  if (!expected) return false;
  let mismatch = 0;
  for (let i=0;i<tag.length;i++) mismatch |= expected.charCodeAt(i) ^ tag.charCodeAt(i);
  return mismatch === 0;
}

const PERMIT_MS = 90_000;
const BOOTSTRAP_MS = 5_000;
const MAX_PERMITS = 64;
const MAX_RESERVED = 12;

export interface FriendContinuation {
  requestId: string;
  endpointKey: string;
  token: string;
  binding: string;
  receiptSignature: string;
}

export type FriendContinuationClaim = {frameId: string; tag?: string; authorizeTag?: () => boolean} | {requestId: string};

type Permit = FriendContinuation & { firstAt: number; until: number; usefulAcceptances: number };

/** Advisory admission state. An entry cannot authenticate a packet or survive this process. */
export class FriendContinuations {
  private readonly byRequest = new Map<string, Permit>();
  private resetGeneration = 0;
  private withdrawnAt = -Infinity;

  generation(): number { return this.resetGeneration; }

  clear(now = Date.now()): void {
    this.withdrawnAt = Math.max(this.withdrawnAt,now);
    this.byRequest.clear();
    this.resetGeneration++;
  }

  mayGrant(createdAt: number): boolean { return createdAt > this.withdrawnAt; }

  /** Called only after verifying a signed receipt for the exact request and current native binding. */
  grant(candidate: FriendContinuation, now: number, receiptAt: number, requestExpiry: number, alreadyAccepted: boolean): void {
    const until = Math.min(requestExpiry,receiptAt+PERMIT_MS);
    if (now < receiptAt || now >= until) return;
    const previous = this.byRequest.get(candidate.requestId);
    if (previous) {
      if (now >= previous.until || previous.endpointKey !== candidate.endpointKey) return;
      if (previous.token !== candidate.token &&
          [...this.byRequest.values()].filter(row => row.token === candidate.token && row.until > now && row.usefulAcceptances < 2).length >= 2) return;
      // A new binding requires fresh proof. Replacement inherits the original deadline and remaining service.
      this.byRequest.set(candidate.requestId,{...previous,...candidate});
      return;
    }
    for (const [id,item] of this.byRequest) if (item.until <= now) this.byRequest.delete(id);
    if (this.byRequest.size >= MAX_PERMITS ||
        [...this.byRequest.values()].filter(row => row.token === candidate.token && row.usefulAcceptances < 2).length >= 2) return;
    this.byRequest.set(candidate.requestId,{
      ...candidate, firstAt:now, until,
      usefulAcceptances:alreadyAccepted ? 1 : 0,
    });
  }

  accepted(requestId: string): void {
    const current = this.byRequest.get(requestId);
    if (current && current.usefulAcceptances < 2) current.usefulAcceptances++;
  }

  lookup(token: string | undefined, now: number, current: (permit: FriendContinuation) => boolean,
      claim?: FriendContinuationClaim): {
    reserved: number; permit?: FriendContinuation;
  } {
    let permit: FriendContinuation | undefined;
    const demand = new Set<string>();
    let authorizedTag: boolean | undefined;
    for (const row of this.byRequest.values()) {
      if (now < row.firstAt || row.until <= now || row.usefulAcceptances >= 2) continue;
      const onToken = row.token === token && !permit;
      const maintainsProtection = demand.size < MAX_RESERVED && now - row.firstAt >= BOOTSTRAP_MS;
      if ((!onToken && !maintainsProtection) || !current(row)) continue;
      if (maintainsProtection) demand.add(row.endpointKey);
      if (onToken && !claim) permit = row;
      else if (onToken && claim && 'requestId' in claim && row.requestId === claim.requestId) permit = row;
      else if (onToken && claim && 'frameId' in claim && claim.tag) {
        authorizedTag ??= claim.authorizeTag?.() ?? true;
        if (authorizedTag && matchesTag(row,claim.frameId,claim.tag)) permit = row;
      }
      if (demand.size === MAX_RESERVED && (!token || permit || authorizedTag === false || (claim && 'frameId' in claim && !claim.tag))) break;
    }
    return {reserved:demand.size,permit};
  }
}
