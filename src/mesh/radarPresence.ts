/**
 * v11.5.0 / v1.1.0: radar presence expiry + tap-to-open hit testing (pure, clock injected for tests).
 *
 * Bug (user report): with nobody in range the radar kept showing a member, because a peer stayed in the store
 * forever after its last beacon. Now a peer not heard for 60 s fades out with "Seen n min ago", and after 3 min it
 * is no longer drawn on the radar at all. The member stays in the friends list, the group roster and chat history.
 */
import type { RadarPeer } from '@/types';

export const PRESENCE_FADE_MS = 60_000;
export const PRESENCE_REMOVE_MS = 3 * 60_000;
/** Opacity for a fading (stale) dot / tag. */
export const FADED_OPACITY = 0.45;
/** Android / Apple minimum touch target (dp). */
export const RADAR_TOUCH_PX = 48;

export type Presence = 'live' | 'fading' | 'gone';

export function presenceOf(lastSeenMs: number | null | undefined, now: number): Presence {
  if (!lastSeenMs || lastSeenMs <= 0) return 'gone';
  const age = now - lastSeenMs;
  if (age < PRESENCE_FADE_MS) return 'live';
  if (age < PRESENCE_REMOVE_MS) return 'fading';
  return 'gone';
}

/** Peers that are still drawn on the radar (live + fading), nearest first is left to the caller. */
export function visibleRadarPeers<T extends Pick<RadarPeer, 'lastSeenMs'>>(peers: readonly T[], now: number): T[] {
  return peers.filter((p) => presenceOf(p.lastSeenMs, now) !== 'gone');
}

/** Peers heard in the last 60 s: what "in range" means for counters and the status strip. */
export function liveRadarPeers<T extends Pick<RadarPeer, 'lastSeenMs'>>(peers: readonly T[], now: number): T[] {
  return peers.filter((p) => presenceOf(p.lastSeenMs, now) === 'live');
}

/** Ids of peers in a store map that should be dropped (not heard for 3 min). */
export function expiredPeerIds(peers: Record<number, Pick<RadarPeer, 'lastSeenMs'>>, now: number): number[] {
  return Object.entries(peers)
    .filter(([, p]) => presenceOf(p.lastSeenMs, now) === 'gone')
    .map(([id]) => Number(id));
}

export interface DotPos {
  memberId: number;
  px: number;
  py: number;
}

/**
 * Members whose dot is under a tap at (x, y). Uses half the touch target as radius so overlapping dots are all
 * returned (nearest first): one hit → open that profile; several → show a picker.
 */
export function radarHitTest(dots: readonly DotPos[], x: number, y: number, radius = RADAR_TOUCH_PX / 2): number[] {
  return dots
    .map((d) => ({ id: d.memberId, d: Math.hypot(d.px - x, d.py - y) }))
    .filter((h) => h.d <= radius)
    .sort((a, b) => a.d - b.d || a.id - b.id)
    .map((h) => h.id);
}
