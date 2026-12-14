/**
 * 1.1.3 "rich chat" (rv 2) — WhatsApp-level message kinds for the offline mesh.
 * PURE logic: zero React Native imports, unit-tested in __tests__/chatRich.test.ts.
 *
 * Wire rules (see docs/WHATSAPP_GAP.md):
 *  - New CONTENT rides the existing `chat` channel next to a smaz-compressed human fallback text, so older RoamMesh,
 *    the Hajj & Umrah app and any SmartPath mesh app show the fallback and ignore the unknown field.
 *  - New CONTROLS ride `chat_ctrl` with new `k` values; older parsers return null for unknown `k` and drop them.
 *  - Authority is always the verified frame sender (`from`), never a field inside the body.
 */

export const RICH_VERSION = 2 as const;

// ---------------------------------------------------------------- shared validators
function isMemberId(n: unknown): n is number {
  return typeof n === 'number' && Number.isInteger(n) && n > 0 && n <= 0xffff;
}
function isId(s: unknown): s is string {
  return typeof s === 'string' && s.length >= 4 && s.length <= 96;
}
function isTs(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n > 0;
}
function cleanText(s: unknown, max: number): string | null {
  if (typeof s !== 'string') return null;
  // Strip control / bidi-override characters (spoofing) but keep normal RTL text.
  const t = s.replace(/[\u0000-\u0008\u000B-\u001F\u007F\u202A-\u202E\u2066-\u2069]/g, '').trim();
  if (!t) return null;
  return t.length > max ? t.slice(0, max) : t;
}

// ---------------------------------------------------------------- polls
export const POLL_MIN_OPTIONS = 2;
export const POLL_MAX_OPTIONS = 12;
export const POLL_MAX_QUESTION = 200;
export const POLL_MAX_OPTION = 80;

export interface PollMeta {
  q: string;
  o: string[];
  multi?: boolean;
}

export function parsePollMeta(raw: unknown): PollMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const q = cleanText(p.q, POLL_MAX_QUESTION);
  if (!q || !Array.isArray(p.o)) return null;
  const seen = new Set<string>();
  const o: string[] = [];
  for (const item of p.o) {
    const opt = cleanText(item, POLL_MAX_OPTION);
    if (!opt || seen.has(opt.toLowerCase())) continue;
    seen.add(opt.toLowerCase());
    o.push(opt);
    if (o.length >= POLL_MAX_OPTIONS) break;
  }
  if (o.length < POLL_MIN_OPTIONS) return null;
  const out: PollMeta = { q, o };
  if (p.multi === true) out.multi = true;
  return out;
}

/** Text older apps show instead of the poll: question + numbered options (people can still answer by number). */
export function pollFallbackText(p: PollMeta): string {
  return `📊 ${p.q}\n${p.o.map((opt, i) => `${i + 1}. ${opt}`).join('\n')}`;
}

/** Normalises a ballot. Empty ballot = vote withdrawn. Returns null if invalid. */
export function normaliseBallot(choices: unknown, optionCount: number, multi: boolean): number[] | null {
  if (!Array.isArray(choices)) return null;
  const uniq: number[] = [];
  for (const c of choices) {
    if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c >= optionCount) return null;
    if (!uniq.includes(c)) uniq.push(c);
  }
  if (!multi && uniq.length > 1) return null;
  return uniq.sort((a, b) => a - b);
}

/** One ballot per voter (the verified sender). A later ballot replaces the earlier one; empty removes it. */
export function applyBallot(
  votes: Record<number, number[]> | undefined,
  voter: number,
  ballot: number[],
): Record<number, number[]> {
  const next: Record<number, number[]> = { ...(votes ?? {}) };
  if (!isMemberId(voter)) return next;
  if (ballot.length === 0) delete next[voter];
  else next[voter] = ballot;
  return next;
}

export interface PollTally {
  counts: number[];
  voters: number;
  /** Index of the leading option(s). */
  leaders: number[];
}

export function tallyPoll(optionCount: number, votes: Record<number, number[]> | undefined): PollTally {
  const counts = new Array<number>(optionCount).fill(0);
  let voters = 0;
  for (const ballot of Object.values(votes ?? {})) {
    if (!Array.isArray(ballot) || ballot.length === 0) continue;
    voters++;
    for (const i of ballot) if (i >= 0 && i < optionCount) counts[i]! += 1;
  }
  const max = Math.max(0, ...counts);
  const leaders = max > 0 ? counts.flatMap((c, i) => (c === max ? [i] : [])) : [];
  return { counts, voters, leaders };
}

// ---------------------------------------------------------------- view once
export const VIEW_ONCE_MAX_B64 = 90_000;

export interface ViewOnceMeta {
  b64: string;
  w?: number;
  h?: number;
}

export function parseViewOnce(raw: unknown): ViewOnceMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const v = raw as Record<string, unknown>;
  if (typeof v.b64 !== 'string' || v.b64.length < 16 || v.b64.length > VIEW_ONCE_MAX_B64) return null;
  if (!/^[A-Za-z0-9+/=]+$/.test(v.b64)) return null;
  const out: ViewOnceMeta = { b64: v.b64 };
  if (typeof v.w === 'number' && v.w > 0 && v.w <= 4096) out.w = Math.round(v.w);
  if (typeof v.h === 'number' && v.h > 0 && v.h <= 4096) out.h = Math.round(v.h);
  return out;
}

// ---------------------------------------------------------------- live location
/** §99 step 3, A5 (U020): 30 min and 4 h added; all stay inside LIVE_MAX_MS, so older builds accept them. */
export const LIVE_DURATIONS_MS = [15 * 60_000, 30 * 60_000, 60 * 60_000, 4 * 3600_000, 8 * 3600_000] as const;
export const LIVE_MAX_MS = 8 * 3600_000;
export const LIVE_UPDATE_EVERY_MS = 60_000;
const CLOCK_SKEW_MS = 2 * 60_000;

export interface LiveMeta {
  until: number;
}

/** `ts` = message send time. The share can never last more than 8 h (+ clock skew). */
export function parseLiveMeta(raw: unknown, ts: number): LiveMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const until = (raw as Record<string, unknown>).until;
  if (!isTs(until) || !isTs(ts)) return null;
  if (until <= ts || until > ts + LIVE_MAX_MS + CLOCK_SKEW_MS) return null;
  return { until: Math.round(until) };
}

export function isLiveActive(live: { until: number; ended?: boolean } | undefined, now: number): boolean {
  return !!live && !live.ended && now < live.until;
}

/** Only the author of the live-location message may move or stop it, and only until it expires. */
export function canApplyLiveUpdate(orig: { senderId: number; liveUntil?: number; ended?: boolean }, from: number, at: number): boolean {
  if (!isMemberId(from) || from !== orig.senderId) return false;
  if (!orig.liveUntil || orig.ended) return false;
  return isTs(at) && at <= orig.liveUntil + CLOCK_SKEW_MS;
}

export function isValidCoord(lat: unknown, lng: unknown): boolean {
  return (
    typeof lat === 'number' && Number.isFinite(lat) && lat >= -90 && lat <= 90 &&
    typeof lng === 'number' && Number.isFinite(lng) && lng >= -180 && lng <= 180
  );
}

// ---------------------------------------------------------------- stickers
const STICKER_ID_RE = /^[a-z0-9_]{1,24}$/;
export function parseStickerId(raw: unknown): string | null {
  return typeof raw === 'string' && STICKER_ID_RE.test(raw) ? raw : null;
}

// ---------------------------------------------------------------- big media announce (video / document)
export type BulkKind = 'video' | 'doc';

export interface BulkMeta {
  k: BulkKind;
  name: string;
  mime: string;
  size: number;
  /** Number of chunks the sender will send on the fast link. */
  n: number;
  /** base64 32-byte per-file ChaCha20-Poly1305 key (travels inside the group/E2E-encrypted message). */
  key: string;
  dur?: number;
  w?: number;
  h?: number;
}

export const BULK_MAX_BYTES_META = 3 * 1024 * 1024;
export const BULK_MAX_CHUNKS_META = 420;

export function parseBulkMeta(raw: unknown): BulkMeta | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  if (b.k !== 'video' && b.k !== 'doc') return null;
  const name = cleanText(b.name, 140);
  const mime = cleanText(b.mime, 100);
  if (!name || !mime) return null;
  if (typeof b.size !== 'number' || !Number.isFinite(b.size) || b.size <= 0 || b.size > BULK_MAX_BYTES_META) return null;
  if (typeof b.n !== 'number' || !Number.isInteger(b.n) || b.n < 1 || b.n > BULK_MAX_CHUNKS_META) return null;
  if (typeof b.key !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(b.key)) return null;
  if (b.k === 'video' && !mime.startsWith('video/')) return null;
  const out: BulkMeta = { k: b.k, name, mime, size: Math.floor(b.size), n: b.n, key: b.key };
  if (typeof b.dur === 'number' && b.dur > 0 && b.dur < 3600) out.dur = Math.round(b.dur);
  if (typeof b.w === 'number' && b.w > 0 && b.w <= 8192) out.w = Math.round(b.w);
  if (typeof b.h === 'number' && b.h > 0 && b.h <= 8192) out.h = Math.round(b.h);
  return out;
}

export function formatBytes(n: number): string {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${Math.round(n / 1024)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/** Fallback line for older apps; `hint` is a short sentence in the sender's language (e.g. "Update RoamMesh to open"). */
export function bulkFallbackText(b: Pick<BulkMeta, 'k' | 'name' | 'size'>, hint?: string): string {
  const base = `${b.k === 'video' ? '🎬' : '📎'} ${b.name} · ${formatBytes(b.size)}`;
  return hint ? `${base}\n${hint}` : base;
}

// ---------------------------------------------------------------- statuses (24 h)
export const STATUS_TTL_MS = 24 * 3600_000;
export const STATUS_MAX_TEXT = 280;
export const STATUS_BACKGROUNDS = 8;

// ---------------------------------------------------------------- rich chat_ctrl
export type RichCtrl =
  | { k: 'vote'; id: string; tid: string; ch: number[]; at: number }
  | { k: 'pin'; id: string; tid: string; rm?: boolean; at: number }
  | { k: 'live'; id: string; tid: string; lat?: number; lng?: number; end?: boolean; at: number }
  | { k: 'vo_open'; id: string; tid: string; at: number }
  | { k: 'mreq'; id: string; tid: string; at: number }
  | { k: 'status'; id: string; sid: string; txt?: string; bg?: number; rm?: boolean; at: number }
  | { k: 'st_seen'; id: string; sid: string; at: number };

export const RICH_CTRL_KINDS: ReadonlySet<string> = new Set(['vote', 'pin', 'live', 'vo_open', 'mreq', 'status', 'st_seen']);

/** Parses a decrypted `chat_ctrl` body carrying one of the 1.1.3 rich control kinds. Never throws. */
export function parseRichCtrl(raw: unknown): RichCtrl | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  if (typeof b.k !== 'string' || !RICH_CTRL_KINDS.has(b.k)) return null;
  if (!isId(b.id) || !isTs(b.at)) return null;
  if (b.rv !== undefined && (typeof b.rv !== 'number' || b.rv < RICH_VERSION)) return null;
  const id = b.id;
  const at = b.at;
  if (b.k === 'status' || b.k === 'st_seen') {
    if (!isId(b.sid)) return null;
    if (b.k === 'st_seen') return { k: 'st_seen', id, sid: b.sid, at };
    if (b.rm === true) return { k: 'status', id, sid: b.sid, rm: true, at };
    const txt = cleanText(b.txt, STATUS_MAX_TEXT);
    if (!txt) return null;
    const bg = typeof b.bg === 'number' && Number.isInteger(b.bg) && b.bg >= 0 && b.bg < STATUS_BACKGROUNDS ? b.bg : 0;
    return { k: 'status', id, sid: b.sid, txt, bg, at };
  }
  if (!isId(b.tid)) return null;
  const tid = b.tid;
  switch (b.k) {
    case 'vote': {
      if (!Array.isArray(b.ch) || b.ch.length > POLL_MAX_OPTIONS) return null;
      const ch: number[] = [];
      for (const c of b.ch) {
        if (typeof c !== 'number' || !Number.isInteger(c) || c < 0 || c >= POLL_MAX_OPTIONS) return null;
        if (!ch.includes(c)) ch.push(c);
      }
      return { k: 'vote', id, tid, ch, at };
    }
    case 'pin':
      return b.rm === true ? { k: 'pin', id, tid, rm: true, at } : { k: 'pin', id, tid, at };
    case 'live': {
      if (b.end === true) return { k: 'live', id, tid, end: true, at };
      if (!isValidCoord(b.lat, b.lng)) return null;
      return { k: 'live', id, tid, lat: b.lat as number, lng: b.lng as number, at };
    }
    case 'vo_open':
      return { k: 'vo_open', id, tid, at };
    case 'mreq':
      return { k: 'mreq', id, tid, at };
    default:
      return null;
  }
}

/** Status is valid for 24 h from its own timestamp; future timestamps beyond clock skew are rejected. */
export function isStatusFresh(at: number, now: number): boolean {
  return isTs(at) && at <= now + CLOCK_SKEW_MS && now - at < STATUS_TTL_MS;
}

/**
 * Pin-for-everyone authority. 1:1: either participant. Group: admins when the group has admins, otherwise any member
 * (groups created before admin roles existed).
 */
export function canApplyPin(ctx: { isGroup: boolean; admins?: readonly number[]; participants?: readonly number[] }, from: number): boolean {
  if (!isMemberId(from)) return false;
  if (!ctx.isGroup) return !ctx.participants || ctx.participants.includes(from);
  if (ctx.admins && ctx.admins.length > 0) return ctx.admins.includes(from);
  return true;
}

/** Only the recipient of a view-once photo can report it opened, and only the author can re-send big media. */
export function canReportViewOnceOpened(orig: { senderId: number; toId?: number }, from: number, selfId: number): boolean {
  if (!isMemberId(from) || from === orig.senderId) return false;
  if (orig.senderId !== selfId) return false;
  return orig.toId === undefined || orig.toId === from;
}

/**
 * A group "opened" report about a view-once photo that another member sent. It is genuine group traffic but not for
 * this phone: only the photo's sender records who opened it. The receiver processes it (nothing to keep) and may
 * answer with a processing ACK, so the opener does not retry it to every member until it expires.
 */
export function isViewOnceOpenedForAnotherSender(orig: { senderId: number; toId?: number }, from: number, selfId: number): boolean {
  return isMemberId(from) && from !== orig.senderId && orig.senderId !== selfId && orig.toId === undefined;
}

/** A live-share control from the share's own sender when the share has already ended here: nothing is left to change. */
export function isLiveShareAlreadyEnded(orig: { senderId: number; ended?: boolean }, from: number): boolean {
  return isMemberId(from) && from === orig.senderId && orig.ended === true;
}

/** Rate limit for media re-send requests: at most once per message per minute. */
export function shouldServeMediaRequest(lastServedMs: number | undefined, now: number): boolean {
  return lastServedMs === undefined || now - lastServedMs >= 60_000;
}
