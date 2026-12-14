/**
 * 1.1.2 (t469u): friend requests to anyone in "People nearby" and private 1:1 chat with friends who are NOT in your
 * group — PURE logic (unit-tested). Everything rides the public Nearby frame (same wire as messages) but:
 *  - a request/ack carries the existing SIGNED friend packet (HUR_FR1, Ed25519 over the profile QR) and is addressed
 *    to the anonymous rotating Nearby id of the target, so only that phone acts on it;
 *  - a friend DM is sealed end-to-end with the X25519 direct key (ChaCha20-Poly1305), only the two friends can read it.
 * Older builds and the sister app ignore these bodies (no `text`).
 */
import type { DmSealed } from '@/mesh/DirectCrypto';
import { WindowLimiter } from './nearbyPolicy';
import { isFdm3Envelope, type Fdm3Envelope } from '@/crypto/friendRatchet';

export const NEARBY_FRIEND_TO_PREFIX = 'nearby:';
export const FRIEND_DM_MAX_TEXT = 1000;
export const FRIEND_DM_MAX_PER_FRIEND = 500;

export interface NearbyFriendBody {
  pub: 1;
  fr: 'req' | 'ack';
  /** Anonymous Nearby id of the phone this is for. */
  to: number;
  /** Signed HUR_FR1 friend packet. */
  pkt: string;
  ts: number;
  /**
   * 1.2.1 (t509u/t510u), acks only: the anonymous Nearby id the REQUEST was addressed to (the accepting phone's id at
   * request time). Its id may have rotated since (app restart), so the requester matches the ack on this, not on the
   * frame's sender id.
   */
  rid?: number;
  /**
   * 1.2.1 (ChatGPT P0 review): random 128-bit request id. Sent in the request and echoed in the ack; the requester keeps
   * it on disk, so the ack is matched to OUR request even after either phone's anonymous Nearby id rotated or the app
   * restarted. (The signed packet inside still proves who answered; the userId is derived from their signing key.)
   */
  q?: string;
}
export interface FriendDmBody {
  pub: 1;
  fdm: 1;
  to: string;
  from: string;
  fm: number;
  id: string;
  ts: number;
  /** Legacy sealed text (every version). 1.3.0+: omitted when `r` (forward-secret v3) is used. */
  s?: DmSealed;
  /**
   * 1.2.1 (t511u/t512u): the sender's CURRENT profile name, sealed with the same direct key (optional; older builds
   * neither send nor read it). Keeps the friend's name fresh in Chats and the chat header.
   */
  ns?: DmSealed;
  /** 1.3.0 / 11.8.0: forward-secret Double Ratchet envelope (only sent to friends that advertised cap 3). */
  r?: Fdm3Envelope;
  /** 1.3.0 / 11.8.0: sealed capability advert {cap, spk, sid} (old builds ignore it). */
  cs?: DmSealed;
  /** 1.3.0 / 11.8.0: the receiver memberId the sender sealed for (lets a restored phone with a new memberId open it). */
  tm?: number;
}

export function makeFriendBody(kind: 'req' | 'ack', to: number, pkt: string, now: number, rid?: number, q?: string): NearbyFriendBody {
  const out: NearbyFriendBody = { pub: 1, fr: kind, to, pkt, ts: now };
  if (isNearbyId(rid)) out.rid = rid;
  if (isRequestId(q)) out.q = q;
  return out;
}

/** 32 lowercase hex chars (128 random bits). */
export function isRequestId(v: unknown): v is string {
  return typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
}

function isNearbyId(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v >= 1 && v <= 0xffff;
}

export function parseFriendBody(raw: unknown): NearbyFriendBody | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.pub !== 1 || (r.fr !== 'req' && r.fr !== 'ack')) return null;
  if (typeof r.to !== 'number' || !Number.isInteger(r.to) || r.to < 1 || r.to > 0xffff) return null;
  if (typeof r.pkt !== 'string' || r.pkt.length > 4096 || typeof r.ts !== 'number') return null;
  if ('text' in r) return null;
  const out: NearbyFriendBody = { pub: 1, fr: r.fr, to: r.to, pkt: r.pkt, ts: r.ts };
  if (isNearbyId(r.rid)) out.rid = r.rid;
  if (isRequestId(r.q)) out.q = r.q;
  return out;
}

function isSealed(s: unknown): s is DmSealed {
  if (!s || typeof s !== 'object') return false;
  const o = s as Record<string, unknown>;
  return typeof o.n === 'string' && typeof o.c === 'string' && typeof o.m === 'string' && o.c.length <= 8192;
}

export function parseFriendDmBody(raw: unknown): FriendDmBody | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.pub !== 1 || r.fdm !== 1 || 'text' in r) return null;
  if (typeof r.to !== 'string' || typeof r.from !== 'string' || !r.to || !r.from || r.to.length > 64 || r.from.length > 64) return null;
  if (typeof r.fm !== 'number' || !Number.isInteger(r.fm) || typeof r.id !== 'string' || !r.id || r.id.length > 64) return null;
  if (typeof r.ts !== 'number' || !Number.isFinite(r.ts)) return null;
  const hasS = isSealed(r.s);
  const hasR = isFdm3Envelope(r.r);
  if (hasS === hasR) return null;
  const out: FriendDmBody = { pub: 1, fdm: 1, to: r.to, from: r.from, fm: r.fm, id: r.id, ts: r.ts };
  if (hasS) out.s = r.s as DmSealed;
  if (hasR) out.r = r.r as Fdm3Envelope;
  if (isSealed(r.ns) && r.ns.c.length <= 256) out.ns = r.ns;
  if (isSealed(r.cs) && r.cs.c.length <= 512) out.cs = r.cs;
  if (typeof r.tm === 'number' && Number.isInteger(r.tm)) out.tm = r.tm;
  return out;
}

/** 1.2.1 (t511u/t512u): a profile name received from a friend, cleaned for display ('' = keep the old one). */
export const FRIEND_NAME_MAX = 40;
export function cleanFriendName(name: unknown): string {
  if (typeof name !== 'string') return '';
  // eslint-disable-next-line no-control-regex
  return name.normalize('NFC').replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, FRIEND_NAME_MAX);
}

/** Placeholder names that must never overwrite a real one ("Member #123", "Guest-0042"). */
export function isPlaceholderName(name: string): boolean {
  return /^(Member|Companion) #\d+$/.test(name) || /^Guest-\d{4}$/.test(name);
}

/**
 * 1.2.1 (t511u/t512u): the name shown for a person in People nearby. A known friend (bound by the userId learned from
 * verified, signed or sealed friend traffic — never by a name, member id or id digits) shows their real profile name;
 * a stranger shows the public nickname they chose; only when neither exists the anonymous Guest-#### fallback.
 */
export function nearbyPersonName(nick: string, friendName: string | undefined, guest: string): string {
  const f = cleanFriendName(friendName);
  if (f && !isPlaceholderName(f)) return f;
  return nick || f || guest;
}

/**
 * 1.2.1: the nickname announced in public Nearby presence and room messages: ONLY a nickname the user chose. The real
 * profile name is never broadcast to strangers (privacy; ChatGPT P0 review) — friends get it inside the signed friend
 * request/ack and, sealed, with every DM. An auto-generated "Guest-####" is announced as '' (others show their own
 * Guest-#### for us), so it can never be mistaken for a chosen name.
 */
export function announcedNick(nearbyNick: string, origin: NickOrigin, sanitize: (s: string) => string): string {
  if (origin !== 'custom') return '';
  const n = sanitize(nearbyNick || '');
  return n && !isPlaceholderName(n) ? n : '';
}

/**
 * 1.4.0 / 11.9.0: the name announced to phones nearby (only when "Visible to others" = Everyone): the nickname the user
 * chose, else the profile display name (never a placeholder such as "Member #12" or "Guest-1234").
 */
export function announcedNickOrName(nearbyNick: string, origin: NickOrigin, displayName: string, sanitize: (s: string) => string): string {
  const chosen = announcedNick(nearbyNick, origin, sanitize);
  if (chosen) return chosen;
  const n = sanitize(displayName || '');
  return n && !isPlaceholderName(n) ? n : '';
}

/** Where the saved Nearby nickname came from. Older builds stored a random "Guest-####" as if the user typed it. */
export type NickOrigin = 'generated' | 'custom' | 'unset';

/** Migration for stores persisted before 1.2.1 (no origin field): a stored Guest-#### was generated, not chosen. */
export function migrateNickOrigin(nick: unknown, origin: unknown): { nick: string; origin: NickOrigin } {
  const n = typeof nick === 'string' ? nick.trim() : '';
  if (origin === 'custom' || origin === 'generated' || origin === 'unset') {
    if (origin === 'custom' && (!n || isPlaceholderName(n))) return { nick: n, origin: n ? 'generated' : 'unset' };
    return { nick: n, origin: origin as NickOrigin };
  }
  if (!n) return { nick: '', origin: 'unset' };
  return { nick: n, origin: isPlaceholderName(n) ? 'generated' : 'custom' };
}

/**
 * 1.2.1 (t509u/t510u): delivery receipt for a friend DM (or for an accepted friend ack, id `ack:<ts>`). `s` is the id
 * sealed with the same X25519 direct key, so only the real friend can produce it (a forged receipt is ignored).
 */
export interface FriendReceiptBody {
  pub: 1;
  fdr: 1;
  to: string;
  from: string;
  fm: number;
  id: string;
  s: DmSealed;
  /** 1.3.0 / 11.8.0: sealed capability advert. */
  cs?: DmSealed;
  /** 1.3.0 / 11.8.0: "could not open your v3 message `id`, please reset the session and re-send" (not a delivery). */
  rs?: 1;
  tm?: number;
}

export function parseFriendReceiptBody(raw: unknown): FriendReceiptBody | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const r = raw as Record<string, unknown>;
  if (r.pub !== 1 || r.fdr !== 1 || 'text' in r) return null;
  if (typeof r.to !== 'string' || typeof r.from !== 'string' || !r.to || !r.from || r.to.length > 64 || r.from.length > 64) return null;
  if (typeof r.fm !== 'number' || !Number.isInteger(r.fm) || typeof r.id !== 'string' || !r.id || r.id.length > 64) return null;
  if (!isSealed(r.s)) return null;
  const out: FriendReceiptBody = { pub: 1, fdr: 1, to: r.to, from: r.from, fm: r.fm, id: r.id, s: r.s };
  if (isSealed(r.cs) && r.cs.c.length <= 512) out.cs = r.cs;
  if (r.rs === 1) out.rs = 1;
  if (typeof r.tm === 'number' && Number.isInteger(r.tm)) out.tm = r.tm;
  return out;
}

export const ACK_RECEIPT_PREFIX = 'ack:';

/**
 * 1.2.1 (t509u/t510u + ChatGPT P0 review): friend DMs are store-and-forward. A message stays in the outbox (on disk)
 * until the friend's phone confirms it with a sealed receipt. It is re-sent while the radio runs with exponential
 * back-off from 2 s, ±20 % jitter, capped at 5 min, and given up (shown as failed, tap to retry) after 72 h.
 * At most 200 queued messages per phone and 50 per friend: beyond that a new send is refused, never silently dropped.
 */
export interface FriendOutboxItem {
  id: string;
  userId: string;
  /** The exact sealed body that was first sent (re-sent unchanged; the radio frame gets a fresh nonce each time). */
  body: FriendDmBody;
  firstAt: number;
  tries: number;
  nextAt: number;
  /** 1.3.0: the v3 payload (JSON) so the message can be re-sealed after a session reset. Encrypted at rest. */
  pl?: string;
  /** 1.3.0: control/hello frame, not a chat line (no status ticks). */
  hidden?: boolean;
}

export const OUTBOX_GIVE_UP_MS = 72 * 60 * 60 * 1000;
export const OUTBOX_MAX = 200;
export const OUTBOX_MAX_PER_FRIEND = 50;
export const OUTBOX_RETRY_BASE_MS = 2_000;
export const OUTBOX_RETRY_CAP_MS = 5 * 60_000;
/** Incoming DMs older than this are replays (nothing legitimately waits longer in an outbox). */
export const DM_MAX_AGE_MS = OUTBOX_GIVE_UP_MS + 60 * 60_000;

/** Delay before try number `tries + 1`. `rand` in [0,1) (injectable for tests). */
export function outboxRetryDelay(tries: number, rand: number = Math.random()): number {
  const base = Math.min(OUTBOX_RETRY_CAP_MS, OUTBOX_RETRY_BASE_MS * 2 ** Math.max(0, Math.min(tries - 1, 20)));
  const jittered = base * (0.8 + 0.4 * Math.min(Math.max(rand, 0), 1));
  return Math.round(Math.min(OUTBOX_RETRY_CAP_MS, jittered));
}

/** Whether one more message to `userId` fits in the outbox. */
export function outboxHasRoom(outbox: Readonly<Record<string, FriendOutboxItem>>, userId: string): boolean {
  const all = Object.values(outbox);
  if (all.length >= OUTBOX_MAX) return false;
  return all.filter((o) => o.userId === userId).length < OUTBOX_MAX_PER_FRIEND;
}

export function dueOutboxItems(outbox: Readonly<Record<string, FriendOutboxItem>>, now: number): FriendOutboxItem[] {
  return Object.values(outbox)
    .filter((o) => o.nextAt <= now && now - o.firstAt <= OUTBOX_GIVE_UP_MS)
    .sort((a, b) => a.firstAt - b.firstAt);
}

export function expiredOutboxIds(outbox: Readonly<Record<string, FriendOutboxItem>>, now: number): string[] {
  return Object.values(outbox)
    .filter((o) => now - o.firstAt > OUTBOX_GIVE_UP_MS)
    .map((o) => o.id);
}

/** The signed packet's `toUserId` for a request to an anonymous nearby phone. */
export function nearbyTarget(nearbyId: number): string {
  return `${NEARBY_FRIEND_TO_PREFIX}${nearbyId}`;
}

/** Outgoing requests: one per person a minute, ten per 10 minutes overall. */
export class FriendRequestSendGuard {
  private readonly perTarget = new WindowLimiter<string>(1, 60_000, 256);
  private readonly total = new WindowLimiter<string>(10, 10 * 60_000, 1);
  private readonly retry = new WindowLimiter<string>(1, 60_000, 256);
  accept(target: string, now: number): boolean {
    if (!this.perTarget.accept(target, now)) return false;
    return this.total.accept('*', now);
  }
  noHandoff(target: string, at: number): void {
    // Preserve the global attempt budget even when the radio returns zero.
    // LAN broadcasts can arrive even when no recent unicast peer counted. Offer at most one retry.
    if (this.retry.accept(target, at)) this.perTarget.releaseSingle(target, at);
  }
}
/** Incoming requests: three per sender per 10 minutes, twenty overall (spam guard before anything is stored). */
export class FriendRequestReceiveGuard {
  private readonly perSender = new WindowLimiter<number>(3, 10 * 60_000, 512);
  private readonly total = new WindowLimiter<string>(20, 10 * 60_000, 1);
  accept(sender: number, now: number): boolean {
    if (!this.perSender.accept(sender, now)) return false;
    return this.total.accept('*', now);
  }
}

export interface FriendChatMessage {
  id: string;
  mine: boolean;
  text: string;
  ts: number;
  /** For my messages: radio links it was handed to (0 = nobody in range). */
  links?: number;
  /** 1.2.1: my messages: waiting (clock) → handed to a phone (one tick) → confirmed by the friend (two ticks) / failed. */
  st?: 'pending' | 'sent' | 'delivered' | 'failed';
  /** 1.2.1: incoming messages: when THIS phone received it (store-and-forward can deliver old messages late). */
  rxAt?: number;
  /** 1.2.1: local system line ('added' = "Friend added"), never sent. */
  sys?: 'added' | 'groupAdded';
  /** 1.4.0 / 11.9.0: for sys 'groupAdded': the group id (Leave button) — `text` carries the group name. */
  gid?: string;
  /** 1.3.0 / 11.8.0 chat parity (v3 friends only): reply quote, reactions, edited marker, deleted for everyone. */
  re?: { id: string; s: string };
  /** reactions: who ('me' | 'them') -> emoji */
  rx?: { me?: string; them?: string };
  ed?: number;
  del?: boolean;
  deletedHere?: boolean;
  /** v3 = sent/received forward-secret (shown as a lock detail). */
  fs?: boolean;
  /** Only exchanged inside authenticated v3 text, never inferred from delivery. */
  requestsRead?: boolean;
  readByPeer?: boolean;
}

export function localRemoval(rows: FriendChatMessage[], target: FriendChatMessage) {
  const row = rows.find(m => m.id === target.id && m.mine === target.mine && m.ts === target.ts);
  if (!row || row.sys || row.deletedHere) return rows;
  // Keep a minimal marker for replay and the legacy media journal. Clear quoted copies in this chat.
  return rows.map(m => m === row
    ? {id:m.id, mine:m.mine, ts:m.ts, text:'', del:true, deletedHere:true}
    : m.re?.id === row.id ? {...m,re:undefined} : m);
}

export const FRIEND_EDIT_WINDOW_MS = 15 * 60_000;
export const FRIEND_DELETE_WINDOW_MS = 24 * 3600_000;
export const FRIEND_REPLY_SNIPPET = 120;

/** Applies a friend's reaction / edit / delete (only to messages from the right author, within the windows). */
export function applyFriendControl(
  list: readonly FriendChatMessage[],
  ctl: { k: 'react'; id: string; e: string } | { k: 'edit'; id: string; t: string } | { k: 'del'; id: string },
  byMe: boolean,
  at: number,
): FriendChatMessage[] {
  let changed = false;
  const next = list.map((m) => {
    if (m.id !== ctl.id || m.sys || m.del) return m;
    if (ctl.k === 'react') {
      const who = byMe ? 'me' : 'them';
      const e = ctl.e.trim().slice(0, 16);
      const rx = { ...(m.rx ?? {}) };
      if (e) rx[who] = e;
      else delete rx[who];
      changed = true;
      return { ...m, rx };
    }
    // Only the author edits/deletes their own message.
    if (m.mine !== byMe) return m;
    if (ctl.k === 'edit') {
      if (at - m.ts > FRIEND_EDIT_WINDOW_MS + 5 * 60_000) return m;
      changed = true;
      return { ...m, text: ctl.t.slice(0, FRIEND_DM_MAX_TEXT), ed: at };
    }
    if (at - m.ts > FRIEND_DELETE_WINDOW_MS + 5 * 60_000) return m;
    changed = true;
    return { ...m, text: '', del: true, re: undefined, rx: undefined };
  });
  return changed ? next : (list as FriendChatMessage[]);
}

export function setFriendChatStatus(list: readonly FriendChatMessage[], id: string, st: NonNullable<FriendChatMessage['st']>): FriendChatMessage[] {
  const rank = { pending: 0, failed: 0, sent: 1, delivered: 2 } as const;
  let changed = false;
  const next = list.map((m) => {
    if (m.id !== id || !m.mine) return m;
    // Never downgrade (a late "sent" must not overwrite "delivered"); failed -> pending is a manual retry.
    if (m.st === 'delivered' && st !== 'delivered') return m;
    if (m.st && rank[st] < rank[m.st] && st !== 'failed' && !(m.st === 'failed' && st === 'pending')) return m;
    if (m.st === st) return m;
    changed = true;
    return { ...m, st };
  });
  return changed ? next : (list as FriendChatMessage[]);
}

export function unreadFriendCount(list: readonly FriendChatMessage[], lastRead: number): number {
  return list.filter((m) => !m.mine && (!m.sys || m.sys === 'groupAdded') && (m.rxAt ?? m.ts) > lastRead).length;
}

export function addFriendChatMessage(list: readonly FriendChatMessage[], m: FriendChatMessage, retainArrival = false): FriendChatMessage[] {
  if (list.some((x) => x.id === m.id)) return list as FriendChatMessage[];
  const next = [...list, m].sort((a, b) => a.ts - b.ts);
  if (next.length <= FRIEND_DM_MAX_PER_FRIEND) return next;
  const retained = next.slice(-FRIEND_DM_MAX_PER_FRIEND);
  // An offline arrival may have the oldest sender timestamp. Give it a history slot before acknowledging it.
  return retainArrival && !retained.includes(m) ? [m, ...retained.slice(1)] : retained;
}
