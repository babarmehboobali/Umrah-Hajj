/**
 * RoamMesh public "Nearby" channel — PURE logic, unit-tested in __tests__/roamNearby.test.ts (SPEC.md §5.3).
 *
 * Wire compatibility: a Nearby message is an ordinary wire-v2 frame on channel 'chat', sealed with a WELL-KNOWN
 * group key derived below. Phones of the sister app (or RoamMesh phones that did not opt in) cannot tell it apart
 * from any other group's traffic and simply relay it as opaque ciphertext (community relay). Nothing in the wire
 * format, service IDs or the bridge protocol changes.
 *
 * It is a PUBLIC room: anyone in radio range who opted in can read it. The UI says so plainly; private groups and
 * direct messages stay end-to-end encrypted with their own keys. Adults (18+) only; never via the internet bridge.
 */
import { sha256 } from '@noble/hashes/sha256';

export const NEARBY_CHANNEL_LABEL = 'roammesh-public-nearby-v1';
export const NEARBY_MAX_TEXT = 280;
export const NEARBY_MAX_NICK = 24;
export const NEARBY_MAX_MESSAGES = 300;
/** Messages older than this are not shown (a public room is about "now"). */
export const NEARBY_MAX_AGE_MS = 6 * 60 * 60 * 1000;

const B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
function toBase64(bytes: Uint8Array): string {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i] ?? 0;
    const b = bytes[i + 1] ?? 0;
    const c = bytes[i + 2] ?? 0;
    const n = (a << 16) | (b << 8) | c;
    out += B64[(n >> 18) & 63]! + B64[(n >> 12) & 63]! + (i + 1 < bytes.length ? B64[(n >> 6) & 63]! : '=') + (i + 2 < bytes.length ? B64[n & 63]! : '=');
  }
  return out;
}

/** 32-byte channel key = SHA-256("roammesh-public-nearby-v1"), base64 (same format as every group key). */
export function nearbyChannelKeyBase64(label: string = NEARBY_CHANNEL_LABEL): string {
  return toBase64(sha256(new TextEncoder().encode(label)));
}

/** The Nearby key is public: it must never be accepted as a private group key (invite, QR or manual entry). */
export function isReservedGroupKey(keyBase64: string | null | undefined): boolean {
  if (!keyBase64) return false;
  return keyBase64.trim() === nearbyChannelKeyBase64() || keyBase64.trim() === nearbyChannelKeyBase64('smartpath-friend-carry-v1');
}

/** Public frames hop at most this far (private groups keep 4, SOS 6): a public room is about the people around you. */
export const NEARBY_TTL = 3;

export interface NearbyBody {
  /** Marks the body so a private-group 'chat' body can never be mistaken for a public one. */
  pub: 1;
  text: string;
  nick: string;
  ts: number;
}

export function makeNearbyBody(text: string, nick: string, now: number): NearbyBody | null {
  const clean = sanitizeNearbyText(text);
  if (!clean) return null;
  return { pub: 1, text: clean, nick: sanitizeNick(nick), ts: now };
}

/** Sender clocks may be a little ahead; anything further is clamped to "now" (and never sorts above real messages). */
export const NEARBY_MAX_FUTURE_MS = 2 * 60 * 1000;

export function parseNearbyBody(raw: unknown, now: number): NearbyBody | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  if (r.pub !== 1 || typeof r.text !== 'string' || typeof r.ts !== 'number' || !Number.isFinite(r.ts)) return null;
  if (now - r.ts > NEARBY_MAX_AGE_MS || r.ts - now > 10 * 60 * 1000) return null;
  const text = sanitizeNearbyText(r.text);
  if (!text) return null;
  const nick = typeof r.nick === 'string' ? sanitizeNick(r.nick) : '';
  return { pub: 1, text, nick, ts: Math.min(r.ts, now) };
}

/**
 * Invisible / layout-control characters stripped from public text and nicknames: C0/C1 controls, soft hyphen,
 * Arabic letter mark, Hangul fillers, Mongolian vowel separator, zero-width space, LRM/RLM, bidi embeddings and
 * isolates, word joiner & invisible operators, BOM, tag characters. ZWNJ (U+200C) and ZWJ (U+200D) are KEPT:
 * Persian, Urdu, Hindi and other scripts (and emoji sequences) need them.
 */
// eslint-disable-next-line no-control-regex
const INVISIBLE = /[\u0000-\u0008\u000B-\u001F\u007F-\u009F\u00AD\u061C\u115F\u1160\u180E\u200B\u200E\u200F\u2028\u2029\u202A-\u202E\u2060-\u2064\u2066-\u206F\u3164\uFEFF\uFFA0\uFFF9-\uFFFB]|\uDB40[\uDC00-\uDC7F]/g;

function nfc(s: string): string {
  try {
    return s.normalize('NFC');
  } catch {
    return s;
  }
}

export function sanitizeNearbyText(text: string): string {
  return nfc(text).replace(INVISIBLE, '').replace(/\n{3,}/g, '\n\n').trim().slice(0, NEARBY_MAX_TEXT);
}
/** Cleans a nickname; '' when nothing usable is left (the caller then shows a Guest-NNNN name). */
export function sanitizeNick(nick: string): string {
  return nfc(nick).replace(INVISIBLE, '').replace(/\s+/g, ' ').trim().slice(0, NEARBY_MAX_NICK);
}
/** Anonymous fallback nickname — never the profile name. Stable for one sender id. */
export function guestNick(senderId: number): string {
  const n = Math.abs(Math.floor(senderId)) % 10000;
  return `Guest-${String(n).padStart(4, '0')}`;
}

/**
 * Short multilingual list of the most common slurs/obscenities, masked on DISPLAY (sender text is not altered on
 * the wire). Deliberately small: it is a courtesy filter, the real tools are Block and Report-and-hide.
 */
const BAD_WORDS = [
  'fuck', 'fucking', 'shit', 'bitch', 'cunt', 'asshole', 'bastard', 'dick', 'pussy', 'slut', 'whore', 'nigger', 'faggot', 'retard',
  'puta', 'puto', 'mierda', 'cabron', 'pendejo', 'merde', 'salope', 'connard', 'putain', 'scheisse', 'arschloch', 'fotze',
  'cazzo', 'stronzo', 'caralho', 'porra', 'blyat', 'pizda', 'kurwa', 'orospu', 'amk', 'siktir', 'bhenchod', 'madarchod',
  'chutiya', 'gandu', 'harami', 'kutta', 'anjing', 'bangsat', 'kontol', 'memek',
];
const BAD_RE = new RegExp(`(^|[^\\p{L}])(${BAD_WORDS.join('|')})(?=$|[^\\p{L}])`, 'giu');

export function maskProfanity(text: string): string {
  return text.replace(BAD_RE, (_m, pre: string, word: string) => pre + word[0] + '*'.repeat(Math.max(1, word.length - 1)));
}
export function containsProfanity(text: string): boolean {
  BAD_RE.lastIndex = 0;
  const hit = BAD_RE.test(text);
  BAD_RE.lastIndex = 0;
  return hit;
}

/** Outgoing: at most 5 messages per minute and one every 3 s (on-device, cannot be bypassed by the UI). */
export const SEND_LIMIT = { perMinute: 5, minGapMs: 3000 } as const;
/** Incoming: a single sender above 12 messages a minute is muted for the rest of the window (flood guard). */
export const RECEIVE_LIMIT = { perMinute: 12 } as const;

/** Keeps only send times inside the last minute; times in the future (clock set back) are dropped. */
export function recentSends(sentTimes: readonly number[], now: number): number[] {
  return sentTimes.filter((t) => Number.isFinite(t) && t <= now && now - t < 60_000);
}

export function canSendNearby(sentTimes: readonly number[], now: number): { ok: boolean; waitMs: number } {
  const recent = recentSends(sentTimes, now);
  const last = recent.length ? Math.max(...recent) : 0;
  if (last && now - last < SEND_LIMIT.minGapMs) return { ok: false, waitMs: SEND_LIMIT.minGapMs - (now - last) };
  if (recent.length >= SEND_LIMIT.perMinute) {
    const oldest = Math.min(...recent);
    return { ok: false, waitMs: 60_000 - (now - oldest) };
  }
  return { ok: true, waitMs: 0 };
}

/**
 * Sliding-window counter keyed by anything (sender id, neighbour link), with LRU eviction instead of a full
 * clear — so a flood of fake ids cannot reset the counters of a real abuser.
 */
export class WindowLimiter<K> {
  private readonly hits = new Map<K, number[]>();
  constructor(
    private readonly perWindow: number,
    private readonly windowMs = 60_000,
    private readonly maxKeys = 512,
  ) {}
  accept(key: K, now: number): boolean {
    const list = (this.hits.get(key) ?? []).filter((t) => t <= now && now - t < this.windowMs);
    // Re-insert so Map order = least recently used first.
    this.hits.delete(key);
    if (list.length >= this.perWindow) {
      this.hits.set(key, list);
      return false;
    }
    list.push(now);
    this.hits.set(key, list);
    while (this.hits.size > this.maxKeys) {
      const oldest = this.hits.keys().next();
      if (oldest.done) break;
      this.hits.delete(oldest.value);
    }
    return true;
  }
  /** Release a single outstanding reservation only if it still belongs to this attempt. */
  releaseSingle(key: K, at: number): void {
    const list = this.hits.get(key);
    if (list?.length === 1 && list[0] === at) this.hits.delete(key);
  }
  size(): number {
    return this.hits.size;
  }
}

/** Per sender id (claimed by the frame, so spoofable — the neighbour and global caps below are what really bound it). */
export class IncomingFloodGuard {
  private readonly bySender = new WindowLimiter<number>(RECEIVE_LIMIT.perMinute, 60_000, 2000);
  accept(senderId: number, now: number): boolean {
    return this.bySender.accept(senderId, now);
  }
}

/**
 * Public-frame admission, checked BEFORE a public frame is cached, relayed or shown:
 *  - per neighbour link (the radio link it arrived on — cannot be spoofed by rotating sender ids);
 *  - a global cap across all neighbours;
 *  - the per-sender guard.
 */
export const PUBLIC_INGRESS_LIMIT = { perNeighbourPerMinute: 30, globalPerMinute: 90 } as const;
export class PublicIngressGuard {
  private readonly byNeighbour = new WindowLimiter<string>(PUBLIC_INGRESS_LIMIT.perNeighbourPerMinute, 60_000, 256);
  private readonly global = new WindowLimiter<string>(PUBLIC_INGRESS_LIMIT.globalPerMinute, 60_000, 1);
  private readonly sender = new IncomingFloodGuard();
  accept(neighbour: string | undefined, senderId: number, now: number): boolean {
    // Per-link first: frames a noisy link is already refused for do not eat the shared global budget.
    if (!this.byNeighbour.accept(neighbour || '?', now)) return false;
    if (!this.sender.accept(senderId, now)) return false;
    return this.global.accept('*', now);
  }
}

/**
 * Port of RoamMesh 5.1 / 01B R6 (friend lane). A friend's sealed DM or receipt rides the public channel, so it was
 * charged to the same anonymous budget as strangers' traffic (30 frames / min per neighbour); on a busy link (relays +
 * presence) the friend's frames were dropped like spam. When that budget refuses, a frame ADDRESSED TO THIS PHONE by a
 * friend gets a separate, still bounded lane: admitted only after the outer signature verified and the body parsed as a
 * friend DM / receipt to our own user id; delivered locally, never relayed. Spoofed "to me" frames are capped by this
 * lane's own limits, and the friend layer drops senders that are not friends before any ratchet work. Receive-side only.
 */
export const FRIEND_LANE_LIMIT = { perNeighbourPerMinute: 60, globalPerMinute: 120 } as const;
/**
 * Decrypt budget for the friend lane: a frame the public budget refused is only OPENED (to see whether it is a friend
 * DM / receipt to us) while this budget allows. The public key is public, so without it a flood of validly signed
 * public frames would turn every refusal into decrypt work (one native SHA-256 per 32 bytes for v1). Slightly above the
 * lane's own limits so genuine friend frames are not starved by the check itself.
 */
export const FRIEND_LANE_INSPECT_LIMIT = { perNeighbourPerMinute: 90, globalPerMinute: 180 } as const;
/** Bounds shared outer opens and the number of independent ingress decisions per open. */
export class InFlightFrameInspection {
  private readonly active = new Map<string, {pending: Promise<unknown>; paths: Set<string>}>();

  constructor(private readonly limit: number) {}

  /** Null means an already represented path. Undefined means no budget for an open. */
  inspect(key: string, path: string, admit: () => boolean, open: () => Promise<unknown>): Promise<unknown> | null | undefined {
    const existing = this.active.get(key);
    if (existing) {
      if (existing.paths.has(path) || existing.paths.size >= 8) return null;
      existing.paths.add(path);
      return existing.pending;
    }
    if (this.active.size >= this.limit || !admit()) return;
    const pending = open().finally(() => { this.active.delete(key); });
    this.active.set(key, {pending,paths:new Set([path])});
    return pending;
  }
}

export class FriendLaneGuard {
  private readonly opening = new InFlightFrameInspection(FRIEND_LANE_INSPECT_LIMIT.globalPerMinute);

  openOnce(key: string, path: string, neighbour: string | undefined, now: number,
      open: () => Promise<unknown>): Promise<unknown> | null | undefined {
    return this.opening.inspect(key,path,() => this.mayInspect(neighbour,now),open);
  }
  private readonly byNeighbour = new WindowLimiter<string>(FRIEND_LANE_LIMIT.perNeighbourPerMinute, 60_000, 256);
  private readonly global = new WindowLimiter<string>(FRIEND_LANE_LIMIT.globalPerMinute, 60_000, 1);
  private readonly inspectByNeighbour = new WindowLimiter<string>(FRIEND_LANE_INSPECT_LIMIT.perNeighbourPerMinute, 60_000, 256);
  private readonly inspectGlobal = new WindowLimiter<string>(FRIEND_LANE_INSPECT_LIMIT.globalPerMinute, 60_000, 1);
  accept(neighbour: string | undefined, now: number): boolean {
    if (!this.byNeighbour.accept(neighbour || '?', now)) return false;
    return this.global.accept('*', now);
  }
  /** Charges one decrypt of a refused public frame; false = drop it unopened. */
  mayInspect(neighbour: string | undefined, now: number): boolean {
    if (!this.inspectByNeighbour.accept(neighbour || '?', now)) return false;
    return this.inspectGlobal.accept('*', now);
  }
}

/** True for a public-channel body that is a friend DM or receipt addressed to `myUserId` (shape only; nothing opened). */
export function isFriendTrafficTo(body: unknown, myUserId: string): boolean {
  if (!myUserId || !body || typeof body !== 'object' || Array.isArray(body)) return false;
  const b = body as Record<string, unknown>;
  if (b.to !== myUserId || typeof b.from !== 'string' || b.from === myUserId) return false;
  return b.fdm === 1 || b.fdr === 1;
}

/**
 * Rotating anonymous sender id for public frames (never the private-group member id). Wire v2 origin slots are
 * 1..65535 (parseFrame, the sister app and the bridge all reject anything else), so the id stays in that range.
 */
export const NEARBY_SENDER_ROTATE_MS = 6 * 60 * 60 * 1000;
export function nearbySenderId(randomU32: number): number {
  return 1 + (Math.abs(Math.floor(randomU32)) % 0xffff);
}

/** Opaque radio name for the native layer: random token + member id (the sister app needs the '#id' tie-break). */
export function opaquePeerName(randomHex: string, memberId: number): string {
  const tok = randomHex.replace(/[^0-9a-f]/gi, '').slice(0, 10).toLowerCase() || '0';
  return `p${tok}#${memberId}`;
}

export type NearbySource = 'mesh' | 'bitchat';
export interface NearbyMessage {
  id: string;
  senderKey: string;
  nick: string;
  text: string;
  /** Sender's clock (clamped to receive time). Shown, never used for ordering. */
  ts: number;
  /** Our clock when it arrived — the list is ordered by this so a wrong sender clock cannot pin a message on top. */
  rxAt?: number;
  hops: number;
  source: NearbySource;
  mine?: boolean;
}

/** One sender can hold at most this many messages in the room (older ones drop first). */
export const NEARBY_MAX_PER_SENDER = 25;

/** Adds a message (dedup by id), orders by receive time, keeps the size and per-sender caps, drops expired ones. */
export function addNearbyMessage(list: readonly NearbyMessage[], msg: NearbyMessage, now: number): NearbyMessage[] {
  if (list.some((m) => m.id === msg.id)) return list as NearbyMessage[];
  const m: NearbyMessage = { ...msg, ts: Math.min(msg.ts, now), rxAt: msg.rxAt ?? now };
  let next = [...list.filter((x) => now - (x.rxAt ?? x.ts) <= NEARBY_MAX_AGE_MS), m].sort((a, b) => (a.rxAt ?? a.ts) - (b.rxAt ?? b.ts));
  const same = next.filter((x) => x.senderKey === m.senderKey);
  if (same.length > NEARBY_MAX_PER_SENDER) {
    const drop = new Set(same.slice(0, same.length - NEARBY_MAX_PER_SENDER).map((x) => x.id));
    next = next.filter((x) => !drop.has(x.id));
  }
  return next.length > NEARBY_MAX_MESSAGES ? next.slice(next.length - NEARBY_MAX_MESSAGES) : next;
}

/** A local report (kept on this phone until the user chooses to send it; nothing is sent automatically). */
export interface NearbyReport {
  id: string;
  senderKey: string;
  nick: string;
  text: string;
  ts: number;
  reportedAt: number;
}
export const NEARBY_MAX_REPORTS = 200;
export function addReport(list: readonly NearbyReport[], m: NearbyMessage, now: number): NearbyReport[] {
  if (list.some((r) => r.id === m.id)) return list as NearbyReport[];
  return [...list, { id: m.id, senderKey: m.senderKey, nick: m.nick, text: m.text, ts: m.ts, reportedAt: now }].slice(-NEARBY_MAX_REPORTS);
}
/** Plain-text export for the e-mail / share sheet. */
export function formatReports(list: readonly NearbyReport[], appVersion: string): string {
  const lines = [`RoamMesh ${appVersion} — Nearby reports (${list.length})`, ''];
  for (const r of list) {
    lines.push(`[${new Date(r.reportedAt).toISOString()}] sender ${r.senderKey} "${r.nick}" at ${new Date(r.ts).toISOString()}:`);
    lines.push(`  ${r.text.replace(/\n/g, ' ')}`);
  }
  return lines.join('\n');
}
export const REPORT_EMAIL = 'admin@smartpathapps.com';

export function visibleNearbyMessages(list: readonly NearbyMessage[], blocked: readonly string[], hidden: readonly string[], now: number): NearbyMessage[] {
  const b = new Set(blocked);
  const h = new Set(hidden);
  return list.filter((m) => !b.has(m.senderKey) && !h.has(m.id) && now - (m.rxAt ?? m.ts) <= NEARBY_MAX_AGE_MS);
}

/**
 * 1.1.2 (t462u-t465u): anonymous "I am here" presence for the public Nearby room, so two phones side by side see
 * each other WITHOUT joining the same group. Same sealed public frame as a message, but no text: older RoamMesh
 * builds (parseNearbyBody needs text) and the sister app ignore it. TTL 1 = direct radio neighbours only, never
 * relayed, never sent to the internet bridge. Carries only the rotating anonymous sender id and the Nearby nickname.
 */
export const PRESENCE_TTL = 1;
export const PRESENCE_EVERY_MS = 30_000;
/** A person stays in the list this long after their last presence (3 missed pings). */
export const PRESENCE_EXPIRE_MS = 95_000;
export const PRESENCE_MAX_PEOPLE = 200;

/**
 * SmartPath presence v1 (shared by RoamMesh and Hajj & Umrah Offline Chat, same developer, our own protocol).
 * Rides the shared public SmartPath channel (key label kept as "roammesh-public-nearby-v1" so 1.1.0/1.1.1 and
 * Hajj 11.5 phones keep interoperating). `app` tells which SmartPath app the person uses; unknown values are kept
 * as 'other' so a future SmartPath app still shows up.
 */
export const PRESENCE_VERSION = 1;
export type SmartPathApp = 'rm' | 'hu' | 'other';
export const THIS_APP: SmartPathApp = 'hu';

export interface PresenceBody {
  pub: 1;
  here: 1;
  nick: string;
  ts: number;
  /** presence format version */
  pv?: number;
  app?: SmartPathApp;
}

export function makePresenceBody(nick: string, now: number, app: SmartPathApp = THIS_APP): PresenceBody {
  return { pub: 1, here: 1, nick: sanitizeNick(nick), ts: now, pv: PRESENCE_VERSION, app };
}

export function normaliseApp(v: unknown): SmartPathApp {
  return v === 'rm' || v === 'hu' ? v : v === undefined ? 'rm' : 'other';
}

export function parsePresenceBody(raw: unknown, now: number): PresenceBody | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.pub !== 1 || r.here !== 1 || typeof r.ts !== 'number' || !Number.isFinite(r.ts)) return null;
  if ('text' in r) return null;
  if (typeof r.pv === 'number' && r.pv > PRESENCE_VERSION + 50) return null;
  if (now - r.ts > 10 * 60 * 1000 || r.ts - now > 10 * 60 * 1000) return null;
  return { pub: 1, here: 1, nick: typeof r.nick === 'string' ? sanitizeNick(r.nick) : '', ts: Math.min(r.ts, now), pv: typeof r.pv === 'number' ? r.pv : 0, app: normaliseApp(r.app) };
}

export interface NearbyPerson {
  senderKey: string;
  nick: string;
  lastSeen: number;
  hops: number;
  /** Which SmartPath app they use (absent = RoamMesh, older presence). */
  app?: SmartPathApp;
}

/** Adds / refreshes one person, drops expired ones and caps the list (most recently seen kept). */
export function notePresence(list: Record<string, NearbyPerson>, p: NearbyPerson, now: number): Record<string, NearbyPerson> {
  const next: Record<string, NearbyPerson> = {};
  for (const [k, v] of Object.entries(list)) if (now - v.lastSeen <= PRESENCE_EXPIRE_MS && v.lastSeen <= now + 1000) next[k] = v;
  next[p.senderKey] = p;
  const keys = Object.keys(next);
  if (keys.length > PRESENCE_MAX_PEOPLE) {
    keys.sort((a, b) => next[a]!.lastSeen - next[b]!.lastSeen);
    for (const k of keys.slice(0, keys.length - PRESENCE_MAX_PEOPLE)) delete next[k];
  }
  return next;
}

/** People heard in the last PRESENCE_EXPIRE_MS, newest first, minus blocked senders. */
export function visibleNearbyPeople(list: Record<string, NearbyPerson>, blocked: readonly string[], now: number): NearbyPerson[] {
  const b = new Set(blocked);
  return Object.values(list)
    .filter((p) => !b.has(p.senderKey) && now - p.lastSeen <= PRESENCE_EXPIRE_MS)
    .sort((a, b2) => b2.lastSeen - a.lastSeen);
}

// A Nearby connection token keys its own budget. Native binding and friend-key authentication
// still gate media parsing and journal access, and the global cap also covers unverified links.
export const DIRECT_MEDIA_FRAMES_PER_MINUTE = 128;
export class DirectMediaIngressGuard {
  private readonly byToken = new WindowLimiter<string>(DIRECT_MEDIA_FRAMES_PER_MINUTE, 60_000, 64);
  private readonly global = new WindowLimiter<string>(256, 60_000, 1);

  accept(token: string, now: number): boolean {
    return this.byToken.accept(token, now) && this.global.accept('*', now);
  }
}
