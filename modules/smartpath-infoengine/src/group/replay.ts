// SmartPath Apps — confidential. Persisted replay windows (section 7): one 512-bit sliding window per (groupTag, sid),
// a session-age bound, per-group epoch floors and a corrupt-store global floor. Pruning never re-admits a replay:
// every removed session raises its group's floor to at least its epoch time, and floors are never lowered.
import { fromBase64, toBase64 } from '../engine';
import {
  IE_EPOCH_MAX_AGE_MS,
  IE_EPOCH_MAX_AHEAD_MS,
  IE_MAX_SEQUENCE,
  IE_PRUNE_GRACE_MS,
  IE_REPLAY_KV_KEY,
  IE_REPLAY_MAX_SIDS,
  IE_REPLAY_WINDOW_BITS,
} from './constants';
import { isCanonicalBase64 } from './field';
import { parseGroupSid, type GroupSid } from './sid';

export interface KvPort {
  get(key: string): Promise<string | null>;
  set(key: string, value: string): Promise<void>;
}

export type ReplayVerdict = 'ok' | 'replay' | 'too-old' | 'session-age';

const BITMAP_BYTES = IE_REPLAY_WINDOW_BITS / 8; // 64
const PRUNE_AGE_MS = IE_EPOCH_MAX_AGE_MS + IE_PRUNE_GRACE_MS; // 48 h 10 min
const EMPTY_GROUP_DROP_MS = 7 * 24 * 3600_000;
const PRUNE_INTERVAL_MS = 60_000;
const TAG_RE = /^[0-9a-f]{16}$/;

interface Entry {
  hi: number;
  b: Uint8Array; // bit i (0..511): sequence hi - i accepted; byte i >> 3, mask 1 << (i & 7)
  epochMs: number;
}
interface Group {
  f: number; // floor: every epoch at or below it is refused
  s: Map<string, Entry>; // key: base64 of the 18-byte sid
}
interface Deferred {
  promise: Promise<void>;
  resolve: () => void;
  reject: (e: unknown) => void;
}

function deferred(): Deferred {
  let resolve!: () => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<void>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const getBit = (b: Uint8Array, i: number): boolean => (b[i >> 3]! & (1 << (i & 7))) !== 0;
const setBit = (b: Uint8Array, i: number): void => {
  b[i >> 3] = b[i >> 3]! | (1 << (i & 7));
};
const isSeq = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 1 && n <= IE_MAX_SEQUENCE;
const isTime = (n: unknown): n is number => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0;
const isPlainObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const hasExactKeys = (o: Record<string, unknown>, keys: string[]): boolean => {
  const k = Object.keys(o);
  return k.length === keys.length && keys.every((x) => Object.prototype.hasOwnProperty.call(o, x));
};

export class ReplayStore {
  readonly ready: boolean = true;
  private F = 0; // global floor (corrupt store); 0 = none
  private readonly groups = new Map<string, Group>();
  private dirty = false;
  private lastNow = 0;
  private lastPruneAt = Number.NEGATIVE_INFINITY;
  private inFlight: Promise<void> | null = null;
  private next: Deferred | null = null;

  private constructor(private readonly kv: KvPort | null, private readonly key: string) {}

  /** Loads the store. Missing value: empty. Unreadable or invalid value: empty with global floor F = now (fail closed). */
  static async load(kv: KvPort, now: number, key: string = IE_REPLAY_KV_KEY): Promise<ReplayStore> {
    if (!Number.isFinite(now)) throw new RangeError('replay store: invalid clock');
    let raw: unknown;
    let readable = true;
    try {
      raw = await kv.get(key);
    } catch {
      readable = false;
    }
    if (readable && (raw === null || raw === undefined)) {
      const fresh = new ReplayStore(kv, key);
      fresh.lastNow = now;
      fresh.prune(now);
      return fresh;
    }
    const parsed = readable && typeof raw === 'string' ? ReplayStore.parse(raw, now, kv, key) : null;
    if (parsed) return parsed;
    const store = new ReplayStore(kv, key);
    store.F = Math.floor(now);
    store.lastNow = now;
    store.lastPruneAt = now;
    store.dirty = true;
    return store;
  }

  /** A store rebuilt from toJSON() output, without storage (flush rejects while dirty). null on any invalid field. */
  static fromJSON(json: string, now: number): ReplayStore | null {
    return ReplayStore.parse(json, now, null, IE_REPLAY_KV_KEY);
  }

  private static parse(json: string, now: number, kv: KvPort | null, key: string): ReplayStore | null {
    if (typeof json !== 'string' || !Number.isFinite(now)) return null;
    let v: unknown;
    try {
      v = JSON.parse(json);
    } catch {
      return null;
    }
    if (!isPlainObject(v) || !hasExactKeys(v, ['v', 'F', 'g']) || v.v !== 1 || !isTime(v.F) || !isPlainObject(v.g)) return null;
    const store = new ReplayStore(kv, key);
    store.F = v.F;
    for (const [tag, gv] of Object.entries(v.g)) {
      if (!TAG_RE.test(tag) || !isPlainObject(gv) || !hasExactKeys(gv, ['f', 's']) || !isTime(gv.f) || !isPlainObject(gv.s)) return null;
      const group: Group = { f: gv.f, s: new Map() };
      for (const [sidKey, ev] of Object.entries(gv.s)) {
        if (sidKey.length !== 24 || !isCanonicalBase64(sidKey)) return null;
        const sid = parseGroupSid(fromBase64(sidKey));
        if (!sid) return null;
        if (!Array.isArray(ev) || ev.length !== 2) return null;
        const [hi, bText] = ev as unknown[];
        if (!isSeq(hi) || typeof bText !== 'string' || bText.length !== 88 || !isCanonicalBase64(bText)) return null;
        const b = fromBase64(bText);
        if (b.length !== BITMAP_BYTES || !getBit(b, 0)) return null;
        for (let i = hi; i < IE_REPLAY_WINDOW_BITS; i++) if (getBit(b, i)) return null; // bit for a sequence below 1
        group.s.set(sidKey, { hi, b, epochMs: sid.epochMs });
      }
      store.groups.set(tag, group);
    }
    store.lastNow = now;
    store.prune(now);
    if (!kv) store.dirty = false; // nothing to write to; a loaded store keeps prune's dirty flag so raised floors persist
    return store;
  }

  /** Pure. Session-age bound first (section 7.2), then the window (section 7.1). */
  check(groupTag: string, sid: GroupSid, seq: number, now: number): ReplayVerdict {
    if (!isSeq(seq)) return 'too-old';
    const parsed = sid && sid.bytes instanceof Uint8Array ? parseGroupSid(sid.bytes) : null;
    if (!parsed || typeof groupTag !== 'string' || !Number.isFinite(now)) return 'session-age';
    const ep = parsed.epochMs;
    if (ep < now - IE_EPOCH_MAX_AGE_MS || ep > now + IE_EPOCH_MAX_AHEAD_MS) return 'session-age';
    const g = this.groups.get(groupTag);
    if (g && ep <= g.f) return 'session-age';
    if (ep <= this.F) return 'session-age';
    const e = g?.s.get(toBase64(parsed.bytes));
    if (!e || seq > e.hi) return 'ok';
    const d = e.hi - seq;
    if (d >= IE_REPLAY_WINDOW_BITS) return 'too-old';
    return getBit(e.b, d) ? 'replay' : 'ok';
  }

  /** Call only after the AEAD tag verified. A no-op unless check() says 'ok', so the floor invariant always holds. */
  mark(groupTag: string, sid: GroupSid, seq: number, now: number): void {
    if (this.check(groupTag, sid, seq, now) !== 'ok') return;
    const parsed = parseGroupSid(sid.bytes)!;
    const sidKey = toBase64(parsed.bytes);
    let g = this.groups.get(groupTag);
    if (!g) {
      g = { f: 0, s: new Map() };
      this.groups.set(groupTag, g);
    }
    const e = g.s.get(sidKey);
    if (!e) {
      const b = new Uint8Array(BITMAP_BYTES);
      setBit(b, 0);
      g.s.set(sidKey, { hi: seq, b, epochMs: parsed.epochMs });
    } else if (seq > e.hi) {
      const s = seq - e.hi;
      const nb = new Uint8Array(BITMAP_BYTES);
      if (s < IE_REPLAY_WINDOW_BITS) for (let i = IE_REPLAY_WINDOW_BITS - 1; i >= s; i--) if (getBit(e.b, i - s)) setBit(nb, i);
      setBit(nb, 0);
      e.b = nb;
      e.hi = seq;
    } else {
      setBit(e.b, e.hi - seq);
    }
    this.dirty = true;
    if (now > this.lastNow) this.lastNow = now;
    this.enforceCap();
  }

  /** Age pruning, the 1,024-session cap, empty-group cleanup and global-floor expiry (section 7.3). */
  prune(now: number): void {
    if (!Number.isFinite(now)) return;
    let changed = false;
    const cutoff = now - PRUNE_AGE_MS;
    for (const g of this.groups.values()) {
      for (const [k, e] of g.s) {
        if (e.epochMs < cutoff) {
          if (e.epochMs > g.f) g.f = e.epochMs;
          g.s.delete(k);
          changed = true;
        }
      }
      for (const [k, e] of g.s) {
        if (e.epochMs <= g.f) {
          g.s.delete(k);
          changed = true;
        }
      }
    }
    if (this.enforceCap()) changed = true;
    for (const [tag, g] of this.groups) {
      if (g.s.size === 0 && g.f < now - EMPTY_GROUP_DROP_MS) {
        this.groups.delete(tag);
        changed = true;
      }
    }
    if (this.F > 0 && now > this.F + PRUNE_AGE_MS) {
      this.F = 0;
      changed = true;
    }
    this.lastPruneAt = now;
    if (changed) this.dirty = true;
  }

  private enforceCap(): boolean {
    let total = 0;
    for (const g of this.groups.values()) total += g.s.size;
    let changed = false;
    while (total > IE_REPLAY_MAX_SIDS) {
      let best: { g: Group; ep: number } | null = null;
      for (const g of this.groups.values()) for (const e of g.s.values()) if (!best || e.epochMs < best.ep) best = { g, ep: e.epochMs };
      if (!best) break;
      if (best.ep > best.g.f) best.g.f = best.ep;
      for (const [k, e] of best.g.s) {
        if (e.epochMs <= best.g.f) {
          best.g.s.delete(k);
          total--;
        }
      }
      changed = true;
    }
    if (changed) this.dirty = true;
    return changed;
  }

  /**
   * Coalesced write: at most one in flight; calls made during a write share the next write, which serialises the
   * state at its start. A failure rejects only its own awaiters and leaves the store dirty. Prunes first when the
   * last prune (on the latest clock value seen by mark) is a minute old.
   */
  flush(): Promise<void> {
    if (this.inFlight) {
      if (!this.next) this.next = deferred();
      return this.next.promise;
    }
    return this.startWrite();
  }

  private startWrite(): Promise<void> {
    if (this.lastNow - this.lastPruneAt >= PRUNE_INTERVAL_MS) this.prune(this.lastNow);
    if (!this.dirty) return Promise.resolve();
    const kv = this.kv;
    if (!kv) return Promise.reject(new Error('replay store: no storage'));
    const snapshot = this.toJSON();
    this.dirty = false;
    const done = (async () => {
      await kv.set(this.key, snapshot);
    })().catch((err: unknown) => {
      this.dirty = true;
      throw err;
    });
    this.inFlight = done;
    const settle = (): void => {
      this.inFlight = null;
      const n = this.next;
      this.next = null;
      if (n) this.startWrite().then(n.resolve, n.reject);
    };
    done.then(settle, settle);
    return done;
  }

  toJSON(): string {
    const g: Record<string, { f: number; s: Record<string, [number, string]> }> = {};
    for (const [tag, grp] of this.groups) {
      const s: Record<string, [number, string]> = {};
      for (const [k, e] of grp.s) s[k] = [e.hi, toBase64(e.b)];
      g[tag] = { f: grp.f, s };
    }
    return JSON.stringify({ v: 1, F: this.F, g });
  }

  sizeForTest(): { groups: number; sids: number } {
    let sids = 0;
    for (const g of this.groups.values()) sids += g.s.size;
    return { groups: this.groups.size, sids };
  }
}
