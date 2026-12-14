import { ForeignSosLimiter } from './foreignSosLimiter';
import { sha256 } from '@noble/hashes/sha256';
import { attestHeaders, attestQueryValue } from '@/mesh/BridgeAttest';
import { hmac } from '@noble/hashes/hmac';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils';
import {
  encodeFrame,
  initialTtlFor,
  parseFrame,
  SeenCache,
  type MeshChannel,
  type WireFrame,
} from './MeshProtocol';
import { ForeignRelayBudget, personalLowBattery, relayBatteryTier } from './RelayPolicy';
import { nearbyChannelKeyBase64 } from './reservedGroupKey';
import { bridgeHostForUrl, type BridgeDeviceSigner } from './bridgeDeviceAuth/signer';

export type BridgeTier = 'free' | 'paid';

export type BridgeStatus =
  | 'off'
  | 'not_configured'
  | 'no_internet'
  | 'paused_battery'
  | 'paused_data'
  | 'connecting'
  | 'online'
  | 'needs_upgrade';

export type BridgeNetworkType = 'wifi' | 'cellular' | 'other' | 'none';

export interface BridgeStats {
  status: BridgeStatus;
  uploaded: number;
  downloaded: number;
  injected: number;
  duplicates: number;
  errors: number;
  lastOkMs: number;
  wsConnected: boolean;
}

export interface BridgeSettings {
  enabled: boolean;
  allowCellular: boolean;
  communityRelayEnabled: boolean;
  tier: BridgeTier;
  paidEntitled: boolean;
}

export interface WebSocketLike {
  readonly readyState: number;
  onopen: ((ev: unknown) => void) | null;
  onmessage: ((ev: { data?: unknown }) => void) | null;
  onerror: ((ev: unknown) => void) | null;
  onclose: ((ev: unknown) => void) | null;
  send(data: string): void;
  close(code?: number, reason?: string): void;
}

export type WebSocketCtorLike = new (url: string) => WebSocketLike;

/**
 * B3.2 (owner clarification 2026-12-02): the volunteer relay ledger as the bridge sees it (src/mesh/relayAccounting).
 * Carrying another phone's frames is volunteer forwarding: allow() is asked before acting and record() after, with the
 * bytes actually moved. Personal traffic (this phone's own frames) never reaches the gate. `sos` marks another phone's
 * SOS (emergency reserve). relayDownlink(): may own-group frames downloaded from the internet be re-broadcast over the
 * radio for other members (no data; consent, Stop All and battery)? Without an injected gate everything volunteer is
 * refused (fail closed).
 */
export interface VolunteerGate {
  allow(bytes: number, direction: 'up' | 'down', sos: boolean, peer?: string): boolean;
  record(bytes: number, direction: 'up' | 'down', sos: boolean, peer?: string): void;
  /** B3.4: `ch` of the downloaded own-group frame (a member's SOS needs Emergency relay, the rest Offline group relay). */
  relayDownlink(ch?: MeshChannel): boolean;
  /**
   * B3.4 (owner decision 2026-12-03): the user's relay control for an upload for someone else (Internet gateway; another
   * group's frame also Offline community relay; anyone else's SOS Emergency relay). `sosAdmitted`: an own-group SOS, or
   * another group's SOS label within the foreign SOS limiter. A gate without it keeps the B3.3 rule (community relay
   * setting for foreign frames).
   */
  controls?(o: { source: 'own' | 'foreign'; ch: MeshChannel; sosAdmitted: boolean }): boolean;
  /**
   * B3.3 (SDK 87cde5e): one volunteer internet operation (an upload batch, one page of a foreign poll) reserves its
   * byte bound before it starts, then settles with the bytes that actually moved, or releases when nothing moved. The
   * ledger holds one reservation at a time; null = refused or busy. A gate without these falls back to allow / record.
   */
  reserve?(bytes: number, direction: 'up' | 'down', sos: boolean, peer?: string): object | null;
  settle?(permit: object, up: number, down: number): void;
  release?(permit: object): void;
  /**
   * B3.4 DF-1 (owner decision 2): may an upload for someone else that is already queued stay queued? True while its
   * relay control is on and consent is valid: a battery, Power Saver, allowance or Stop All pause keeps it queued (it is
   * uploaded when allowed again). A gate without it keeps queued items until they expire.
   */
  keep?(o?: { source: 'own' | 'foreign'; ch: MeshChannel; sosAdmitted: boolean }): boolean;
}

/** B3.3: a held reservation and what to record if the gate has no settle (allow / record gates, older tests). */
interface VolunteerHold {
  permit: object;
  direction: 'up' | 'down';
  items: ReadonlyArray<{ bytes: number; isSos: boolean; origin?: string }>;
}

/** B3.4 task A: the foreign-poll page holding the ledger reservation (a queued volunteer SOS may take it over). */
interface ForeignPage {
  hold: VolunteerHold | null;
  controller: AbortController | null;
  preempted: boolean;
}

class RequestTimeout extends Error {}

export const DENY_VOLUNTEER_GATE: VolunteerGate = Object.freeze({
  allow: () => false,
  record: () => undefined,
  relayDownlink: () => false,
});

export interface InternetBridgeDeps {
  baseUrl: string;
  appKey: string;
  installId: string;
  fetchFn: typeof fetch;
  WebSocketCtor?: WebSocketCtorLike;
  inject: (frame: WireFrame) => void | Promise<void>;
  onStats?: (stats: BridgeStats) => void;
  /**
   * B3.4 task D (cross-app route line): this phone's own frames the bridge confirmed as uploaded (the Worker's ack over
   * HTTP or the WebSocket). A frame that was only queued is never reported, so Message info never says "internet" for
   * a message that did not reach the bridge.
   */
  onUploaded?: (frameIds: string[]) => void;
  now?: () => number;
  /**
   * dk1 per-device signing (device-qa builds, src/config/bridge.ts). When set, every request is signed with the
   * phone's own key instead of the shared app key, the install id is the one derived from that key, and no app key is
   * needed to be configured.
   */
  deviceSigner?: BridgeDeviceSigner | null;
  /** B3.2 volunteer relay ledger gate; omitted = every volunteer path refused. */
  volunteer?: VolunteerGate | null;
}

export const BRIDGE_CHANNELS: ReadonlySet<MeshChannel> = new Set<MeshChannel>([
  'chat',
  'voice',
  'anchor',
  'rollcall',
  'hajj_sync',
  'chime',
  'ack',
  'ping',
  'sos',
  'sos_cancel',
  'photo',
  // B3.3 (device F4): rich-chat controls, among them live-location updates and their end, so a receiver reached only
  // through the bridge follows a live share and stops showing it as live when the sender stops. Older phones drop
  // chat_ctrl on download (this filter); an older Worker refuses it per frame and the rest of the batch still goes.
  'chat_ctrl',
  // Step 3 (R6, same rule as RoamMesh 34eb6cb): the recipient's OWN read receipts, so a sender reached only through the
  // bridge sees "Read". Old phones drop it on download (this filter). An old Worker refuses it per frame, so 'read'
  // frames go in batches of their own over HTTP only (flush / selectUploadBatch), never carried for other groups.
  'read',
]);

/** Step 3 (R6): after a Worker rejected 'read' frames (an older deployment), stop offering them for this long. */
const READ_REJECTED_PAUSE_MS = 6 * 60 * 60 * 1000;
/**
 * Round 2 (review): a transient failure of a read-only batch (5xx, 408, incomplete ack) keeps the receipts and retries
 * them after this delay, doubling up to READ_RETRY_MAX_MS. It is separate from the HTTP back-off of chat and SOS.
 */
const READ_RETRY_BASE_MS = 30_000;
const READ_RETRY_MAX_MS = 5 * 60_000;

const MEDIA_CHANNELS: ReadonlySet<MeshChannel> = new Set<MeshChannel>(['voice', 'photo']);
const SOS_CHANNELS: ReadonlySet<MeshChannel> = new Set<MeshChannel>(['sos', 'sos_cancel']);

const MS_PER_UTC_DAY = 86_400_000;
const FRESH_WINDOW_MS = 30 * 60 * 1000;
const OWN_BACKFILL_MS = 6 * 60 * 60 * 1000;
const FOREIGN_BACKFILL_MS = 30 * 60 * 1000;
const FOREIGN_ACTIVE_MS = 10 * 60 * 1000;
const MAX_FOREIGN_TAGS = 6;
const MAX_UPLOAD_QUEUE = 200;
const MAX_FRAME_BYTES = 32 * 1024;
/**
 * B3.3: page size of a foreign-tag poll and the byte bound reserved for one page (frames plus the JSON around them), so
 * a page can never take the metered allowance past its limit. The bound stays under the ledger's per-peer burst
 * (256 KB), so a small page does not block the next one; after a large page the fairness bucket refills first.
 */
const FOREIGN_PAGE_LIMIT = 7;
/** The bytes a page of `limit` frames can move (frames plus the JSON around them). */
function pageBoundBytes(limit: number): number {
  return limit * (MAX_FRAME_BYTES + 64) + 256;
}
const OWN_PAGE_LIMIT = 50;
/**
 * B3.4 task A (review finding): every request has a deadline. React Native's fetch has none, so a stalled cellular
 * link held a foreign page's ledger reservation (one at a time) for good and no volunteer upload, members' SOS
 * included, could leave. A foreign page gets a short base; own polls and uploads a longer one.
 * B3.4 review finding (InternetBridge.ts:189): React Native's fetch settles only when the whole body has arrived, so a
 * fixed total deadline killed a slow but progressing request, and the retry was the same request: it never succeeded.
 * The deadline is now the base plus the time the request's bytes need at MIN_LINK_BYTES_PER_SEC (requestDeadlineMs),
 * and after a timeout the next own page, foreign page or upload batch is halved (restored step by step after
 * successes), so a link slower than the floor still converges. A request that never answers is still abandoned.
 */
const FOREIGN_PAGE_TIMEOUT_MS = 15_000;
const REQUEST_TIMEOUT_MS = 30_000;
/** 64 kbps: congested cellular (Mina, Arafat). Requests sized for it fit their deadline; slower links shrink them. */
export const MIN_LINK_BYTES_PER_SEC = 8_000;
/** No single request waits longer than this, whatever its size. */
const MAX_REQUEST_DEADLINE_MS = 10 * 60_000;
export function requestDeadlineMs(baseMs: number, bytes: number): number {
  const transfer = Number.isFinite(bytes) && bytes > 0 ? Math.ceil((bytes / MIN_LINK_BYTES_PER_SEC) * 1000) : 0;
  return Math.min(MAX_REQUEST_DEADLINE_MS, baseMs + transfer);
}
/** Deadline of an own-tag page of `limit` frames, of a foreign page, and of an upload with this body. */
export function ownPollDeadlineMs(limit: number = OWN_PAGE_LIMIT): number {
  return requestDeadlineMs(REQUEST_TIMEOUT_MS, pageBoundBytes(limit));
}
export function foreignPageDeadlineMs(limit: number = FOREIGN_PAGE_LIMIT): number {
  return requestDeadlineMs(FOREIGN_PAGE_TIMEOUT_MS, pageBoundBytes(limit));
}
export function uploadDeadlineMs(bodyBytes: number): number {
  return requestDeadlineMs(REQUEST_TIMEOUT_MS, bodyBytes);
}

/**
 * Review finding: a page or batch size that halves after a timeout and doubles back after a few successes in a row (not
 * after one, so a slow link does not swing back to a size it cannot carry on every other request).
 */
class AdaptiveSize {
  private cur: number;
  private streak = 0;
  constructor(private readonly max: number, private readonly min: number, private readonly growAfter = 3) {
    this.cur = max;
  }
  get value(): number {
    return this.cur;
  }
  timedOut(): void {
    this.cur = Math.max(this.min, Math.floor(this.cur / 2));
    this.streak = 0;
  }
  succeeded(): void {
    if (this.cur >= this.max) return;
    this.streak += 1;
    if (this.streak < this.growAfter) return;
    this.streak = 0;
    this.cur = Math.min(this.max, this.cur * 2);
  }
}
const UPLOAD_BATCH_MAX_FRAMES = 20;
const UPLOAD_BATCH_MAX_RTS = 4;

const POLL_OWN_WIFI_MS = 30_000;
const POLL_OWN_CELLULAR_MS = 60_000;
const POLL_YESTERDAY_MS = 10 * 60 * 1000;
const POLL_FOREIGN_WIFI_MS = 60_000;
const POLL_FOREIGN_CELLULAR_MS = 180_000;

const WS_PING_INTERVAL_MS = 60_000;
/**
 * Stage 1 round 3 (R3-HJ3): a ping with no answer (pong or any other message) within this time means the socket is
 * dead. send() on a half-open socket does not throw, so without a deadline it stayed "connected" for good.
 */
const WS_PONG_TIMEOUT_MS = 20_000;
const WS_ACK_TIMEOUT_MS = 10_000;
const WS_UPLOAD_PAUSE_MS = 60_000;

/** Old and new bridges ack with aggregate counts. Only a complete ack (nothing rejected, every frame counted) commits a batch. */
export function batchFullyAcknowledged(raw: unknown, size: number): boolean {
  if (!raw || typeof raw !== 'object' || !Number.isSafeInteger(size) || size <= 0) return false;
  const x = raw as Record<string, unknown>;
  const a = x.accepted;
  const d = x.duplicates;
  const r = x.rejected ?? 0;
  return typeof a === 'number' && Number.isSafeInteger(a) && a >= 0 && typeof d === 'number' && Number.isSafeInteger(d) && d >= 0 && r === 0 && a + d === size;
}
const BACKOFF_429_MS = 60_000;
const BACKOFF_MIN_MS = 5_000;
const BACKOFF_MAX_MS = 5 * 60 * 1000;

const ROUTING_TAG_RE = /^[0-9a-f]{32}$/;
const INSTALL_ID_RE = /^[0-9a-f]{32}$/;

const WS_OPEN = 1;
const WS_CLOSING = 2;
const WS_CLOSED = 3;

export function utcDayIndex(ms: number): number {
  return Math.floor(ms / MS_PER_UTC_DAY);
}

export function routingTagFor(groupKeyBase64: string, day: number): string {
  const input = `umrah-bridge-rt-v1|${groupKeyBase64}|${day}`;
  const digest = sha256(utf8ToBytes(input));
  return bytesToHex(digest).slice(0, 32);
}

/** True when `rt` is today's or yesterday's routing tag for the well-known RoamMesh public Nearby key. */
export function isReservedRoutingTag(rt: string, now: number): boolean {
  const key = nearbyChannelKeyBase64();
  const day = utcDayIndex(now);
  return rt === routingTagFor(key, day) || rt === routingTagFor(key, day - 1);
}

export function canonicalQuery(params: Record<string, string | number | undefined>): string {
  const entries: Array<[string, string]> = [];
  for (const key of Object.keys(params)) {
    if (key === 'sig' || key === 'i' || key === 'ts' || key === 'ses') continue;
    const raw = params[key];
    if (raw === undefined) continue;
    entries.push([key, String(raw)]);
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

export function signBridgeRequest(
  appKey: string,
  method: string,
  path: string,
  params: Record<string, string | number | undefined>,
  tsMs: number,
  installId: string,
  body = '',
): string {
  const query = canonicalQuery(params);
  const pathWithQuery = query.length > 0 ? `${path}?${query}` : path;
  const bodyHash = bytesToHex(sha256(utf8ToBytes(body)));
  const canonical = `${method.toUpperCase()}\n${pathWithQuery}\n${tsMs}\n${installId}\n${bodyHash}`;
  const mac = hmac(sha256, utf8ToBytes(appKey), utf8ToBytes(canonical));
  return bytesToHex(mac);
}

function extractEnvelopeTimestampMs(env: unknown): number | null {
  if (!env || typeof env !== 'object') return null;
  const ts = (env as Record<string, unknown>).timestampMs;
  if (typeof ts !== 'number' || !Number.isFinite(ts) || ts <= 0) return null;
  return ts;
}

/**
 * Adjusts hop budget on frames entering the local mesh from the internet.
 * Fresh frames (envelope timestampMs within 30 min) restart at initialTtlFor(ch) - 1;
 * older frames drop to ttl = 0 so they deliver locally without re-flooding.
 */
function stripPresenceMark(frame: WireFrame): WireFrame {
  if (frame.ix === undefined) return frame;
  const { ix: _ix, ...rest } = frame;
  return rest as WireFrame;
}

export function refreshTtlAfterInternet(frame: WireFrame, now: number): WireFrame {
  const envTs = extractEnvelopeTimestampMs(frame.env);
  const isFresh = envTs !== null && Math.abs(now - envTs) <= FRESH_WINDOW_MS;
  const baseInitial = initialTtlFor(frame.ch);
  const nextTtl = isFresh ? Math.max(0, baseInitial - 1) : 0;
  const next: WireFrame = {
    v: frame.v,
    id: frame.id,
    o: frame.o,
    ttl: nextTtl,
    ch: frame.ch,
    env: frame.env,
  };
  if (baseInitial !== 4) {
    next.t0 = baseInitial;
  }
  if (frame.rt) {
    next.rt = frame.rt;
  }
  // B3.3 item 14: presence mark for the gateway's re-broadcast (a receiver does not show the sender as nearby).
  next.ix = 1;
  return next;
}

interface QueuedUpload {
  id: string;
  rt: string;
  rawFrame: string;
  ch: MeshChannel;
  isOwn: boolean;
  isSos: boolean;
  enqueuedAt: number;
  /** B3.2: carried for another phone (relayed own-group or foreign frame); counted by the volunteer ledger. */
  volunteer: boolean;
  /** B3.2: originating member id (fairness bucket key). */
  origin: string;
  bytes: number;
}

interface TagCursorState {
  after: number;
  lastPolledMs: number;
  initialized: boolean;
}

/**
 * Stage 1 N1: a bridge reports `head`, the highest sequence a room ever issued (it never goes down while the room's
 * state exists). A cursor above it means the bridge's state was reset (a new or wiped bridge at the same URL); without
 * this check the phone kept asking for after=<old cursor> and skipped every new frame until the sequence caught up.
 * Shared protocol rule: `head` is canonical (both Workers send it); `latest` is read only as an alias when `head` is
 * absent (umrah-mesh-bridge of 2026-12-01). A reply with neither field changes nothing.
 */
function roomHead(msg: { head?: unknown; latest?: unknown }): unknown {
  return msg.head !== undefined ? msg.head : msg.latest;
}
function roomWasReset(head: unknown, cursor: TagCursorState): boolean {
  return typeof head === 'number' && Number.isFinite(head) && head >= 0 && head < cursor.after;
}
function resetCursor(cursor: TagCursorState): void {
  cursor.after = 0;
  cursor.initialized = false;
}

function newController(): AbortController | null {
  return typeof AbortController === 'function' ? new AbortController() : null;
}

/**
 * B3.4 task A: aborts the request after `timeoutMs` (React Native's fetch then rejects). Returns the cancel; `fired`
 * says whether the deadline aborted it (review finding: the next request is then smaller).
 */
function abortAfter(controller: AbortController | null, timeoutMs: number): (() => void) & { fired: () => boolean } {
  let fired = false;
  if (!controller) return Object.assign(() => undefined, { fired: () => false });
  const timer = setTimeout(() => {
    fired = true;
    try {
      controller.abort();
    } catch {
      /* nothing to abort */
    }
  }, timeoutMs);
  return Object.assign(() => clearTimeout(timer), { fired: () => fired });
}

/** B3.4 task A: rejects with RequestTimeout after `timeoutMs` (and aborts the request), whatever the promise does. */
function withDeadline<T>(p: Promise<T>, timeoutMs: number, controller: AbortController | null): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      try {
        controller?.abort();
      } catch {
        /* rejected below either way */
      }
      reject(new RequestTimeout('bridge request timed out'));
    }, timeoutMs);
    p.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e: unknown) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

export class InternetBridge {
  private readonly baseUrl: string;
  private readonly appKey: string;
  private readonly installId: string;
  private readonly fetchFn: typeof fetch;
  private readonly WebSocketCtor?: WebSocketCtorLike;
  private readonly injectFn: (frame: WireFrame) => void | Promise<void>;
  private readonly onStats?: (stats: BridgeStats) => void;
  private readonly onUploaded?: (frameIds: string[]) => void;
  private readonly nowFn: () => number;
  private readonly deviceSigner: BridgeDeviceSigner | null;
  private readonly volunteer: VolunteerGate;
  /** host[:port] the requests go to, as the bridge sees it (signed by dk1). */
  private readonly host: string;

  private settings: BridgeSettings = {
    enabled: true,
    allowCellular: true,
    // §99 step 3 (B3.1): other groups' frames go to the internet only after the user agreed (P2PMeshBridge sets it).
    communityRelayEnabled: false,
    tier: 'free',
    paidEntitled: false,
  };

  private online = false;
  private networkType: BridgeNetworkType = 'none';
  private batteryPct = 100;
  private charging = false;
  /** B3.4 LB: the user explicitly resumed their own communication below 15 % (never volunteer forwarding). */
  private personalLowBatteryResume = false;
  private ownGroupKeyBase64: string | null = null;

  private handledIds = new SeenCache(6000, 72 * 60 * 60 * 1000);
  private queuedIds = new Set<string>();
  private uploadQueue: QueuedUpload[] = [];
  private foreignBudget = new ForeignRelayBudget(12, 24_576, 4, 10_000, 1000, 8);
  /** B3.3 item 11: SOS priority / reserve for other groups' SOS-labelled frames only within these limits. */
  private foreignSos = new ForeignSosLimiter();
  private foreignTags = new Map<string, number>();
  /** B3.3: bumped by purgeVolunteer (Stop All, withdrawal): a foreign poll in flight stops and passes nothing on. */
  private volunteerEpoch = 0;
  private tagCursors = new Map<string, TagCursorState>();
  /** 1.4.0 / 11.9.0: private friend rendezvous tags (polled like own tags; see FriendBridge.ts). */
  private extraTags = new Set<string>();

  private ws: WebSocketLike | null = null;
  private wsTag: string | null = null;
  private wsConnected = false;
  /**
   * B3.4 task A (device D2): a sync on the current socket has not reached the end yet (the Worker answers one page with
   * `more`). Live frames that arrive meanwhile are delivered but do not move the cursor past the frames still to page.
   */
  private wsSyncing = false;
  private wsLastPingMs = 0;
  /** When the oldest unanswered ping was sent on the current socket (0: nothing outstanding). */
  private wsAwaitingPongSinceMs = 0;
  private wsBackoffMs = 0;
  private wsNextConnectMs = 0;
  /** A WebSocket upload waiting for the bridge's ack (the batch stays queued until then). */
  private pendingWs: { socket: WebSocketLike; batch: QueuedUpload[]; sentAt: number } | null = null;
  /** After a missing, partial or lost ack, uploads use HTTP until then. */
  private wsUploadDisabledUntilMs = 0;
  /** Step 3 (R6): 'read' uploads paused until then (the Worker rejected them: an older deployment). */
  private readPausedUntilMs = 0;
  /** Round 2: read-only batches wait until then after a transient failure (receipts kept, not dropped). */
  private readRetryAfterMs = 0;
  private readRetryDelayMs = 0;

  private httpBackoffMs = 0;
  private httpNextAllowedMs = 0;
  private authFailed = false;

  private flushing = false;
  /**
   * Round 2 (device): an upload was asked for from an event (requestFlush), so a settled successful upload continues
   * while a personal frame is still queued. React Native on Android pauses JS timers in the background, so the 5 s tick
   * cannot be relied on to send the delivery ack that the receiver queued on receipt.
   */
  private drainRequested = false;
  private pollingTags = new Set<string>();
  /** B3.4 task A: the foreign page in flight (its reservation), so a member's SOS can take the ledger from it. */
  private foreignPage: ForeignPage | null = null;
  /** Review finding: own page, foreign page and upload batch sizes, halved after a timeout (slow links converge). */
  private readonly ownPageSize = new AdaptiveSize(OWN_PAGE_LIMIT, 5);
  private readonly foreignPageSize = new AdaptiveSize(FOREIGN_PAGE_LIMIT, 1);
  private readonly uploadBatchSize = new AdaptiveSize(UPLOAD_BATCH_MAX_FRAMES, 1);
  private stopped = false;

  private uploadedCount = 0;
  private downloadedCount = 0;
  private injectedCount = 0;
  private duplicatesCount = 0;
  private errorsCount = 0;
  private lastOkMs = 0;
  /**
   * Stage 1 round 4: the last successful HTTP request (poll or upload). Status freshness reads only this: a WebSocket
   * proves itself by being connected, and its pongs must not keep "online" alive after the socket is declared dead.
   */
  private lastHttpOkMs = 0;
  private lastReportedStatus: BridgeStatus = 'off';

  constructor(deps: InternetBridgeDeps) {
    this.baseUrl = deps.baseUrl.replace(/\/+$/, '');
    this.appKey = deps.appKey.trim();
    this.deviceSigner = deps.deviceSigner ?? null;
    this.installId = (this.deviceSigner ? this.deviceSigner.installId : deps.installId).trim().toLowerCase();
    this.host = bridgeHostForUrl(this.baseUrl);
    this.fetchFn = deps.fetchFn;
    this.WebSocketCtor = deps.WebSocketCtor;
    this.injectFn = deps.inject;
    this.onStats = deps.onStats;
    this.onUploaded = deps.onUploaded;
    this.nowFn = deps.now ?? (() => Date.now());
    this.volunteer = deps.volunteer ?? DENY_VOLUNTEER_GATE;
  }

  setSettings(partial: Partial<BridgeSettings>): void {
    const prevEnabled = this.settings.enabled;
    const prevCommunity = this.settings.communityRelayEnabled;
    this.settings = { ...this.settings, ...partial };

    if (!this.settings.enabled && prevEnabled) {
      this.closeSocket();
      this.uploadQueue = [];
      this.queuedIds.clear();
    }
    if (!this.settings.communityRelayEnabled && prevCommunity) {
      this.foreignTags.clear();
      this.uploadQueue = this.uploadQueue.filter((item) => {
        if (!item.isOwn) {
          this.queuedIds.delete(item.id);
          return false;
        }
        return true;
      });
    }
    this.emitStatsIfChanged();
  }

  setNetwork(online: boolean, type: BridgeNetworkType): void {
    const wasOnline = this.online;
    this.online = online && type !== 'none';
    this.networkType = this.online ? type : 'none';
    if (!this.online) {
      this.closeSocket();
    } else if (!wasOnline) {
      this.wsNextConnectMs = 0;
      this.httpNextAllowedMs = 0;
    }
    this.emitStatsIfChanged();
  }

  setBattery(pct: number, charging: boolean): void {
    this.batteryPct = pct;
    this.charging = charging;
    if (this.personalRestricted()) {
      this.closeSocket();
    }
    this.emitStatsIfChanged();
  }

  /**
   * B3.4 LB: the user's explicit one-tap resume of their own communication below 15 % (remembered by the app until the
   * battery recovers or the user turns it off). Never affects volunteer forwarding.
   */
  setPersonalLowBatteryResume(on: boolean): void {
    if (this.personalLowBatteryResume === on) return;
    this.personalLowBatteryResume = on;
    if (on) this.wsNextConnectMs = 0;
    else if (this.personalRestricted()) this.closeSocket();
    this.emitStatsIfChanged();
  }

  /** B3.4 LB: below 15 %, not charging, not resumed: own ordinary uploads and the socket pause; SOS in and out continue. */
  private personalRestricted(): boolean {
    return personalLowBattery(this.batteryPct, this.charging, this.personalLowBatteryResume);
  }

  setOwnGroup(groupKeyBase64: string | null): void {
    const normalized = groupKeyBase64 && groupKeyBase64.length > 0 ? groupKeyBase64 : null;
    if (normalized === this.ownGroupKeyBase64) return;
    this.ownGroupKeyBase64 = normalized;
    this.closeSocket();
    this.wsNextConnectMs = 0;
    this.emitStatsIfChanged();
  }

  /** Replaces the set of private friend tags to poll (uploads of such frames go through offer(frame, 'own')). */
  setExtraTags(tags: readonly string[]): void {
    this.extraTags = new Set(tags.filter((t) => ROUTING_TAG_RE.test(t)).slice(0, 400));
  }

  /** Polls every friend tag soon (after sending: the friend's reply or receipt may already be waiting). */
  pollFriendTagsSoon(delayMs = 4000): void {
    setTimeout(() => {
      for (const rt of this.extraTags) void this.poll(rt, true);
    }, delayMs);
  }

  currentOwnTag(): string | null {
    if (!this.ownGroupKeyBase64) return null;
    return routingTagFor(this.ownGroupKeyBase64, utcDayIndex(this.nowFn()));
  }

  ownTags(): string[] {
    if (!this.ownGroupKeyBase64) return [];
    const day = utcDayIndex(this.nowFn());
    return [
      routingTagFor(this.ownGroupKeyBase64, day),
      routingTagFor(this.ownGroupKeyBase64, day - 1),
    ];
  }

  noteForeignTag(rt: string): void {
    if (!ROUTING_TAG_RE.test(rt)) return;
    const own = this.ownTags();
    if (own.includes(rt)) return;
    const now = this.nowFn();
    this.pruneForeignTags(now);

    if (this.foreignTags.has(rt)) {
      this.foreignTags.delete(rt);
      this.foreignTags.set(rt, now);
      return;
    }

    while (this.foreignTags.size >= MAX_FOREIGN_TAGS) {
      const oldest = this.foreignTags.keys().next().value;
      if (oldest === undefined) break;
      this.foreignTags.delete(oldest);
    }
    this.foreignTags.set(rt, now);
  }

  /**
   * B3.4 task A: whether this frame is still queued for upload or was uploaded (or already came from the bridge). A
   * frame dropped from the queue without upload is not held, so the gateway's dedupe lets the sender's retry through.
   */
  holdsFrame(id: string): boolean {
    return this.queuedIds.has(id) || this.handledIds.has(id, this.nowFn());
  }

  /** Cheap check for the live LinkRouter: can an own frame be uploaded at all right now? */
  isUsable(): boolean {
    if (this.stopped || !this.settings.enabled || !this.isConfigured() || !this.online) return false;
    return !(this.settings.tier === 'paid' && !this.settings.paidEntitled);
  }

  /**
   * Queues a frame for upload. 'own' without `relayed` is this phone's own frame (personal); `relayed` marks another
   * own-group member's frame heard over the radio (gateway uplink, volunteer); 'foreign' is another group's frame
   * (community relay, volunteer).
   */
  offer(frame: WireFrame, source: 'own' | 'foreign', opts?: { neighbourId?: string | null; relayed?: boolean }): boolean {
    if (this.stopped || !this.settings.enabled) return false;
    if (!this.isConfigured()) return false;
    if (this.settings.tier === 'paid' && !this.settings.paidEntitled) return false;

    const rt = frame.rt;
    if (!rt || !ROUTING_TAG_RE.test(rt)) return false;
    if (!BRIDGE_CHANNELS.has(frame.ch)) return false;

    const now = this.nowFn();
    // Step 3 (R6): read receipts are never carried for other groups, and pause after an older Worker rejected them.
    if (frame.ch === 'read' && (source !== 'own' || now < this.readPausedUntilMs)) return false;
    if (this.handledIds.has(frame.id, now) || this.queuedIds.has(frame.id)) {
      return false;
    }

    const labelledSos = SOS_CHANNELS.has(frame.ch);
    const tier = relayBatteryTier(this.batteryPct, this.charging);
    // B3.4 LB: below 15 % (not charging, not resumed) only SOS and SOS cancel are taken; an ordinary own frame waits in
    // the engine's outbox (kept until its normal expiry, retried after recovery or an explicit resume).
    const restricted = this.personalRestricted();

    if (restricted && !labelledSos) {
      return false;
    }

    if (MEDIA_CHANNELS.has(frame.ch)) {
      const onWifiOrCharging = this.charging || (this.online && this.networkType === 'wifi');
      if (!onWifiOrCharging) return false;
    }

    // B3.3 item 14: the presence mark never goes to the Worker (the uploaded frame keeps its earlier shape).
    const rawFrame = encodeFrame(stripPresenceMark(frame));
    const frameBytes = utf8ToBytes(rawFrame).length;
    if (frameBytes > MAX_FRAME_BYTES) return false;

    const isOwn = source === 'own';
    // B3.3 item 11: another group's SOS cannot be authenticated here (opaque payload, plaintext label and origin). It
    // gets SOS priority and the emergency reserve only within the per-origin / global rate and size limit; beyond it,
    // it is ordinary volunteer traffic. Own-group SOS is authenticated by the group key and is not limited.
    const isSos = labelledSos && (isOwn || this.foreignSos.admit(frame.o, frameBytes, now));
    if (restricted && !isSos) return false;
    const volunteer = !isOwn || opts?.relayed === true;
    // B3.4 LB: the user's resume is for their own communication only; volunteer frames are also below the 40 % floor.
    if (tier === 'critical' && volunteer) return false;
    const origin = String(frame.o);
    // B3.4: the relay control for this carriage (also refuses a member's frame with Internet gateway off, or anyone
    // else's SOS with Emergency relay off).
    if (volunteer && this.volunteer.controls && !this.volunteer.controls({ source: source, ch: frame.ch, sosAdmitted: isSos })) return false;
    if (!isOwn) {
      if (!this.volunteer.controls && !this.settings.communityRelayEnabled) return false;
      if (isReservedRoutingTag(rt, now)) return false;
      if (tier === 'low' && !isSos) return false;
    }
    // B3.2: volunteer forwarding asks the ledger before anything is queued (consent, Stop All, battery, allowance,
    // fairness). Personal frames never ask.
    if (volunteer && !this.volunteer.allow(frameBytes, 'up', isSos, origin)) return false;
    if (!isOwn) {
      if (!this.foreignBudget.allow(frame.ch, frame.o, frameBytes, now, { neighbourId: opts?.neighbourId ?? 'internet', groupHash: rt })) return false;
      this.noteForeignTag(rt);
    }

    this.enqueueUpload({
      id: frame.id,
      rt,
      rawFrame,
      ch: frame.ch,
      isOwn,
      isSos,
      enqueuedAt: now,
      volunteer,
      origin,
      bytes: frameBytes,
    });
    return true;
  }

  /**
   * Round 2 (device, background ack): upload now, without waiting for the tick. Called by the engine when it hands a
   * personal frame to the bridge (the delivery ack on receipt, a read receipt, an own message). React Native on Android
   * pauses JS timers while the app is in the background (JavaTimerManager.onHostPause), but the WebSocket message or
   * radio event that delivered a DM still runs JS, so this is what makes the ack leave on receipt. If an upload is in
   * flight (HTTP or an unacknowledged WebSocket batch) the queue continues when it settles successfully; a failed upload
   * stops the drain (the tick and the back-off take over), so this never loops.
   */
  requestFlush(): void {
    if (this.stopped) return;
    this.drainRequested = true;
    void this.flush();
  }

  /** After a successful upload: continue while a personal frame is queued and requestFlush asked for it. */
  private continueDrain(): void {
    if (!this.drainRequested || this.stopped) return;
    if (!this.uploadQueue.some((q) => q.isOwn && !q.volunteer)) {
      this.drainRequested = false;
      return;
    }
    void this.flush();
  }

  async flush(): Promise<void> {
    if (this.stopped || this.flushing) return;
    if (!this.canTransmitGeneral() && !this.hasQueuedSos()) return;

    const now = this.nowFn();
    if (this.pendingWs) {
      if (now - this.pendingWs.sentAt < WS_ACK_TIMEOUT_MS && now >= this.pendingWs.sentAt) return;
      // No ack in time: the batch is still queued. Close the socket so a late ack cannot be taken for the next batch,
      // and upload over HTTP until the WebSocket is trusted again.
      this.closeSocket();
      this.wsUploadDisabledUntilMs = now + WS_UPLOAD_PAUSE_MS;
      this.errorsCount += 1;
    }
    this.pruneExpiredQueue(now);
    this.dropWithdrawnVolunteer();
    if (this.uploadQueue.length === 0) return;

    const hasSos = this.hasQueuedSos();
    if (!hasSos && now < this.httpNextAllowedMs) return;

    const reserved = this.reserveUploadBatch(hasSos);
    if (!reserved) return;
    const { batch, hold } = reserved;
    const readOnly = batch[0]!.ch === 'read'; // selectUploadBatch never mixes 'read' with other channels

    // Prefer open WebSocket for own-tag uploads when all items match the active WS tag
    const firstItem = batch[0];
    if (
      firstItem &&
      now >= this.wsUploadDisabledUntilMs &&
      this.wsConnected &&
      this.ws &&
      this.ws.readyState === WS_OPEN &&
      this.wsTag &&
      !readOnly &&
      batch.every((b) => b.isOwn && b.rt === this.wsTag)
    ) {
      try {
        const wsPayload = JSON.stringify({
          t: 'up',
          rt: this.wsTag,
          frames: batch.map((b) => ({ rt: b.rt, f: b.rawFrame })),
        });
        // Stage 1 (port of the RoamMesh fix): the batch is uploaded only when the bridge acknowledges it (onmessage
        // 'ack'). Set before send: an implementation may deliver the ack synchronously.
        this.pendingWs = { socket: this.ws, batch, sentAt: now };
        this.ws.send(wsPayload);
        // B3.3: the volunteer bytes left the phone: counted now, whether or not the ack comes.
        this.settleHold(hold);
        return;
      } catch {
        this.pendingWs = null;
        this.closeSocket();
        this.wsUploadDisabledUntilMs = now + WS_UPLOAD_PAUSE_MS;
        // Fall through to HTTP POST on WS send failure
      }
    }

    this.flushing = true;
    let committed = false;
    let holdOpen = hold;
    let cancelTimeout: (() => void) & { fired?: () => boolean } = () => undefined;
    try {
      const bodyObj = {
        frames: batch.map((b) => ({ rt: b.rt, f: b.rawFrame })),
      };
      const bodyStr = JSON.stringify(bodyObj);
      const path = '/v1/frames';
      const ts = this.nowFn();

      const controller = newController();
      // Review finding: the deadline scales with the body (a slow but progressing upload completes).
      cancelTimeout = abortAfter(controller, uploadDeadlineMs(utf8ToBytes(bodyStr).length));
      const res = await this.fetchFn(`${this.baseUrl}${path}`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          ...this.authHeaders('POST', path, {}, ts, bodyStr),
          ...attestHeaders(),
        },
        body: bodyStr,
        ...(controller ? { signal: controller.signal } : {}),
      });
      // B3.3: the upload reached the Worker: its volunteer bytes are counted whatever the answer.
      this.settleHold(holdOpen);
      holdOpen = null;

      if (res.status === 401) {
        this.authFailed = true;
        this.errorsCount += 1;
        this.emitStats();
        return;
      }
      if (res.status === 429) {
        this.httpBackoffMs = BACKOFF_429_MS;
        this.httpNextAllowedMs = this.nowFn() + BACKOFF_429_MS;
        this.errorsCount += 1;
        this.emitStats();
        return;
      }
      if (!res.ok) {
        if (readOnly) {
          // Round 2 (review): only an explicit refusal (4xx) means an older Worker; a 5xx / 408 is transient.
          if (res.status >= 500 || res.status === 408) this.deferReceipts();
          else this.dropRejectedReceipts(batch);
          return;
        }
        this.bumpHttpBackoff();
        this.errorsCount += 1;
        this.emitStats();
        return;
      }

      const data = (await res.json()) as {
        ok?: boolean;
        accepted?: number;
        duplicates?: number;
        rejected?: number;
      };
      if (readOnly && !(data && data.ok && (data.rejected ?? 0) === 0)) {
        // Round 2 (review): an ack counting rejected frames is how an older Worker refuses 'read'; an incomplete ack
        // is transient (receipts kept and retried later).
        if (data && data.ok && (data.rejected ?? 0) > 0) this.dropRejectedReceipts(batch);
        else this.deferReceipts();
      } else if (data && data.ok) {
        const doneNow = this.nowFn();
        if (readOnly) {
          this.readRetryAfterMs = 0;
          this.readRetryDelayMs = 0;
        }
        this.markBatchUploaded(batch, doneNow);
        committed = true;
        this.uploadBatchSize.succeeded();
        if (typeof data.duplicates === 'number' && data.duplicates > 0) {
          this.duplicatesCount += data.duplicates;
        }
        this.resetHttpBackoff();
        this.lastOkMs = doneNow;
        this.lastHttpOkMs = doneNow;
        this.emitStats();
      } else {
        this.bumpHttpBackoff();
        this.errorsCount += 1;
        this.emitStats();
      }
    } catch {
      // Review finding: the deadline cut it: the next batch is smaller, so a link slower than the floor converges.
      if (cancelTimeout.fired?.()) this.uploadBatchSize.timedOut();
      this.bumpHttpBackoff();
      this.errorsCount += 1;
      this.emitStats();
    } finally {
      // B3.3: a transport error after the request started may still have sent the bytes: counted (toward the cap).
      cancelTimeout();
      this.settleHold(holdOpen);
      this.flushing = false;
      if (committed) this.continueDrain();
    }
  }

  /**
   * B3.3 (hard cap): reserves the volunteer frames of a batch as one ledger operation. When the bound does not fit
   * (allowance, emergency reserve, fairness, or another operation running), volunteer frames are taken off the end of
   * the batch (personal first, SOS first: they are at the front) until it fits; frames left out stay queued. Personal
   * frames never wait for the ledger. Returns null when nothing is left to send.
   */
  private reserveBatch(selected: QueuedUpload[]): { batch: QueuedUpload[]; hold: VolunteerHold | null } | null {
    let batch = selected;
    let vol = batch.filter((b) => b.volunteer);
    let hold: VolunteerHold | null = null;
    while (vol.length > 0) {
      const bytes = vol.reduce((n, b) => n + b.bytes, 0);
      const allSos = vol.every((b) => b.isSos);
      const origins = new Set(vol.map((b) => b.origin));
      const peer = origins.size === 1 ? vol[0]!.origin : undefined;
      let permit = this.reserveVolunteer(bytes, 'up', allSos, peer);
      // B3.4 task A: a member's SOS never waits for a foreign page: the page gives up the reservation (abandoned, none
      // of it is passed on) and the SOS is reserved at once.
      if (!permit && vol.some((b) => b.isSos) && this.preemptForeignPage()) permit = this.reserveVolunteer(bytes, 'up', allSos, peer);
      if (permit) {
        hold = { permit, direction: 'up', items: vol.map((b) => ({ bytes: b.bytes, isSos: b.isSos, origin: b.origin })) };
        break;
      }
      const dropped = vol[vol.length - 1]!;
      vol = vol.slice(0, -1);
      batch = batch.filter((b) => b !== dropped);
    }
    if (batch.length === 0) return null;
    return { batch, hold };
  }

  /**
   * B3.4 DF-1 review: a volunteer upload held through a pause (Stop All, battery floor, Power Saver, allowance) never
   * holds back this phone's own uploads (owner policy: personal communication is independent of volunteer restrictions).
   * Items the gate refuses now are left out before the batch kind (read / not read) and its routing tags are chosen;
   * when the reservation still refuses some volunteer items (another operation holds it), the batch is chosen once more
   * without them if that brings in a personal frame, so a personal frame is never kept off by them.
   */
  private reserveUploadBatch(hasSos: boolean): { batch: QueuedUpload[]; hold: VolunteerHold | null } | null {
    const skip = new Set<QueuedUpload>(
      this.uploadQueue.filter((item) => item.volunteer && !this.volunteer.allow(item.bytes, 'up', item.isSos, item.origin)),
    );
    const first = this.selectUploadBatch(hasSos, skip);
    const reserved = this.reserveBatch(first);
    const kept = new Set(reserved?.batch ?? []);
    const dropped = first.filter((item) => !kept.has(item));
    if (dropped.length === 0) return reserved;
    for (const item of dropped) skip.add(item);
    const again = this.selectUploadBatch(hasSos, skip);
    if (!again.some((item) => !item.volunteer && !kept.has(item))) return reserved;
    this.settleHold(reserved?.hold ?? null, 0);
    return this.reserveBatch(again);
  }

  private reserveVolunteer(bytes: number, direction: 'up' | 'down', sos: boolean, peer?: string): object | null {
    const g = this.volunteer;
    if (typeof g.reserve === 'function') return g.reserve(bytes, direction, sos, peer);
    return g.allow(bytes, direction, sos, peer) ? {} : null;
  }

  /** Records the bytes of a held reservation once (null = nothing held / already settled). */
  private settleHold(hold: VolunteerHold | null, actualBytes?: number): void {
    if (!hold) return;
    const g = this.volunteer;
    const total = actualBytes ?? hold.items.reduce((n, i) => n + i.bytes, 0);
    if (typeof g.settle === 'function') {
      if (total <= 0 && typeof g.release === 'function') g.release(hold.permit);
      else g.settle(hold.permit, hold.direction === 'up' ? total : 0, hold.direction === 'down' ? total : 0);
      return;
    }
    if (actualBytes !== undefined) {
      if (actualBytes > 0) g.record(actualBytes, hold.direction, false, hold.items[0]?.origin);
      return;
    }
    for (const i of hold.items) g.record(i.bytes, hold.direction, i.isSos, i.origin);
  }

  async poll(rt: string, isOwn: boolean): Promise<void> {
    if (this.stopped || !ROUTING_TAG_RE.test(rt)) return;
    if (this.pollingTags.has(rt)) return;
    if (!this.canTransmitGeneral(isOwn)) return;

    const now = this.nowFn();
    if (now < this.httpNextAllowedMs) return;

    if (!isOwn) {
      if (!this.settings.communityRelayEnabled) return;
      if (relayBatteryTier(this.batteryPct, this.charging) !== 'normal') return;
      // B3.2: downloads for other groups are volunteer forwarding: asked before, recorded after (below).
      if (!this.volunteer.allow(0, 'down', false)) return;
    }

    const cursor = this.getOrCreateCursor(rt);
    const previousPolledMs = cursor.lastPolledMs;
    cursor.lastPolledMs = now;
    this.pollingTags.add(rt);
    const epoch = this.volunteerEpoch;
    let page: ForeignPage | null = null;
    let cancelTimeout: (() => void) & { fired?: () => boolean } = () => undefined;
    // Review finding: this poll's page size (halved after a timeout) and its deadline, which scales with the page.
    const pageLimit = isOwn ? this.ownPageSize.value : this.foreignPageSize.value;
    const timeoutMs = isOwn ? ownPollDeadlineMs(pageLimit) : foreignPageDeadlineMs(pageLimit);

    try {
      let loops = 0;
      while (!this.stopped && loops < 5) {
        loops += 1;
        let controller = newController();
        if (!isOwn) {
          // B3.3: each page of a poll for another group is one reserved ledger operation: consent, Stop All, battery
          // and the allowance are checked again for every page, against the page's byte bound (hard cap).
          if (epoch !== this.volunteerEpoch || !this.settings.communityRelayEnabled) break;
          // B3.4 task A: a member's SOS waiting for the ledger goes first (the reservation is free between pages).
          if (this.hasQueuedVolunteerSos()) {
            if (loops === 1) cursor.lastPolledMs = previousPolledMs;
            void this.flush();
            break;
          }
          // Fairness bucket per foreign group (the origin of a download is not known before it arrives).
          const permit = this.reserveVolunteer(pageBoundBytes(pageLimit), 'down', false, `tag:${rt}`);
          if (!permit) {
            // B3.4 task A: no reservation, no request: the tag is not marked as polled, so it is tried again on the
            // next tick instead of waiting a whole interval behind the tag that held the ledger.
            if (loops === 1) cursor.lastPolledMs = previousPolledMs;
            break;
          }
          page = { hold: { permit, direction: 'down', items: [] }, controller, preempted: false };
          this.foreignPage = page;
        }
        const reqNow = this.nowFn();
        const params: Record<string, string | number | undefined> = {
          after: cursor.after,
          limit: pageLimit,
          rt,
          since: cursor.initialized ? undefined : reqNow - (isOwn ? OWN_BACKFILL_MS : FOREIGN_BACKFILL_MS),
        };
        const path = '/v1/frames';
        const query = canonicalQuery(params);

        // Own polls: aborted after the deadline. Foreign pages hold the ledger reservation: a hard deadline.
        cancelTimeout();
        cancelTimeout = isOwn ? abortAfter(controller, timeoutMs) : () => undefined;
        const res = await this.timedFetch(`${this.baseUrl}${path}?${query}`, {
          method: 'GET',
          headers: {
            ...this.authHeaders('GET', path, params, reqNow, ''),
            ...attestHeaders(),
          },
        }, timeoutMs, controller, !isOwn);
        if (page?.preempted) break;

        if (res.status === 401) {
          this.authFailed = true;
          this.errorsCount += 1;
          this.emitStats();
          return;
        }
        if (res.status === 429) {
          this.httpBackoffMs = BACKOFF_429_MS;
          this.httpNextAllowedMs = this.nowFn() + BACKOFF_429_MS;
          this.errorsCount += 1;
          this.emitStats();
          return;
        }
        if (!res.ok) {
          this.bumpHttpBackoff();
          this.errorsCount += 1;
          this.emitStats();
          return;
        }

        const data = (await (isOwn ? res.json() : withDeadline(res.json(), timeoutMs, controller))) as {
          ok?: boolean;
          rt?: string;
          frames?: Array<{ seq?: number; f?: unknown }>;
          cursor?: number;
          more?: boolean;
          head?: number;
          latest?: number;
        };
        controller = null;
        // B3.4 task A: a page whose reservation a member's SOS took is abandoned: none of it is counted or passed on.
        if (page?.preempted) break;

        if (!data || !data.ok) {
          this.bumpHttpBackoff();
          this.errorsCount += 1;
          this.emitStats();
          return;
        }

        if (roomWasReset(roomHead(data), cursor)) {
          // Stage 1 N1: this tag's room on the bridge is newer than our cursor (fresh bridge state): start it over.
          // B3.4 task A: the page moved no frames: its reservation is released before the next page reserves.
          if (page) {
            this.endForeignPage(page, 0);
            page = null;
          }
          resetCursor(cursor);
          continue;
        }

        const items = Array.isArray(data.frames) ? data.frames : [];
        if (page) {
          let bytes = 0;
          try {
            bytes = items.length > 0 ? utf8ToBytes(JSON.stringify(items)).length : 0;
          } catch {
            bytes = 0;
          }
          this.endForeignPage(page, bytes);
          page = null;
          // B3.3: Stop All or a withdrawal while this page was downloading: nothing of it is passed on.
          if (epoch !== this.volunteerEpoch) break;
        }
        await this.handleDownloaded(rt, items, isOwn);
        (isOwn ? this.ownPageSize : this.foreignPageSize).succeeded();

        if (typeof data.cursor === 'number' && Number.isFinite(data.cursor)) {
          cursor.after = Math.max(cursor.after, data.cursor);
        }
        cursor.initialized = true;
        this.resetHttpBackoff();
        this.lastOkMs = this.nowFn();
        this.lastHttpOkMs = this.lastOkMs;
        this.emitStats();

        if (!data.more || items.length === 0) {
          break;
        }
      }
    } catch (e: unknown) {
      if (page?.preempted) {
        // B3.4 task A: abandoned for a member's SOS: not a bridge failure (no back-off); polled again soon.
        cursor.lastPolledMs = previousPolledMs;
      } else {
        // Review finding: the deadline cut the page: the next page asks for fewer frames (a slow link converges).
        if (e instanceof RequestTimeout || cancelTimeout.fired?.()) (isOwn ? this.ownPageSize : this.foreignPageSize).timedOut();
        this.bumpHttpBackoff();
        this.errorsCount += 1;
        this.emitStats();
      }
    } finally {
      // A page that failed before its body was read moved no counted bytes: the reservation is released.
      cancelTimeout();
      if (page) this.endForeignPage(page, 0);
      this.pollingTags.delete(rt);
    }
  }

  /** B3.4 task A: settles (or releases) a foreign page's reservation once; a preempted page was released already. */
  private endForeignPage(page: ForeignPage, bytes: number): void {
    if (!page.preempted) this.settleHold(page.hold, bytes);
    page.hold = null;
    if (this.foreignPage === page) this.foreignPage = null;
  }

  /**
   * B3.4 task A: a member's SOS needs the ledger while a foreign page holds it. The page is aborted and its reservation
   * released now (the response is discarded unread, so nothing of it is counted or passed on). True when a page gave
   * up its reservation.
   */
  private preemptForeignPage(): boolean {
    const page = this.foreignPage;
    if (!page || page.preempted || !page.hold) return false;
    page.preempted = true;
    this.settleHold(page.hold, 0);
    page.hold = null;
    this.foreignPage = null;
    try {
      page.controller?.abort();
    } catch {
      /* the page is abandoned either way */
    }
    return true;
  }

  /** B3.4 task A: an SOS carried for someone else is waiting in the upload queue. */
  private hasQueuedVolunteerSos(): boolean {
    return this.uploadQueue.some((item) => item.isSos && item.volunteer);
  }

  /**
   * B3.4 task A: fetch with the controller's signal; `hard` adds a deadline that holds even when the fetch ignores the
   * abort (foreign pages, which hold the ledger reservation).
   */
  private timedFetch(url: string, init: RequestInit, timeoutMs: number, controller: AbortController | null, hard: boolean): Promise<Response> {
    const req = controller ? { ...init, signal: controller.signal } : init;
    const p = this.fetchFn(url, req);
    return hard ? withDeadline(p, timeoutMs, controller) : p;
  }

  async handleDownloaded(
    rt: string,
    items: ReadonlyArray<{ seq?: number; f?: unknown }>,
    isOwn: boolean,
    advanceCursor = true,
  ): Promise<void> {
    if (this.stopped || items.length === 0) return;
    const now = this.nowFn();
    const cursor = this.getOrCreateCursor(rt);

    for (const item of items) {
      if (advanceCursor && typeof item.seq === 'number' && Number.isFinite(item.seq)) {
        cursor.after = Math.max(cursor.after, item.seq);
      }
      if (item.f === undefined || item.f === null) continue;

      const parsed = parseFrame(item.f);
      if (!parsed) continue;
      if (parsed.rt !== rt) continue;
      if (!BRIDGE_CHANNELS.has(parsed.ch)) continue;

      this.downloadedCount += 1;

      if (this.handledIds.has(parsed.id, now) || this.queuedIds.has(parsed.id)) {
        this.duplicatesCount += 1;
        continue;
      }

      this.handledIds.add(parsed.id, now);

      const envTs = extractEnvelopeTimestampMs(parsed.env);
      const isFresh = envTs !== null && Math.abs(now - envTs) <= FRESH_WINDOW_MS;

      // Foreign stale frames (>30 min) are not injected locally
      if (!isOwn && !isFresh) {
        continue;
      }

      let adjusted = refreshTtlAfterInternet(parsed, now);
      // B3.2: re-broadcasting own-group frames from the internet to other members over the radio is volunteer
      // forwarding ('help my groups'). Without it the frame is still delivered here, with no hops left.
      // B3.4: Internet gateway and Offline group relay; a member's SOS Emergency relay.
      if (isOwn && adjusted.ttl > 0 && !this.volunteer.relayDownlink(adjusted.ch)) adjusted = { ...adjusted, ttl: 0 };
      this.injectedCount += 1;
      try {
        await this.injectFn(adjusted);
      } catch {
        // Injection errors must not abort remaining downloaded items
      }
    }
    this.emitStats();
  }

  async tick(): Promise<void> {
    if (this.stopped) return;
    const now = this.nowFn();
    this.pruneExpiredQueue(now);
    this.pruneForeignTags(now);

    const status = this.computeStatus();
    if (status !== this.lastReportedStatus) {
      this.lastReportedStatus = status;
      this.emitStats();
    }

    if (status === 'off' || status === 'not_configured' || status === 'no_internet' || status === 'paused_data' || status === 'needs_upgrade') {
      return;
    }

    if (status === 'paused_battery') {
      if (this.hasQueuedSos()) {
        await this.flush();
      }
      // B3.4 LB: below 15 % this phone still polls its own tags (no socket), so SOS, SOS cancels and acknowledgements
      // addressed to it arrive; what arrives is delivered (nothing downloaded is dropped).
      this.pollOwnTagsIfDue(now);
      return;
    }

    // Manage WebSocket on today's own routing tag
    const todayTag = this.currentOwnTag();
    if (todayTag && this.WebSocketCtor) {
      // Round 4: only a socket on another day's tag is replaced at once. closeSocket() clears wsTag, so the old check
      // also zeroed the back-off on the tick after every pong-deadline close (it reconnected on the next tick).
      if (this.ws && this.wsTag !== todayTag) {
        this.closeSocket();
        this.wsNextConnectMs = 0;
      }
      if (!this.ws && now >= this.wsNextConnectMs) {
        this.openSocket(todayTag);
      } else if (this.ws && this.wsConnected && this.wsAwaitingPongSinceMs > 0 && now - this.wsAwaitingPongSinceMs >= WS_PONG_TIMEOUT_MS) {
        // Silently dead socket: close it so the own tag is polled over HTTP again (below) and reconnect with back-off.
        this.errorsCount += 1;
        this.closeSocket();
        this.bumpWsBackoff();
        this.emitStats();
      } else if (this.ws && this.wsConnected && now - this.wsLastPingMs >= WS_PING_INTERVAL_MS) {
        try {
          this.ws.send('ping');
          this.wsLastPingMs = now;
          if (this.wsAwaitingPongSinceMs === 0) this.wsAwaitingPongSinceMs = now;
        } catch {
          this.closeSocket();
        }
      }
    } else if (this.ws) {
      this.closeSocket();
    }

    // Flush outbound uploads
    if (this.uploadQueue.length > 0) {
      await this.flush();
    }

    // HTTP polling schedule
    this.pollOwnTagsIfDue(now);

    if (
      this.settings.communityRelayEnabled &&
      relayBatteryTier(this.batteryPct, this.charging) === 'normal'
    ) {
      // B3.4 task A: foreign pages share the ledger's one reservation, so foreign polls run one at a time, the least
      // recently polled due tag first (Map order let the first tag win every round and starved the others).
      const foreignInterval = this.networkType === 'wifi' ? POLL_FOREIGN_WIFI_MS : POLL_FOREIGN_CELLULAR_MS;
      const foreignRunning = [...this.foreignTags.keys()].some((fTag) => this.pollingTags.has(fTag));
      if (!foreignRunning) {
        let next: string | null = null;
        let nextPolled = Number.POSITIVE_INFINITY;
        for (const fTag of this.foreignTags.keys()) {
          const polled = this.getOrCreateCursor(fTag).lastPolledMs;
          if (now - polled >= foreignInterval && polled < nextPolled) {
            next = fTag;
            nextPolled = polled;
          }
        }
        if (next) void this.poll(next, false);
      }
    }
  }

  stop(): void {
    this.stopped = true;
    this.drainRequested = false;
    this.closeSocket();
    this.uploadQueue = [];
    this.queuedIds.clear();
    this.foreignTags.clear();
    this.pollingTags.clear();
    this.emitStats();
  }

  getStats(): BridgeStats {
    const status = this.computeStatus();
    this.lastReportedStatus = status;
    return {
      status,
      uploaded: this.uploadedCount,
      downloaded: this.downloadedCount,
      injected: this.injectedCount,
      duplicates: this.duplicatesCount,
      errors: this.errorsCount,
      lastOkMs: this.lastOkMs,
      wsConnected: this.wsConnected,
    };
  }

  private isConfigured(): boolean {
    if (this.deviceSigner) return this.baseUrl.length > 0 && this.host.length > 0 && INSTALL_ID_RE.test(this.installId);
    return this.baseUrl.length > 0 && this.appKey.length > 0 && INSTALL_ID_RE.test(this.installId);
  }

  /** Credential headers for one HTTP request: dk1 with a device key, otherwise the legacy HMAC. */
  private authHeaders(
    method: string,
    path: string,
    params: Record<string, string | number | undefined>,
    ts: number,
    body: string,
  ): Record<string, string> {
    if (this.deviceSigner) {
      return this.deviceSigner.sign({ method, host: this.host, path, params, ts, body }).headers;
    }
    const sig = signBridgeRequest(this.appKey, method, path, params, ts, this.installId, body);
    return { 'x-umb-install': this.installId, 'x-umb-ts': String(ts), 'x-umb-sig': sig };
  }

  private computeStatus(): BridgeStatus {
    if (!this.settings.enabled || this.stopped) return 'off';
    if (!this.isConfigured()) return 'not_configured';
    if (this.settings.tier === 'paid' && !this.settings.paidEntitled) return 'needs_upgrade';
    if (!this.online || this.networkType === 'none') return 'no_internet';
    if (this.networkType === 'cellular' && !this.settings.allowCellular) return 'paused_data';
    if (this.personalRestricted()) return 'paused_battery';
    if (this.authFailed) return 'not_configured';
    // Stage 1 round 2 review: 'online' (the chip's "Internet bridge on") needs a working WebSocket or a success within
    // two own-tag poll intervals. Any success since start used to count, so a stopped Worker kept reading "on".
    // Round 4: only an HTTP success counts for the window. A pong refreshed it too, so on cellular (120 s window)
    // "online" outlived a socket declared dead by ~40 s while every poll failed or hung.
    if (this.wsConnected) return 'online';
    if (this.lastHttpOkMs > 0 && this.nowFn() - this.lastHttpOkMs <= this.onlineFreshMs()) return 'online';
    return 'connecting';
  }

  /** The own-tag (and friend-tag) HTTP polling schedule (also below 15 %, B3.4 LB). */
  private pollOwnTagsIfDue(now: number): void {
    const [todayOwn, yesterdayOwn] = this.ownTags();
    if (todayOwn) {
      const ownInterval = this.networkType === 'wifi' ? POLL_OWN_WIFI_MS : POLL_OWN_CELLULAR_MS;
      const todayCursor = this.getOrCreateCursor(todayOwn);
      if (!this.wsConnected && now - todayCursor.lastPolledMs >= ownInterval) {
        void this.poll(todayOwn, true);
      }
    }

    {
      const extraInterval = this.networkType === 'wifi' ? POLL_OWN_WIFI_MS : POLL_OWN_CELLULAR_MS;
      for (const rt of this.extraTags) {
        const c = this.getOrCreateCursor(rt);
        if (now - c.lastPolledMs >= extraInterval) void this.poll(rt, true);
      }
    }

    if (yesterdayOwn) {
      const yCursor = this.getOrCreateCursor(yesterdayOwn);
      if (now - yCursor.lastPolledMs >= POLL_YESTERDAY_MS) {
        void this.poll(yesterdayOwn, true);
      }
    }
  }

  private onlineFreshMs(): number {
    return 2 * (this.networkType === 'wifi' ? POLL_OWN_WIFI_MS : POLL_OWN_CELLULAR_MS);
  }

  /**
   * `ownReceive` (B3.4 LB): this phone polling its OWN tags (SOS, SOS cancels and acknowledgements addressed to it must
   * still arrive below 15 %); everything else pauses below 15 % unless the user resumed.
   */
  private canTransmitGeneral(ownReceive = false): boolean {
    if (this.stopped || !this.settings.enabled || !this.isConfigured()) return false;
    if (this.settings.tier === 'paid' && !this.settings.paidEntitled) return false;
    if (!this.online || this.networkType === 'none') return false;
    if (this.networkType === 'cellular' && !this.settings.allowCellular) return false;
    if (!ownReceive && this.personalRestricted()) return false;
    return true;
  }

  private hasQueuedSos(): boolean {
    if (this.stopped || !this.settings.enabled || !this.isConfigured()) return false;
    if (!this.online || this.networkType === 'none') return false;
    if (this.networkType === 'cellular' && !this.settings.allowCellular) return false;
    // B3.4 DF-1: a member's SOS held through a volunteer pause does not count until the ledger allows it again, so it
    // never lets the personal frames in the queue skip the HTTP back-off.
    return this.uploadQueue.some((item) => item.isSos && (!item.volunteer || this.volunteer.allow(item.bytes, 'up', true, item.origin)));
  }

  private enqueueUpload(entry: QueuedUpload): void {
    const now = this.nowFn();
    this.pruneExpiredQueue(now);

    if (this.uploadQueue.length >= MAX_UPLOAD_QUEUE) {
      // B3.2: personal traffic wins: a full queue drops a frame carried for someone else first.
      const volIdx = this.uploadQueue.findIndex((item) => !item.isSos && item.volunteer);
      const dropIdx = volIdx >= 0 ? volIdx : this.uploadQueue.findIndex((item) => !item.isSos);
      if (dropIdx >= 0) {
        const removed = this.uploadQueue.splice(dropIdx, 1)[0];
        if (removed) this.queuedIds.delete(removed.id);
      } else if (entry.isSos) {
        const oldestSos = this.uploadQueue.shift();
        if (oldestSos) this.queuedIds.delete(oldestSos.id);
      } else {
        return;
      }
    }

    if (entry.isSos) {
      let insertIdx = 0;
      while (insertIdx < this.uploadQueue.length && this.uploadQueue[insertIdx]?.isSos) {
        insertIdx += 1;
      }
      this.uploadQueue.splice(insertIdx, 0, entry);
    } else {
      this.uploadQueue.push(entry);
    }
    this.queuedIds.add(entry.id);
  }

  private selectUploadBatch(sosOnly: boolean, skip?: ReadonlySet<QueuedUpload>): QueuedUpload[] {
    const batch: QueuedUpload[] = [];
    const distinctRts = new Set<string>();
    // Step 3 (R6): a batch is either all 'read' or has no 'read' (the first eligible item decides), so an older Worker's
    // rejection of read receipts never holds back a chat or SOS frame in the same batch.
    let readBatch: boolean | null = null;
    const readWaiting = this.nowFn() < this.readRetryAfterMs; // round 2: transient failure, receipts wait their turn
    // B3.2: SOS first (the queue keeps them in front), then this phone's own frames, then frames carried for others.
    const ordered = [...this.uploadQueue].sort((a, b) => Number(b.isSos) - Number(a.isSos) || Number(a.volunteer) - Number(b.volunteer));

    for (const item of ordered) {
      if (skip?.has(item)) continue; // B3.4 DF-1 review: a volunteer item the gate refuses now never shapes the batch
      if (sosOnly && !item.isSos && this.personalRestricted()) {
        continue;
      }
      const isRead = item.ch === 'read';
      if (isRead && readWaiting) continue;
      if (readBatch === null) readBatch = isRead;
      else if (isRead !== readBatch) continue;
      if (!distinctRts.has(item.rt) && distinctRts.size >= UPLOAD_BATCH_MAX_RTS) {
        continue;
      }
      distinctRts.add(item.rt);
      batch.push(item);
      if (batch.length >= this.uploadBatchSize.value) break;
    }
    return batch;
  }

  /**
   * Step 3 (R6): an older Worker rejects 'read' frames. Drop those receipts (the radio path still carries them), pause
   * 'read' uploads, and leave the HTTP back-off alone so chat and SOS uploads are never delayed by them.
   */
  /**
   * Round 2 (review): a read-only batch failed transiently (Worker 5xx during a deploy, 408, incomplete ack). The
   * receipts stay queued; read-only batches wait a short, growing delay. Chat and SOS keep their own back-off.
   */
  private deferReceipts(): void {
    const now = this.nowFn();
    this.readRetryDelayMs = this.readRetryDelayMs > 0 ? Math.min(READ_RETRY_MAX_MS, this.readRetryDelayMs * 2) : READ_RETRY_BASE_MS;
    this.readRetryAfterMs = now + this.readRetryDelayMs;
    this.errorsCount += 1;
    this.emitStats();
  }

  private dropRejectedReceipts(batch: QueuedUpload[]): void {
    const now = this.nowFn();
    const ids = new Set(batch.map((b) => b.id));
    for (const id of ids) {
      this.queuedIds.delete(id);
      this.handledIds.add(id, now);
    }
    this.uploadQueue = this.uploadQueue.filter((item) => !ids.has(item.id));
    this.readPausedUntilMs = now + READ_REJECTED_PAUSE_MS;
    this.emitStats();
  }

  /**
   * B3.2 / B3.4 DF-1 (owner decision 2 'Stop All keeps, battery keeps'): volunteer items queued earlier are removed only
   * when their relay control was switched off or consent was withdrawn since. A battery, Power Saver, allowance or Stop
   * All pause keeps them queued (bounded by MAX_UPLOAD_QUEUE, volunteer frames evicted first, and by the normal expiry);
   * reserveBatch leaves them out of a batch until the ledger allows them again. Personal items are untouched.
   */
  private dropWithdrawnVolunteer(): void {
    if (!this.uploadQueue.some((item) => item.volunteer)) return;
    const keep = this.volunteer.keep;
    if (typeof keep !== 'function') return;
    this.uploadQueue = this.uploadQueue.filter((item) => {
      if (!item.volunteer || keep.call(this.volunteer, { source: item.isOwn ? 'own' : 'foreign', ch: item.ch, sosAdmitted: item.isSos })) return true;
      this.queuedIds.delete(item.id);
      return false;
    });
  }

  /** B3.2 / B3.4 DF-1: consent withdrawn (not Stop All, which keeps them): drops every queued volunteer upload. */
  purgeVolunteer(): void {
    this.volunteerEpoch += 1;
    this.uploadQueue = this.uploadQueue.filter((item) => {
      if (!item.volunteer) return true;
      this.queuedIds.delete(item.id);
      return false;
    });
    this.foreignTags.clear();
  }

  private markBatchUploaded(batch: QueuedUpload[], now: number): void {
    const uploadedSet = new Set<string>();
    for (const item of batch) {
      uploadedSet.add(item.id);
      this.queuedIds.delete(item.id);
      this.handledIds.add(item.id, now);
      // B3.3: volunteer bytes are counted when they leave the phone (reserveBatch / settleHold), not on the ack.
    }
    this.uploadQueue = this.uploadQueue.filter((item) => !uploadedSet.has(item.id));
    this.uploadedCount += batch.length;
    const own = batch.filter((item) => !item.volunteer).map((item) => item.id);
    if (own.length > 0 && this.onUploaded) {
      try {
        this.onUploaded(own);
      } catch {
        /* a listener never breaks the upload path */
      }
    }
  }

  private pruneExpiredQueue(now: number): void {
    if (this.uploadQueue.length === 0) return;
    this.uploadQueue = this.uploadQueue.filter((item) => {
      if (!item.isSos && now - item.enqueuedAt > FRESH_WINDOW_MS) {
        this.queuedIds.delete(item.id);
        return false;
      }
      return true;
    });
  }

  private pruneForeignTags(now: number): void {
    for (const [rt, seenAt] of this.foreignTags.entries()) {
      if (now - seenAt > FOREIGN_ACTIVE_MS) {
        this.foreignTags.delete(rt);
      }
    }
  }

  private getOrCreateCursor(rt: string): TagCursorState {
    let state = this.tagCursors.get(rt);
    if (!state) {
      state = { after: 0, lastPolledMs: 0, initialized: false };
      this.tagCursors.set(rt, state);
    }
    return state;
  }

  private openSocket(rt: string): void {
    if (!this.WebSocketCtor || this.ws) return;
    const now = this.nowFn();
    const path = '/v1/ws';
    const params: Record<string, string | number | undefined> = { rt };
    const wsBase = this.baseUrl.replace(/^http:/i, 'ws:').replace(/^https:/i, 'wss:');
    let url: string;
    if (this.deviceSigner) {
      // dk1 query form (a WebSocket upgrade cannot carry custom headers); the host is the same as for HTTP.
      const q = this.deviceSigner.sign({ method: 'GET', host: this.host, path, params, ts: now }).query;
      url = `${wsBase}${path}?rt=${encodeURIComponent(rt)}&a=${encodeURIComponent(q.a!)}&i=${encodeURIComponent(q.i!)}&ts=${encodeURIComponent(q.ts!)}&pub=${encodeURIComponent(q.pub!)}&sig=${encodeURIComponent(q.sig!)}`;
    } else {
      const sig = signBridgeRequest(this.appKey, 'GET', path, params, now, this.installId, '');
      url = `${wsBase}${path}?rt=${encodeURIComponent(rt)}&i=${encodeURIComponent(this.installId)}&ts=${now}&sig=${encodeURIComponent(sig)}`;
    }
    const ses = attestQueryValue();
    const wsUrl = ses ? `${url}&ses=${encodeURIComponent(ses)}` : url;

    try {
      const socket = new this.WebSocketCtor(wsUrl);
      this.ws = socket;
      this.wsTag = rt;
      this.wsConnected = false;
      this.emitStats();

      socket.onopen = () => {
        if (this.ws !== socket) return;
        const openNow = this.nowFn();
        this.wsConnected = true;
        this.wsLastPingMs = openNow;
        this.wsAwaitingPongSinceMs = 0;
        // Round 4: the back-off is reset only when the bridge answers (onmessage). A path that passes the upgrade and
        // then drops every frame used to reconnect every ~85 s for ever.
        this.wsNextConnectMs = 0;
        this.lastOkMs = openNow;

        const cursor = this.getOrCreateCursor(rt);
        const syncMsg = JSON.stringify({
          t: 'sync',
          after: cursor.after,
          since: cursor.initialized ? undefined : openNow - OWN_BACKFILL_MS,
        });
        try {
          this.wsSyncing = true;
          socket.send(syncMsg);
        } catch {
          this.closeSocket();
          return;
        }
        this.emitStats();
      };

      socket.onmessage = (ev: { data?: unknown }) => {
        if (this.ws !== socket) return;
        this.wsAwaitingPongSinceMs = 0; // anything from the bridge proves the socket alive
        this.wsBackoffMs = 0;
        const raw = ev?.data;
        if (typeof raw !== 'string') return;
        if (raw === 'pong') {
          this.lastOkMs = this.nowFn();
          return;
        }
        let msg: Record<string, unknown>;
        try {
          msg = JSON.parse(raw) as Record<string, unknown>;
        } catch {
          return;
        }
        if (msg.t === 'frames' && Array.isArray(msg.frames)) {
          const cursor = this.getOrCreateCursor(rt);
          if (roomWasReset(roomHead(msg), cursor)) {
            // Stage 1 N1: fresh bridge state for this room: sync again from the start (with the backfill window).
            resetCursor(cursor);
            try {
              this.wsSyncing = true;
              socket.send(JSON.stringify({ t: 'sync', after: 0, since: this.nowFn() - OWN_BACKFILL_MS }));
            } catch {
              this.closeSocket();
            }
            return;
          }
          this.lastOkMs = this.nowFn();
          const items = msg.frames as Array<{ seq?: number; f?: unknown }>;
          if (typeof msg.cursor === 'number' && Number.isFinite(msg.cursor)) {
            // B3.4 task A (device D2): a sync reply is one page; frames stored while the app was down may need several.
            // The next page is asked for until the Worker says there is no more.
            void this.handleDownloaded(rt, items, true);
            cursor.after = Math.max(cursor.after, msg.cursor, ...items.map((x) => (typeof x?.seq === 'number' && Number.isFinite(x.seq) ? x.seq : 0)));
            if (msg.more === true && items.length > 0) {
              try {
                socket.send(JSON.stringify({ t: 'sync', after: cursor.after }));
              } catch {
                this.closeSocket();
              }
              return;
            }
            this.wsSyncing = false;
            cursor.initialized = true;
            return;
          }
          // A live broadcast: delivered at once; during a sync it must not move the cursor past the pages still due.
          void this.handleDownloaded(rt, items, true, !this.wsSyncing);
          if (!this.wsSyncing) cursor.initialized = true;
        } else if (msg.t === 'ack') {
          const ackNow = this.nowFn();
          this.lastOkMs = ackNow;
          const pending = this.pendingWs;
          if (!pending || pending.socket !== socket) return;
          this.pendingWs = null;
          if (batchFullyAcknowledged(msg, pending.batch.length)) {
            this.markBatchUploaded(pending.batch, ackNow);
            if (typeof msg.duplicates === 'number' && msg.duplicates > 0) this.duplicatesCount += msg.duplicates;
            this.emitStats();
            this.continueDrain(); // round 2: a personal frame queued behind this batch leaves now, not on the next tick
            return;
          } else {
            // An aggregate ack cannot say which frames were refused: commit none, send the batch again over HTTP.
            this.errorsCount += 1;
            this.closeSocket();
            this.wsUploadDisabledUntilMs = ackNow + WS_UPLOAD_PAUSE_MS;
            this.bumpHttpBackoff();
          }
          this.emitStats();
        }
      };

      socket.onerror = () => {
        if (this.ws !== socket) return;
        this.errorsCount += 1;
      };

      socket.onclose = () => {
        if (this.ws !== socket) return;
        let resend = false;
        if (this.pendingWs?.socket === socket) {
          // Closed before the ack: the batch is still queued and goes over HTTP.
          this.pendingWs = null;
          this.wsUploadDisabledUntilMs = this.nowFn() + WS_UPLOAD_PAUSE_MS;
          resend = this.drainRequested;
        }
        this.ws = null;
        this.wsConnected = false;
        this.wsSyncing = false;
        this.bumpWsBackoff();
        this.emitStats();
        // Round 2: asked for from an event (requestFlush): resend over HTTP now (once per close), not on the next tick.
        if (resend) this.continueDrain();
      };
    } catch {
      this.ws = null;
      this.wsConnected = false;
      this.bumpWsBackoff();
      this.emitStats();
    }
  }

  private closeSocket(): void {
    const socket = this.ws;
    this.pendingWs = null;
    this.ws = null;
    this.wsTag = null;
    this.wsConnected = false;
    this.wsSyncing = false;
    this.wsAwaitingPongSinceMs = 0;
    if (socket) {
      try {
        if (socket.readyState !== WS_CLOSING && socket.readyState !== WS_CLOSED) {
          socket.close();
        }
      } catch {
        // Ignore close errors
      }
    }
  }

  private bumpWsBackoff(): void {
    this.wsBackoffMs =
      this.wsBackoffMs <= 0 ? BACKOFF_MIN_MS : Math.min(BACKOFF_MAX_MS, this.wsBackoffMs * 2);
    this.wsNextConnectMs = this.nowFn() + this.wsBackoffMs;
  }

  private bumpHttpBackoff(): void {
    this.httpBackoffMs =
      this.httpBackoffMs <= 0 ? BACKOFF_MIN_MS : Math.min(BACKOFF_MAX_MS, this.httpBackoffMs * 2);
    this.httpNextAllowedMs = this.nowFn() + this.httpBackoffMs;
  }

  private resetHttpBackoff(): void {
    this.httpBackoffMs = 0;
    this.httpNextAllowedMs = 0;
  }

  private emitStatsIfChanged(): void {
    const next = this.computeStatus();
    if (next !== this.lastReportedStatus) {
      this.emitStats();
    }
  }

  private emitStats(): void {
    if (!this.onStats) return;
    this.onStats(this.getStats());
  }
}
