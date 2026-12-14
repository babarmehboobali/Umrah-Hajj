import type { FriendLive } from './livePresence';

export interface PresenceStrings {
  friendNearbyNow: string;
  friendViaRelay: string;
  friendLastSeenNearby: string;
  connStatusSecondsAgo: string;
  connStatusMinutesAgo: string;
  connStatusHoursAgo: string;
  /**
   * Step 3 (R5): neutral "last seen {ago}" (step3Strings.friendLastSeen). When given, "last seen nearby" is used only if a
   * radio hearing is the newest one (a stored lastSeenMs within 30 s of it counts: it is written at most every 30 s).
   */
  friendLastSeenAny?: string;
}

const SEEN_STAMP_SLACK_MS = 30_000;

export function agoText(ms: number, s: PresenceStrings): string {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return s.connStatusSecondsAgo.replace('{s}', String(sec));
  const m = Math.round(sec / 60);
  if (m < 60) return s.connStatusMinutesAgo.replace('{m}', String(m));
  const h = Math.round(m / 60);
  if (h < 48) return s.connStatusHoursAgo.replace('{h}', String(h));
  return s.connStatusHoursAgo.replace('{h}', String(Math.round(h / 24) * 24));
}

/** One-line WhatsApp-style presence for a friend: "nearby now" / "online via relay" / "last seen nearby 5 min ago". */
export function friendPresenceLine(live: FriendLive, now: number, s: PresenceStrings): { text: string; tone: 'live' | 'relay' | 'idle' } | null {
  if (live.online) return live.reach === 'direct' ? { text: s.friendNearbyNow, tone: 'live' } : { text: s.friendViaRelay, tone: 'relay' };
  if (live.lastMs > 0) {
    const nearby = s.friendLastSeenAny === undefined || (live.radioLastMs ?? 0) >= live.lastMs - SEEN_STAMP_SLACK_MS;
    const tpl = nearby ? s.friendLastSeenNearby : s.friendLastSeenAny!;
    return { text: tpl.replace('{ago}', agoText(now - live.lastMs, s)), tone: 'idle' };
  }
  return null;
}
