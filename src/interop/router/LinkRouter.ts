/**
 * Link-health + failover router across our own mesh and every linked network.
 *
 *  - Normal messages go to the FIRST healthy route in FALLBACK_ORDER; on error/timeout the next one is tried.
 *  - SOS fans out to ALL healthy enabled routes in parallel.
 *  - Per-route circuit breaker: closed → (N consecutive failures) → open for an exponential backoff →
 *    half-open (one trial) → closed on success / open again (longer) on failure.
 *  - Cross-route dedup: one message id is accepted once, whichever route it arrives on (and our own sends are
 *    pre-marked so their echo from another network is not shown again).
 *  - SMS is deliberately NOT a route type and can never be added (sending SMS costs money and needs consent each time).
 */

export type RouteId = 'mesh' | 'internet' | 'bitchat' | 'nipbe' | 'meshtastic' | 'meshcore' | 'telegram' | 'nostr' | 'matrix' | 'deltachat' | 'briar' | 'reticulum' | 'berty' | 'serval';

/**
 * Own offline mesh always first; then linked networks ranked by Play installs, top to least (t238u, same as
 * LINKED_NETWORKS in flags.ts). Routes that are switched off, not configured or not supported by this build are
 * simply skipped, so a high rank never forces traffic onto a network the user has not turned on. SOS ignores the
 * order and fans out to every healthy route at once.
 */
/** 'internet' = our own E2EE Worker bridge for the user's OWN group (frames stay sealed); always right after the radio mesh. */
export const FALLBACK_ORDER: readonly RouteId[] = ['mesh', 'internet', 'telegram', 'bitchat', 'briar', 'matrix', 'deltachat', 'meshtastic', 'nostr', 'meshcore', 'nipbe', 'reticulum', 'berty', 'serval'];

export interface RoutedMessage {
  msgId: string;
  kind: 'text' | 'sos';
  /** opaque per-route payload is produced by the route itself from this message */
  body: unknown;
}

export interface RouteTransport {
  readonly id: RouteId;
  /** cheap synchronous check: paired / connected / configured / flag on */
  isAvailable(): boolean;
  send(msg: RoutedMessage): Promise<void>;
}

export type BreakerState = 'closed' | 'open' | 'half_open';

export interface RouteHealth {
  id: RouteId;
  available: boolean;
  state: BreakerState;
  lastSuccessMs: number | null;
  lastErrorMs: number | null;
  lastError: string | null;
  errorCount: number;
  consecutiveFailures: number;
  openUntilMs: number | null;
}

export interface RouterOptions {
  now?: () => number;
  timeoutMs?: number;
  failureThreshold?: number;
  baseBackoffMs?: number;
  maxBackoffMs?: number;
  dedupTtlMs?: number;
  dedupMax?: number;
}

export interface Attempt {
  id: RouteId;
  ok: boolean;
  error?: string;
}

interface Breaker {
  state: BreakerState;
  consecutiveFailures: number;
  opens: number;
  openUntil: number;
  trialInFlight: boolean;
  lastSuccess: number | null;
  lastErrorAt: number | null;
  lastError: string | null;
  errorCount: number;
}

class RouteTimeout extends Error {
  constructor() {
    super('timeout');
  }
}

export class LinkRouter {
  private readonly routes = new Map<RouteId, RouteTransport>();
  private readonly breakers = new Map<RouteId, Breaker>();
  private readonly seen = new Map<string, number>();
  private readonly now: () => number;
  private readonly timeoutMs: number;
  private readonly threshold: number;
  private readonly baseBackoff: number;
  private readonly maxBackoff: number;
  private readonly dedupTtl: number;
  private readonly dedupMax: number;

  constructor(routes: RouteTransport[], opts: RouterOptions = {}) {
    for (const r of routes) {
      if (!(FALLBACK_ORDER as readonly string[]).includes(r.id)) throw new Error(`router: unsupported route ${String(r.id)}`);
      if (this.routes.has(r.id)) throw new Error(`router: duplicate route ${r.id}`);
      this.routes.set(r.id, r);
      this.breakers.set(r.id, { state: 'closed', consecutiveFailures: 0, opens: 0, openUntil: 0, trialInFlight: false, lastSuccess: null, lastErrorAt: null, lastError: null, errorCount: 0 });
    }
    this.now = opts.now ?? Date.now;
    this.timeoutMs = opts.timeoutMs ?? 8000;
    this.threshold = opts.failureThreshold ?? 3;
    this.baseBackoff = opts.baseBackoffMs ?? 15_000;
    this.maxBackoff = opts.maxBackoffMs ?? 10 * 60_000;
    this.dedupTtl = opts.dedupTtlMs ?? 30 * 60_000;
    this.dedupMax = opts.dedupMax ?? 5000;
  }

  health(): RouteHealth[] {
    return this.ordered().map((r) => {
      const b = this.breaker(r.id);
      return {
        id: r.id,
        available: safeAvailable(r),
        state: b.state,
        lastSuccessMs: b.lastSuccess,
        lastErrorMs: b.lastErrorAt,
        lastError: b.lastError,
        errorCount: b.errorCount,
        consecutiveFailures: b.consecutiveFailures,
        openUntilMs: b.state === 'open' ? b.openUntil : null,
      };
    });
  }

  /** Normal send: best healthy route first, fail over in order. */
  async send(msg: RoutedMessage): Promise<{ delivered: RouteId | null; attempts: Attempt[] }> {
    this.markSeen(msg.msgId);
    const attempts: Attempt[] = [];
    for (const r of this.ordered()) {
      if (!this.eligible(r)) continue;
      const a = await this.attempt(r, msg);
      attempts.push(a);
      if (a.ok) return { delivered: r.id, attempts };
    }
    return { delivered: null, attempts };
  }

  /** SOS: every healthy enabled route at once. */
  async sendSos(msg: RoutedMessage): Promise<{ delivered: RouteId[]; attempts: Attempt[] }> {
    this.markSeen(msg.msgId);
    const targets = this.ordered().filter((r) => this.eligible(r));
    const attempts = await Promise.all(targets.map((r) => this.attempt(r, { ...msg, kind: 'sos' })));
    return { delivered: attempts.filter((a) => a.ok).map((a) => a.id), attempts };
  }

  /** Inbound: returns true the first time a message id is seen on ANY route. Also counts as route success. */
  accept(msgId: string, from: RouteId): boolean {
    const b = this.breakers.get(from);
    if (b) b.lastSuccess = this.now();
    return this.markSeen(msgId);
  }

  // ---------------------------------------------------------------- internals
  private ordered(): RouteTransport[] {
    return FALLBACK_ORDER.map((id) => this.routes.get(id)).filter((r): r is RouteTransport => r !== undefined);
  }

  private breaker(id: RouteId): Breaker {
    return this.breakers.get(id)!;
  }

  private eligible(r: RouteTransport): boolean {
    if (!safeAvailable(r)) return false;
    const b = this.breaker(r.id);
    if (b.state === 'open') {
      if (this.now() < b.openUntil) return false;
      b.state = 'half_open';
      b.trialInFlight = false;
    }
    if (b.state === 'half_open') return !b.trialInFlight;
    return true;
  }

  private async attempt(r: RouteTransport, msg: RoutedMessage): Promise<Attempt> {
    const b = this.breaker(r.id);
    if (b.state === 'half_open') b.trialInFlight = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        r.send(msg),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new RouteTimeout()), this.timeoutMs);
        }),
      ]);
      b.state = 'closed';
      b.consecutiveFailures = 0;
      b.opens = 0;
      b.trialInFlight = false;
      b.lastSuccess = this.now();
      return { id: r.id, ok: true };
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      b.errorCount++;
      b.consecutiveFailures++;
      b.lastErrorAt = this.now();
      b.lastError = message.slice(0, 200);
      b.trialInFlight = false;
      if (b.state === 'half_open' || b.consecutiveFailures >= this.threshold) {
        b.opens++;
        b.state = 'open';
        b.openUntil = this.now() + Math.min(this.maxBackoff, this.baseBackoff * 2 ** (b.opens - 1));
      }
      return { id: r.id, ok: false, error: message };
    } finally {
      if (timer !== undefined) clearTimeout(timer);
    }
  }

  private markSeen(msgId: string): boolean {
    const t = this.now();
    const prev = this.seen.get(msgId);
    if (prev !== undefined && t - prev < this.dedupTtl) return false;
    this.seen.delete(msgId);
    this.seen.set(msgId, t);
    if (this.seen.size > this.dedupMax) {
      for (const [k, v] of this.seen) {
        if (this.seen.size <= this.dedupMax && t - v < this.dedupTtl) break;
        this.seen.delete(k);
      }
    }
    return true;
  }
}

function safeAvailable(r: RouteTransport): boolean {
  try {
    return r.isAvailable();
  } catch {
    return false;
  }
}
