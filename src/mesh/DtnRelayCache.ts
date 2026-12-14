import { FRIEND_CARRY_MAX_CACHE, FRIEND_CARRY_MAX_CIPHERTEXT, isFriendCarryFresh } from './FriendCarry';
/**
 * Bounded store-and-forward DTN relay carry buffer.
 * Holds encrypted wire frames received while disconnected / without open links so they can be
 * flushed when a peer link opens. Never inspects or decrypts `frame.env`.
 *
 * 11.5.0 / 1.1.0 (review C04/H03/H05/H10 + range):
 *  - foreign frames NEVER evict own-group frames (H05); own-group SOS is never evicted;
 *  - byte cap in addition to the frame cap;
 *  - Spray-and-Wait: each carried frame has a copy budget; every hand-off to a DIFFERENT phone spends one copy, and
 *    when the budget is spent the frame only waits (kept for de-dup / delete-for-everyone until it expires);
 *  - per-peer hand-off history so a newly met phone gets exactly the frames it has not had from us (H10), and a frame
 *    is never handed back to the phone it came from;
 *  - serialize()/restore() so the carry buffer survives process death (persisted encrypted by DtnPersistence).
 */

import { dtnPriority, type MeshChannel, type WireFrame } from './MeshProtocol';

export { dtnPriority };

export const MAX_DTN_FRAMES = 60;
/** Foreign (other groups / crowd) frames may occupy at most this many of the 60 slots. */
export const MAX_FOREIGN_DTN_FRAMES = 20;
/** Total carried bytes (encoded frames). Keeps the encrypted snapshot small. */
export const MAX_DTN_BYTES = 512 * 1024;
export const DTN_TTL_MS = 20 * 60_000;
export const DTN_FLUSH_COOLDOWN_MS = 15_000;
/**
 * 11.6.0 "Group mailbox": a phone that is plugged in and opted in keeps encrypted frames for much longer and in larger
 * numbers, so members who were out of range get what they missed when they return. Same encrypted frames, same
 * spray-and-wait hand-off rules; nothing is decrypted. TTL stays below the 24 h envelope clock window on purpose.
 */
export const MAILBOX_MAX_FRAMES = 300;
export const MAILBOX_MAX_BYTES = 2 * 1024 * 1024;
export const MAILBOX_TTL_MS = 12 * 60 * 60_000;
export const MAILBOX_SPRAY_COPIES_OWN = 24;
/** Spray-and-Wait copy budgets (hand-offs to distinct phones). */
export const SPRAY_COPIES_OWN = 8;
export const SPRAY_COPIES_OWN_SOS = 12;
export const SPRAY_COPIES_FOREIGN = 4;
export const SPRAY_COPIES_FOREIGN_SOS = 6;
const MAX_SENT_TO = 32;
export const DTN_SNAPSHOT_VERSION = 1;

const FOREIGN_SKIP_CHANNELS: ReadonlySet<MeshChannel> = new Set<MeshChannel>([
  'typing',
  'hello',
  'avatar',
  'beacon_relay',
  'photo',
  'voice',
]);

export interface DtnCarryEntry {
  frame: WireFrame;
  isForeign: boolean;
  addedMs: number;
  lastFlushedMs: number;
  bytes: number;
  copiesLeft: number;
  /** Immediate neighbour the frame came from (kept for budget accounting, never handed back). */
  ingressPeer?: string;
  sentTo: string[];
  /**
   * B3.4 review: an own-group beacon_relay frame wrapping a member's SOS / stillness beacon (emergency location),
   * decided from the decrypted body at receipt. Carried under Emergency relay, not Offline group relay. Always a boolean
   * on own beacon_relay entries; a snapshot entry without it (older build) is not restored.
   */
  emergency?: boolean;
  /**
   * B3.4 review: a foreign SOS-labelled frame that the foreign SOS limiter admitted at receipt. Only such a frame is
   * carried under Emergency relay alone; beyond the limiter its label also needs the ordinary control (Offline community
   * relay). Absent (an older snapshot) means not admitted.
   */
  sosAdmitted?: boolean;
}

export interface DtnDueItem {
  frame: WireFrame;
  isForeign: boolean;
  ingressPeer?: string;
  emergency?: boolean;
  sosAdmitted?: boolean;
}

export interface DtnSnapshot {
  v: typeof DTN_SNAPSHOT_VERSION;
  scope: string;
  entries: DtnCarryEntry[];
}

function isSosCh(ch: MeshChannel): boolean {
  return ch === 'sos' || ch === 'sos_cancel';
}

export function sprayCopiesFor(ch: MeshChannel, isForeign: boolean): number {
  if (isForeign) return isSosCh(ch) ? SPRAY_COPIES_FOREIGN_SOS : SPRAY_COPIES_FOREIGN;
  return isSosCh(ch) ? SPRAY_COPIES_OWN_SOS : SPRAY_COPIES_OWN;
}

export function frameBytes(frame: WireFrame): number {
  try {
    return new TextEncoder().encode(JSON.stringify(frame)).length;
  } catch {
    return Number.MAX_SAFE_INTEGER;
  }
}

export class DtnRelayCache {
  private entries = new Map<string, DtnCarryEntry>();
  /** Optional plaintext body-id index so delete-for-everyone can purge carry frames without decrypting env. */
  private bodyIndex = new Map<string, Set<string>>();
  private totalBytes = 0;
  private version = 0;

  private maxFrames: number;
  private ttlMs: number;
  private maxBytes: number;
  private mailboxOn = false;

  constructor(
    maxFrames = MAX_DTN_FRAMES,
    ttlMs = DTN_TTL_MS,
    private readonly flushCooldownMs = DTN_FLUSH_COOLDOWN_MS,
    private readonly maxForeignFrames = MAX_FOREIGN_DTN_FRAMES,
    maxBytes = MAX_DTN_BYTES,
  ) {
    this.maxFrames = maxFrames;
    this.ttlMs = ttlMs;
    this.maxBytes = maxBytes;
  }

  get mailboxMode(): boolean {
    return this.mailboxOn;
  }

  /**
   * Switches the larger/longer mailbox limits on or off. Turning it off never drops anything at once: entries simply
   * expire (or get evicted) under the normal limits from the next add()/prune().
   */
  setMailboxMode(on: boolean): void {
    if (on === this.mailboxOn) return;
    this.mailboxOn = on;
    this.maxFrames = on ? MAILBOX_MAX_FRAMES : MAX_DTN_FRAMES;
    this.ttlMs = on ? MAILBOX_TTL_MS : DTN_TTL_MS;
    this.maxBytes = on ? MAILBOX_MAX_BYTES : MAX_DTN_BYTES;
    this.version++;
  }

  /** Bumps on every mutation (persistence writes only when this changed). */
  get changeVersion(): number {
    return this.version;
  }

  /**
   * Buffers a frame for store-and-forward carry.
   * Skips ephemeral/heavy channels (`typing`, `hello`, `avatar`, `beacon_relay`, `photo`, `voice`)
   * when `isForeign === true`. Evicts lowest-priority (voice/photo), oldest entries first when full; never own SOS,
   * and a foreign frame can only ever displace another foreign frame.
   */
  add(frame: WireFrame, isForeign: boolean, now: number, opts?: { ingressPeer?: string | null; emergency?: boolean; sosAdmitted?: boolean }): boolean {
    // HD frames are never carried store-and-forward, even for the user's own group.
    if (frame.ch === 'media_hd' || frame.ch === 'hist_sync') return false;
    if (isForeign && FOREIGN_SKIP_CHANNELS.has(frame.ch)) {
      return false;
    }

    if (!Number.isFinite(now) || now < 0 || !Number.isInteger(frame.ttl) || frame.ttl < 0) return false;
    this.prune(now);
    const courier = frame.ch === 'friend_carry';
    if (courier) {
      const env = frame.env as { timestampMs?: unknown; ciphertextBase64?: unknown } | null;
      if (!isForeign || !env || !isFriendCarryFresh(env.timestampMs, now) ||
          typeof env.ciphertextBase64 !== 'string' || env.ciphertextBase64.length > FRIEND_CARRY_MAX_CIPHERTEXT) return false;
    }

    const existing = this.entries.get(frame.id);
    const replaceForeign = Boolean(existing?.isForeign && !isForeign);
    if (existing && !replaceForeign) {
      if (existing.isForeign !== isForeign || existing.frame.ch !== frame.ch || courier) return false;
      // Exact identity only. Never renew TTL or spray credits from another copy.
      return existing.frame.o === frame.o && existing.frame.rt === frame.rt &&
        JSON.stringify(existing.frame.env) === JSON.stringify(frame.env);
    }

    const bytes = frameBytes(frame);
    if (bytes > this.maxBytes) return false;
    const victims = new Set<string>(replaceForeign ? [frame.id] : []);
    let size = this.entries.size - victims.size;
    let used = this.totalBytes - (replaceForeign ? existing!.bytes : 0);
    let foreign = this.foreignCount() - (replaceForeign ? 1 : 0);
    const incomingPri = dtnPriority(frame.ch);
    if (courier) {
      const count = [...this.entries.values()].filter(e => e.frame.ch === 'friend_carry').length;
      if (count >= FRIEND_CARRY_MAX_CACHE || foreign >= this.maxForeignFrames ||
          size >= this.maxFrames || used + bytes > this.maxBytes) return false;
    }
    // Plan all evictions first. A rejected large frame must not destroy useful queued traffic.
    const candidates = [...this.entries.entries()].filter(([id, e]) => {
      if (victims.has(id)) return false;
      const pri = dtnPriority(e.frame.ch);
      if (isForeign) return e.isForeign && pri >= incomingPri;
      return e.isForeign || (pri !== 0 && pri >= incomingPri);
    }).sort((a, b) => Number(b[1].isForeign) - Number(a[1].isForeign) ||
      dtnPriority(b[1].frame.ch) - dtnPriority(a[1].frame.ch) || a[1].addedMs - b[1].addedMs);
    for (const [id, e] of candidates) {
      if (size < this.maxFrames && used + bytes <= this.maxBytes && (!isForeign || foreign < this.maxForeignFrames)) break;
      victims.add(id); size--; used -= e.bytes; if (e.isForeign) foreign--;
    }
    if (size >= this.maxFrames || used + bytes > this.maxBytes || (isForeign && foreign >= this.maxForeignFrames)) return false;
    for (const id of victims) this.drop(id);

    this.entries.set(frame.id, {
      frame,
      isForeign,
      addedMs: now,
      lastFlushedMs: 0,
      bytes,
      copiesLeft: this.mailboxOn && !isForeign && !isSosCh(frame.ch) ? MAILBOX_SPRAY_COPIES_OWN : sprayCopiesFor(frame.ch, isForeign),
      ingressPeer: opts?.ingressPeer ?? undefined,
      sentTo: opts?.ingressPeer ? [opts.ingressPeer] : [],
      ...(!isForeign && frame.ch === 'beacon_relay' ? { emergency: opts?.emergency === true } : {}),
      ...(isForeign && isSosCh(frame.ch) ? { sosAdmitted: opts?.sosAdmitted === true } : {}),
    });
    this.totalBytes += bytes;
    this.version++;
    return true;
  }

  /**
   * Prunes expired entries and returns up to `maxBatch` frames eligible for flush, ordered SOS > location > text >
   * voice/photo. With `peerId` (a newly met phone), returns only frames that phone has not had from us, ignoring the
   * broadcast cooldown; without it, frames never flushed or last flushed at least `15_000 ms` ago.
   * Frames whose spray copies are spent are never returned (wait phase).
   */
  due(now: number, maxBatch = 12, peerId?: string | null): DtnDueItem[] {
    this.prune(now);
    if (maxBatch <= 0 || this.entries.size === 0) return [];

    const ready: Array<DtnDueItem & { pri: number; addedMs: number }> = [];
    for (const entry of this.entries.values()) {
      if (entry.copiesLeft <= 0) continue;
      if (peerId) {
        if (entry.sentTo.includes(peerId) || entry.ingressPeer === peerId) continue;
      } else {
        const isReady = entry.lastFlushedMs === 0 || now - entry.lastFlushedMs >= this.flushCooldownMs;
        if (!isReady) continue;
      }
      ready.push({ frame: entry.frame, isForeign: entry.isForeign, ingressPeer: entry.ingressPeer, emergency: entry.emergency, sosAdmitted: entry.sosAdmitted, pri: dtnPriority(entry.frame.ch), addedMs: entry.addedMs });
    }
    ready.sort((a, b) => a.pri - b.pri || Number(a.isForeign) - Number(b.isForeign) || a.addedMs - b.addedMs);
    return ready.slice(0, maxBatch).map(({ frame, isForeign, ingressPeer, emergency, sosAdmitted }) => ({ frame, isForeign, ingressPeer, emergency, sosAdmitted }));
  }

  /** Recheck a previously selected item after awaits, deletions and scope changes. */
  canFlush(frame: WireFrame, now: number, peerId?: string | null): boolean {
    this.prune(now);
    const entry = this.entries.get(frame.id);
    if (!entry || entry.frame !== frame || entry.copiesLeft <= 0) return false;
    if (peerId) return !entry.sentTo.includes(peerId) && entry.ingressPeer !== peerId;
    return entry.lastFlushedMs === 0 || now - entry.lastFlushedMs >= this.flushCooldownMs;
  }

  /** Records a hand-off (one spray copy spent). `peerId` = the phone it was handed to (targeted flush). */
  markFlushed(id: string, now: number, peerId?: string | null): void {
    const entry = this.entries.get(id);
    if (!entry || entry.copiesLeft <= 0 || (peerId && (entry.sentTo.includes(peerId) || entry.ingressPeer === peerId))) return;
    entry.lastFlushedMs = now;
    entry.copiesLeft = Math.max(0, entry.copiesLeft - 1);
    if (peerId && !entry.sentTo.includes(peerId)) {
      entry.sentTo.push(peerId);
      if (entry.sentTo.length > MAX_SENT_TO) entry.sentTo.splice(0, entry.sentTo.length - MAX_SENT_TO);
    }
    this.version++;
  }

  copiesLeft(id: string): number | undefined {
    return this.entries.get(id)?.copiesLeft;
  }

  remove(id: string): void {
    this.drop(id);
  }

  /** Drops every own-group frame (group switched / removed). Foreign carry stays. */
  clearOwn(): number {
    let n = 0;
    for (const [id, e] of [...this.entries]) {
      if (!e.isForeign) {
        this.drop(id);
        n++;
      }
    }
    return n;
  }

  /**
   * Remember that a carried frame belongs to plaintext message `bodyId`.
   * No-op if the frame is not in the cache (already evicted or never added).
   */
  indexBody(frameId: string, bodyId: string): void {
    if (!bodyId || !this.entries.has(frameId)) return;
    let set = this.bodyIndex.get(bodyId);
    if (!set) {
      set = new Set();
      this.bodyIndex.set(bodyId, set);
    }
    set.add(frameId);
  }

  /** Drop every carried frame indexed under this plaintext message id. */
  removeByBodyId(bodyId: string): number {
    const set = this.bodyIndex.get(bodyId);
    if (!set) return 0;
    let n = 0;
    for (const id of [...set]) {
      if (this.entries.has(id)) n += 1;
      this.drop(id);
    }
    this.bodyIndex.delete(bodyId);
    return n;
  }

  get size(): number {
    return this.entries.size;
  }
  get bytes(): number {
    return this.totalBytes;
  }
  courierCount(now: number): number {
    this.prune(now);
    return [...this.entries.values()].filter(e => e.frame.ch === 'friend_carry').length;
  }
  /** Foreign (other people's) sealed frames currently held: community relay + courier. Shown live on Connection Status. */
  foreignCarriedCount(now: number): number {
    this.prune(now);
    return this.foreignCount();
  }
  /**
   * A14 (U062): community relay switched off. Drops every foreign (other people's) sealed frame at once, community relay
   * and Smart Courier alike; own frames stay. Returns how many were dropped.
   */
  clearForeign(): number {
    let n = 0;
    for (const [id, e] of [...this.entries]) {
      if (e.isForeign) {
        this.drop(id);
        n++;
      }
    }
    return n;
  }
  /**
   * B3.4: drops every carried frame the predicate selects (a relay control switched off, consent withdrawn, Stop All).
   * Returns how many were dropped.
   */
  dropWhere(pred: (e: { frame: WireFrame; isForeign: boolean; emergency?: boolean; sosAdmitted?: boolean }) => boolean): number {
    let n = 0;
    for (const [id, e] of [...this.entries]) {
      if (pred({ frame: e.frame, isForeign: e.isForeign, emergency: e.emergency, sosAdmitted: e.sosAdmitted })) {
        this.drop(id);
        n++;
      }
    }
    return n;
  }
  clearCourier(): void {
    for (const [id, entry] of this.entries) if (entry.frame.ch === 'friend_carry') this.drop(id);
  }
  get foreignSize(): number {
    return this.foreignCount();
  }

  // ---------------------------------------------------------------- persistence
  serialize(scope: string, now: number): DtnSnapshot {
    this.prune(now);
    return { v: DTN_SNAPSHOT_VERSION, scope, entries: [...this.entries.values()].map((e) => ({ ...e, sentTo: [...e.sentTo] })) };
  }

  /**
   * Restores a snapshot (after a restart). Expired entries are dropped; own-group entries are kept only when the
   * snapshot belongs to the same group scope; everything goes back through the normal caps.
   */
  restore(snap: unknown, scope: string, now: number): number {
    if (!snap || typeof snap !== 'object') return 0;
    const s = snap as Partial<DtnSnapshot>;
    if (s.v !== DTN_SNAPSHOT_VERSION || !Array.isArray(s.entries)) return 0;
    const sameScope = s.scope === scope;
    let n = 0;
    const list = [...s.entries].filter((e) => e && typeof e === 'object').sort((a, b) => (a.addedMs ?? 0) - (b.addedMs ?? 0));
    for (const e of list) {
      const f = e.frame as WireFrame | undefined;
      if (!f || typeof f.id !== 'string' || typeof f.ch !== 'string' || typeof e.addedMs !== 'number' || !Number.isFinite(e.addedMs) || e.addedMs < 0) continue;
      if (now - e.addedMs >= this.ttlFor(Boolean(e.isForeign)) || e.addedMs > now + 60_000) continue;
      if (!e.isForeign && !sameScope) continue;
      if (this.entries.has(f.id)) continue;
      // B3.4 review: an own beacon_relay entry from an older build does not say whether it is emergency location.
      if (!e.isForeign && f.ch === 'beacon_relay' && typeof e.emergency !== 'boolean') continue;
      if (!this.add(f, Boolean(e.isForeign), e.addedMs, { ingressPeer: typeof e.ingressPeer === 'string' ? e.ingressPeer : null, emergency: e.emergency === true, sosAdmitted: e.sosAdmitted === true })) continue;
      const cur = this.entries.get(f.id);
      if (!cur) continue;
      cur.lastFlushedMs = typeof e.lastFlushedMs === 'number' && Number.isFinite(e.lastFlushedMs) ? Math.min(now, Math.max(0, e.lastFlushedMs)) : 0;
      if (typeof e.copiesLeft === 'number' && Number.isFinite(e.copiesLeft)) cur.copiesLeft = Math.max(0, Math.min(cur.copiesLeft, Math.floor(e.copiesLeft)));
      if (Array.isArray(e.sentTo)) cur.sentTo = [...new Set(e.sentTo.filter((x): x is string => typeof x === 'string' && x.length <= 128))].slice(-MAX_SENT_TO);
      n++;
    }
    this.prune(now);
    return n;
  }

  // ---------------------------------------------------------------- internals
  private foreignCount(): number {
    let n = 0;
    for (const e of this.entries.values()) if (e.isForeign) n++;
    return n;
  }

  private drop(id: string): void {
    const e = this.entries.get(id);
    if (e) {
      this.entries.delete(id);
      this.totalBytes = Math.max(0, this.totalBytes - e.bytes);
      this.version++;
    }
    this.unindexFrame(id);
  }

  private unindexFrame(frameId: string): void {
    for (const [bodyId, set] of this.bodyIndex) {
      if (set.delete(frameId) && set.size === 0) this.bodyIndex.delete(bodyId);
    }
  }

  /** Relay audit L1: the mailbox's longer TTL is for own-group frames; other people's frames keep the normal TTL. */
  private ttlFor(isForeign: boolean): number {
    return isForeign ? Math.min(this.ttlMs, DTN_TTL_MS) : this.ttlMs;
  }

  private prune(now: number): void {
    for (const [id, entry] of [...this.entries.entries()]) {
      if (now - entry.addedMs >= this.ttlFor(entry.isForeign) || (entry.frame.ch === 'friend_carry' &&
          !isFriendCarryFresh((entry.frame.env as {timestampMs?: unknown} | null)?.timestampMs, now))) this.drop(id);
    }
  }

}
