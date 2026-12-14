/**
 * HubClient — the device side of the hub protocol (cloudflare/smartpath-mesh-hub). One instance per hub endpoint.
 *
 * It enrols with the device key, keeps a short-lived session, signs every request, keeps ONE socket open on today's
 * inbox address, and exposes the narrow `BridgePort` the mesh node uses. It holds no secret other than the device
 * identity it is given: there is no application key to extract from an APK.
 *
 * Failure behaviour: bounded retries with exponential back-off and jitter, a circuit that opens after repeated
 * failures and half-opens after the back-off, and honest results ('unavailable', 'quota') instead of pretending.
 */
import { fromB64u, toB64u, toHex, utf8 } from './bytes';
import { sha256 } from './crypto';
import { fetchProofMessage } from './delegation';
import { KIND_RECEIPT, parsePacket } from './envelope';
import { type DeviceIdentity, utcDay } from './identity';
import type { BridgePort, UplinkResult } from './node';

export interface WebSocketLike {
  readonly readyState: number;
  binaryType?: string;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data?: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}
export type WebSocketCtor = new (url: string, protocols?: string | string[]) => WebSocketLike;

export interface HubCredentials {
  cert: string | null;
}

export interface HubClientOptions {
  /** Stable name of this endpoint for metrics and settings ("cloudflare", "oracle", …). */
  name: string;
  baseUrl: string;
  identity: DeviceIdentity;
  app: number;
  fetchFn: typeof fetch;
  WebSocketCtor?: WebSocketCtor;
  now: () => number;
  /** Receives every sealed packet the hub delivers for this device (MeshNode.ingestFromInternet). */
  onPacket: (raw: Uint8Array) => 'delivered' | 'duplicate' | 'rejected';
  /** Inbox addresses to collect from (MeshNode.watchedInboxIds). */
  watchedDays?: number;
  /** The user's own switch for using the internet at all (and for metered data). Default: allowed. */
  allowed?: () => boolean;
  loadCredentials?: () => Promise<HubCredentials | null>;
  saveCredentials?: (c: HubCredentials) => Promise<void>;
  /**
   * The origin keys this device expects from its contacts on a given day (MeshNode.allowedOrigins). When given, the
   * client registers them with the hub for today and the days ahead, so that each contact has its own share of the
   * mailbox and strangers cannot fill it. null for a day = nothing to register.
   */
  allowedOrigins?: (day: number) => Uint8Array | null;
  /** Optional Play Integrity token for the enrolment challenge. */
  attest?: (requestHashInput: string) => Promise<string | null>;
  random?: () => number;
  onEvent?: (event: HubEvent) => void;
}

export type HubEvent =
  | { type: 'request'; ok: boolean; status: number; ms: number; route: string }
  | { type: 'socket'; state: 'open' | 'closed' }
  | { type: 'circuit'; state: CircuitState }
  | { type: 'enrolled'; tier: string };

export type CircuitState = 'closed' | 'open' | 'half_open';

export const BACKOFF = { minMs: 5_000, maxMs: 10 * 60_000, jitter: 0.2, failuresToOpen: 3, quotaMaxMs: 60 * 60_000 } as const;
const SESSION_MARGIN_MS = 60_000;
/** Contact lists are registered for today and this many days ahead, so a device that goes offline stays covered. */
export const ALLOW_DAYS_AHEAD = 7;
const ALLOW_RECHECK_MS = 60_000;
const ALLOW_RETRY_MS = 10 * 60_000;
const PING_EVERY_MS = 60_000;
/** No answer to a ping within this time: the connection is dead although nothing reported it (common on mobile). */
const PONG_TIMEOUT_MS = 20_000;
/** A request that has not answered by then is abandoned and counted as a failure. */
/**
 * Sent with every HTTP request. Cloudflare's browser check on `workers.dev` refuses some default library user agents
 * before the Worker runs; a plain client name of our own is what its documentation asks for. Names nothing about
 * the device or the user.
 */
export const HUB_USER_AGENT = 'umesh/1';
const REQUEST_TIMEOUT_MS = 20_000;

export interface HubHealth {
  name: string;
  circuit: CircuitState;
  socketOpen: boolean;
  consecutiveFailures: number;
  nextAttemptMs: number;
  lastOkMs: number;
  /** Hub said its budget is under pressure (503 quota_*): do not send anything that can wait. */
  quotaLimitedUntilMs: number;
  enrolled: boolean;
}

interface RequestResult {
  ok: boolean;
  status: number;
  json: Record<string, unknown> | null;
  retryAfterMs: number;
}

function canonicalQuery(params: Record<string, string>): string {
  return Object.keys(params)
    .sort()
    .map((k) => `${encodeURIComponent(k)}=${encodeURIComponent(params[k]!)}`)
    .join('&');
}

export class HubClient implements BridgePort {
  readonly name: string;
  private readonly o: HubClientOptions;
  private readonly base: string;
  private cert: string | null = null;
  private session: string | null = null;
  private sessionExpMs = 0;
  private credsLoaded = false;
  private skewMs = 0;
  private failures = 0;
  private nextAttemptMs = 0;
  private circuit: CircuitState = 'closed';
  private lastOkMs = 0;
  private quotaUntilMs = 0;
  private ws: WebSocketLike | null = null;
  private wsOpen = false;
  private wsDay = -1;
  private wsNextMs = 0;
  private wsFailures = 0;
  /** Only an outstanding sync can associate accepted binary frames with a server key list. */
  private wsPageKeys: Set<string> | null = null;
  private readonly mailboxRetries = new Map<number, { after: number; failures: number }>();
  private lastPingMs = 0;
  private pingSentMs = 0;
  private lastPongMs = 0;
  private lastDrainDay = -1;
  private historicalScan: { today: number; next: number } | null = null;
  private draining = false;
  private readonly activeDrains = new Map<number, Promise<boolean>>();
  /** Contact lists the hub is believed to hold: day → digest of the list (see registerAllow). */
  private allowRegistered = new Map<number, string>();
  private allowNextMs = 0;
  private allowBusy = false;
  private sessionPromise: Promise<boolean> | null = null;
  private stopped = false;
  /** Host name of this hub; part of everything the device signs for it (see hubproto.js audienceOf). */
  private readonly aud: string;

  constructor(o: HubClientOptions) {
    this.o = o;
    this.name = o.name;
    this.base = o.baseUrl.replace(/\/+$/, '');
    this.aud = hubAudience(this.base);
    if (!/^https:\/\//i.test(this.base) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(this.base)) {
      throw new Error('hub endpoint must be https');
    }
  }

  private now(): number {
    return this.o.now();
  }
  private emit(e: HubEvent): void {
    if (this.o.onEvent) this.o.onEvent(e);
  }
  private allowed(): boolean {
    return !this.stopped && (this.o.allowed ? this.o.allowed() : true);
  }

  // ----------------------------------------------------------------- health / circuit
  health(): HubHealth {
    return {
      name: this.name, circuit: this.circuit, socketOpen: this.wsOpen, consecutiveFailures: this.failures, nextAttemptMs: this.nextAttemptMs,
      lastOkMs: this.lastOkMs, quotaLimitedUntilMs: this.quotaUntilMs, enrolled: this.cert !== null,
    };
  }

  /** BridgePort: may the mesh use this hub right now? */
  state(): { online: boolean } {
    const t = this.now();
    if (!this.allowed()) return { online: false };
    // While backing off after a failure the hub is not offered to callers at all: they use another provider or
    // keep the packet queued, instead of producing a request per message.
    if (this.failures > 0 && t < this.nextAttemptMs) return { online: false };
    return { online: true };
  }

  private setCircuit(s: CircuitState): void {
    if (s !== this.circuit) {
      this.circuit = s;
      this.emit({ type: 'circuit', state: s });
    }
  }

  private noteSuccess(): void {
    this.failures = 0;
    this.nextAttemptMs = 0;
    this.lastOkMs = this.now();
    this.setCircuit('closed');
  }

  private backoffMs(n: number): number {
    const base = Math.min(BACKOFF.maxMs, BACKOFF.minMs * 2 ** Math.max(0, n - 1));
    const rnd = this.o.random ? this.o.random() : Math.random();
    return Math.round(base * (1 + BACKOFF.jitter * (rnd * 2 - 1)));
  }

  private noteFailure(): void {
    this.failures += 1;
    this.nextAttemptMs = this.now() + this.backoffMs(this.failures);
    if (this.failures >= BACKOFF.failuresToOpen) this.setCircuit('open');
  }

  /** False while the circuit is open and its back-off has not elapsed. After that one trial request goes through. */
  private gate(): boolean {
    if (!this.allowed()) return false;
    const t = this.now();
    if (this.circuit === 'open') {
      if (t < this.nextAttemptMs) return false;
      this.setCircuit('half_open');
    } else if (this.failures > 0 && t < this.nextAttemptMs) {
      return false;
    }
    return true;
  }

  // ----------------------------------------------------------------- raw requests
  private async raw(route: string, method: string, path: string, headers: Record<string, string>, body: Uint8Array | string | null): Promise<RequestResult> {
    const started = this.now();
    let status = 0;
    const abort = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = abort ? setTimeout(() => abort.abort(), REQUEST_TIMEOUT_MS) : null;
    try {
      const init: Record<string, unknown> = { method, headers: { 'user-agent': HUB_USER_AGENT, ...headers } };
      if (body !== null) init.body = body;
      if (abort) init.signal = abort.signal;
      const res = await this.o.fetchFn(`${this.base}${path}`, init as RequestInit);
      status = res.status;
      let json: Record<string, unknown> | null = null;
      try {
        const j: unknown = await res.json();
        if (j && typeof j === 'object') json = j as Record<string, unknown>;
      } catch {
        json = null;
      }
      const ra = Number(res.headers.get('retry-after'));
      const retryAfterMs = Number.isFinite(ra) && ra > 0 ? ra * 1000 : 0;
      if (json && typeof json.serverTime === 'number' && Math.abs(json.serverTime - this.now()) < 48 * 3600_000) {
        this.skewMs = json.serverTime - this.now();
      }
      // 5xx without a hub answer is the hub (or the network path) failing; a JSON 4xx/503 is the hub speaking.
      if (status >= 500 && !(status === 503 && json)) this.noteFailure();
      else this.noteSuccess();
      // A JSON 503 is the hub protecting its budget (quota_closed, quota_restricted, enrolment_paused).
      if (status === 503 && json && typeof json.error === 'string' && json.error !== 'hub_unconfigured') {
        this.quotaUntilMs = this.now() + Math.min(BACKOFF.quotaMaxMs, Math.max(60_000, retryAfterMs));
      }
      this.emit({ type: 'request', ok: status >= 200 && status < 300, status, ms: this.now() - started, route });
      return { ok: status >= 200 && status < 300, status, json, retryAfterMs };
    } catch {
      this.noteFailure();
      this.emit({ type: 'request', ok: false, status: 0, ms: this.now() - started, route });
      return { ok: false, status: 0, json: null, retryAfterMs: 0 };
    } finally {
      if (timer !== null) clearTimeout(timer);
    }
  }

  private async post(route: string, path: string, obj: unknown): Promise<RequestResult> {
    return this.raw(route, 'POST', path, { 'content-type': 'application/json' }, JSON.stringify(obj));
  }

  // ----------------------------------------------------------------- enrolment and session
  private async loadCreds(): Promise<void> {
    if (this.credsLoaded) return;
    this.credsLoaded = true;
    try {
      const c = this.o.loadCredentials ? await this.o.loadCredentials() : null;
      if (c && typeof c.cert === 'string') this.cert = c.cert;
    } catch {
      this.cert = null;
    }
  }

  private async enroll(): Promise<boolean> {
    const id = this.o.identity;
    const begin = await this.post('enroll', '/v2/enroll/begin', { pk: toB64u(id.signPk), app: this.o.app });
    const chal = begin.json?.chal;
    if (!begin.ok || typeof chal !== 'string') return false;
    const body: Record<string, unknown> = { pk: toB64u(id.signPk), app: this.o.app, chal, sig: toB64u(id.sign(utf8(`umesh-enroll-v1|${this.aud}|${chal}|${this.o.app}`))) };
    const powBits = Number(begin.json?.powBits) || 0;
    if (powBits > 0) body.pow = solvePow(chal, powBits);
    if (begin.json?.attest !== 'off' && this.o.attest) {
      try {
        const token = await this.o.attest(`umesh-attest-v1|${chal}`);
        if (token) body.attest = token;
      } catch {
        // attestation is optional unless the hub requires it; the hub answers accordingly
      }
    }
    const fin = await this.post('enroll', '/v2/enroll/finish', body);
    if (!fin.ok || typeof fin.json?.cert !== 'string' || typeof fin.json?.session !== 'string') return false;
    this.cert = fin.json.cert;
    this.session = fin.json.session;
    this.sessionExpMs = this.now() + (Number(fin.json.sessionTtlS) || 3600) * 1000;
    this.emit({ type: 'enrolled', tier: String(fin.json.tier ?? 'basic') });
    try {
      if (this.o.saveCredentials) await this.o.saveCredentials({ cert: this.cert });
    } catch {
      // the certificate is re-obtainable; failing to store it only costs a re-enrolment
    }
    return true;
  }

  private async refreshSession(): Promise<boolean> {
    await this.loadCreds();
    if (!this.cert) return this.enroll();
    const ts = String(this.now() + this.skewMs);
    const sig = toB64u(this.o.identity.sign(utf8(`umesh-session-v1|${this.aud}|${this.cert}|${ts}`)));
    let res = await this.post('session', '/v2/session', { cert: this.cert, ts, sig });
    if (res.status === 401 && res.json?.error === 'clock_skew') {
      const ts2 = String(this.now() + this.skewMs);
      res = await this.post('session', '/v2/session', { cert: this.cert, ts: ts2, sig: toB64u(this.o.identity.sign(utf8(`umesh-session-v1|${this.aud}|${this.cert}|${ts2}`))) });
    }
    if (res.ok && typeof res.json?.session === 'string') {
      this.session = res.json.session;
      this.sessionExpMs = this.now() + (Number(res.json.sessionTtlS) || 3600) * 1000;
      return true;
    }
    if (res.status === 401 && res.json?.error === 'bad_certificate') {
      this.cert = null; // expired or the hub rotated its keys: enrol again
      return this.enroll();
    }
    return false;
  }

  private async ensureSession(): Promise<boolean> {
    if (this.session && this.now() < this.sessionExpMs - SESSION_MARGIN_MS) return true;
    if (!this.sessionPromise) {
      this.sessionPromise = this.refreshSession().finally(() => {
        this.sessionPromise = null;
      });
    }
    return this.sessionPromise;
  }

  private proof(method: string, path: string, query: string, body: Uint8Array, token: string, ts: string): string {
    const tokenHash = toHex(sha256(utf8(token))).slice(0, 32);
    const msg = `umesh-req-v1\n${this.aud}\n${method}\n${path}${query ? '?' + query : ''}\n${ts}\n${toHex(sha256(body))}\n${tokenHash}`;
    return toB64u(this.o.identity.sign(utf8(msg)));
  }

  /** One signed request; a single retry after refreshing an expired / rejected session. */
  private async signed(route: string, method: string, path: string, params: Record<string, string>, body: Uint8Array | null, extra: Record<string, string> = {}): Promise<RequestResult> {
    if (!this.gate()) return { ok: false, status: 0, json: null, retryAfterMs: 0 };
    for (let attempt = 0; attempt < 2; attempt++) {
      if (!(await this.ensureSession()) || !this.session) return { ok: false, status: 0, json: null, retryAfterMs: 0 };
      const ts = String(this.now() + this.skewMs);
      const query = canonicalQuery(params);
      const bytes = body ?? new Uint8Array(0);
      const headers: Record<string, string> = {
        authorization: `UM1 ${this.session}`,
        'x-um-ts': ts,
        'x-um-sig': this.proof(method, path, query, bytes, this.session, ts),
        ...extra,
      };
      if (body) headers['content-type'] = headers['content-type'] ?? 'application/octet-stream';
      const res = await this.raw(route, method, `${path}${query ? '?' + query : ''}`, headers, body);
      if (res.status === 401 && attempt === 0) {
        this.session = null; // expired, hub key rotated, or clock skew just learned: try once more
        continue;
      }
      return res;
    }
    return { ok: false, status: 401, json: null, retryAfterMs: 0 };
  }

  private signedJson(route: string, path: string, obj: unknown, extra: Record<string, string> = {}): Promise<RequestResult> {
    return this.signed(route, 'POST', path, {}, utf8(JSON.stringify(obj)), { 'content-type': 'application/json', ...extra });
  }

  // ----------------------------------------------------------------- BridgePort
  async uplink(dstTag: string, raw: Uint8Array, foreign: boolean): Promise<UplinkResult> {
    if (!/^[0-9a-f]{32}$/.test(dstTag)) return 'rejected';
    if (foreign && this.now() < this.quotaUntilMs) return 'quota';
    const res = await this.signed('post', 'POST', `/v2/inbox/${dstTag}`, {}, raw, foreign ? { 'x-um-foreign': '1' } : {});
    if (res.ok) return res.json?.status === 'duplicate' ? 'duplicate' : res.json?.pushed === true ? 'pushed' : 'accepted';
    if (res.status === 400) return 'rejected';
    if (res.status === 429 || res.status === 507 || res.status === 503) return 'quota';
    // No session could be obtained because the hub is shedding load: that is a quota answer, not an outage.
    if (this.now() < this.quotaUntilMs) return 'quota';
    return 'unavailable';
  }

  async fetchDelegated(delegation: Uint8Array, prove: (message: Uint8Array) => Uint8Array): Promise<Uint8Array[]> {
    if (delegation.length < 19) return [];
    const inboxId = toHex(delegation.subarray(3, 19));
    const proof = prove(fetchProofMessage(this.aud, delegation));
    const res = await this.signedJson('fetch', `/v2/inbox/${inboxId}/fetch`, { delegation: toB64u(delegation), proof: toB64u(proof) });
    if (!res.ok || !Array.isArray(res.json?.packets)) return [];
    const out: Uint8Array[] = [];
    for (const p of res.json.packets as unknown[]) {
      try {
        if (typeof p === 'string') out.push(fromB64u(p));
      } catch {
        // skip a damaged entry
      }
    }
    return out;
  }

  // ----------------------------------------------------------------- ICE servers
  async ice(need: 'stun' | 'relay', purpose: 'call' | 'data', exclude: string[] = []): Promise<{ iceServers: IceServer[]; relay: { granted: boolean; provider?: string; reason?: string; ttlS?: number } } | null> {
    const res = await this.signedJson('ice', '/v2/ice', { need, purpose, exclude });
    if (!res.ok || !res.json) return null;
    const servers: IceServer[] = [];
    for (const s of Array.isArray(res.json.iceServers) ? (res.json.iceServers as Array<Record<string, unknown>>) : []) {
      const urls = (Array.isArray(s.urls) ? s.urls : [s.urls]).filter((u): u is string => typeof u === 'string' && /^(stun|turn|turns):/.test(u));
      if (!urls.length) continue;
      const entry: IceServer = { urls };
      if (typeof s.username === 'string' && typeof s.credential === 'string') {
        entry.username = s.username;
        entry.credential = s.credential;
      }
      servers.push(entry);
    }
    const relay = (res.json.relay ?? {}) as Record<string, unknown>;
    return {
      iceServers: servers,
      relay: {
        granted: relay.granted === true,
        ...(typeof relay.provider === 'string' ? { provider: relay.provider } : {}),
        ...(typeof relay.reason === 'string' ? { reason: relay.reason } : {}),
        ...(typeof relay.ttlS === 'number' ? { ttlS: relay.ttlS } : {}),
      },
    };
  }

  // ----------------------------------------------------------------- group rooms (the apps' existing wire-v2 frames)
  async roomsPost(frames: Array<{ rt: string; f: string }>, foreign = false): Promise<{ ok: boolean; accepted: number; duplicates: number; rejected: number; status: number }> {
    const res = await this.signedJson('rooms', '/v2/rooms/frames', { frames }, foreign ? { 'x-um-foreign': '1' } : {});
    const n = (k: string): number => (typeof res.json?.[k] === 'number' ? (res.json[k] as number) : 0);
    return { ok: res.ok, accepted: n('accepted'), duplicates: n('duplicates'), rejected: n('rejected'), status: res.status };
  }

  async roomsList(rt: string, after: number, since: number, limit = 50): Promise<{ ok: boolean; frames: Array<{ seq: number; f: string }>; cursor: number; more: boolean; status: number }> {
    const params: Record<string, string> = { rt, after: String(after), limit: String(limit) };
    if (since > 0) params.since = String(since);
    const res = await this.signed('rooms', 'GET', '/v2/rooms/frames', params, null);
    const frames = Array.isArray(res.json?.frames) ? (res.json.frames as Array<{ seq: number; f: string }>) : [];
    return { ok: res.ok, frames, cursor: typeof res.json?.cursor === 'number' ? res.json.cursor : after, more: res.json?.more === true, status: res.status };
  }

  /** Sub-protocol list that authenticates a WebSocket upgrade (credentials never go in the URL). */
  async socketProtocols(path: string, params: Record<string, string>): Promise<string[] | null> {
    if (!(await this.ensureSession()) || !this.session) return null;
    const ts = String(this.now() + this.skewMs);
    return ['um1', this.session, ts, this.proof('GET', path, canonicalQuery(params), new Uint8Array(0), this.session, ts)];
  }

  socketUrl(path: string, params: Record<string, string>): string {
    return `${this.base.replace(/^http/i, 'ws')}${path}?${canonicalQuery(params)}`;
  }

  // ----------------------------------------------------------------- inbox: live socket + drains
  /** Drives the client: call every few seconds while the app may use the internet. */
  async tick(): Promise<void> {
    if (this.stopped) return;
    if (!this.allowed()) {
      this.closeSocket();
      return;
    }
    const t = this.now();
    const day = utcDay(t);
    if (this.ws && this.wsDay !== day) this.closeSocket(); // midnight UTC: today's address changed
    if (!this.ws && this.o.WebSocketCtor && t >= this.wsNextMs && this.gate()) await this.openSocket(day);
    if (this.ws && this.wsOpen && this.pingSentMs > this.lastPongMs && t - this.pingSentMs >= PONG_TIMEOUT_MS) {
      // Half-open connection: the hub may still be pushing into it. Drop it; the next tick opens a fresh one.
      this.closeSocket();
      this.wsNextMs = t;
    } else if (this.ws && this.wsOpen && t - this.lastPingMs >= PING_EVERY_MS) {
      this.lastPingMs = t;
      this.pingSentMs = t;
      try {
        this.ws.send('ping');
      } catch {
        this.closeSocket();
      }
    }
    const retry = this.mailboxRetries.get(day);
    if (this.ws && this.wsOpen && !this.wsPageKeys && retry && t >= retry.after) this.requestSocketPage(this.ws);
    if (!this.draining && (this.lastDrainDay !== day || this.mailboxRetries.size > 0) && this.gate()) {
      if (this.lastDrainDay !== day) {
        await this.drainOlder(day);
      } else {
        // An explicit poll can encounter a refusal after the daily scan already completed.
        for (const [pendingDay, pending] of this.mailboxRetries) {
          if (t >= pending.after && (pendingDay !== day || !this.o.WebSocketCtor)) {
            await this.drainDay(pendingDay);
            break;
          }
        }
      }
    }
    if (this.o.allowedOrigins && !this.allowBusy && this.now() >= this.allowNextMs && this.gate()) await this.registerAllow(day);
  }

  /**
   * Keeps the hub's lists of this device's contact origin keys current: today and ALLOW_DAYS_AHEAD days ahead.
   * Only lists the hub does not have yet are sent — normally one new day per day, all of them after pairing or
   * unpairing someone — in a single request.
   */
  private async registerAllow(today: number): Promise<void> {
    const source = this.o.allowedOrigins;
    if (!source) return;
    const id = this.o.identity;
    for (const d of Array.from(this.allowRegistered.keys())) if (d < today) this.allowRegistered.delete(d);
    const due: Array<{ day: number; digest: string; set: { id: string; ds: string; day: number; keys: string } }> = [];
    for (let d = today; d <= today + ALLOW_DAYS_AHEAD; d++) {
      const keys = source(d);
      if (!keys || keys.length === 0 || keys.length % 16 !== 0) continue;
      const digest = allowDigest(keys);
      if (this.allowRegistered.get(d) === digest) continue;
      due.push({ day: d, digest, set: { id: id.inboxId(d), ds: toB64u(id.inboxDaySecret(d)), day: d, keys: toB64u(keys) } });
    }
    if (due.length === 0) {
      this.allowNextMs = this.now() + ALLOW_RECHECK_MS;
      return;
    }
    this.allowBusy = true;
    try {
      const res = await this.signedJson('allow', '/v2/inbox/allow', { sets: due.map((x) => x.set) });
      if (res.ok) for (const x of due) this.allowRegistered.set(x.day, x.digest);
      this.allowNextMs = this.now() + (res.ok ? ALLOW_RECHECK_MS : ALLOW_RETRY_MS);
    } finally {
      this.allowBusy = false;
    }
  }

  /** Registers contact lists now instead of at the next tick (tests; an app may call it right after pairing). */
  async syncAllowedOrigins(): Promise<boolean> {
    if (!this.o.allowedOrigins || this.allowBusy) return false;
    this.allowNextMs = 0;
    await this.registerAllow(utcDay(this.now()));
    const today = utcDay(this.now());
    for (let d = today; d <= today + ALLOW_DAYS_AHEAD; d++) {
      const keys = this.o.allowedOrigins(d);
      if (keys && keys.length > 0 && this.allowRegistered.get(d) !== allowDigest(keys)) return false;
    }
    return true;
  }

  private async openSocket(day: number): Promise<void> {
    const Ctor = this.o.WebSocketCtor;
    if (!Ctor) return;
    const params = { ib: this.o.identity.inboxId(day), ds: toB64u(this.o.identity.inboxDaySecret(day)) };
    const protocols = await this.socketProtocols('/v2/inbox/ws', params);
    if (!protocols || this.ws || this.stopped) return;
    let socket: WebSocketLike;
    try {
      socket = new Ctor(this.socketUrl('/v2/inbox/ws', params), protocols);
    } catch {
      this.socketFailed();
      return;
    }
    try {
      socket.binaryType = 'arraybuffer';
    } catch {
      // some implementations fix the binary type
    }
    this.ws = socket;
    this.wsDay = day;
    this.wsOpen = false;
    socket.onopen = () => {
      if (this.ws !== socket) return;
      if (!this.allowed()) return this.closeSocket();
      this.wsOpen = true;
      this.wsFailures = 0;
      this.lastPingMs = this.now();
      this.lastPongMs = this.now();
      this.pingSentMs = 0;
      this.noteSuccess();
      this.emit({ type: 'socket', state: 'open' });
      if (this.now() >= (this.mailboxRetries.get(day)?.after ?? 0)) this.requestSocketPage(socket);
    };
    socket.onmessage = (ev) => {
      if (this.ws !== socket) return;
      if (!this.allowed()) return this.closeSocket();
      const d = ev?.data;
      if (typeof d === 'string') {
        if (d === 'pong') {
          this.lastPongMs = this.now();
          this.lastOkMs = this.now();
          return;
        }
        this.onSocketText(socket, d);
        return;
      }
      const bytes = d instanceof ArrayBuffer ? new Uint8Array(d) : d instanceof Uint8Array ? new Uint8Array(d) : null;
      if (bytes) {
        const page = this.wsPageKeys;
        const key = page && page.size < 200 ? this.packetKey(bytes) : null;
        if (this.accepted(bytes) && page && key) page.add(key);
      }
    };
    socket.onerror = () => {
      // onclose follows
    };
    socket.onclose = () => {
      if (this.ws !== socket) return;
      this.wsPageKeys = null;
      const wasOpen = this.wsOpen;
      this.ws = null;
      this.wsOpen = false;
      this.emit({ type: 'socket', state: 'closed' });
      if (!wasOpen) this.socketFailed();
      else this.wsNextMs = this.now() + BACKOFF.minMs;
    };
  }

  private socketFailed(): void {
    this.ws = null;
    this.wsOpen = false;
    this.wsFailures += 1;
    this.wsNextMs = this.now() + this.backoffMs(this.wsFailures);
  }

  private closeSocket(): void {
    const s = this.ws;
    this.wsPageKeys = null;
    this.ws = null;
    this.wsOpen = false;
    if (s) {
      try {
        s.close(1000, 'bye');
      } catch {
        // already closed
      }
      this.emit({ type: 'socket', state: 'closed' });
    }
  }

  private accepted(raw: Uint8Array): boolean {
    try {
      const result = this.o.onPacket(raw);
      return result === 'delivered' || result === 'duplicate';
    } catch {
      return false;
    }
  }

  private packetKey(raw: Uint8Array): string | null {
    // This parse binds a row to its ciphertext. Recipient authentication is performed by onPacket.
    const parsed = parsePacket(raw, this.now(), { verifySignature: false });
    return parsed.ok ? parsed.packet.key : null;
  }

  private deferMailbox(day: number): void {
    const failures = (this.mailboxRetries.get(day)?.failures ?? 0) + 1;
    this.mailboxRetries.delete(day);
    this.mailboxRetries.set(day, { failures, after: this.now() + this.backoffMs(failures) });
    if (this.mailboxRetries.size > 32) this.mailboxRetries.delete(this.mailboxRetries.keys().next().value!);
  }

  private requestSocketPage(socket: WebSocketLike, ack: string[] = []): void {
    this.wsPageKeys = new Set();
    try {
      socket.send(JSON.stringify(ack.length ? { t: 'sync', ack } : { t: 'sync' }));
    } catch {
      this.closeSocket();
    }
  }

  private onSocketText(socket: WebSocketLike, text: string): void {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return;
    }
    if (msg?.t === 'synced' && Array.isArray(msg.keys) && this.wsPageKeys) {
      // The hub also says which contact list it holds for today's address. If that is not the one this device believes
      // it registered (the hub lost its storage, or was replaced), register everything again at the next tick.
      const expected = this.allowRegistered.get(this.wsDay);
      if (expected !== undefined && 'allow' in msg && msg.allow !== expected) {
        this.allowRegistered.clear();
        this.allowNextMs = 0;
      }
      const accepted = this.wsPageKeys;
      this.wsPageKeys = null;
      const keys = msg.keys.slice(0, 200).filter((k): k is string => typeof k === 'string' && accepted.has(k));
      if (!this.allowed()) return this.closeSocket();
      if (keys.length !== msg.keys.length || (keys.length === 0 && msg.more === true)) {
        this.deferMailbox(this.wsDay);
      } else {
        this.mailboxRetries.delete(this.wsDay);
        if (msg.more === true) {
          this.requestSocketPage(socket, keys);
          return;
        }
      }
      try {
        if (keys.length) socket.send(JSON.stringify({ ack: keys }));
      } catch {
        this.closeSocket();
      }
    }
  }

  /** Collects what waited on the addresses of earlier days (a device that was offline for days), newest first. */
  private async drainOlder(today: number): Promise<void> {
    this.draining = true;
    try {
      const days = Math.max(0, this.o.watchedDays ?? 7);
      const from = this.lastDrainDay < 0 ? today - days : Math.max(today - days, this.lastDrainDay);
      // Remember only completed historical days. A failed response retries the same mailbox,
      // and a UTC rollover starts a fresh pass (yesterday could have received new packets).
      const scan = this.historicalScan?.today === today ? this.historicalScan : { today, next: today - 1 };
      this.historicalScan = scan;
      let allOk = true;
      for (; scan.next >= from; scan.next--) {
        // A recipient refusal already has its own retry. Continue collecting other days.
        if (!(await this.drainDay(scan.next)) && !this.mailboxRetries.has(scan.next)) {
          allOk = false;
          break;
        }
      }
      if (!this.o.WebSocketCtor && !(await this.drainDay(today)) && !this.mailboxRetries.has(today)) allOk = false;
      if (allOk) {
        this.lastDrainDay = today;
        this.historicalScan = null;
      }
    } finally {
      this.draining = false;
    }
  }

  /** Drains one day's inbox by HTTP. Used for old days, and for today when no WebSocket implementation exists. */
  async drainDay(day: number): Promise<boolean> {
    if (!this.allowed()) return false;
    const active = this.activeDrains.get(day);
    if (active) return active;
    if (this.now() < (this.mailboxRetries.get(day)?.after ?? 0)) return false;
    // Register before transport or circuit callbacks can synchronously request another poll.
    const drain = Promise.resolve().then(() => this.readAndAcknowledgeDay(day));
    this.activeDrains.set(day, drain);
    try {
      return await drain;
    } finally {
      this.activeDrains.delete(day);
    }
  }

  private async readAndAcknowledgeDay(day: number): Promise<boolean> {
    const id = this.o.identity.inboxId(day);
    const ds = toB64u(this.o.identity.inboxDaySecret(day));
    let ack: string[] = [];
    for (let round = 0; round < 20; round++) {
      const res = await this.signedJson('drain', `/v2/inbox/${id}/drain`, { ds, ack });
      if (!res.ok || !Array.isArray(res.json?.packets)) return false;
      ack = [];
      for (const p of res.json.packets) {
        if (!p || typeof p.raw !== 'string' || typeof p.key !== 'string') continue;
        try {
          const raw = fromB64u(p.raw);
          if (this.packetKey(raw) === p.key && this.accepted(raw)) ack.push(p.key);
        } catch {
          // A malformed row remains at the hub until it expires or can be read.
        }
      }
      const deferred = ack.length !== res.json.packets.length || (ack.length === 0 && res.json.more === true);
      if (deferred) this.deferMailbox(day);
      if (ack.length === 0) {
        if (!deferred) this.mailboxRetries.delete(day);
        return !deferred;
      }
      if (deferred || res.json.more !== true) {
        const fin = await this.signedJson('drain', `/v2/inbox/${id}/drain`, { ds, ack, limit: 1 });
        if (deferred) return false;
        // New packets can arrive between the final page and its acknowledgement. The
        // server retains any returned packet until it is acknowledged on a later pass.
        const finished = fin.ok && Array.isArray(fin.json?.packets) && fin.json.packets.length === 0 && fin.json.more !== true;
        if (finished) this.mailboxRetries.delete(day);
        return finished;
      }
    }
    return false; // The page budget ended with more mail; keep the cursor on this day.
  }

  /** Polls today's inbox once by HTTP (for platforms / moments without a socket). */
  async pollToday(): Promise<boolean> {
    return this.drainDay(utcDay(this.now()));
  }

  stop(): void {
    this.stopped = true;
    this.closeSocket();
  }
}

/** How client and hub name one registered contact list: the first 8 bytes of its SHA-256, hex. */
export function allowDigest(keys: Uint8Array): string {
  return toHex(sha256(keys)).slice(0, 16);
}

/**
 * The audience string for a hub URL: host (and non-default port), lower case — what the hub reads from its own
 * request URL. Written without the URL class, which is incomplete on some React Native runtimes.
 */
export function hubAudience(baseUrl: string): string {
  const m = /^(https?):\/\/([^/?#]+)/i.exec(baseUrl);
  if (!m) return '';
  const scheme = m[1]!.toLowerCase();
  let host = m[2]!.toLowerCase();
  if (scheme === 'https' && host.endsWith(':443')) host = host.slice(0, -4);
  if (scheme === 'http' && host.endsWith(':80')) host = host.slice(0, -3);
  return host;
}

export interface IceServer {
  urls: string[];
  username?: string;
  credential?: string;
}

/** Enrolment client puzzle (only when the hub asks for it): smallest counter whose hash has `bits` leading zero bits. */
export function solvePow(chal: string, bits: number): string {
  const prefix = `umesh-pow-v1|${chal}|`;
  for (let i = 0; i < 2 ** 30; i++) {
    const cand = i.toString(36);
    const h = sha256(utf8(prefix + cand));
    let n = 0;
    for (const b of h) {
      if (b === 0) {
        n += 8;
        continue;
      }
      n += Math.clz32(b) - 24;
      break;
    }
    if (n >= bits) return cand;
  }
  throw new Error('pow not found');
}
