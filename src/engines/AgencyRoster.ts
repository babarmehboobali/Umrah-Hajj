/**
 * v11.1 Agency / Mutawwif dashboard — PURE roster logic (unit-tested, no React Native imports).
 * Works for any roster size; the screen virtualises the list with FlatList.
 */
import type { ProximityZone, RadarPeer } from '@/types';

export type RosterRole = RadarPeer['role'];
export type RosterPeer = Pick<
  RadarPeer,
  'memberId' | 'displayName' | 'role' | 'proximityZone' | 'distanceMeters' | 'batteryPct' | 'lastGateId' | 'lastSeenMs'
>;

/** Roll-call answers older than this no longer count as "checked in" (unless after the last roll call). */
export const ROLL_CALL_FRESH_MS = 15 * 60 * 1000;

const ZONE_PRIORITY: Record<ProximityZone, number> = { signal_lost: 0, drifting: 1, nearby: 2, with_you: 3 };

export function formatHurId(memberId: string | number): string {
  const clean = String(memberId).replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  if (clean.startsWith('HUR')) return clean;
  return `HUR-${clean.slice(0, 6) || '000000'}`;
}

/** Elderly first, then the members most at risk (signal lost → drifting → nearby → with you), then by name. */
export function sortRosterPeers<T extends RosterPeer>(peers: T[]): T[] {
  return [...peers].sort((a, b) => {
    if (a.role === 'elderly' && b.role !== 'elderly') return -1;
    if (b.role === 'elderly' && a.role !== 'elderly') return 1;
    const z = (ZONE_PRIORITY[a.proximityZone] ?? 4) - (ZONE_PRIORITY[b.proximityZone] ?? 4);
    if (z !== 0) return z;
    return a.displayName.localeCompare(b.displayName);
  });
}

export function isCheckedIn(p: RosterPeer, lastRollCallAt: number | null, now: number): boolean {
  const lastSeen = typeof p.lastSeenMs === 'number' ? p.lastSeenMs : 0;
  if (lastRollCallAt !== null && lastSeen >= lastRollCallAt) return true;
  return lastSeen > 0 && now - lastSeen <= ROLL_CALL_FRESH_MS && p.proximityZone !== 'signal_lost';
}

export interface RosterCounts {
  total: number;
  with_you: number;
  nearby: number;
  drifting: number;
  signal_lost: number;
  elderly: number;
  checkedIn: number;
  completionPct: number;
}

export function countRoster(peers: RosterPeer[], lastRollCallAt: number | null, now: number): RosterCounts {
  const c: RosterCounts = { total: peers.length, with_you: 0, nearby: 0, drifting: 0, signal_lost: 0, elderly: 0, checkedIn: 0, completionPct: 0 };
  for (const p of peers) {
    if (p.proximityZone in ZONE_PRIORITY) c[p.proximityZone] += 1;
    if (p.role === 'elderly') c.elderly += 1;
    if (isCheckedIn(p, lastRollCallAt, now)) c.checkedIn += 1;
  }
  c.completionPct = c.total > 0 ? Math.round((c.checkedIn / c.total) * 100) : 0;
  return c;
}

export function filterRosterPeers<T extends RosterPeer>(
  peers: T[],
  query: string,
  zone: 'all' | ProximityZone,
  role: 'all' | RosterRole
): T[] {
  const q = query.trim().toLowerCase();
  return peers.filter((p) => {
    if (zone !== 'all' && p.proximityZone !== zone) return false;
    if (role !== 'all' && p.role !== role) return false;
    if (!q) return true;
    return (
      p.displayName.toLowerCase().includes(q) ||
      String(p.memberId).toLowerCase().includes(q) ||
      formatHurId(p.memberId).toLowerCase().includes(q)
    );
  });
}

/** Plain-text roster report for the share sheet (kept in English so agencies can file it as a record). */
export function buildRosterSummary(args: {
  groupName?: string;
  hotelName?: string;
  meetingPoint?: string;
  peers: RosterPeer[];
  counts: RosterCounts;
  generatedAtIso: string;
}): string {
  const title = args.groupName || 'Hajj & Umrah Group';
  const c = args.counts;
  const lines = [
    `=== ${title} • Agency Roster Summary ===`,
    `Generated: ${args.generatedAtIso}`,
    `Total Roster: ${c.total} | Checked-In: ${c.checkedIn}/${c.total} (${c.completionPct}%)`,
    `Zones -> With You: ${c.with_you}, Nearby: ${c.nearby}, Drifting: ${c.drifting}, Signal Lost: ${c.signal_lost}`,
    `Elderly Priority Members: ${c.elderly}`,
    args.hotelName ? `Hotel: ${args.hotelName}` : '',
    args.meetingPoint ? `Meeting Point: ${args.meetingPoint}` : '',
    '',
    '--- Members ---',
    ...args.peers.map(
      (p, idx) =>
        `${idx + 1}. ${p.displayName} [${formatHurId(p.memberId)}] | Role: ${p.role} | Zone: ${p.proximityZone} (${p.distanceMeters}m) | Batt: ${p.batteryPct}% | Gate: ${p.lastGateId || '-'}`
    ),
  ];
  return lines.filter(Boolean).join('\n');
}
