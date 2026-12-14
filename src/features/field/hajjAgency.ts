/**
 * 11.8.0 Hajj P2 (also usable by RoamMesh groups): agency groups >50 with leader-only channels, meeting waypoints,
 * low-battery roster, compact canned phrases (1-byte code on the wire), range test. Pure, unit-tested; rewritten
 * from the Gemini batch-2 draft (validation added, no unchecked indexing).
 */
export type AgencyChannelId = 'announcements' | 'bus' | 'lost_found' | 'medical' | 'general';
export interface AgencyGroup {
  groupId: string;
  agencyName: string;
  leaderUserIds: string[];
  maxMembers: number;
  channels: { id: AgencyChannelId; leaderOnly: boolean }[];
}
export const AGENCY_MAX_MEMBERS = 250;
export const DEFAULT_AGENCY_CHANNELS: AgencyGroup['channels'] = [
  { id: 'announcements', leaderOnly: true },
  { id: 'bus', leaderOnly: false },
  { id: 'lost_found', leaderOnly: false },
  { id: 'medical', leaderOnly: false },
  { id: 'general', leaderOnly: false },
];
export function canPostToChannel(g: AgencyGroup, ch: AgencyChannelId, userId: string): boolean {
  const c = g.channels.find((x) => x.id === ch);
  if (!c) return false;
  return !c.leaderOnly || g.leaderUserIds.includes(userId);
}
export function canJoinAgency(g: AgencyGroup, currentMembers: number): boolean {
  return currentMembers < Math.min(g.maxMembers, AGENCY_MAX_MEMBERS);
}

export interface MeetingWaypoint {
  id: string;
  title: string;
  zoneCode?: string;
  lat: number;
  lon: number;
  meetAtMs: number;
  createdByUserId: string;
}
export function validateWaypoint(w: unknown, leaders: readonly string[]): MeetingWaypoint | null {
  const x = w as MeetingWaypoint;
  if (!x || typeof x.id !== 'string' || typeof x.title !== 'string' || !x.title.trim() || x.title.length > 80) return null;
  if (!Number.isFinite(x.lat) || !Number.isFinite(x.lon) || Math.abs(x.lat) > 90 || Math.abs(x.lon) > 180) return null;
  if (!Number.isFinite(x.meetAtMs)) return null;
  // Only a group leader may set the meeting point (never a foreign/unknown sender).
  if (!leaders.includes(x.createdByUserId)) return null;
  return x;
}

export interface RosterBattery {
  userId: string;
  displayName: string;
  batteryPct: number;
  charging: boolean;
}
export function lowBatteryPilgrims(r: readonly RosterBattery[], threshold = 20): RosterBattery[] {
  return r.filter((x) => !x.charging && x.batteryPct <= threshold).sort((a, b) => a.batteryPct - b.batteryPct);
}

export const CANNED_PHRASES: Record<number, { en: string; ar: string; ur: string }> = {
  1: { en: 'I am at the meeting point.', ar: 'أنا في نقطة التجمع.', ur: 'میں ملاقات کے مقام پر ہوں۔' },
  2: { en: 'I am lost, please share the meeting point.', ar: 'أنا تائه، أرسل نقطة التجمع من فضلك.', ur: 'میں راستہ بھول گیا ہوں، براہ کرم ملاقات کا مقام بھیجیں۔' },
  3: { en: 'I need water or a wheelchair.', ar: 'أحتاج ماء أو كرسيًا متحركًا.', ur: 'مجھے پانی یا وہیل چیئر چاہیے۔' },
  4: { en: 'On the bus, heading to Mina.', ar: 'في الحافلة متجه إلى منى.', ur: 'بس میں ہوں، منیٰ جا رہا ہوں۔' },
  5: { en: 'Battery low, I will stay here.', ar: 'البطارية منخفضة، سأبقى هنا.', ur: 'بیٹری کم ہے، میں یہیں رہوں گا۔' },
};
export function cannedPhrase(code: unknown, lang: string): string | null {
  if (typeof code !== 'number' || !Number.isInteger(code)) return null;
  const p = CANNED_PHRASES[code];
  if (!p) return null;
  return lang === 'ar' ? p.ar : lang === 'ur' ? p.ur : p.en;
}

export function rangeQuality(rttMs: number, rssiDbm: number): 'excellent' | 'good' | 'marginal' {
  if (rssiDbm >= -70 && rttMs < 800) return 'excellent';
  if (rssiDbm >= -85 && rttMs < 3000) return 'good';
  return 'marginal';
}
