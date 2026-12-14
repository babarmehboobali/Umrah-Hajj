/**
 * IdentityOutbox: durable queue of state-changing identity operations (documentation/identity/API_CONTRACT.md §3,
 * §6.4, §7.1, §9; ARCHITECTURE.md §5.2, §5.5, §11.13).
 *
 * - The operation_id (16 CSPRNG bytes, hex) is generated once at enqueue time and reused for every retry; the body is
 *   fixed when queued, so the request digest never changes; only transport headers are re-signed per attempt.
 * - Queued is never success: an entry leaves the outbox only after a verified 2xx (direct) or a verified sealed
 *   response (branded by sealed.ts), after the app has stored the confirmation (`onDone`), or when the app removes it
 *   explicitly (user cancels, profile deleted, a final refusal acknowledged). 428/429/503, ACCOUNT_RESTRICTED and
 *   VERIFICATION_REQUIRED keep it queued; there is no expiry.
 * - Retries never come sooner than Retry-After and back off exponentially (±20 % jitter) up to 6 hours.
 * - AUTHORIZATION_REQUIRED and REQUEST_EXPIRED (re-sign the headers) get one immediate re-sign, then the same back-off;
 *   a 401 that persists is held for the app to re-authenticate, and a REQUEST_EXPIRED whose body was built more than
 *   30 days ago is rebuilt (§3), so neither is ever a tight retry loop.
 * - The server clock offset (sd1 `ts`) is learned only from direct answers: a carried answer's server_time is as old as
 *   the carry, so using it would turn carry latency into a clock error and backdate every later request.
 * - Everything is persisted through the injected storage before a call resolves, so pending registrations survive
 *   restarts. Unreadable storage is an error, never an empty outbox (that would drop pending work).
 */

import type { Clock, RandomSource, Sha256 } from './crypto';
import { matches, toHex } from './encoding';
import { clientActionFor, parseErrorObject, parseErrorResponse } from './errors';
import type { ActionContext, ClientDecision, Disposition, SpinError } from './errors';
import { jcsBytes } from './jcs';
import type { JsonObject } from './records';
import { isVerifiedSealedResponse } from './sealed';
import type { VerifiedSealedResponse } from './sealed';

export interface OutboxStorage {
  /** The last saved text, or null when nothing was ever saved. Throw when storage is unavailable. */
  load(): Promise<string | null>;
  /** Atomically replaces the saved text. */
  save(text: string): Promise<void>;
}

export type EntryState = 'queued' | 'handed_to_gateway' | 'needs_work' | 'needs_direct' | 'needs_rebuild' | 'held' | 'refused';

export interface OutboxEntry {
  operation_id: string;
  /** App-level kind, e.g. `register`, `sync.push`, `usernames.claim`. */
  kind: string;
  method: string;
  path: string;
  /** Fixed body; for direct endpoints it carries `operation_id`; for `sync.push` it is the push item. */
  body: JsonObject;
  /** SHA-256 hex of JCS(body) without a top-level integrity_token (API §3, §6.1). */
  request_digest: string;
  queued_at: number;
  attempts: number;
  next_attempt_at: number;
  state: EntryState;
  /** Oldest issued_at/requested_at of the signed records inside (30-day acceptance window, API §3). */
  oldest_record_at: number | null;
  handed_at: number | null;
  work_bits: number | null;
  /** Local time the body was built (enqueue or rebuild); absent in entries saved before this field existed. */
  built_at?: number;
  /** Consecutive resign_now outcomes (AUTHORIZATION_REQUIRED, REQUEST_EXPIRED); absent means 0. */
  resign_streak?: number;
  last_error: { code: string; http: number; reason: string | null; retry_after_s: number | null; action: string } | null;
}

export interface OutboxOptions {
  /** First back-off step (default 5 s). */
  baseBackoffMs?: number;
  /** Back-off cap (default and maximum 6 hours, §7.1). */
  maxBackoffMs?: number;
  /** How long a gateway hand-off waits before the entry is due again (fresh seal), default 6 hours. */
  handoffTimeoutMs?: number;
}

export type Outcome =
  | { kind: 'done'; status: number; body: unknown; replayed: boolean }
  | { kind: 'kept'; state: EntryState; next_attempt_at: number; decision: ClientDecision; error: SpinError };

export class OutboxError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'OutboxError';
    this.code = code;
  }
}

export const SIX_HOURS_MS = 6 * 3_600_000;
export const RECORD_VALIDITY_MS = 30 * 86_400_000;
/** Consecutive AUTHORIZATION_REQUIRED answers after which the entry is held until the app re-authenticates. */
export const MAX_AUTH_RESIGNS = 3;
const SCHEMA = 1;

export function newOperationId(rng: RandomSource): string {
  const b = rng.randomBytes(16);
  if (!(b instanceof Uint8Array) || b.length !== 16) throw new OutboxError('BAD_RANDOM', 'CSPRNG returned the wrong length');
  return toHex(b);
}

/** request_digest = SHA-256(JCS(request body)) (§3); a top-level integrity_token is not part of it (§6.1). */
export function requestDigest(c: Sha256, body: JsonObject): string {
  const copy: JsonObject = { ...body };
  delete copy.integrity_token;
  return toHex(c.sha256(jcsBytes(copy, { profile: 'general' })));
}

function isEntry(e: unknown): e is OutboxEntry {
  if (e === null || typeof e !== 'object') return false;
  const o = e as Record<string, unknown>;
  return matches('OperationId', o.operation_id) && typeof o.kind === 'string' && typeof o.method === 'string' && typeof o.path === 'string' &&
    o.body !== null && typeof o.body === 'object' && typeof o.request_digest === 'string' && typeof o.queued_at === 'number' &&
    typeof o.attempts === 'number' && typeof o.next_attempt_at === 'number' && typeof o.state === 'string';
}

export class IdentityOutbox {
  readonly #storage: OutboxStorage;
  readonly #clock: Clock;
  readonly #rng: RandomSource;
  readonly #sha: Sha256;
  readonly #opts: Required<OutboxOptions>;
  #entries: OutboxEntry[];
  #serverOffsetMs: number;
  #saving: Promise<void> = Promise.resolve();

  private constructor(storage: OutboxStorage, clock: Clock, rng: RandomSource, sha: Sha256, opts: Required<OutboxOptions>, entries: OutboxEntry[], offset: number) {
    this.#storage = storage;
    this.#clock = clock;
    this.#rng = rng;
    this.#sha = sha;
    this.#opts = opts;
    this.#entries = entries;
    this.#serverOffsetMs = offset;
  }

  static async open(storage: OutboxStorage, clock: Clock, rng: RandomSource, sha: Sha256, options: OutboxOptions = {}): Promise<IdentityOutbox> {
    const opts: Required<OutboxOptions> = {
      baseBackoffMs: options.baseBackoffMs ?? 5_000,
      maxBackoffMs: Math.min(options.maxBackoffMs ?? SIX_HOURS_MS, SIX_HOURS_MS),
      handoffTimeoutMs: options.handoffTimeoutMs ?? SIX_HOURS_MS,
    };
    const text = await storage.load();
    let entries: OutboxEntry[] = [];
    let offset = 0;
    if (text !== null) {
      let parsed: unknown;
      try {
        parsed = JSON.parse(text);
      } catch {
        throw new OutboxError('OUTBOX_CORRUPT', 'saved outbox is not JSON; refusing to start empty');
      }
      const p = parsed as { schema?: unknown; entries?: unknown; server_offset_ms?: unknown };
      if (p === null || typeof p !== 'object' || p.schema !== SCHEMA || !Array.isArray(p.entries) || !p.entries.every(isEntry)) {
        throw new OutboxError('OUTBOX_CORRUPT', 'saved outbox has an unknown shape; refusing to start empty');
      }
      entries = p.entries;
      offset = typeof p.server_offset_ms === 'number' ? p.server_offset_ms : 0;
    }
    return new IdentityOutbox(storage, clock, rng, sha, opts, entries, offset);
  }

  async #persist(): Promise<void> {
    const text = JSON.stringify({ schema: SCHEMA, server_offset_ms: this.#serverOffsetMs, entries: this.#entries });
    const next = this.#saving.then(() => this.#storage.save(text));
    this.#saving = next.catch(() => undefined);
    await next;
  }

  #find(op: string): OutboxEntry {
    const e = this.#entries.find((x) => x.operation_id === op);
    if (!e) throw new OutboxError('UNKNOWN_OPERATION', 'no such operation in the outbox');
    return e;
  }

  /** Server-corrected clock for sd1 timestamps (offset learned from server_time in direct answers only). */
  serverNow(): number {
    return this.#clock.now() + this.#serverOffsetMs;
  }

  /**
   * Feeds the server_time of any other **direct** response (for example the top-level server_time of a direct sync
   * answer). Never pass the server_time of a carried (sealed) response: it is as old as the carry.
   */
  async observeDirectServerTime(serverTime: number): Promise<void> {
    if (!Number.isSafeInteger(serverTime) || serverTime <= 0) return;
    this.#serverOffsetMs = serverTime - this.#clock.now();
    await this.#persist();
  }

  /**
   * Queues an operation. The operation_id is generated here (or taken from body.operation_id when the caller built
   * signed records that embed it, e.g. a username claim) and the entry is persisted before this resolves.
   */
  async enqueue(p: { kind: string; method: string; path: string; body: JsonObject; oldestRecordAt?: number | null; operationId?: string }): Promise<OutboxEntry> {
    const fromBody = p.body.operation_id;
    const op = p.operationId ?? (typeof fromBody === 'string' ? fromBody : undefined) ?? newOperationId(this.#rng);
    if (!matches('OperationId', op)) throw new OutboxError('INVALID_OPERATION_ID', 'operation_id must be 32 lowercase hex');
    if (fromBody !== undefined && fromBody !== op) throw new OutboxError('INVALID_OPERATION_ID', 'body.operation_id differs');
    if (this.#entries.some((e) => e.operation_id === op)) throw new OutboxError('DUPLICATE_OPERATION', 'operation_id already queued');
    const body: JsonObject = { ...p.body, operation_id: op };
    const now = this.#clock.now();
    const entry: OutboxEntry = {
      operation_id: op, kind: p.kind, method: p.method.toUpperCase(), path: p.path, body,
      request_digest: requestDigest(this.#sha, body), queued_at: now, attempts: 0, next_attempt_at: now, state: 'queued',
      oldest_record_at: p.oldestRecordAt ?? null, handed_at: null, work_bits: null, last_error: null, built_at: now, resign_streak: 0,
    };
    this.#entries.push(entry);
    await this.#persist();
    return structuredCloneEntry(entry);
  }

  list(): OutboxEntry[] {
    return this.#entries.map(structuredCloneEntry);
  }

  get(op: string): OutboxEntry | undefined {
    const e = this.#entries.find((x) => x.operation_id === op);
    return e ? structuredCloneEntry(e) : undefined;
  }

  /**
   * Entries to attempt now. `direct` tells whether a direct connection exists (needs_direct entries wait for one).
   * Entries handed to a gateway become due again after the hand-off timeout (a fresh seal, V-05).
   */
  due(p: { direct: boolean } = { direct: true }): OutboxEntry[] {
    const now = this.#clock.now();
    return this.#entries
      .filter((e) => {
        if (e.state === 'refused' || e.state === 'needs_rebuild' || e.state === 'needs_work') return false;
        if (e.state === 'needs_direct' && !p.direct) return false;
        return e.next_attempt_at <= now;
      })
      .sort((a, b) => a.queued_at - b.queued_at)
      .map(structuredCloneEntry);
  }

  /** A gateway accepted the carry offer: still waiting ("handed to a gateway"), never success. */
  async markHandedToGateway(op: string): Promise<void> {
    const e = this.#find(op);
    const now = this.#clock.now();
    e.state = 'handed_to_gateway';
    e.handed_at = now;
    e.attempts++;
    e.next_attempt_at = now + this.#opts.handoffTimeoutMs;
    await this.#persist();
  }

  #backoff(attempts: number): number {
    const exp = Math.min(this.#opts.baseBackoffMs * 2 ** Math.max(0, attempts - 1), this.#opts.maxBackoffMs);
    const r = this.#rng.randomBytes(2);
    const jitter = 0.8 + (0.4 * ((r[0]! << 8) | r[1]!)) / 65535;
    return Math.min(Math.round(exp * jitter), this.#opts.maxBackoffMs);
  }

  /** Network error, timeout or lost response: the same operation_id is resent later (§9). */
  async recordTransportFailure(op: string): Promise<number> {
    const e = this.#find(op);
    e.attempts++;
    if (e.state === 'handed_to_gateway') e.state = 'queued';
    e.next_attempt_at = this.#clock.now() + this.#backoff(e.attempts);
    await this.#persist();
    return e.next_attempt_at;
  }

  async #complete(e: OutboxEntry, status: number, body: unknown, replayed: boolean, onDone?: (entry: OutboxEntry, body: unknown) => Promise<void> | void): Promise<Outcome> {
    // §5.2 step 10: the SDK stores the confirmation, then removes the outbox item. If onDone fails, the entry stays
    // and the resend is answered from the server's idempotency record.
    if (onDone) await onDone(structuredCloneEntry(e), body);
    this.#entries = this.#entries.filter((x) => x !== e);
    await this.#persist();
    return { kind: 'done', status, body, replayed };
  }

  /** `direct`: the error came straight from the server, so its server_time is fresh enough to correct the clock. */
  async #keep(e: OutboxEntry, err: SpinError, ctx: ActionContext, direct: boolean): Promise<Outcome> {
    const now = this.#clock.now();
    const decision = clientActionFor(err, ctx);
    e.attempts++;
    if (direct && err.server_time !== null) this.#serverOffsetMs = err.server_time - now;
    const r = err.details.reason;
    e.last_error = { code: err.code, http: err.http, reason: typeof r === 'string' ? r : null, retry_after_s: err.retry_after_s, action: decision.action };
    let d: Disposition = decision.disposition;
    let streak = 0;
    if (d === 'resign_now') {
      streak = (e.resign_streak ?? 0) + 1;
      if (err.code === 'REQUEST_EXPIRED' && this.#recordsTooOld(e, now)) {
        d = 'needs_rebuild'; // a signed record older than 30 days: rebuild under a new operation_id (§3, §11.13)
        streak = 0;
      } else if (err.code !== 'REQUEST_EXPIRED' && streak > MAX_AUTH_RESIGNS) {
        d = 'held'; // re-signing does not help (token family revoked, sd1 refused): wait for the app to re-authenticate
      }
    }
    e.resign_streak = streak;
    switch (d) {
      case 'retry_after': {
        const floor = (err.retry_after_s ?? 0) * 1000;
        e.state = 'queued';
        e.next_attempt_at = now + Math.max(floor, this.#backoff(e.attempts));
        break;
      }
      case 'resign_now':
        // One immediate re-sign (fresh token, server-corrected clock); if that is refused too, back off as usual.
        e.state = 'queued';
        e.next_attempt_at = streak <= 1 ? now : now + this.#backoff(streak - 1);
        break;
      case 'needs_work':
        e.state = 'needs_work';
        e.work_bits = decision.work_bits ?? null;
        e.next_attempt_at = now;
        break;
      case 'needs_direct':
        e.state = 'needs_direct';
        e.next_attempt_at = now;
        break;
      case 'needs_rebuild':
        e.state = 'needs_rebuild';
        break;
      case 'held':
        e.state = 'held';
        e.next_attempt_at = now + this.#opts.maxBackoffMs;
        break;
      case 'refused':
        e.state = 'refused';
        break;
    }
    await this.#persist();
    return { kind: 'kept', state: e.state, next_attempt_at: e.next_attempt_at, decision: { ...decision, disposition: d }, error: err };
  }

  /**
   * True when a signed record in the body is past the 30-day window. With oldest_record_at (server-clock issued_at)
   * that is exact; without it, the records were signed no later than the body was built, so a body built more than
   * 30 days ago (local clock) certainly holds a record that is too old.
   */
  #recordsTooOld(e: OutboxEntry, now: number): boolean {
    if (e.oldest_record_at !== null) return this.serverNow() - e.oldest_record_at > RECORD_VALIDITY_MS;
    return now - (e.built_at ?? e.queued_at) > RECORD_VALIDITY_MS;
  }

  /** A direct HTTP response for this operation (a dedicated endpoint carrying one operation). */
  async recordDirectResponse(
    op: string,
    res: { status: number; headers?: Record<string, string | undefined>; body: string | JsonObject | null },
    ctx: ActionContext = {},
    onDone?: (entry: OutboxEntry, body: unknown) => Promise<void> | void,
  ): Promise<Outcome> {
    const e = this.#find(op);
    if (res.status >= 200 && res.status < 300) {
      const body = typeof res.body === 'string' ? safeJson(res.body) : res.body;
      const replayed = Object.entries(res.headers ?? {}).some(([k, v]) => k.toLowerCase() === 'x-spin-replayed' && v === '1');
      return this.#complete(e, res.status, body, replayed, onDone);
    }
    return this.#keep(e, parseErrorResponse(res.status, res.headers, res.body), ctx, true);
  }

  /** A sealed response for this operation; only objects verified by sealed.openSealedResponse are accepted. */
  async recordSealedResponse(op: string, verified: VerifiedSealedResponse, ctx: ActionContext = {}, onDone?: (entry: OutboxEntry, body: unknown) => Promise<void> | void): Promise<Outcome> {
    if (!isVerifiedSealedResponse(verified)) throw new OutboxError('UNVERIFIED_RESPONSE', 'only a verified sealed response can complete an operation (§9)');
    const e = this.#find(op);
    // verified.server_time is when the server answered, hours before a carried answer arrives: not a clock sample.
    if (verified.status >= 200 && verified.status < 300) return this.#complete(e, verified.status, verified.body, verified.replayed, onDone);
    const headers = verified.retry_after_s !== null ? { 'retry-after': String(verified.retry_after_s) } : undefined;
    return this.#keep(e, parseErrorResponse(verified.status, headers, verified.body), ctx, false);
  }

  /**
   * Builds a POST /v1/accounts/sync body for up to 10 queued push entries (§6.4). The outer operation_id is fresh per
   * request (it is used only for the request digest); every push keeps its own.
   */
  buildSyncBody(entries: readonly OutboxEntry[], extra: { cursor?: string; want_envelopes?: number } = {}): JsonObject {
    const pushes = entries.filter((e) => e.kind === 'sync.push').slice(0, 10).map((e) => this.#find(e.operation_id).body);
    const body: JsonObject = { operation_id: newOperationId(this.#rng), push: pushes };
    if (extra.cursor !== undefined) body.cursor = extra.cursor;
    if (extra.want_envelopes !== undefined) body.want_envelopes = extra.want_envelopes;
    return body;
  }

  /** Per-push results of a 2xx sync response (direct or verified sealed): each push is completed or kept on its own. */
  async recordSyncResults(
    results: readonly unknown[],
    ctx: ActionContext = {},
    onDone?: (entry: OutboxEntry, body: unknown) => Promise<void> | void,
  ): Promise<Map<string, Outcome>> {
    const out = new Map<string, Outcome>();
    for (const r of results) {
      if (r === null || typeof r !== 'object') continue;
      const o = r as Record<string, unknown>;
      const op = o.operation_id;
      if (typeof op !== 'string' || !this.#entries.some((e) => e.operation_id === op)) continue;
      const e = this.#find(op);
      if (o.status === 'applied' || o.status === 'replayed') {
        out.set(op, await this.#complete(e, 200, r, o.status === 'replayed', onDone));
      } else {
        const err = parseErrorObject(o.error, null) ?? parseErrorResponse(500, undefined, null);
        // The outbox cannot tell whether the sync answer was direct or carried; a direct caller feeds the answer's
        // top-level server_time through observeDirectServerTime.
        out.set(op, await this.#keep(e, err, ctx, false));
      }
    }
    return out;
  }

  /** Replaces an entry whose body must be rebuilt (new operation_id), atomically in one save. */
  async replaceForRebuild(op: string, p: { body: JsonObject; oldestRecordAt?: number | null; operationId?: string }): Promise<OutboxEntry> {
    const old = this.#find(op);
    const newOp = p.operationId ?? newOperationId(this.#rng);
    if (!matches('OperationId', newOp) || newOp === op) throw new OutboxError('INVALID_OPERATION_ID', 'a rebuilt operation needs a new operation_id');
    const body: JsonObject = { ...p.body, operation_id: newOp };
    const now = this.#clock.now();
    const entry: OutboxEntry = {
      operation_id: newOp, kind: old.kind, method: old.method, path: old.path, body, request_digest: requestDigest(this.#sha, body),
      queued_at: old.queued_at, attempts: 0, next_attempt_at: now, state: 'queued', oldest_record_at: p.oldestRecordAt ?? null,
      handed_at: null, work_bits: null, last_error: null, built_at: now, resign_streak: 0,
    };
    this.#entries = this.#entries.map((x) => (x === old ? entry : x));
    await this.#persist();
    return structuredCloneEntry(entry);
  }

  /** Held or work-waiting entries become due now (account state changed, stamp computed, user acted). */
  async release(filter: (e: OutboxEntry) => boolean = () => true): Promise<number> {
    let n = 0;
    const now = this.#clock.now();
    for (const e of this.#entries) {
      if ((e.state === 'held' || e.state === 'needs_work' || e.state === 'handed_to_gateway') && filter(structuredCloneEntry(e))) {
        e.state = 'queued';
        e.next_attempt_at = now;
        e.resign_streak = 0;
        n++;
      }
    }
    if (n > 0) await this.#persist();
    return n;
  }

  /** Explicit removal only: the user cancelled, deleted the local profile, or a final refusal was explained. */
  async remove(op: string, _why: 'user_cancelled' | 'profile_deleted' | 'refusal_acknowledged'): Promise<void> {
    this.#find(op);
    this.#entries = this.#entries.filter((x) => x.operation_id !== op);
    await this.#persist();
  }

  /** What the UI shows for an entry (§9): never "done" while it is in the outbox. */
  status(op: string): { label: 'waiting_to_sync' | 'handed_to_gateway' | 'server_busy' | 'needs_attention' | 'needs_direct_connection'; age_ms: number; retry_at: number | null } {
    const e = this.#find(op);
    const now = this.#clock.now();
    const age = now - e.queued_at;
    if (e.state === 'handed_to_gateway') return { label: 'handed_to_gateway', age_ms: age, retry_at: e.next_attempt_at };
    if (e.state === 'needs_direct') return { label: 'needs_direct_connection', age_ms: age, retry_at: null };
    if (e.state === 'refused' || e.state === 'needs_rebuild' || e.state === 'held') return { label: 'needs_attention', age_ms: age, retry_at: e.state === 'held' ? e.next_attempt_at : null };
    if (e.last_error !== null && (e.last_error.http === 429 || e.last_error.http === 503) && e.next_attempt_at > now) {
      return { label: 'server_busy', age_ms: age, retry_at: e.next_attempt_at };
    }
    return { label: 'waiting_to_sync', age_ms: age, retry_at: e.next_attempt_at > now ? e.next_attempt_at : null };
  }

  /** `X-Spin-Outbox: <queued_count>,<oldest_age_s>` (§1), or null when empty. */
  outboxHeader(): string | null {
    if (this.#entries.length === 0) return null;
    const now = this.#clock.now();
    const oldest = Math.min(...this.#entries.map((e) => e.queued_at));
    return `${this.#entries.length},${Math.max(0, Math.floor((now - oldest) / 1000))}`;
  }

  /** True while a registration is queued (state REGISTRATION_PENDING, ARCHITECTURE §3). */
  hasPendingRegistration(): boolean {
    return this.#entries.some((e) => e.kind === 'register');
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return null;
  }
}

function structuredCloneEntry(e: OutboxEntry): OutboxEntry {
  return JSON.parse(JSON.stringify(e)) as OutboxEntry;
}
