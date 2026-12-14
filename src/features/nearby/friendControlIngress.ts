import { parseFriendBody, isRequestId } from './nearbyFriendsPolicy';

/** Granted only by the local bridge, never read from a packet. A callback charges actual inner overflow once. */
export type ControlReservation = true | (() => boolean) | { requestId: string };

/** This budget buys inspection, never authentication, forwarding or friendship. */
export const FRIEND_CONTROL_LIMIT = {
  perLink5s: 6, global5s: 18, perLinkMinute: 18, globalMinute: 54,
  maxCiphertextBase64: 16384,
} as const;

type Charge = {link: string; at: number; reply: boolean; continuation?: string};
const REPLY_RESERVE = { perLink5s: 2, global5s: 6, perLinkMinute: 6, globalMinute: 18 };
// Both classes draw from the same hard limits. Protect service for anonymous bootstrap in both windows.
const OUTER_ORDINARY = { short: 6, minute: 18 };
const OUTER_CONTINUATION = { short: 12, minute: 36, perKeyShort: 2, perKeyMinute: 6 };

class ControlWindow {
  private charges: Charge[] = [];

  available(neighbour: string | undefined, now: number): boolean {
    const link = neighbour || '?';
    const recent = this.charges.filter(x=>x.at <= now && now - x.at < 60_000);
    return !this.full(recent.filter(x=>now-x.at<5_000),link,FRIEND_CONTROL_LIMIT.perLink5s,FRIEND_CONTROL_LIMIT.global5s) &&
      !this.full(recent,link,FRIEND_CONTROL_LIMIT.perLinkMinute,FRIEND_CONTROL_LIMIT.globalMinute);
  }

  spend(neighbour: string | undefined, now: number, reply: boolean, protect: boolean,
      continuation?: string, reserved = 0): boolean {
    const link = neighbour || '?'; // Never partition work on claimed sender or recipient IDs.
    this.charges = this.charges.filter(x => x.at <= now && now - x.at < 60_000);
    const short = this.charges.filter(x => now - x.at < 5_000);
    if (this.full(short,link,FRIEND_CONTROL_LIMIT.perLink5s,FRIEND_CONTROL_LIMIT.global5s) ||
        this.full(this.charges,link,FRIEND_CONTROL_LIMIT.perLinkMinute,FRIEND_CONTROL_LIMIT.globalMinute)) return false;
    if (protect && !reply &&
        (this.full(short.filter(x => !x.reply),link, FRIEND_CONTROL_LIMIT.perLink5s - REPLY_RESERVE.perLink5s,
          FRIEND_CONTROL_LIMIT.global5s - REPLY_RESERVE.global5s) ||
         this.full(this.charges.filter(x => !x.reply),link, FRIEND_CONTROL_LIMIT.perLinkMinute - REPLY_RESERVE.perLinkMinute,
          FRIEND_CONTROL_LIMIT.globalMinute - REPLY_RESERVE.globalMinute))) return false;
    if (continuation) {
      if (this.continuationFull(short,continuation,OUTER_CONTINUATION.short,OUTER_CONTINUATION.perKeyShort) ||
          this.continuationFull(this.charges,continuation,OUTER_CONTINUATION.minute,OUTER_CONTINUATION.perKeyMinute)) return false;
    } else if (reserved > 0) {
      const ordinaryShort = Math.max(OUTER_ORDINARY.short, FRIEND_CONTROL_LIMIT.global5s - reserved);
      const ordinaryMinute = Math.max(OUTER_ORDINARY.minute, FRIEND_CONTROL_LIMIT.globalMinute - 3 * reserved);
      if (short.filter(x => !x.continuation).length >= ordinaryShort ||
          this.charges.filter(x => !x.continuation).length >= ordinaryMinute) return false;
    }
    this.charges.push({link,at:now,reply,continuation});
    return true;
  }

  private continuationFull(entries: Charge[], key: string, globalMax: number, keyMax: number): boolean {
    return entries.filter(x => x.continuation !== undefined).length >= globalMax ||
      entries.filter(x => x.continuation === key).length >= keyMax;
  }

  private full(entries: Charge[], link: string, peerMax: number, globalMax: number): boolean {
    return entries.length >= globalMax || entries.filter(x => x.link === link).length >= peerMax;
  }
}

export class FriendControlIngress {
  // Coarse wire hints reveal no stage. Outer inspections and opened-control handling each retain
  // the existing hard windows. Rejects spend neither a peer nor a global slot at this stage.
  private readonly outer = new ControlWindow();
  private readonly opened = new ControlWindow();
  // A malformed tag can never require unbounded MAC work, even if it also fails ordinary admission.
  private readonly tagChecks = new ControlWindow();

  mayInspect(neighbour: string | undefined, now: number): boolean {
    return this.outer.available(neighbour,now);
  }

  authorizeTagCheck(neighbour: string | undefined, now: number): boolean {
    return this.tagChecks.spend(neighbour,now,false,false);
  }

  inspect(neighbour: string | undefined, now: number, reserved = 0): boolean {
    return this.outer.spend(neighbour,now,false,false,undefined,reserved);
  }

  inspectContinuation(neighbour: string | undefined, now: number, endpointKey: string): boolean {
    // The pinned endpoint key shares the continuation limit across rediscovery and link replacement.
    return this.outer.spend(neighbour,now,false,false,endpointKey);
  }

  admit(neighbour: string | undefined, now: number, control: object, waitingForReply: boolean): boolean {
    const body = control as Record<string, unknown>;
    const reply = body.frBox === 'reply' || (body.frBox === undefined && (body.fr === 'ack' || isClearStorageReceipt(body)));
    return this.opened.spend(neighbour,now,reply,waitingForReply);
  }
}

function isClearStorageReceipt(body: Record<string, unknown>): body is { pub: 1; frStored: 1; q: string; sig: string } {
  return body.pub === 1 && body.frStored === 1 && isRequestId(body.q) &&
    typeof body.sig === 'string' && /^[0-9a-f]{128}$/.test(body.sig);
}

/** Reconstruct only control fields. An untrusted hybrid packet cannot reach a media, room, or DM handler. */
export function provisionalControl(raw: unknown, ownNearbyId?: number): object | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const b = raw as Record<string, unknown>;
  if (b.pub !== 1) return null;
  if (b.frBox === 'request' || b.frBox === 'reply') {
    const s = b.s as Record<string, unknown> | null;
    if (typeof b.epk !== 'string' || !/^[0-9a-f]{64}$/.test(b.epk) || !s || s.v !== 2 ||
        typeof s.n !== 'string' || s.n.length !== 16 || typeof s.m !== 'string' || s.m.length !== 24 ||
        typeof s.c !== 'string' || s.c.length === 0 || s.c.length > 12000) return null;
    return { pub: 1, frBox: b.frBox, epk: b.epk, s: { v: 2, n: s.n, m: s.m, c: s.c } };
  }
  if (isClearStorageReceipt(b)) {
    return { pub: 1, frStored: 1, q: b.q, sig: b.sig };
  }
  const friend = parseFriendBody(raw);
  if (!friend || !friend.pkt.startsWith('HUR_FR1:') ||
      (friend.fr === 'req' && ownNearbyId !== undefined && friend.to !== ownNearbyId)) return null;
  // Keep all proof fields so a malformed binding can never become an acceptable unsigned fallback.
  return { ...friend, ...(b.binding !== undefined ? { binding: b.binding } : {}),
    ...(b.approval !== undefined ? { approval: b.approval } : {}) };
}
