/**
 * Duplicate suppression and replay protection primitives. All are bounded in memory and can be saved and restored,
 * so a process restart does not re-deliver or re-relay what was already handled.
 */

/** Insertion-ordered set with a per-entry deadline and a hard size cap (oldest out first). */
export class SeenCache {
  private map = new Map<string, number>();
  private readonly maxEntries: number;

  constructor(maxEntries = 20_000) {
    this.maxEntries = maxEntries;
  }

  has(id: string, nowMs: number): boolean {
    const until = this.map.get(id);
    if (until === undefined) return false;
    if (nowMs >= until) {
      this.map.delete(id);
      return false;
    }
    return true;
  }

  /** Remembers `id` until `untilMs` (callers pass the packet's own expiry, so a replay inside its lifetime is caught). */
  add(id: string, untilMs: number): void {
    this.map.delete(id);
    this.map.set(id, untilMs);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }

  prune(nowMs: number): void {
    for (const [id, until] of this.map) if (nowMs >= until) this.map.delete(id);
  }

  get size(): number {
    return this.map.size;
  }

  snapshot(nowMs: number): Array<[string, number]> {
    this.prune(nowMs);
    return Array.from(this.map.entries());
  }

  restore(entries: unknown, nowMs: number): number {
    if (!Array.isArray(entries)) return 0;
    let n = 0;
    for (const e of entries) {
      if (!Array.isArray(e) || typeof e[0] !== 'string' || typeof e[1] !== 'number' || !(e[1] > nowMs)) continue;
      this.add(e[0], e[1]);
      n++;
    }
    return n;
  }
}

/**
 * Sliding anti-replay window over a strictly increasing 64-bit style counter (the IPsec / DTLS construction):
 * accepts each counter value at most once and tolerates reordering of up to `size` positions.
 */
export class ReplayWindow {
  private top = -1;
  private readonly bits: Uint8Array;
  private readonly size: number;

  constructor(size = 128) {
    this.size = size;
    this.bits = new Uint8Array(size);
  }

  /** Would this counter be accepted? (No state change.) */
  check(counter: number): boolean {
    if (!Number.isSafeInteger(counter) || counter < 0) return false;
    if (counter > this.top) return true;
    if (this.top - counter >= this.size) return false;
    return this.bits[counter % this.size] !== 1;
  }

  /** Records the counter. Call only after the record authenticated. Returns false if it was a replay. */
  accept(counter: number): boolean {
    if (!this.check(counter)) return false;
    if (counter > this.top) {
      const advance = Math.min(this.size, counter - this.top);
      for (let i = 1; i <= advance; i++) this.bits[(this.top + i) % this.size] = 0;
      this.top = counter;
    }
    this.bits[counter % this.size] = 1;
    return true;
  }

  get highest(): number {
    return this.top;
  }
}

/** Fixed-window event counter keyed by string (rate budgets per neighbour, per origin, …). Bounded key count. */
export class WindowCounter {
  private map = new Map<string, { start: number; n: number; bytes: number }>();
  private readonly windowMs: number;
  private readonly maxKeys: number;

  constructor(windowMs: number, maxKeys = 2048) {
    this.windowMs = windowMs;
    this.maxKeys = maxKeys;
  }

  private slot(key: string, nowMs: number): { start: number; n: number; bytes: number } {
    let s = this.map.get(key);
    if (!s || nowMs - s.start >= this.windowMs) {
      s = { start: nowMs, n: 0, bytes: 0 };
      this.map.delete(key);
      this.map.set(key, s);
      while (this.map.size > this.maxKeys) {
        const oldest = this.map.keys().next().value;
        if (oldest === undefined) break;
        this.map.delete(oldest);
      }
    }
    return s;
  }

  peek(key: string, nowMs: number): { n: number; bytes: number } {
    const s = this.map.get(key);
    if (!s || nowMs - s.start >= this.windowMs) return { n: 0, bytes: 0 };
    return { n: s.n, bytes: s.bytes };
  }

  /** Counts the event if it fits both limits; returns whether it was counted. */
  take(key: string, nowMs: number, maxEvents: number, bytes = 0, maxBytes = Number.POSITIVE_INFINITY): boolean {
    const s = this.slot(key, nowMs);
    if (s.n + 1 > maxEvents || s.bytes + bytes > maxBytes) return false;
    s.n += 1;
    s.bytes += bytes;
    return true;
  }
}
