import { appLocale } from '@/i18n/appLocale';
/**
 * v10.2 chat model — PURE logic (no React Native imports), unit-tested in __tests__/chatModel.test.ts.
 * Threads, private (1:1) addressing and visibility, multi-group thread ids, notification decisions, avatar chunking, ticks, day labels.
 */

export const GROUP_THREAD = 'group';
export type ThreadId = string; // 'group' | `dm:${memberId}`

export function dmThread(memberId: number): ThreadId {
  return `dm:${memberId}`;
}

export function threadMemberId(thread: ThreadId): number | null {
  const parsed = parseThreadId(thread);
  return parsed.memberId ?? null;
}

/** Which thread a message belongs to, seen from `selfId`. `to` is the private recipient (undefined = whole group). */
export function threadFor(from: number, to: number | undefined, selfId: number): ThreadId {
  if (to === undefined || to === null) return GROUP_THREAD;
  return dmThread(from === selfId ? to : from);
}

/**
 * Private messages are relayed by every phone (multi-hop) but SHOWN only to the sender and the recipient.
 * Group messages (no `to`) are shown to everyone.
 */
export function isVisibleTo(from: number, to: number | undefined, selfId: number): boolean {
  if (to === undefined || to === null) return true;
  return to === selfId || from === selfId;
}

/** Only the addressed member acknowledges a private message (relays never ACK it, so ticks stay honest). */
export function shouldAckMessage(from: number, to: number | undefined, selfId: number): boolean {
  if (from === selfId) return false;
  return to === undefined || to === null || to === selfId;
}

/** Outbox recipients: a private message waits only for its recipient; a group message for every known member. */
export function recipientsFor(to: number | undefined, knownMembers: number[], selfId: number): number[] {
  if (to !== undefined && to !== null) return to === selfId ? [] : [to];
  return Array.from(new Set(knownMembers.filter((m) => m !== selfId)));
}

/** Parses the `to` field of an incoming body (anything malformed = group). */
export function parseTo(raw: unknown): number | undefined {
  return typeof raw === 'number' && Number.isInteger(raw) && raw > 0 && raw <= 0xffff ? raw : undefined;
}

// ------------------------------------------------------------------ notifications
export type NotifyKind = 'text' | 'voice' | 'photo' | 'sos';

export interface NotifyContext {
  appActive: boolean;
  /** Thread currently open on screen (null = none). */
  activeThread: ThreadId | null;
  thread: ThreadId;
  isMine: boolean;
  kind: NotifyKind;
  globalMute: boolean;
  mutedThreads: Record<string, boolean>;
  /** Prayer quiet mode: still notify, but silently. */
  quiet: boolean;
}

export type NotifyDecision = { show: false } | { show: true; channel: 'messages' | 'voice' | 'sos'; silent: boolean };

export function notifyDecision(c: NotifyContext): NotifyDecision {
  if (c.isMine) return { show: false };
  if (c.kind === 'sos') return { show: true, channel: 'sos', silent: false }; // SOS is never muted
  if (c.globalMute || c.mutedThreads[c.thread]) return { show: false };
  const parsed = parseThreadId(c.thread);
  if (parsed.groupId && c.mutedThreads[groupThreadId(parsed.groupId)]) return { show: false };
  if (c.appActive && c.activeThread === c.thread) return { show: false }; // already reading it
  return { show: true, channel: c.kind === 'voice' ? 'voice' : 'messages', silent: c.quiet };
}

export function previewText(kind: NotifyKind | 'system', text?: string, durationSec?: number): string {
  if (kind === 'voice') return `🎤 Voice message (${formatDuration(durationSec ?? 0)})`;
  if (kind === 'photo') return text ? `📷 ${text}` : '📷 Photo';
  return (text ?? '').replace(/\s+/g, ' ').trim().slice(0, 120);
}

export function notificationContent(args: {
  thread: ThreadId;
  senderName: string;
  groupName: string;
  kind: NotifyKind;
  text?: string;
  durationSec?: number;
  unread: number;
}): { identifier: string; title: string; body: string; data: { thread: ThreadId } } {
  // Step 3 round 2 review: the canonical group id ('g:<gid>', passed since f7b4852) is a group thread too.
  const isGroup = args.thread === GROUP_THREAD || (args.thread.startsWith('g:') && parseThreadId(args.thread).isGroup);
  const title = isGroup ? args.groupName || 'Group' : args.senderName;
  const line = previewText(args.kind, args.text, args.durationSec);
  const body = (isGroup ? `${args.senderName}: ${line}` : line) + (args.unread > 1 ? `  (${args.unread} new)` : '');
  // One notification per thread, replaced as new messages arrive (grouped per chat).
  return { identifier: `thread-${args.thread}`, title, body, data: { thread: args.thread } };
}

// ------------------------------------------------------------------ ticks
export type TickState = 'clock' | 'sent' | 'delivered' | 'read' | 'failed';

export function tickState(
  rec: { recipients: number[]; ackedBy: number[]; attempts: number; lastLinks: number; expired: boolean } | undefined,
  readBy: number[] = [],
): TickState {
  if (!rec) return 'clock';
  const want = rec.recipients;
  const acked = new Set(rec.ackedBy.concat(readBy));
  const read = new Set(readBy);
  if (want.length > 0 && want.every((m) => read.has(m))) return 'read';
  if (want.length > 0 && want.every((m) => acked.has(m))) return 'delivered';
  if (rec.expired) return 'failed';
  if (rec.attempts > 0 && (rec.lastLinks > 0 || rec.ackedBy.length > 0)) return 'sent';
  return 'clock';
}

// ------------------------------------------------------------------ time
export function formatDuration(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function dayKey(ms: number): string {
  const d = new Date(ms);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

export function dayLabel(ms: number, now: number): string {
  if (dayKey(ms) === dayKey(now)) return 'Today';
  if (dayKey(ms) === dayKey(now - 86_400_000)) return 'Yesterday';
  const d = new Date(ms);
  return d.toLocaleDateString(appLocale(), { day: 'numeric', month: 'short', year: d.getFullYear() === new Date(now).getFullYear() ? undefined : 'numeric' });
}

export function clockLabel(ms: number): string {
  const d = new Date(ms);
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

/**
 * Builds the rows of an INVERTED chat list (newest first) with a day separator after the last
 * (oldest) message of each day, so it renders above that day's messages.
 */
/** Newest first, so an inverted FlatList shows the latest message nearest the composer. */
export function sortMessagesNewestFirst<T extends { id: string; timestampMs: number }>(msgs: readonly T[]): T[] {
  return [...msgs].sort((a, b) => b.timestampMs - a.timestampMs || a.id.localeCompare(b.id));
}

export function withDaySeparators<T extends { id: string; timestampMs: number }>(newestFirst: T[], now: number): Array<{ kind: 'msg'; msg: T } | { kind: 'day'; id: string; label: string }> {
  const out: Array<{ kind: 'msg'; msg: T } | { kind: 'day'; id: string; label: string }> = [];
  for (let i = 0; i < newestFirst.length; i++) {
    const m = newestFirst[i]!;
    out.push({ kind: 'msg', msg: m });
    const older = newestFirst[i + 1];
    if (!older || dayKey(older.timestampMs) !== dayKey(m.timestampMs)) out.push({ kind: 'day', id: `day_${dayKey(m.timestampMs)}`, label: dayLabel(m.timestampMs, now) });
  }
  return out;
}

// ------------------------------------------------------------------ avatar chunking
export const AVATAR_CHUNK_CHARS = 1200;
export const AVATAR_MAX_CHARS = 24_000; // ~18 KB JPEG — real avatars are 3–8 KB

export interface AvatarChunk {
  /** avatar hash */
  h: string;
  /** chunk index */
  i: number;
  /** chunk count */
  n: number;
  /** base64 slice */
  d: string;
}

/** FNV-1a 32-bit ×2 → 16 hex chars. Identifies an avatar version (not a security hash). */
export function avatarHash(b64: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193 ^ b64.length;
  for (let i = 0; i < b64.length; i++) {
    const c = b64.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ c, 0x5bd1e995) >>> 0;
  }
  return h1.toString(16).padStart(8, '0') + h2.toString(16).padStart(8, '0');
}

export function chunkAvatar(b64: string, size = AVATAR_CHUNK_CHARS): AvatarChunk[] {
  if (!b64 || b64.length > AVATAR_MAX_CHARS) return [];
  const h = avatarHash(b64);
  const n = Math.ceil(b64.length / size);
  const out: AvatarChunk[] = [];
  for (let i = 0; i < n; i++) out.push({ h, i, n, d: b64.slice(i * size, (i + 1) * size) });
  return out;
}

export function isAvatarChunk(b: unknown): b is AvatarChunk {
  const c = b as AvatarChunk;
  return !!c && typeof c.h === 'string' && c.h.length === 16 && Number.isInteger(c.i) && Number.isInteger(c.n) && c.n > 0 && c.n <= 40 && c.i >= 0 && c.i < c.n && typeof c.d === 'string' && c.d.length <= AVATAR_CHUNK_CHARS * 2;
}

/** Reassembles avatars per member; chunks may arrive in any order, duplicated, or over several transports. */
export class AvatarAssembler {
  private parts = new Map<string, { h: string; n: number; got: Map<number, string>; startedMs: number }>();
  constructor(private readonly ttlMs = 2 * 60_000) {}

  /** Returns the complete base64 once every chunk arrived and the hash matches; otherwise null. */
  accept(memberId: number, chunk: AvatarChunk, now: number): string | null {
    if (!isAvatarChunk(chunk)) return null;
    for (const [k, v] of this.parts) if (now - v.startedMs > this.ttlMs) this.parts.delete(k);
    const key = `${memberId}:${chunk.h}`;
    let p = this.parts.get(key);
    if (!p || p.n !== chunk.n) {
      p = { h: chunk.h, n: chunk.n, got: new Map(), startedMs: now };
      this.parts.set(key, p);
    }
    p.got.set(chunk.i, chunk.d);
    if (p.got.size < p.n) return null;
    let b64 = '';
    for (let i = 0; i < p.n; i++) b64 += p.got.get(i) ?? '';
    this.parts.delete(key);
    return avatarHash(b64) === chunk.h ? b64 : null;
  }
}

/** Decides whether to (re)send our avatar: only when it changed, or someone asked, at most once per `minGapMs`. */
export function shouldSendAvatar(lastSentHash: string | null, currentHash: string | null, lastSentMs: number, now: number, requested: boolean, minGapMs = 30_000): boolean {
  if (!currentHash) return false;
  if (currentHash !== lastSentHash) return true;
  return requested && now - lastSentMs >= minGapMs;
}

export function initialsOf(name: string): string {
  const parts = name.replace(/[#\d]+$/g, '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  const first = Array.from(parts[0]!)[0] ?? '';
  const last = parts.length > 1 ? Array.from(parts[parts.length - 1]!)[0] ?? '' : '';
  return (first + last).toUpperCase();
}

const AVATAR_COLORS = ['#0E7490', '#7C3AED', '#B45309', '#047857', '#BE123C', '#1D4ED8', '#A16207', '#0F766E'];
export function avatarColor(seed: number | string): string {
  const s = String(seed);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length]!;
}

// ------------------------------------------------------------------ read receipts
export interface ReadBody {
  for: string[];
  from: number;
}
export function isReadBody(b: unknown): b is ReadBody {
  const r = b as ReadBody;
  return !!r && Array.isArray(r.for) && r.for.length <= 50 && r.for.every((x) => typeof x === 'string') && typeof r.from === 'number';
}

/** Ids of received messages in a thread that still need a read receipt. */
export function unreadReceiptIds(msgs: Array<{ id: string; senderId: number; type: string }>, selfId: number, alreadySent: Record<string, boolean>): string[] {
  return msgs
    .filter((m) => m.senderId !== selfId && (m.type === 'text' || m.type === 'voice' || m.type === 'photo') && !alreadySent[m.id])
    .map((m) => m.id)
    .slice(0, 50);
}

/* ── v11 multi-group thread ids (legacy `group` / `dm:<id>` still work) ── */

export function groupThreadId(groupId: string): string {
  return `g:${groupId}`;
}

export function groupDmThreadId(groupId: string, memberId: number): string {
  return `g:${groupId}:dm:${memberId}`;
}

export interface ParsedThread {
  groupId?: string;
  isGroup: boolean;
  memberId?: number;
}

/**
 * Parses v11 group-scoped thread IDs (`g:<gid>`, `g:<gid>:dm:<mid>`)
 * and legacy v10.2 IDs (`group`, `dm:<mid>`).
 */
export function parseThreadId(thread: string | undefined | null): ParsedThread {
  if (!thread || thread === GROUP_THREAD) {
    return { isGroup: true };
  }
  if (thread.startsWith('dm:')) {
    const id = Number(thread.slice(3));
    return { isGroup: false, memberId: Number.isInteger(id) && id > 0 ? id : undefined };
  }
  if (thread.startsWith('g:')) {
    const rest = thread.slice(2);
    const dmIdx = rest.indexOf(':dm:');
    if (dmIdx === -1) {
      return { groupId: rest || undefined, isGroup: true };
    }
    const gid = rest.slice(0, dmIdx) || undefined;
    const mid = Number(rest.slice(dmIdx + 4));
    return {
      groupId: gid,
      isGroup: false,
      memberId: Number.isInteger(mid) && mid > 0 ? mid : undefined,
    };
  }
  return { isGroup: true };
}

/**
 * §99 step 3 round 2: a legacy 'group' / 'dm:<id>' thread id resolved to the active group's id, i.e. the id the chat
 * list opens. Notifications (threadFor gives legacy ids), the thread screen's read mark and its receipt path use it,
 * so a DM opened from a notification is the same thread as the chat-list one.
 */
export function canonicalThreadId(id: string, activeGroupId: string | null | undefined): string {
  if (!id || !activeGroupId) return id;
  if (id === GROUP_THREAD) return groupThreadId(activeGroupId);
  if (id.startsWith('dm:')) {
    const memberId = parseThreadId(id).memberId;
    return memberId ? groupDmThreadId(activeGroupId, memberId) : id;
  }
  return id;
}

/** The canonical id plus its legacy alias for the active group: every id a notification or mute may be stored under. */
export function threadAliases(id: string, activeGroupId: string | null | undefined): string[] {
  const canon = canonicalThreadId(id, activeGroupId);
  const out = [canon];
  if (activeGroupId) {
    const p = parseThreadId(canon);
    if (p.groupId === activeGroupId) {
      if (p.isGroup) out.push(GROUP_THREAD);
      else if (p.memberId) out.push(dmThread(p.memberId));
    }
  }
  if (id && !out.includes(id)) out.push(id);
  return out;
}

export function resolveMessageGroupAndThread(
  msg: { thread?: string; groupId?: string; toId?: number; senderId: number },
  fallbackGroupId?: string | null,
  selfId?: number
): { groupId?: string; thread: string } {
  const parsed = parseThreadId(msg.thread);
  const groupId = msg.groupId ?? parsed.groupId ?? fallbackGroupId ?? undefined;

  if (!parsed.isGroup && parsed.memberId) {
    return {
      groupId,
      thread: groupId ? groupDmThreadId(groupId, parsed.memberId) : dmThread(parsed.memberId),
    };
  }

  if (msg.toId && selfId !== undefined) {
    const peerId = msg.senderId === selfId ? msg.toId : msg.senderId;
    if (peerId > 0) {
      return {
        groupId,
        thread: groupId ? groupDmThreadId(groupId, peerId) : dmThread(peerId),
      };
    }
  }

  return {
    groupId,
    thread: groupId ? groupThreadId(groupId) : GROUP_THREAD,
  };
}

/** True if a message should appear in the open conversation, including legacy thread ids. */
export function messageBelongsToThread(
  msg: { thread?: string; groupId?: string; toId?: number; senderId: number },
  openThread: string,
  fallbackGroupId?: string | null,
  selfId?: number
): boolean {
  const resolved = resolveMessageGroupAndThread(msg, fallbackGroupId, selfId);
  if (resolved.thread === openThread) return true;
  const open = parseThreadId(openThread);
  const got = parseThreadId(resolved.thread);
  if (open.isGroup && got.isGroup) {
    if (open.groupId && got.groupId) return open.groupId === got.groupId;
    if (!open.groupId && openThread === GROUP_THREAD) {
      return !got.groupId || got.groupId === fallbackGroupId;
    }
  }
  if (!open.isGroup && !got.isGroup && open.memberId && open.memberId === got.memberId) {
    if (open.groupId && got.groupId) return open.groupId === got.groupId;
    return true;
  }
  return false;
}

/**
 * B3.4 task A (B3.3 device defect: a 21,329-character text never reached remote members). The internet bridge refuses
 * frames over 32 KB, so the thread does not send a longer text (UTF-16 units): it says why and keeps the draft (a
 * maxLength would silently cut a paste). Measured worst case at the limit
 * (3-byte characters, a private end-to-end sealed message): under 32 KB (chatTextBridgeLimitB34.test.ts). Receiving
 * longer texts from other builds is unchanged.
 */
export const CHAT_TEXT_MAX_CHARS = 4000;
