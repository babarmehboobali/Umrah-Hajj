/**
 * v11.4.2 (t322u): bounded group-history catch-up on reconnect.
 *
 * Peers exchange recent message IDs (last 200 or 48 h) and fill gaps by
 * retransmitting the original signed frames kept in a carry-and-forward
 * history cache. HD / oversized media is never offered. Older builds drop
 * the unknown `hist_sync` channel. Rate and size caps keep a reconnect from
 * flooding the mesh.
 */
import type { MeshChannel, WireFrame } from './MeshProtocol';

export const HISTORY_MAX_IDS = 200;
export const HISTORY_MAX_AGE_MS = 48 * 3600_000;
export const HISTORY_OFFER_MIN_INTERVAL_MS = 15_000;
export const HISTORY_MAX_WANT_IDS = 40;
export const HISTORY_MAX_REPLIES_PER_BATCH = 20;
export const HISTORY_MAX_REPLIES_PER_MINUTE = 60;
export const HISTORY_MAX_REPLY_BYTES = 80_000;
/** Same ceiling as a normal (non-HD) photo on the wire. */
export const HISTORY_MAX_MEDIA_B64 = 100_000;
/** Existing normal (non-HD) voice cap on the wire. */
export const HISTORY_MAX_VOICE_B64 = 180_000;

export type HistSyncKind = 'offer' | 'want';

export interface HistSyncBody {
  k: HistSyncKind;
  ids: string[];
  at: number;
}

export interface HistoryEntryMeta {
  id: string;
  ts: number;
  ch?: MeshChannel | string;
  mediaQuality?: string;
  payloadBytes?: number;
  deletedForAll?: boolean;
}

const CATCHUP_CHANNELS: ReadonlySet<string> = new Set(['chat', 'photo', 'voice', 'chat_ctrl', 'anchor', 'rollcall', 'chime']);

export function isCatchupEligible(meta: {
  ch?: string;
  mediaQuality?: string;
  payloadBytes?: number;
  deletedForAll?: boolean;
}): boolean {
  if (meta.deletedForAll) return false;
  if (meta.ch === 'media_hd' || meta.mediaQuality === 'hd') return false;
  if (meta.ch && !CATCHUP_CHANNELS.has(meta.ch)) return false;
  const bytes = meta.payloadBytes ?? 0;
  if (meta.ch === 'voice') return bytes <= HISTORY_MAX_VOICE_B64;
  if (bytes > HISTORY_MAX_MEDIA_B64) return false;
  return true;
}

export function collectOfferIds(
  items: HistoryEntryMeta[],
  now: number,
  maxIds = HISTORY_MAX_IDS,
  maxAgeMs = HISTORY_MAX_AGE_MS,
): string[] {
  const cutoff = now - maxAgeMs;
  const seen = new Set<string>();
  const eligible = items
    .filter((m) => m.id && m.ts >= cutoff && m.ts <= now + 60_000 && isCatchupEligible(m))
    .sort((a, b) => b.ts - a.ts);
  const ids: string[] = [];
  for (const m of eligible) {
    if (seen.has(m.id)) continue;
    seen.add(m.id);
    ids.push(m.id);
    if (ids.length >= maxIds) break;
  }
  return ids;
}

export function findMissingIds(have: Iterable<string>, offered: string[], maxWant = HISTORY_MAX_WANT_IDS): string[] {
  const owned = new Set(have);
  const missing: string[] = [];
  const seen = new Set<string>();
  for (const id of offered) {
    if (typeof id !== 'string' || id.length < 8 || id.length > 64) continue;
    if (owned.has(id) || seen.has(id)) continue;
    seen.add(id);
    missing.push(id);
    if (missing.length >= maxWant) break;
  }
  return missing;
}

export function canSendOffer(lastOfferMs: number, now: number, intervalMs = HISTORY_OFFER_MIN_INTERVAL_MS): boolean {
  return now - lastOfferMs >= intervalMs;
}

export function isHistSyncBody(v: unknown): v is HistSyncBody {
  return parseHistSyncBody(v) !== null;
}

export function parseHistSyncBody(v: unknown): HistSyncBody | null {
  if (!v || typeof v !== 'object') return null;
  const o = v as Record<string, unknown>;
  if (o.k !== 'offer' && o.k !== 'want') return null;
  if (typeof o.at !== 'number' || !Number.isFinite(o.at)) return null;
  if (!Array.isArray(o.ids)) return null;
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const id of o.ids) {
    if (typeof id !== 'string' || id.length < 8 || id.length > 64) continue;
    if (seen.has(id)) continue;
    seen.add(id);
    ids.push(id);
    if (ids.length >= HISTORY_MAX_IDS) break;
  }
  return { k: o.k, ids, at: o.at };
}

/** Sliding window: at most `maxPerMin` catch-up frames may leave this phone in any 60 s. */
export class HistoryReplyBudget {
  private stamps: number[] = [];
  constructor(private readonly maxPerMin = HISTORY_MAX_REPLIES_PER_MINUTE) {}

  allow(requested: number, now: number): number {
    const windowStart = now - 60_000;
    this.stamps = this.stamps.filter((t) => t > windowStart);
    const remaining = Math.max(0, this.maxPerMin - this.stamps.length);
    const granted = Math.max(0, Math.min(requested, remaining, HISTORY_MAX_REPLIES_PER_BATCH));
    for (let i = 0; i < granted; i++) this.stamps.push(now);
    return granted;
  }
}

interface HistoryCarryEntry {
  frame: WireFrame;
  bodyId: string;
  addedMs: number;
  ts: number;
  bytes: number;
}

/**
 * Own-group carry store for catch-up. Holds the original signed frames (not
 * decrypted payloads) so a reconnecting member can be filled in without
 * resealing. Bounded by count (200) and age (48 h). Never stores HD or
 * oversize media.
 */
export class GroupHistoryCache {
  private entries = new Map<string, HistoryCarryEntry>();

  constructor(
    private readonly maxIds = HISTORY_MAX_IDS,
    private readonly ttlMs = HISTORY_MAX_AGE_MS,
  ) {}

  add(
    frame: WireFrame,
    bodyId: string,
    now: number,
    opts?: { bytes?: number; mediaQuality?: string; ts?: number },
  ): boolean {
    if (!bodyId || bodyId.length < 8 || bodyId.length > 64) return false;
    if (!isCatchupEligible({
      ch: frame.ch,
      mediaQuality: opts?.mediaQuality,
      payloadBytes: opts?.bytes,
    })) return false;

    this.prune(now);

    const bytes = opts?.bytes ?? 0;
    const ts = opts?.ts ?? now;
    const existing = this.entries.get(bodyId);
    if (existing) {
      if (frame.ttl >= existing.frame.ttl) {
        existing.frame = frame;
        existing.addedMs = now;
        existing.ts = ts;
        existing.bytes = bytes;
      }
      return true;
    }

    while (this.entries.size >= this.maxIds) {
      const evictId = this.oldestId();
      if (evictId === undefined) return false;
      this.entries.delete(evictId);
    }

    this.entries.set(bodyId, { frame, bodyId, addedMs: now, ts, bytes });
    return true;
  }

  get(bodyId: string): WireFrame | undefined {
    return this.entries.get(bodyId)?.frame;
  }

  remove(bodyId: string): boolean {
    return this.entries.delete(bodyId);
  }

  recentIds(now: number): string[] {
    this.prune(now);
    return collectOfferIds(
      [...this.entries.values()].map((e) => ({
        id: e.bodyId,
        ts: e.ts,
        ch: e.frame.ch,
        payloadBytes: e.bytes,
      })),
      now,
      this.maxIds,
      this.ttlMs,
    );
  }

  take(ids: string[], maxBatch: number, maxBytes: number, now: number): WireFrame[] {
    this.prune(now);
    const out: WireFrame[] = [];
    let used = 0;
    for (const id of ids) {
      if (out.length >= maxBatch) break;
      const entry = this.entries.get(id);
      if (!entry) continue;
      if (used + entry.bytes > maxBytes && out.length > 0) break;
      if (entry.bytes > maxBytes) continue;
      out.push(entry.frame);
      used += entry.bytes;
    }
    return out;
  }

  get size(): number {
    return this.entries.size;
  }

  private prune(now: number): void {
    for (const [id, entry] of this.entries.entries()) {
      if (now - entry.ts >= this.ttlMs || now - entry.addedMs >= this.ttlMs) {
        this.entries.delete(id);
      }
    }
  }

  private oldestId(): string | undefined {
    let pick: { id: string; ts: number } | undefined;
    for (const [id, entry] of this.entries.entries()) {
      if (!pick || entry.ts < pick.ts) pick = { id, ts: entry.ts };
    }
    return pick?.id;
  }
}
