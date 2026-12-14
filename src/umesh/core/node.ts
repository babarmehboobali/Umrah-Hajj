/**
 * MeshNode — the unified mesh engine of one device. Platform-free: the application feeds it link events from
 * whatever radios exist (Nearby, BLE, Wi-Fi Direct, Wi-Fi Aware, LAN) and an optional internet port; it returns
 * bytes to send and events for the application.
 *
 * Guarantees enforced here (each has a test):
 *   - works with nobody volunteering: two paired devices in range exchange messages with every switch off;
 *   - carries or bridges for others only inside the user's participation settings, and stops at once when told to;
 *   - never floods: signed hop and copy budgets, de-duplication, per-neighbour / per-origin / global rate budgets;
 *   - a relay forwards only well-formed, authentic, unexpired UME1 packets to mesh neighbours or to the configured
 *     hub — it is not a proxy and cannot be pointed at an address;
 *   - "delivered" is reported only after the recipient's receipt was verified.
 */
import { Reader, UmeshFormatError, Writer, concat, ctEqual, fromB64u, fromHex, isZero, toB64u, toHex } from './bytes';
import { BLOOM_BYTES, Bloom } from './bloom';
import { CarryStore, type CarryEntry, type CarryLimits, type CarrySnapshot } from './carry';
import { buildDelegation } from './delegation';
import {
  type DataPacket, type Packet, type ReceiptPacket, FLAG_BRIDGE, FLAG_EMERGENCY, KIND_DATA, KIND_RECEIPT, LIMITS, PAYLOAD_APP, PRIO_EMERGENCY, PRIO_MESSAGE,
  buildDataPacket, buildReceipt, expiresMs, openDataPacket, parsePacket, receiptProves, withBudgets,
  keyFromWire, keyToWire,
} from './envelope';
import {
  ALL_CAPS, CAP_DELEGATED_FETCH, CAP_GATEWAY, CAP_INVENTORY, CAP_RELAY, type HandshakeContext, type InitiatorState, type LinkSession, type ResponderState,
  handshakeMessageType, initiate, initiatorFinish, respond, responderFinish,
} from './handshake';
import { type Contact, type DeviceIdentity, MS_PER_DAY, contactInboxId, utcDay } from './identity';
import {
  type Decision, type DeviceConditions, type LedgerSnapshot, type ParticipationSettings, type ParticipationStats, DEFAULT_PARTICIPATION, RelayLedger, UNKNOWN_CONDITIONS,
  canBridgeForeign, canCarryForeign, sanitizeSettings,
} from './participation';
import { ContactTable, type TableSnapshot, decideForward, initialCopies } from './routing';
import { SeenCache, WindowCounter } from './seen';

// ---- link message types (inside the encrypted link) ----
const M_ADVERT = 0x20;
const M_INV = 0x21;
const M_PKT = 0x22;
const M_ACK = 0x23;
const M_FETCH = 0x24;
const M_BYE = 0x25;

const ADV_ACCEPTS_FOREIGN = 0x01;
const ADV_GATEWAY = 0x02;
const ADV_ONLINE = 0x04;
const ADV_ACCEPTS_EMERGENCY = 0x08;
const ADVERT_REFRESH_MS = 5 * 60_000;

export const ACK_ACCEPTED = 0;
export const ACK_DELIVERED = 1;
export const ACK_DUPLICATE = 2;
export const ACK_REFUSED = 3;
export const ACK_INVALID = 4;

/** Relay budgets. Fixed in code: a setting can lower what this device contributes, never raise these ceilings. */
export const BUDGET = {
  windowMs: 60_000,
  perLinkPackets: 30,
  perLinkBytes: 256 * 1024,
  perOriginPackets: 12,
  globalPackets: 120,
  globalBytes: 1024 * 1024,
  emergencyGlobalPackets: 20,
  receiptsPerLink: 60,
  maxRelayBodyBytes: 16 * 1024,
  maxInflightPerLink: 8,
  strikesToMute: 5,
  muteMs: 5 * 60_000,
  fetchPerLinkMs: 5 * 60_000,
  inventoryMax: 256,
  retentionDays: 7,
  uplinkBackoffMinMs: 5_000,
  uplinkBackoffMaxMs: 10 * 60_000,
  uplinkConcurrent: 4,
  /** Handshake attempts a neighbour may start on one link (each costs a key agreement and a signature). */
  handshakesPerLink: 4,
  /** A repeated copy of a delivered packet is answered with a fresh receipt at most this often. */
  receiptReissueGapMs: 15_000,
} as const;

/**
 * End-to-end repair on the internet path. A hub that pushed a packet into a socket cannot know it arrived, and a
 * receipt can be lost the same way; so the origin uploads its packet again while the receipt is missing — soon
 * after a live push, rarely once the hub said it stored the packet — and the recipient answers every copy.
 */
const REUPLOAD_AFTER_PUSH_MS = [20_000, 60_000, 5 * 60_000, 30 * 60_000, 2 * 3600_000, 6 * 3600_000];
const REUPLOAD_AFTER_STORE_MS = [2 * 3600_000, 12 * 3600_000];
const REUPLOAD_DAILY_MS = 24 * 3600_000;
// A receipt is uploaded once and never repeated blindly: it has no receipt of its own, so repeating would cost a hub
// request per copy on every message, lost or not. A lost receipt is repaired from the other end — the origin, still
// without it, uploads its packet again and the recipient answers that copy (reissueReceipt).

export function reuploadDelayMs(successfulUploads: number, lastWasLivePush: boolean): number {
  const table = lastWasLivePush ? REUPLOAD_AFTER_PUSH_MS : REUPLOAD_AFTER_STORE_MS;
  return table[successfulUploads - 1] ?? REUPLOAD_DAILY_MS;
}

/**
 * accepted  = the hub stored it for the recipient;  pushed = the hub handed it to the recipient's open socket and
 * kept nothing;  duplicate = the hub already holds it.
 */
export type UplinkResult = 'accepted' | 'pushed' | 'duplicate' | 'rejected' | 'quota' | 'unavailable';

/** The device's own internet connection, as far as the mesh may use it. Implemented by HubClient. */
export interface BridgePort {
  state(): { online: boolean };
  /** Posts one sealed packet to the hub inbox `dstTag`. The destination is always a hub inbox, never a URL. */
  uplink(dstTag: string, raw: Uint8Array, foreign: boolean): Promise<UplinkResult>;
  /** Collects sealed packets for another device under its signed delegation. */
  fetchDelegated?(delegation: Uint8Array, prove: (message: Uint8Array) => Uint8Array): Promise<Uint8Array[]>;
}

export interface DeliveredMessage {
  id: string;
  from: Contact | null;
  fromDeviceId: string;
  app: number;
  payloadType: number;
  payload: Uint8Array;
  via: 'link' | 'internet';
  emergency: boolean;
}

export type MessageStatus = 'queued' | 'handed_to_carrier' | 'handed_to_hub' | 'delivered' | 'expired';

export interface MeshNodeOptions {
  identity: DeviceIdentity;
  app: number;
  now: () => number;
  caps?: number;
  settings?: ParticipationSettings;
  conditions?: DeviceConditions;
  bridge?: BridgePort | null;
  carryLimits?: Partial<CarryLimits>;
  /** Who may be asked to fetch this device's waiting messages while it has no internet. Default: paired devices. */
  delegatedFetch?: 'off' | 'friends' | 'anyone';
  /** Deliver packets from devices the user has not paired with (first contact through an invitation). Default false. */
  acceptUnknownSenders?: boolean;
  onDeliver?: (m: DeliveredMessage) => void;
  onStatus?: (id: string, status: MessageStatus) => void;
  onLinkState?: (linkId: string, state: 'ready' | 'closed', info: { peerId: string; friend: Contact | null; peerApp: number } | null) => void;
  log?: (event: string, detail: Record<string, unknown>) => void;
}

interface Link {
  id: string;
  send: (bytes: Uint8Array) => void;
  role: 'I' | 'R';
  init: InitiatorState | null;
  resp: ResponderState | null;
  session: LinkSession | null;
  /** Peer advert. */
  advertSeen: boolean;
  peerAcceptsForeign: boolean;
  /** Will take an emergency (SOS-class) packet even while ordinary carrying is paused (low battery). */
  peerAcceptsEmergency: boolean;
  peerGateway: boolean;
  peerOnline: boolean;
  peerOwn: Bloom | null;
  peerReach: Bloom | null;
  peerHas: Set<string>;
  /** Handovers awaiting an ACK: key → copies given, and copies taken out of this device's budget meanwhile. */
  inflight: Map<string, { give: number; deduct: number }>;
  strikes: number;
  strikeWindowStart: number;
  mutedUntil: number;
  lastFetchAskedMs: number;
  lastFetchServedMs: number;
  lastAdvertFlags: number;
  lastAdvertMs: number;
  lastSendMs: number;
  handshakes: number;
  upSinceMs: number;
}

interface Pending {
  to: string;
  secret: Uint8Array | null;
  expires: number;
  status: MessageStatus;
  /** Packet key of the message's own data packet in the carry store. */
  key: string;
}

/** How many contacts' origin keys a device registers with a hub per day (inbox.js enforces the same bound). */
export const ALLOWED_ORIGINS_MAX = 256;

export interface NodeSnapshot {
  v: 1;
  carry: CarrySnapshot;
  seen: Array<[string, number]>;
  ledger: LedgerSnapshot;
  table: TableSnapshot;
  pending: Array<{ id: string; to: string; secret: string | null; expires: number; status: MessageStatus; key?: string }>;
}

/** Participation figures plus the engine's own queue sizes (diagnostics). */
export type NodeStats = ParticipationStats & { links: number; ownQueued: number; foreignCarried: number; awaitingReceipt: number };

export interface SendOptions {
  payloadType?: number;
  lifetimeS?: number;
  prio?: number;
  emergency?: boolean;
  /** Allow this message to travel through the internet (own connection or a consenting relay's). Default true. */
  internet?: boolean;
  receipt?: boolean;
}

export class MeshNode {
  readonly identity: DeviceIdentity;
  readonly app: number;
  private readonly now: () => number;
  private readonly caps: number;
  private settings: ParticipationSettings;
  private conditions: DeviceConditions;
  private bridge: BridgePort | null;
  private readonly opts: MeshNodeOptions;
  private contacts = new Map<string, Contact>();
  private links = new Map<string, Link>();
  private carry: CarryStore;
  private seen = new SeenCache(20_000);
  private ledger: RelayLedger;
  private table: ContactTable;
  private pending = new Map<string, Pending>();
  private watch = new Set<string>();
  private watchDay = -1;
  private perLink = new WindowCounter(BUDGET.windowMs);
  private perOrigin = new WindowCounter(BUDGET.windowMs);
  private global = new WindowCounter(BUDGET.windowMs, 8);
  private recentPeers = new Map<string, number>();
  private uplinksRunning = 0;
  private receiptReissued = new Map<string, number>();
  private stopped = false;

  constructor(opts: MeshNodeOptions) {
    this.opts = opts;
    this.identity = opts.identity;
    this.app = opts.app;
    this.now = opts.now;
    this.caps = (opts.caps ?? ALL_CAPS) >>> 0;
    this.settings = sanitizeSettings(opts.settings ?? DEFAULT_PARTICIPATION);
    this.conditions = opts.conditions ?? UNKNOWN_CONDITIONS;
    this.bridge = opts.bridge ?? null;
    this.carry = new CarryStore(opts.carryLimits);
    this.ledger = new RelayLedger(opts.now);
    this.table = new ContactTable(opts.now());
    this.refreshWatch();
  }

  // ================================================================= configuration
  setContacts(list: readonly Contact[]): void {
    this.contacts.clear();
    for (const c of list) this.contacts.set(c.deviceId, c);
  }

  getSettings(): ParticipationSettings {
    return { ...this.settings };
  }

  /** Applies new participation settings. Turning participation down takes effect before this call returns. */
  setSettings(next: unknown): void {
    const before = this.settings;
    this.settings = sanitizeSettings(next);
    const carryingStopped = (before.localForwarding && !this.settings.localForwarding) || this.settings.stopped || this.settings.scope === 'off';
    if (carryingStopped) this.dropForeign('consent_revoked');
    this.advertiseAll();
  }

  /** "Stop participation immediately". Own messaging continues. */
  stopParticipation(): void {
    this.setSettings({ ...this.settings, stopped: true });
  }

  setConditions(c: DeviceConditions): void {
    this.conditions = { ...c };
    this.advertiseAll();
  }

  setBridge(b: BridgePort | null): void {
    this.bridge = b;
    this.advertiseAll();
  }

  private dropForeign(reason: string): void {
    const n = this.carry.clearForeign();
    for (const l of this.links.values()) {
      for (const k of Array.from(l.inflight.keys())) if (!this.carry.get(k)) l.inflight.delete(k);
    }
    if (n > 0) this.log('foreign_dropped', { n, reason });
  }

  private log(event: string, detail: Record<string, unknown>): void {
    // Callers pass counts, reasons and short ids only — never payloads, keys or full addresses.
    if (this.opts.log) this.opts.log(event, detail);
  }

  private refreshWatch(): void {
    const t = this.now();
    const day = utcDay(t);
    const nearMidnight = MS_PER_DAY - (t - day * MS_PER_DAY) <= 15 * 60_000;
    const mark = nearMidnight ? day + 0.5 : day;
    if (mark === this.watchDay) return;
    this.watchDay = mark;
    this.watch = new Set(this.identity.inboxIdsToWatch(t, BUDGET.retentionDays));
  }

  /** Inbox addresses this device listens on (the hub client attaches to / drains these). */
  watchedInboxIds(): string[] {
    this.refreshWatch();
    return Array.from(this.watch);
  }

  // ================================================================= participation state
  private carryDecision(friend: boolean, emergency = false): Decision {
    return canCarryForeign(this.settings, this.conditions, friend, emergency);
  }

  private bridgeDecision(bytes: number, friend: boolean, emergency = false): Decision {
    if (!this.bridge || !this.bridge.state().online) return { allow: false, reason: 'no_internet' };
    return canBridgeForeign(this.settings, this.conditions, this.ledger, bytes, friend, emergency);
  }

  stats(): NodeStats {
    const c = this.ledger.counters();
    const counts = this.carry.counts();
    const carrying = this.carryDecision(this.settings.scope !== 'community');
    const bridging = this.bridgeDecision(0, this.settings.scope !== 'community');
    const today = this.ledger.internetBytesToday();
    const month = this.ledger.internetBytesMonth();
    return {
      carriedForOthers: c.carried,
      forwardedForOthers: c.forwarded,
      confirmedDelivered: c.delivered,
      refused: c.refused,
      storageBytes: this.carry.foreignBytes,
      storageLimitBytes: this.settings.maxRelayStorageBytes,
      internetBytesToday: today,
      internetBytesMonth: month,
      remainingTodayBytes: Math.max(0, this.settings.dailyBytesLimit - today),
      remainingMonthBytes: Math.max(0, this.settings.monthlyBytesLimit - month),
      carrying,
      bridging,
      active: counts.foreign > 0 || this.uplinksRunning > 0,
      links: Array.from(this.links.values()).filter((l) => l.session).length,
      ownQueued: counts.own,
      foreignCarried: counts.foreign,
      awaitingReceipt: this.pending.size,
    };
  }

  // ================================================================= links
  /**
   * A transport reports a new neighbour connection. `role` must differ on the two ends (the side that opened the
   * connection is 'I'); if both ends pick 'I' the tie is broken on the handshake keys.
   */
  linkUp(linkId: string, send: (bytes: Uint8Array) => void, role: 'I' | 'R'): void {
    if (this.stopped) return;
    this.linkDown(linkId);
    const link: Link = {
      id: linkId, send, role, init: null, resp: null, session: null, advertSeen: false, peerAcceptsForeign: false, peerAcceptsEmergency: false, peerGateway: false, peerOnline: false,
      peerOwn: null, peerReach: null, peerHas: new Set(), inflight: new Map(), strikes: 0, strikeWindowStart: 0, mutedUntil: 0, lastFetchAskedMs: 0,
      lastFetchServedMs: 0, lastAdvertFlags: -1, lastAdvertMs: 0, lastSendMs: 0, handshakes: 0, upSinceMs: this.now(),
    };
    this.links.set(linkId, link);
    if (role === 'I') {
      link.init = initiate(this.hsContext());
      this.raw(link, link.init.h1);
    }
  }

  linkDown(linkId: string): void {
    const link = this.links.get(linkId);
    if (!link) return;
    this.links.delete(linkId);
    this.releaseInflight(link);
    if (link.session && this.opts.onLinkState) this.opts.onLinkState(linkId, 'closed', null);
  }

  /** Handovers that were never acknowledged give their copies back (the neighbour may or may not have them). */
  private releaseInflight(link: Link): void {
    for (const [key, f] of link.inflight) {
      const e = this.carry.get(key);
      if (e) e.copies = Math.min(e.packet.copyLimit, e.copies + f.deduct);
    }
    link.inflight.clear();
  }

  private hsContext(): HandshakeContext {
    return { identity: this.identity, app: this.app, caps: this.caps, nowMs: this.now(), contacts: Array.from(this.contacts.values()) };
  }

  private raw(link: Link, bytes: Uint8Array): void {
    try {
      link.send(bytes);
    } catch {
      // A failing transport is reported by the transport itself (linkDown); nothing to do here.
    }
  }

  private sendMsg(link: Link, plaintext: Uint8Array): void {
    if (!link.session) return;
    this.raw(link, link.session.seal(plaintext));
  }

  /** Bytes from a neighbour. Anything that is not a valid step of the protocol is ignored (and counted). */
  onLinkData(linkId: string, bytes: Uint8Array): void {
    const link = this.links.get(linkId);
    if (!link || this.stopped || !(bytes instanceof Uint8Array) || bytes.length === 0) return;
    const type = handshakeMessageType(bytes);
    if (type === 'record') {
      if (!link.session) return;
      const pt = link.session.open(bytes);
      if (!pt) {
        this.strike(link, 'bad_record');
        return;
      }
      this.onMessage(link, pt);
      return;
    }
    if (link.session) return; // handshake messages after the session exists are ignored (no renegotiation)
    if (type === 'h1') {
      link.handshakes += 1;
      if (link.handshakes > BUDGET.handshakesPerLink) {
        this.strike(link, 'handshake_flood');
        return;
      }
      if (link.init) {
        // Both ends started. The end with the smaller ephemeral key stays initiator; the other answers.
        const mine = toHex(link.init.ephPk);
        const theirs = bytes.length >= 40 ? toHex(bytes.subarray(8, 40)) : '';
        if (mine <= theirs) return; // equal = our own message echoed back
        link.init = null;
        link.role = 'R';
      }
      const r = respond(this.hsContext(), bytes);
      if (!r.ok) {
        this.strike(link, r.reason);
        return;
      }
      link.resp = r.state;
      this.raw(link, r.state.h2);
    } else if (type === 'h2' && link.init) {
      const r = initiatorFinish(link.init, bytes);
      if (!r.ok) {
        this.strike(link, r.reason);
        return;
      }
      link.init = null;
      this.raw(link, r.h3);
      this.ready(link, r.session);
    } else if (type === 'h3' && link.resp) {
      const r = responderFinish(link.resp, bytes);
      if (!r.ok) {
        this.strike(link, r.reason);
        return;
      }
      link.resp = null;
      this.ready(link, r.session);
    }
  }

  private ready(link: Link, session: LinkSession): void {
    link.session = session;
    this.recentPeers.set(session.peerId, this.now());
    if (this.opts.onLinkState) this.opts.onLinkState(link.id, 'ready', { peerId: session.peerId, friend: session.friend, peerApp: session.peerApp });
    this.advertise(link, true);
    this.sendInventory(link);
  }

  private strike(link: Link, reason: string): void {
    const t = this.now();
    if (t - link.strikeWindowStart > BUDGET.windowMs) {
      link.strikeWindowStart = t;
      link.strikes = 0;
    }
    link.strikes += 1;
    if (link.strikes >= BUDGET.strikesToMute) {
      link.mutedUntil = t + BUDGET.muteMs;
      this.log('link_muted', { link: link.id, reason });
    }
  }

  // ----------------------------------------------------------------- adverts and inventory
  private advertFlagsFor(link: Link): number {
    const friend = link.session?.friend != null;
    let flags = 0;
    if (link.session?.has(CAP_RELAY) && this.carryDecision(friend).allow) flags |= ADV_ACCEPTS_FOREIGN;
    if (link.session?.has(CAP_RELAY) && this.carryDecision(friend, true).allow) flags |= ADV_ACCEPTS_EMERGENCY;
    if (link.session?.has(CAP_GATEWAY) && this.bridgeDecision(0, friend).allow) flags |= ADV_GATEWAY;
    if (this.bridge?.state().online) flags |= ADV_ONLINE;
    return flags;
  }

  private advertise(link: Link, force = false): void {
    if (!link.session) return;
    const flags = this.advertFlagsFor(link);
    // Re-sent when the answer changes, and every few minutes because the address filters move with time.
    if (!force && flags === link.lastAdvertFlags && this.now() - link.lastAdvertMs < ADVERT_REFRESH_MS) return;
    link.lastAdvertFlags = flags;
    link.lastAdvertMs = this.now();
    this.refreshWatch();
    this.table.age(this.now());
    const own = Bloom.from(link.session.linkSalt, this.watch);
    // Only a device that carries for others has any business claiming it can reach third parties.
    const reach = Bloom.from(link.session.linkSalt, flags & ADV_ACCEPTS_FOREIGN ? this.table.reachable(0.3, 64) : []);
    this.sendMsg(link, new Writer().u8(M_ADVERT).u8(flags).fixed(own.bits, BLOOM_BYTES).fixed(reach.bits, BLOOM_BYTES).done());
  }

  private advertiseAll(): void {
    for (const l of this.links.values()) this.advertise(l);
  }

  private sendInventory(link: Link): void {
    if (!link.session || !link.session.has(CAP_INVENTORY)) return;
    const keys = this.carry.ids().slice(0, BUDGET.inventoryMax);
    const w = new Writer().u8(M_INV).u16(keys.length);
    for (const k of keys) w.u8(k.startsWith('r:') ? KIND_RECEIPT : KIND_DATA).raw(keyToWire(k));
    this.sendMsg(link, w.done());
  }

  // ----------------------------------------------------------------- incoming link messages
  private onMessage(link: Link, pt: Uint8Array): void {
    try {
      const r = new Reader(pt);
      const t = r.u8();
      if (t === M_ADVERT) {
        const flags = r.u8();
        const own = r.bytes(BLOOM_BYTES);
        const reach = r.bytes(BLOOM_BYTES);
        r.end();
        const s = link.session!;
        link.advertSeen = true;
        link.peerAcceptsForeign = (flags & ADV_ACCEPTS_FOREIGN) !== 0 && s.has(CAP_RELAY);
        link.peerAcceptsEmergency = (flags & ADV_ACCEPTS_EMERGENCY) !== 0 && s.has(CAP_RELAY);
        link.peerGateway = (flags & ADV_GATEWAY) !== 0 && s.has(CAP_GATEWAY);
        link.peerOnline = (flags & ADV_ONLINE) !== 0;
        link.peerOwn = new Bloom(s.linkSalt, own);
        link.peerReach = new Bloom(s.linkSalt, reach);
        this.learnFrom(link);
        this.maybeAskFetch(link);
        this.pump(link);
      } else if (t === M_INV) {
        const n = r.u16();
        if (n > BUDGET.inventoryMax) throw new UmeshFormatError('inventory too long');
        for (let i = 0; i < n; i++) {
          const kind = r.u8();
          link.peerHas.add(keyFromWire(kind, r.bytes(16)));
        }
        r.end();
        this.pump(link);
      } else if (t === M_PKT) {
        this.onPacket(link, r.rest());
      } else if (t === M_ACK) {
        const kind = r.u8();
        const key = keyFromWire(kind, r.bytes(16));
        const status = r.u8();
        r.end();
        this.onAck(link, key, status);
      } else if (t === M_FETCH) {
        const n = r.u8();
        const list: Uint8Array[] = [];
        for (let i = 0; i < Math.min(n, 4); i++) list.push(r.var16());
        void this.serveFetch(link, list);
      } else if (t === M_BYE) {
        this.linkDown(link.id);
      } else {
        this.strike(link, 'unknown_message');
      }
    } catch (e) {
      if (e instanceof UmeshFormatError) this.strike(link, 'malformed_message');
      else throw e;
    }
  }

  /** Updates delivery predictability from what the neighbour says, for the destinations this device cares about. */
  private learnFrom(link: Link): void {
    if (!link.peerOwn || !link.peerReach) return;
    this.table.age(this.now());
    const friend = link.session?.friend != null;
    const interesting = new Set<string>();
    for (const e of this.carry.ordered()) interesting.add(e.packet.dstTag);
    const day = utcDay(this.now());
    for (const c of this.contacts.values()) {
      try {
        interesting.add(contactInboxIdCached(c, day));
      } catch {
        // unusable contact
      }
    }
    for (const tag of interesting) {
      if (link.peerOwn.has(tag)) this.table.metOwner(tag);
      else if (link.peerReach.has(tag)) this.table.metCarrier(tag, friend ? 1 : 0.5);
    }
  }

  private ack(link: Link, p: Packet, status: number): void {
    this.sendMsg(link, new Writer().u8(M_ACK).u8(p.kind).raw(keyToWire(p.key)).u8(status).done());
  }

  private onPacket(link: Link, raw: Uint8Array, via: 'link' | 'internet' = 'link'): void {
    const t = this.now();
    if (via === 'link' && t < link.mutedUntil) return;
    const parsed = parsePacket(raw, t);
    if (!parsed.ok) {
      // Expired packets are routine after a long carry; everything else is a protocol violation.
      if (parsed.reason !== 'expired') this.strike(link, parsed.reason);
      return;
    }
    const p = parsed.packet;
    const key = p.key;
    link.peerHas.add(key);
    if (this.seen.has(key, t) || this.carry.has(p)) {
      this.ack(link, p, ACK_DUPLICATE);
      if (p.kind === KIND_DATA) this.reissueReceipt(p, link);
      return;
    }
    this.refreshWatch();
    if (p.kind === KIND_DATA) this.onData(link, p, via);
    else this.onReceipt(link, p);
  }

  private onData(link: Link | null, p: DataPacket, via: 'link' | 'internet'): 'delivered' | 'unknown_sender' | 'invalid' | 'carried' | 'refused' {
    const t = this.now();
    if (this.watch.has(p.dstTag)) {
      const opened = openDataPacket(p, this.identity);
      if (!opened) {
        if (link) {
          this.strike(link, 'unopenable');
          this.ack(link, p, ACK_INVALID);
        }
        return 'invalid';
      }
      this.seen.add(p.key, expiresMs(p));
      const from = this.contacts.get(opened.senderDeviceId) ?? null;
      if (!from && !this.opts.acceptUnknownSenders) {
        // Not someone the user paired with: no delivery and no receipt (a receipt would confirm the address is live).
        if (link) this.ack(link, p, ACK_REFUSED);
        return 'unknown_sender';
      }
      if (this.opts.onDeliver) {
        this.opts.onDeliver({
          id: p.id, from, fromDeviceId: opened.senderDeviceId, app: p.app, payloadType: opened.payloadType, payload: opened.payload, via,
          emergency: (p.flags & FLAG_EMERGENCY) !== 0,
        });
      }
      if (link) this.ack(link, p, ACK_DELIVERED);
      if (opened.receiptSecret && opened.returnTag) {
        const rc = buildReceipt(p, opened.receiptSecret, t, opened.returnTag);
        this.seen.add(rc.key, expiresMs(rc));
        if (this.carry.addOwn(rc, t).ok) {
          // Straight back the way it came, and through this device's own internet if it has any.
          if (link && link.session) this.sendPacket(link, this.carry.get(rc.key)!, rc.copiesLeft, rc.copiesLeft);
          this.pumpAll();
          this.kickUplinks();
        }
      }
      return 'delivered';
    }

    // ---- not for this device: carrying for someone else ----
    if (!link) return 'refused'; // the hub never pushes other people's packets here
    const emergency = (p.flags & FLAG_EMERGENCY) !== 0 || p.prio === PRIO_EMERGENCY;
    const friend = link.session?.friend != null;
    const decision = this.carryDecision(friend, emergency);
    if (!decision.allow) {
      this.ledger.noteRefused();
      this.ack(link, p, ACK_REFUSED);
      return 'refused';
    }
    if (p.body.length > BUDGET.maxRelayBodyBytes || p.hopsLeft > p.hopLimit) {
      this.ledger.noteRefused();
      this.ack(link, p, ACK_REFUSED);
      return 'refused';
    }
    const size = p.raw.length;
    const origin = toHex(p.srcPk).slice(0, 16);
    const globalOk = emergency
      ? this.global.take('sos', t, BUDGET.emergencyGlobalPackets) || this.global.take('all', t, BUDGET.globalPackets, size, BUDGET.globalBytes)
      : this.global.take('all', t, BUDGET.globalPackets, size, BUDGET.globalBytes);
    if (!globalOk || !this.perLink.take(link.session!.peerId, t, BUDGET.perLinkPackets, size, BUDGET.perLinkBytes) || !this.perOrigin.take(origin, t, BUDGET.perOriginPackets)) {
      this.ledger.noteRefused();
      this.ack(link, p, ACK_REFUSED);
      return 'refused';
    }
    const res = this.carry.admitForeign(p, link.session!.peerId, t, this.settings.maxRelayStorageBytes, false, friend);
    if (!res.ok) {
      this.ledger.noteRefused();
      this.ack(link, p, res.reason === 'duplicate' ? ACK_DUPLICATE : ACK_REFUSED);
      return 'refused';
    }
    this.seen.add(p.key, expiresMs(p));
    this.ledger.noteCarried();
    this.ack(link, p, ACK_ACCEPTED);
    this.pumpAll(link.id);
    this.kickUplinks();
    return 'carried';
  }

  private onReceipt(link: Link | null, rc: ReceiptPacket): void {
    const own = this.pending.get(rc.id);
    if (own) {
      // A receipt for one of this device's messages: genuine only if it carries the exact secret sealed into it.
      const genuine = own.secret !== null && rc.r.length === 16 && ctEqual(rc.r, own.secret);
      if (!genuine) {
        if (link) {
          this.strike(link, 'forged_receipt');
          this.ack(link, rc, ACK_INVALID);
        }
        return;
      }
      this.seen.add(rc.key, expiresMs(rc));
      this.pending.delete(rc.id);
      this.carry.remove(own.key);
      if (link) this.ack(link, rc, ACK_DELIVERED);
      if (this.opts.onStatus) this.opts.onStatus(rc.id, 'delivered');
      return;
    }
    // Packets held for others under this message id. There can be more than one: anyone who saw the id can make a
    // look-alike. The receipt frees exactly those whose signed commitment it opens.
    const held = this.carry.dataWithId(rc.id).filter((e) => !e.own);
    if (held.length > 0) {
      const proven = held.filter((e) => receiptProves(e.packet as DataPacket, rc));
      if (proven.length === 0) {
        if (link) {
          this.strike(link, 'forged_receipt');
          this.ack(link, rc, ACK_INVALID);
        }
        return;
      }
      // The recipient has it: free the storage, count the success, and carry the (tiny) receipt onward.
      for (const e of proven) this.carry.remove(e.packet.key);
      this.ledger.noteDelivered();
      this.admitReceipt(link, rc, true);
      return;
    }
    if (this.watch.has(rc.dstTag)) {
      // Addressed here but for a message this device no longer tracks (already confirmed, or expired).
      this.seen.add(rc.key, expiresMs(rc));
      if (link) this.ack(link, rc, ACK_DUPLICATE);
      return;
    }
    this.admitReceipt(link, rc, false);
  }

  private admitReceipt(link: Link | null, rc: ReceiptPacket, verified: boolean): void {
    const t = this.now();
    if (!link) return;
    const friend = link.session?.friend != null;
    if (!this.carryDecision(friend).allow || !this.perLink.take(`rc:${link.session!.peerId}`, t, BUDGET.receiptsPerLink)) {
      this.ack(link, rc, ACK_REFUSED);
      return;
    }
    const res = this.carry.admitForeign(rc, link.session!.peerId, t, this.settings.maxRelayStorageBytes, verified, friend);
    if (!res.ok) {
      this.ack(link, rc, res.reason === 'duplicate' ? ACK_DUPLICATE : ACK_REFUSED);
      return;
    }
    this.seen.add(rc.key, expiresMs(rc));
    this.ack(link, rc, ACK_ACCEPTED);
    this.pumpAll(link.id);
    this.kickUplinks();
  }

  private onAck(link: Link, key: string, status: number): void {
    const inflight = link.inflight.get(key);
    link.inflight.delete(key);
    link.peerHas.add(key);
    const e = this.carry.get(key);
    if (!e || !inflight) {
      this.pump(link);
      return;
    }
    e.holders.add(link.session?.peerId ?? link.id);
    if (status !== ACK_ACCEPTED && status !== ACK_DELIVERED) {
      // Not taken (duplicate, refused, invalid): the copies come back.
      e.copies = Math.min(e.packet.copyLimit, e.copies + inflight.deduct);
    } else {
      if (!e.own) this.ledger.noteForwarded();
      if (e.copies <= 0 && !e.own) this.carry.remove(key);
      if (e.own && e.packet.kind === KIND_DATA) {
        const pend = this.pending.get(e.packet.id);
        if (pend && pend.status === 'queued') {
          pend.status = 'handed_to_carrier';
          if (this.opts.onStatus) this.opts.onStatus(e.packet.id, 'handed_to_carrier');
        }
      }
      if (e.own && e.packet.kind === KIND_RECEIPT && status === ACK_DELIVERED) this.carry.remove(key);
    }
    this.pump(link);
  }

  // ----------------------------------------------------------------- outgoing
  private peerView(link: Link, e: CarryEntry): { ownsDestination: boolean; reachesDestination: boolean; gatewayForPacket: boolean; acceptsForeign: boolean; friend: boolean } {
    const p = e.packet;
    const friend = link.session?.friend ?? null;
    let owns = link.peerOwn?.has(p.dstTag) ?? false;
    if (!owns && e.own && p.kind === KIND_DATA && friend) {
      const pend = this.pending.get(p.id);
      if (pend && pend.to === friend.deviceId) owns = true;
    }
    const bridgeable = p.kind === KIND_RECEIPT || (p.flags & FLAG_BRIDGE) !== 0;
    return {
      ownsDestination: owns,
      reachesDestination: link.peerReach?.has(p.dstTag) ?? false,
      gatewayForPacket: link.peerGateway && bridgeable && !e.uplinked,
      acceptsForeign: link.peerAcceptsForeign || (link.peerAcceptsEmergency && p.kind === KIND_DATA && ((p.flags & FLAG_EMERGENCY) !== 0 || p.prio === PRIO_EMERGENCY)),
      friend: friend != null,
    };
  }

  private sendPacket(link: Link, e: CarryEntry, give: number, keep: number): void {
    const p = e.packet;
    const out = withBudgets(p, Math.max(0, p.hopsLeft - 1), Math.max(1, Math.min(give, p.copyLimit)));
    // The copies leave this device's budget now, not when the acknowledgement arrives: two neighbours asked in the
    // same instant must not both be given the same copies.
    const deduct = Math.max(0, e.copies - keep);
    e.copies = keep;
    link.inflight.set(p.key, { give, deduct });
    link.lastSendMs = this.now();
    this.sendMsg(link, new Writer().u8(M_PKT).raw(out.raw).done());
  }

  /** Offers this neighbour what it should get, in priority order, within the in-flight window. */
  private pump(link: Link): void {
    if (!link.session || !link.advertSeen || this.stopped) return;
    const t = this.now();
    this.table.age(t);
    const peerId = link.session.peerId;
    for (const e of this.carry.ordered()) {
      if (link.inflight.size >= BUDGET.maxInflightPerLink) break;
      const key = e.packet.key;
      if (e.holders.has(peerId) || link.peerHas.has(key) || link.inflight.has(key)) continue;
      if (t >= expiresMs(e.packet)) continue;
      // Packets carried for others move on only while this device is still allowed to carry.
      if (!e.own && !this.carryDecision(e.fromFriend, e.packet.kind === KIND_DATA && (e.packet.flags & FLAG_EMERGENCY) !== 0).allow) continue;
      const view = this.peerView(link, e);
      const d = decideForward({ copies: e.copies, hopsLeft: e.packet.hopsLeft, own: e.own, selfP: this.table.get(e.packet.dstTag), peer: view });
      if (d.give < 1) continue;
      this.sendPacket(link, e, d.give, d.keep);
    }
  }

  private pumpAll(exceptLinkId?: string): void {
    for (const l of this.links.values()) if (l.id !== exceptLinkId) this.pump(l);
  }

  // ----------------------------------------------------------------- application API
  /**
   * Sends an application payload (already end-to-end encrypted by the application) to a paired device.
   * Returns the message id, or the reason nothing was queued.
   */
  send(to: Contact | string, payload: Uint8Array, o: SendOptions = {}): { ok: true; id: string } | { ok: false; reason: string } {
    if (this.stopped) return { ok: false, reason: 'stopped' };
    const contact = typeof to === 'string' ? this.contacts.get(to) : to;
    if (!contact) return { ok: false, reason: 'unknown_contact' };
    const t = this.now();
    this.pruneRecentPeers(t);
    const prio = o.prio ?? (o.emergency ? PRIO_EMERGENCY : PRIO_MESSAGE);
    const lifetimeS = o.lifetimeS ?? 24 * 3600;
    let built;
    try {
      built = buildDataPacket({
        identity: this.identity, app: this.app, to: contact, payload, payloadType: o.payloadType ?? PAYLOAD_APP, nowMs: t, lifetimeS, prio,
        emergency: o.emergency === true, bridge: o.internet !== false, receipt: o.receipt !== false, hopLimit: o.emergency ? 6 : 4,
        copyLimit: initialCopies(prio, lifetimeS, this.recentPeers.size, LIMITS.maxCopies),
      });
    } catch (e) {
      if (e instanceof UmeshFormatError) return { ok: false, reason: 'too_large' };
      throw e;
    }
    const res = this.carry.addOwn(built.packet, t);
    if (!res.ok) return { ok: false, reason: res.reason };
    this.seen.add(built.packet.key, expiresMs(built.packet));
    this.pending.set(built.packet.id, { to: contact.deviceId, secret: built.receiptSecret, expires: expiresMs(built.packet), status: 'queued', key: built.packet.key });
    if (this.opts.onStatus) this.opts.onStatus(built.packet.id, 'queued');
    this.pumpAll();
    this.kickUplinks();
    return { ok: true, id: built.packet.id };
  }

  /**
   * The origin keys this device expects from its contacts on `day` (identity.pairOrigin, direction 'in'), as 16-byte
   * prefixes — what the owner registers with the hub so that every contact has its own share of the mailbox and
   * strangers have a small one of their own. Sorted, and padded with secret filler to a multiple of eight entries,
   * so the hub learns neither the order of the contact list nor its exact length. At most ALLOWED_ORIGINS_MAX.
   */
  allowedOrigins(day: number): Uint8Array {
    const list: Uint8Array[] = [];
    const contacts = Array.from(this.contacts.values()).sort((a, b) => (a.deviceId < b.deviceId ? -1 : 1));
    for (const c of contacts.slice(0, ALLOWED_ORIGINS_MAX)) {
      try {
        list.push(this.identity.pairOrigin(c, day, 'in').pk.slice(0, 16));
      } catch {
        // unusable contact card
      }
    }
    const padTo = Math.min(ALLOWED_ORIGINS_MAX, Math.max(8, Math.ceil(list.length / 8) * 8));
    if (list.length < padTo) {
      const fill = this.identity.filler(`allowed-origins|${day}`, (padTo - list.length) * 16);
      for (let i = 0; list.length < padTo; i++) list.push(fill.slice(i * 16, i * 16 + 16));
    }
    list.sort((a, b) => {
      for (let i = 0; i < 16; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
      return 0;
    });
    return concat(...list);
  }

  statusOf(id: string): MessageStatus | 'unknown' {
    return this.pending.get(id)?.status ?? 'unknown';
  }

  /** A sealed packet arrived from the hub for one of this device's inbox addresses. */
  ingestFromInternet(raw: Uint8Array): 'delivered' | 'duplicate' | 'rejected' {
    const t = this.now();
    const parsed = parsePacket(raw, t);
    if (!parsed.ok) return 'rejected';
    const p = parsed.packet;
    const key = p.key;
    if (this.seen.has(key, t)) {
      if (p.kind === KIND_DATA) this.reissueReceipt(p, null);
      return 'duplicate';
    }
    this.refreshWatch();
    if (!this.watch.has(p.dstTag)) return 'rejected';
    if (p.kind === KIND_DATA) {
      return this.onData(null, p, 'internet') === 'delivered' ? 'delivered' : 'rejected';
    }
    this.onReceipt(null, p);
    return this.seen.has(key, t) ? 'delivered' : 'rejected';
  }

  /**
   * A packet this device already delivered arrived again: the sender has not seen the receipt (it was lost, or the
   * sender is repeating after a live push). Answer with a fresh receipt — the message itself is not shown again.
   */
  private reissueReceipt(p: DataPacket, link: Link | null): void {
    this.refreshWatch();
    if (!this.watch.has(p.dstTag) || isZero(p.rcptCommit)) return;
    const t = this.now();
    const last = this.receiptReissued.get(p.id);
    if (last !== undefined && t - last < BUDGET.receiptReissueGapMs) return;
    const opened = openDataPacket(p, this.identity);
    if (!opened || !opened.receiptSecret || !opened.returnTag) return;
    if (!this.contacts.has(opened.senderDeviceId) && !this.opts.acceptUnknownSenders) return;
    this.receiptReissued.delete(p.id);
    this.receiptReissued.set(p.id, t);
    while (this.receiptReissued.size > 512) this.receiptReissued.delete(this.receiptReissued.keys().next().value as string);
    const rc = buildReceipt(p, opened.receiptSecret, t, opened.returnTag);
    this.carry.remove(rc.key);
    if (!this.carry.addOwn(rc, t).ok) return;
    const e = this.carry.get(rc.key);
    if (e && link && link.session) this.sendPacket(link, e, e.copies, e.copies);
    this.pumpAll();
    this.kickUplinks();
  }

  // ----------------------------------------------------------------- internet bridging (uplink)
  private kickUplinks(): void {
    const bridge = this.bridge;
    if (!bridge || !bridge.state().online || this.stopped) return;
    const t = this.now();
    for (const e of this.carry.ordered()) {
      if (this.uplinksRunning >= BUDGET.uplinkConcurrent) break;
      if (e.uplinkBusy || t >= expiresMs(e.packet)) continue;
      if (e.uplinked) {
        // held by the hub, not yet time to repeat, or backing off after a failed attempt
        if (e.reuploadAtMs === 0 || t < e.reuploadAtMs || t < e.uplinkNextMs) continue;
      } else if (t < e.uplinkNextMs) continue;
      const p = e.packet;
      const allowedByPacket = p.kind === KIND_RECEIPT || (p.flags & FLAG_BRIDGE) !== 0;
      if (!allowedByPacket) continue;
      const size = p.raw.length;
      if (!e.own) {
        const emergency = p.kind === KIND_DATA && (p.flags & FLAG_EMERGENCY) !== 0;
        if (!this.bridgeDecision(size, e.fromFriend, emergency).allow) continue;
        this.ledger.noteInternetBytes(size); // counted when committed, whatever the outcome
      }
      e.uplinkTries += 1;
      e.uplinkNextMs = t + Math.min(BUDGET.uplinkBackoffMaxMs, BUDGET.uplinkBackoffMinMs * 2 ** Math.min(e.uplinkTries - 1, 10));
      this.uplinksRunning += 1;
      e.uplinkBusy = true;
      const key = p.key;
      bridge
        .uplink(p.dstTag, p.raw, !e.own)
        .then((res) => this.onUplinkResult(key, res))
        .catch(() => this.onUplinkResult(key, 'unavailable'));
    }
  }

  private onUplinkResult(key: string, res: UplinkResult): void {
    this.uplinksRunning = Math.max(0, this.uplinksRunning - 1);
    const e = this.carry.get(key);
    if (!e) return;
    e.uplinkBusy = false;
    if (res === 'accepted' || res === 'pushed' || res === 'duplicate') {
      const first = !e.uplinked;
      const live = res === 'pushed';
      e.uplinked = true;
      e.uplinkOk += 1;
      e.reuploadAtMs = 0;
      if (!e.own) {
        if (first) this.ledger.noteForwarded(); // a relay uploads once; repeating is the origin's job
      } else if (e.packet.kind === KIND_DATA) {
        const pend = this.pending.get(e.packet.id);
        if (pend && pend.status !== 'delivered' && pend.status !== 'handed_to_hub') {
          pend.status = 'handed_to_hub';
          if (this.opts.onStatus) this.opts.onStatus(e.packet.id, 'handed_to_hub');
        }
        // Still waiting for the receipt: plan the next copy (see REUPLOAD_* above).
        if (pend && pend.secret) e.reuploadAtMs = this.now() + reuploadDelayMs(e.uplinkOk, live);
      } else {
        this.carry.remove(key); // own receipt: the hub stored it or pushed it; the origin asks again if it got lost
      }
      this.advertiseAll();
    } else if (res === 'rejected') {
      // The hub will never take this one (malformed for it, or the inbox refuses): stop trying, keep the radio path.
      e.uplinked = true;
      e.reuploadAtMs = 0;
    }
    // 'quota' and 'unavailable' keep the back-off already set.
  }

  // ----------------------------------------------------------------- delegated fetch (internet → offline)
  private maybeAskFetch(link: Link): void {
    const mode = this.opts.delegatedFetch ?? 'friends';
    const s = link.session;
    if (!s || mode === 'off' || !link.peerGateway || !s.has(CAP_DELEGATED_FETCH)) return;
    if (this.bridge?.state().online) return; // has its own internet
    if (mode === 'friends' && !s.friend) return;
    const t = this.now();
    if (t - link.lastFetchAskedMs < BUDGET.fetchPerLinkMs && link.lastFetchAskedMs !== 0) return;
    link.lastFetchAskedMs = t;
    const day = utcDay(t);
    const w = new Writer().u8(M_FETCH).u8(2);
    for (const d of [day, day - 1]) w.var16(buildDelegation(this.identity, d, s.peerPnPk, t));
    this.sendMsg(link, w.done());
  }

  private async serveFetch(link: Link, delegations: Uint8Array[]): Promise<void> {
    const s = link.session;
    const bridge = this.bridge;
    if (!s || !bridge || !bridge.fetchDelegated || !s.has(CAP_DELEGATED_FETCH)) return;
    const t = this.now();
    if (link.lastFetchServedMs !== 0 && t - link.lastFetchServedMs < BUDGET.fetchPerLinkMs) return;
    const friend = s.friend != null;
    if (!this.bridgeDecision(0, friend).allow) return;
    link.lastFetchServedMs = t;
    const pn = this.identity.pseudonym(utcDay(t));
    for (const d of delegations) {
      let packets: Uint8Array[];
      try {
        packets = await bridge.fetchDelegated(d, (m) => pn.sign(m));
      } catch {
        continue;
      }
      for (const raw of packets) {
        if (!this.links.has(link.id) || this.stopped) return;
        if (!this.bridgeDecision(raw.length, friend).allow) return;
        // Forward only what parses as a current UME1 packet; this device is a courier, not a pipe.
        if (!parsePacket(raw, this.now()).ok) continue;
        this.ledger.noteInternetBytes(raw.length);
        this.ledger.noteForwarded();
        this.sendMsg(link, new Writer().u8(M_PKT).raw(raw).done());
      }
    }
  }

  // ----------------------------------------------------------------- time
  private pruneRecentPeers(t: number): void {
    for (const [id, at] of this.recentPeers) if (t - at > 10 * 60_000) this.recentPeers.delete(id);
  }

  /** Call every few seconds while the mesh runs (and once after a long sleep). */
  tick(): void {
    if (this.stopped) return;
    const t = this.now();
    this.refreshWatch();
    this.table.age(t);
    this.pruneRecentPeers(t);
    for (const gone of this.carry.expire(t)) {
      if (gone.own && gone.packet.kind === KIND_DATA) {
        const pend = this.pending.get(gone.packet.id);
        if (pend) {
          this.pending.delete(gone.packet.id);
          if (this.opts.onStatus) this.opts.onStatus(gone.packet.id, 'expired');
        }
      }
    }
    for (const [id, pend] of this.pending) {
      if (t >= pend.expires) {
        this.pending.delete(id);
        if (this.opts.onStatus) this.opts.onStatus(id, 'expired');
      }
    }
    for (const l of this.links.values()) {
      if (l.session) this.recentPeers.set(l.session.peerId, t);
      // A handover that was never acknowledged is released so the packet can be offered again.
      if (l.inflight.size > 0 && t - l.lastSendMs > 30_000) this.releaseInflight(l);
      this.advertise(l);
      this.maybeAskFetch(l);
      this.pump(l);
    }
    this.kickUplinks();
  }

  /** Ends the engine (app shutdown). Links are told; nothing is carried further from this instance. */
  shutdown(): void {
    for (const l of this.links.values()) this.sendMsg(l, Uint8Array.of(M_BYE));
    this.links.clear();
    this.stopped = true;
  }

  // ----------------------------------------------------------------- persistence
  snapshot(): NodeSnapshot {
    const t = this.now();
    return {
      v: 1,
      carry: this.carry.snapshot(),
      seen: this.seen.snapshot(t),
      ledger: this.ledger.snapshot(),
      table: this.table.snapshot(t),
      pending: Array.from(this.pending.entries()).map(([id, p]) => ({ id, to: p.to, secret: p.secret ? toB64u(p.secret) : null, expires: p.expires, status: p.status, key: p.key })),
    };
  }

  /** Restores state saved by snapshot(). Untrusted input: everything is re-validated. */
  restore(raw: unknown): { carried: number; dropped: number } {
    const s = raw as Partial<NodeSnapshot> | null;
    if (!s || s.v !== 1) return { carried: 0, dropped: 0 };
    const t = this.now();
    this.seen.restore(s.seen, t);
    this.ledger.restore(s.ledger);
    this.table.restore(s.table, t);
    // Packets carried for others come back only if the user still allows carrying.
    const allowForeign = this.carryDecision(true).allow;
    const res = this.carry.restore(s.carry, t, allowForeign ? this.settings.maxRelayStorageBytes : 0);
    if (!allowForeign) this.carry.clearForeign();
    // Own packets that were uploaded before the restart and are still unconfirmed are repeated soon after it.
    for (const e of this.carry.ordered()) if (e.own && e.uplinked && e.packet.kind === KIND_DATA) e.reuploadAtMs = t + 60_000;
    if (Array.isArray(s.pending)) {
      for (const p of s.pending) {
        try {
          if (typeof p.id !== 'string' || typeof p.to !== 'string' || !(p.expires > t)) continue;
          const secret = typeof p.secret === 'string' ? fromB64u(p.secret) : null;
          if (secret && secret.length !== 16) continue;
          // The packet key is taken from the restored packet itself, not from the saved record.
          const key = this.carry.dataWithId(p.id).find((e) => e.own)?.packet.key ?? '';
          this.pending.set(p.id, { to: p.to, secret, expires: p.expires, status: p.status === 'delivered' ? 'queued' : p.status, key });
        } catch {
          // skip a damaged record
        }
      }
    }
    return { carried: res.restored, dropped: res.dropped };
  }
}

const inboxCache = new Map<string, string>();
function contactInboxIdCached(c: Contact, day: number): string {
  const k = `${c.deviceId}:${c.inboxGen}:${day}`;
  let v = inboxCache.get(k);
  if (!v) {
    v = contactInboxId(c, day);
    inboxCache.set(k, v);
    if (inboxCache.size > 2048) inboxCache.delete(inboxCache.keys().next().value as string);
  }
  return v;
}
