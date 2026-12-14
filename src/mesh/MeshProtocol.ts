/**
 * v10.1 mesh protocol — PURE logic (no React Native imports), unit-tested in __tests__/meshProtocol.test.ts.
 *
 * Wire v2 frame (JSON, sent on native channel "mesh"):
 *   { v: 2, id, o, ttl, ch, env }
 *   id  = transmission id (the envelope nonce) — used for flood de-duplication
 *   o   = origin member id (also signed inside env.senderId)
 *   ttl = hops left; every relay decrements it. TTL is OUTSIDE the signature so relays can change it.
 *   ch  = logical channel; env = SignedMeshEnvelope (encrypted + signed body)
 *
 * Reliability: ackable bodies carry a stable message id (body.id). Each retry is re-sealed (new frame id), so
 * relays forward it again, while receivers show it once (by body.id) and ACK every copy (rate-limited).
 */
import { sha256 } from '@noble/hashes/sha256';

export const MESH_WIRE_VERSION = 2 as const;
/** 4-hop flood relay. */
export const DEFAULT_TTL = 4;
/** v11.2: SOS / SOS-cancel frames get 6 hops (longer reach through a crowd); every other channel stays at 4. */
export const SOS_TTL = 6;
/** v11.2: relayed BLE beacons travel at most 2 mesh hops (presence only, bounded flood). */
export const BEACON_RELAY_TTL = 2;
export const MAX_TTL = 6;

export type MeshChannel =
  | 'chat'
  | 'chat_ctrl'
  | 'voice'
  | 'anchor'
  | 'rollcall'
  | 'hajj_sync'
  | 'chime'
  | 'hello'
  | 'ack'
  | 'ping'
  | 'sos'
  | 'sos_cancel'
  // v10.2
  | 'photo'
  | 'avatar'
  | 'avatar_req'
  | 'read'
  | 'typing'
  // v11.2 — another member's BLE beacon re-broadcast over the mesh (older phones drop this channel safely).
  | 'beacon_relay'
  // v11.2 — signed Ed25519 group roster mutation log. Older and sister apps drop unknown channels.
  | 'roster'
  // v11.4 interop (flag OFF by default) — opaque foreign PUBLIC packets tunnelled between our gateways. Older phones drop it.
  | 'interop'
  // v11.4.2 — direct-only BLE HD photo upgrade. Older phones drop the unknown channel and still get the normal photo.
  | 'media_hd'
  // v11.4.2 — group history catch-up (offer/want). Older phones drop the unknown channel.
  | 'hist_sync'
  | 'friend_carry';

const ALL_CHANNELS: ReadonlySet<string> = new Set<MeshChannel>([
  'chat', 'chat_ctrl', 'voice', 'anchor', 'rollcall', 'hajj_sync', 'chime', 'hello', 'ack', 'ping', 'sos', 'sos_cancel',
  'photo', 'avatar', 'avatar_req', 'read', 'typing', 'beacon_relay', 'roster', 'interop', 'media_hd', 'hist_sync', 'friend_carry',
]);

const ROUTING_TAG_RE = /^[0-9a-f]{32}$/;

/** v11.2: hop budget a frame starts with on this channel (SOS 6, beacon relay 2, everything else 4). */
export function initialTtlFor(ch: MeshChannel): number {
  if (ch === 'sos' || ch === 'sos_cancel' || ch === 'friend_carry') return SOS_TTL;
  if (ch === 'beacon_relay') return BEACON_RELAY_TTL;
  if (ch === 'media_hd' || ch === 'hist_sync') return 1;
  return DEFAULT_TTL;
}

/** Channels whose messages are acknowledged by every member, retried until acked, and shown with ticks. */
export const ACKED_CHANNELS: ReadonlySet<MeshChannel> = new Set<MeshChannel>(['chat', 'chat_ctrl', 'voice', 'photo', 'anchor', 'rollcall', 'ping', 'sos', 'hajj_sync', 'chime']);

export interface WireFrame<E = unknown> {
  v: typeof MESH_WIRE_VERSION;
  id: string;
  o: number;
  ttl: number;
  ch: MeshChannel;
  env: E;
  /** v11.2: initial TTL when it differs from DEFAULT_TTL (lets receivers count hops). Older phones drop it. */
  t0?: number;
  /** Coarse, untrusted local inspection hint. No endpoint identifiers. */
  pc?: 1;
  /** Opaque, per-frame proof of a native continuation. Older peers ignore it. */
  fc?: string;
  /** Optional ConsentMesh courier origin proof. Legacy endpoints can ignore it. */
  ca?: string;
  /** Internet bridge daily routing tag (32 lowercase hex chars). Older phones drop it. */
  rt?: string;
  /**
   * B3.3 item 14: 1 = this frame crossed the internet bridge and a gateway re-broadcast it. Presence only (a hearing of
   * it is an internet hearing, not 'nearby'); unauthenticated, never used for security, never uploaded. Older phones
   * drop it.
   */
  ix?: 1;
}

/**
 * B3.3 item 14: the transport a hearing counts as for presence. A frame that crossed the internet and was re-broadcast
 * by a gateway arrives over Bluetooth / LAN, but its sender is not nearby.
 */
export function presenceTransport<T extends string>(frame: { ix?: unknown }, transport: T): T | 'internet' {
  return frame.ix === 1 ? 'internet' : transport;
}

export function makeFrame<E>(id: string, origin: number, ch: MeshChannel, env: E, ttl = initialTtlFor(ch)): WireFrame<E> {
  const t = Math.max(0, Math.min(initialTtlFor(ch), MAX_TTL, ttl));
  const frame: WireFrame<E> = { v: MESH_WIRE_VERSION, id, o: origin, ttl: t, ch, env };
  if (t !== DEFAULT_TTL) frame.t0 = t;
  return frame;
}

export function encodeFrame(frame: WireFrame): string {
  return JSON.stringify(frame);
}

/** Validates an incoming frame; anything malformed or from an unknown channel is rejected (null). */
export function parseFrame(raw: unknown): WireFrame | null {
  let obj: unknown = raw;
  if (typeof raw === 'string') {
    try {
      obj = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!obj || typeof obj !== 'object') return null;
  const f = obj as Record<string, unknown>;
  if (f.v !== MESH_WIRE_VERSION) return null;
  if (typeof f.id !== 'string' || f.id.length < 8 || f.id.length > 64) return null;
  if (typeof f.o !== 'number' || !Number.isInteger(f.o) || f.o <= 0 || f.o > 0xffff) return null;
  if (typeof f.ttl !== 'number' || !Number.isInteger(f.ttl) || f.ttl < 0) return null;
  if (typeof f.ch !== 'string' || !ALL_CHANNELS.has(f.ch)) return null;
  if (!f.env || typeof f.env !== 'object') return null;
  const ch = f.ch as MeshChannel;
  // Per-channel cap (review H07): a frame can never carry more hops than its channel starts with
  // (SOS 6, chat 4, beacon relay 2, direct-only 1), so a bad frame cannot widen the flood.
  const cap = Math.min(MAX_TTL, initialTtlFor(ch));
  const frame: WireFrame = { v: MESH_WIRE_VERSION, id: f.id, o: f.o, ttl: Math.min(cap, f.ttl), ch, env: f.env };
  if (typeof f.t0 === 'number' && Number.isInteger(f.t0) && f.t0 >= frame.ttl && f.t0 <= cap) frame.t0 = f.t0;
  if (typeof f.rt === 'string' && ROUTING_TAG_RE.test(f.rt)) frame.rt = f.rt;
  return frame;
}

/**
 * B3.3 item 14: parseFrame (frozen legacy receive path, unchanged) plus the presence mark `ix` (only the value 1).
 * Used for frames heard over the radio / LAN; the internet download path sets the mark itself.
 */
export function parseRadioFrame(raw: string): WireFrame | null {
  const frame = parseFrame(raw);
  if (!frame) return null;
  try {
    const hints = JSON.parse(raw) as { ix?: unknown; vi?: unknown; pc?: unknown; fc?: unknown; ca?: unknown };
    if (frame.ch === 'friend_carry' && typeof hints.ca === 'string' && /^[0-9a-f]{128}$/.test(hints.ca)) frame.ca = hints.ca;
    if (hints.ix === 1 || hints.vi === 1) frame.ix = 1;
    if (hints.pc === 1) {
      frame.pc = 1;
      if (typeof hints.fc === 'string' && /^[0-9a-f]{24}$/.test(hints.fc)) frame.fc = hints.fc;
    }
  } catch {
    /* parseFrame already accepted it */
  }
  return frame;
}

// ------------------------------------------------------------------ review C01: authenticated outer fields
/**
 * Wire binding (review C01). The outer frame fields that drive routing (channel, frame id, origin, initial hop budget)
 * are bound INSIDE the sealed, MAC-covered body as `_wb`, so a relay that rewrites `ch` or raises the hop budget is
 * rejected. Frame id and origin are already covered (id must equal the signed nonce, origin the signed sender id).
 * Backward compatible: phones before 11.5.0 / 1.1.0 ignore the extra body key, and their frames (no `_wb`) are still
 * accepted as "legacy". A new frame cannot be downgraded: `_wb` sits inside the ciphertext the MAC covers.
 */
export const WIRE_BINDING_KEY = '_wb' as const;
export const WIRE_BINDING_VERSION = 1;

export function startTtlFor(ch: MeshChannel): number {
  return Math.max(0, Math.min(initialTtlFor(ch), MAX_TTL));
}

export function wireBindingFor(ch: MeshChannel, t0 = startTtlFor(ch)): string {
  return `${WIRE_BINDING_VERSION}|${ch}|${t0}`;
}

export type BindingCheck = 'ok' | 'legacy' | 'bad';

/** Compares the binding sealed in the body with the outer frame (id/origin are checked against the envelope by the caller). */
export function checkWireBinding(frame: Pick<WireFrame, 'ch' | 'ttl'> & { t0?: number }, body: unknown): BindingCheck {
  if (!body || typeof body !== 'object' || Array.isArray(body)) return 'bad';
  const wb = (body as Record<string, unknown>)[WIRE_BINDING_KEY];
  if (wb === undefined) return 'legacy';
  if (typeof wb !== 'string') return 'bad';
  const parts = wb.split('|');
  if (parts.length !== 3 || parts[0] !== String(WIRE_BINDING_VERSION)) return 'bad';
  if (parts[1] !== frame.ch) return 'bad';
  const t0 = Number(parts[2]);
  if (!Number.isInteger(t0) || t0 < 0 || t0 > MAX_TTL) return 'bad';
  const outerT0 = typeof frame.t0 === 'number' ? frame.t0 : DEFAULT_TTL;
  if (outerT0 !== t0) return 'bad';
  if (frame.ttl > t0) return 'bad';
  return 'ok';
}

/** Envelope-level identity checks for an own-group frame: the frame id is the signed nonce, the origin the signed sender. */
export function frameMatchesEnvelope(frame: Pick<WireFrame, 'id' | 'o'>, env: { nonceHex?: unknown; senderId?: unknown } | null | undefined): boolean {
  return Boolean(env) && env!.nonceHex === frame.id && env!.senderId === frame.o;
}

/** Cheap 32-bit FNV-1a (not a security primitive: only distinguishes a tampered copy from the real bytes). */
export function fnv1a32(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** B3.4 D16: first 128 bits of SHA-256 over the ciphertext text, hex (a cryptographic digest, not FNV-1a). */
export function ciphertextDigest128(ciphertextBase64: string): string {
  const d = sha256(utf8ToBytesLocal(ciphertextBase64));
  let out = '';
  for (let i = 0; i < 16; i += 1) out += (d[i]! & 0xff).toString(16).padStart(2, '0');
  return out;
}

function utf8ToBytesLocal(s: string): Uint8Array {
  return new TextEncoder().encode(s);
}

/**
 * Fingerprint of a whole envelope: a copy whose ciphertext/nonce/sender/time differ never matches the real frame.
 * B3.4 D16 (05_CORRECTIONS_AUDIT): the ciphertext is covered by a 128-bit SHA-256 digest (was a 32-bit FNV-1a, which an
 * attacker can collide), so a crafted copy can never share the genuine frame's fingerprint. Local only (never sent).
 */
export function envelopeFingerprint(env: unknown): string {
  if (!env || typeof env !== 'object') return '';
  const e = env as Record<string, unknown>;
  if (typeof e.signatureHex !== 'string' || typeof e.ciphertextBase64 !== 'string') return '';
  return `${e.signatureHex}:${ciphertextDigest128(e.ciphertextBase64)}:${e.ciphertextBase64.length}:${String(e.nonceHex)}:${String(e.timestampMs)}:${String(e.senderId)}`;
}

/** Bounded LRU of foreign frame ids → signature fingerprint (review C02: separate from the authenticated own-group cache). */
export class ForeignSeenCache {
  private map = new Map<string, { sig: string; ts: number }>();
  constructor(private readonly maxEntries = 4000, private readonly ttlMs = 30 * 60 * 1000) {}
  /** True only when the same id was seen with the same signature (a real duplicate, not a poisoned id). */
  hasSame(id: string, sig: string, now: number): boolean {
    const e = this.map.get(id);
    if (!e) return false;
    if (now - e.ts > this.ttlMs) {
      this.map.delete(id);
      return false;
    }
    return e.sig === sig;
  }
  add(id: string, sig: string, now: number): void {
    this.map.delete(id);
    this.map.set(id, { sig, ts: now });
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
  get size(): number {
    return this.map.size;
  }
}

/** Bounded, time-limited "seen" set (insertion-ordered Map = cheap LRU). */
export class SeenCache {
  private map = new Map<string, number>();
  constructor(private readonly maxEntries = 2000, private readonly ttlMs = 60 * 60 * 1000) {}
  has(id: string, now: number): boolean {
    const t = this.map.get(id);
    if (t === undefined) return false;
    if (now - t > this.ttlMs) {
      this.map.delete(id);
      return false;
    }
    return true;
  }
  add(id: string, now: number): void {
    this.map.delete(id);
    this.map.set(id, now);
    while (this.map.size > this.maxEntries) {
      const oldest = this.map.keys().next().value;
      if (oldest === undefined) break;
      this.map.delete(oldest);
    }
  }
  /** Forgets an id (e.g. a message whose store write failed, so the sender's retry is processed again). */
  delete(id: string): void {
    this.map.delete(id);
  }
  get size(): number {
    return this.map.size;
  }
}

export type IncomingDecision =
  | { action: 'drop_own'; relay: null }
  | { action: 'duplicate'; relay: null }
  | { action: 'deliver'; relay: WireFrame | null };

/**
 * Flood relay + de-dup: called BEFORE decrypting. Our own frames (echoed back by relays/UDP) are dropped,
 * a frame already seen is dropped, a new frame is delivered and — if hops are left — relayed with ttl-1.
 */
export function decideIncoming(frame: WireFrame, selfId: number, seen: SeenCache, now: number): IncomingDecision {
  if (frame.o === selfId) {
    seen.add(frame.id, now);
    return { action: 'drop_own', relay: null };
  }
  if (seen.has(frame.id, now)) return { action: 'duplicate', relay: null };
  seen.add(frame.id, now);
  const relay = frame.ttl > 0 ? { ...frame, ttl: frame.ttl - 1 } : null;
  return { action: 'deliver', relay };
}

/** Hops the frame travelled (1 = heard directly). v11.2: uses the frame's initial TTL (t0) when present. */
export function hopsTravelled(frame: Pick<WireFrame, 'ttl'> & { t0?: number }): number {
  const start = typeof frame.t0 === 'number' ? frame.t0 : DEFAULT_TTL;
  return Math.max(1, start - frame.ttl + 1);
}

// ------------------------------------------------------------------ ACKs
export interface AckBody {
  /** Message ids being acknowledged (batched). */
  for: string[];
  from: number;
  name: string;
}

export function makeAckBody(ids: string[], from: number, name: string): AckBody {
  return { for: Array.from(new Set(ids)).slice(0, 50), from, name };
}

export function isAckBody(b: unknown): b is AckBody {
  if (!b || typeof b !== 'object') return false;
  const a = b as Record<string, unknown>;
  return Array.isArray(a.for) && a.for.every((x) => typeof x === 'string') && typeof a.from === 'number';
}

/** Re-ACK limiter: the same message is acknowledged at most once per `minGapMs` (retries arrive every 10–15 s). */
export class AckLimiter {
  private last = new Map<string, number>();
  constructor(private readonly minGapMs = 3000, private readonly maxEntries = 1000) {}
  shouldAck(msgId: string, now: number): boolean {
    const t = this.last.get(msgId);
    if (t !== undefined && now - t < this.minGapMs) return false;
    this.last.delete(msgId);
    this.last.set(msgId, now);
    while (this.last.size > this.maxEntries) {
      const k = this.last.keys().next().value;
      if (k === undefined) break;
      this.last.delete(k);
    }
    return true;
  }
  /**
   * Gate M1 (group): an ACK that reached no link never left this phone, so its slot is given back and the sender's next
   * retry is answered at once. Only the slot taken at `stampedAt` is released; a newer ACK keeps its own.
   */
  release(msgId: string, stampedAt: number): void {
    if (this.last.get(msgId) === stampedAt) this.last.delete(msgId);
  }
}

// ------------------------------------------------------------------ Members / presence
export interface MemberInfo {
  memberId: number;
  name: string;
  lastHeardMs: number;
  /** Hops on the last frame heard from them (1 = direct). */
  hops: number;
  transport?: string;
  /** Stage 1 round 4: last hearing over a radio (any transport but the internet bridge). */
  radioMs?: number;
  batteryPct?: number;
  /** v10.2: X25519 public key (base64) for end-to-end private messages. */
  pk?: string;
  /** v10.2: hash of the member's current profile photo ('' = none). */
  av?: string;
  /** v11.2: Ed25519 roster signing public key (64-char hex). */
  rpk?: string;
  /** v11.2.0: phone number (E.164) the member chose to share with the group. */
  phone?: string;
  /** v11.2.0: how the member joined the group (badge + one-time notice). */
  jm?: JoinMethod;
  /** v11.2.0: when they joined (ms, their clock). */
  jat?: number;
  /** v11.2.0: short medical summary the member opted to share (hello `med`). */
  med?: string;
  /** v11.2.0: legacy mesh role from the hello ('leader' | 'member' | 'elderly'). */
  role?: 'leader' | 'member' | 'elderly';
}

/** v11.2.0 join indicator: how a member entered the group. */
export type JoinMethod = 'qr' | 'code' | 'invite' | 'leader';
export const JOIN_METHODS: readonly JoinMethod[] = ['qr', 'code', 'invite', 'leader'];
export function parseJoinMethod(raw: unknown): JoinMethod | undefined {
  return typeof raw === 'string' && (JOIN_METHODS as readonly string[]).includes(raw) ? (raw as JoinMethod) : undefined;
}
/** Show the "X joined via …" notice only for recent joins (24 h, tolerant of clock skew). */
export const JOIN_NOTICE_WINDOW_MS = 24 * 3600_000;
export function shouldAnnounceJoin(prev: MemberInfo | undefined, jm: JoinMethod | undefined, jat: number | undefined, now: number): boolean {
  if (!jm || jm === 'leader') return false;
  if (prev?.jm) return false; // already announced / known
  if (typeof jat !== 'number' || !Number.isFinite(jat)) return false;
  return Math.abs(now - jat) <= JOIN_NOTICE_WINDOW_MS;
}

export const IN_RANGE_MS = 45_000;

export function upsertMember(
  members: Record<number, MemberInfo>,
  info: Partial<Omit<MemberInfo, 'phone' | 'med'>> & { memberId: number; lastHeardMs: number; phone?: string | null; med?: string | null },
): Record<number, MemberInfo> {
  const prev = members[info.memberId];
  const next: MemberInfo = {
    memberId: info.memberId,
    name: info.name && info.name.trim() ? info.name.trim().slice(0, 40) : prev?.name ?? `Member #${info.memberId}`,
    lastHeardMs: Math.max(prev?.lastHeardMs ?? 0, info.lastHeardMs),
    hops: info.hops ?? prev?.hops ?? 1,
    transport: info.transport ?? prev?.transport,
    batteryPct: info.batteryPct ?? prev?.batteryPct,
    pk: info.pk ?? prev?.pk,
    av: info.av ?? prev?.av,
    rpk: info.rpk ?? prev?.rpk,
  };
  // Stage 1 round 4: the last RADIO hearing, so a hello over the internet bridge does not make a member "nearby".
  const radioMs = info.transport !== undefined && info.transport !== 'internet' ? Math.max(prev?.radioMs ?? 0, info.lastHeardMs) : prev?.radioMs;
  if (radioMs !== undefined) next.radioMs = radioMs;
  // phone: undefined = unknown (keep), null = member stopped sharing (clear), string = new number.
  const phone = (info as { phone?: string | null }).phone;
  if (phone === null) delete next.phone;
  else if (phone !== undefined) next.phone = phone;
  else if (prev?.phone) next.phone = prev.phone;
  const jm = info.jm ?? prev?.jm;
  if (jm) next.jm = jm;
  const jat = info.jat ?? prev?.jat;
  if (jat !== undefined) next.jat = jat;
  // med: same keep/clear/set rule as phone.
  const med = (info as { med?: string | null }).med;
  if (med === null) delete next.med;
  else if (med !== undefined) next.med = med;
  else if (prev?.med) next.med = prev.med;
  const role = info.role ?? prev?.role;
  if (role) next.role = role;
  return { ...members, [info.memberId]: next };
}

export function isInRange(m: MemberInfo, now: number): boolean {
  return now - m.lastHeardMs <= IN_RANGE_MS;
}

export function membersInRange(members: Record<number, MemberInfo>, now: number, selfId: number): MemberInfo[] {
  return Object.values(members).filter((m) => m.memberId !== selfId && isInRange(m, now));
}

// ------------------------------------------------------------------ Store-and-forward outbox
export interface OutboxItem {
  guardian?: boolean;
  msgId: string;
  ch: MeshChannel;
  /** Plain JSON body; re-sealed with a fresh nonce on every attempt. */
  body: string;
  createdMs: number;
  /** 0 = never expires on its own (SOS while active). */
  expiresMs: number;
  attempts: number;
  lastSentMs: number;
  /** Phone links the last attempt was handed to (0 = nobody was connected). */
  lastLinks: number;
  /** Members expected to ACK. */
  recipients: number[];
  ackedBy: number[];
  /** Created when no member was known yet: members heard later are added as recipients. */
  openRecipients: boolean;
  /**
   * A5 r6 final correction (owner decision 2026-12-08, item 1): a protected operation (signed with an identity key) and the
   * signer + local authorization generation it was admitted under (engines/AuthorizationTag). Checked at dequeue/retry
   * and at the final transport handoff; a mismatching or missing tag quarantines the item (kept, never sent).
   */
  protectedOp?: ProtectedOutboxKind;
  auth?: { v: 1; kind: 'roster' | 'profile'; signer: string; gen: string };
}

/** A5 r6 final correction: queued operations that carry an identity signature (roster-signed admin delete, Guardian). */
export type ProtectedOutboxKind = 'admin_delete' | 'guardian';

/**
 * The protected kind of a queued item, also for items queued by an older build without `protectedOp`: a Guardian item
 * (`guardian`), or a delete-for-everyone that carries an admin signature (`asig` in its plain group body).
 */
export function protectedOutboxKind(item: Pick<OutboxItem, 'protectedOp' | 'guardian' | 'ch' | 'body'>): ProtectedOutboxKind | null {
  if (item.protectedOp === 'admin_delete' || item.protectedOp === 'guardian') return item.protectedOp;
  if (item.guardian) return 'guardian';
  if (item.ch === 'chat_ctrl' && /"asig"\s*:/.test(item.body)) return 'admin_delete';
  return null;
}

export const OUTBOX_RULES = {
  retryMs: 15_000,
  sosPendingMs: 10_000,
  sosAllAckedMs: 60_000,
  maxItems: 120,
  maxVoiceItems: 3,
  expiryMs: {
    chat: 4 * 3600_000,
    chat_ctrl: 4 * 3600_000,
    voice: 10 * 60_000,
    photo: 10 * 60_000,
    anchor: 4 * 3600_000,
    rollcall: 10 * 60_000,
    hajj_sync: 10 * 60_000,
    chime: 2 * 60_000,
    ping: 2 * 60_000,
  } as Partial<Record<MeshChannel, number>>,
} as const;

export function makeOutboxItem(msgId: string, ch: MeshChannel, body: string, recipients: number[], now: number): OutboxItem {
  const life = ch === 'sos' ? 0 : OUTBOX_RULES.expiryMs[ch] ?? OUTBOX_RULES.retryMs * 8;
  const uniq = Array.from(new Set(recipients));
  return {
    msgId, ch, body, createdMs: now, expiresMs: life ? now + life : 0, attempts: 0, lastSentMs: 0, lastLinks: 0,
    recipients: uniq, ackedBy: [], openRecipients: uniq.length === 0,
  };
}

export function pendingRecipients(item: Pick<OutboxItem, 'recipients' | 'ackedBy'>): number[] {
  const acked = new Set(item.ackedBy);
  return item.recipients.filter((r) => !acked.has(r));
}

export function isFullyAcked(item: Pick<OutboxItem, 'recipients' | 'ackedBy'>): boolean {
  return item.recipients.length > 0 && pendingRecipients(item).length === 0;
}

/** SOS repeats every 10 s until every member acked, then every 60 s while still active. */
export function sosNextDelayMs(pendingCount: number): number {
  return pendingCount > 0 ? OUTBOX_RULES.sosPendingMs : OUTBOX_RULES.sosAllAckedMs;
}

/**
 * v11.3.0 mesh hardening: non-SOS retries back off after the first 3 tries (15 s → 30 s → 60 s cap) with a
 * stable 0–20 % per-message jitter, so thousands of phones holding unacked messages for hours do not retry
 * in lockstep and flood the crowd. A newly opened link still forces a resend (see dueItems `force`), so
 * reconnection stays fast. SOS timing is unchanged.
 */
export const RETRY_BACKOFF_AFTER = 3;
export const RETRY_MAX_MS = 60_000;

export function retryJitterFraction(msgId: string): number {
  let h = 2166136261;
  for (let i = 0; i < msgId.length; i++) h = Math.imul(h ^ msgId.charCodeAt(i), 16777619);
  return ((h >>> 0) % 1000) / 5000; // 0 … 0.1998
}

export function retryIntervalMs(item: OutboxItem): number {
  if (item.ch === 'sos') return sosNextDelayMs(pendingRecipients(item).length || (item.recipients.length ? 0 : 1));
  const extra = Math.max(0, item.attempts - RETRY_BACKOFF_AFTER);
  if (extra === 0) return OUTBOX_RULES.retryMs;
  const base = Math.min(RETRY_MAX_MS, OUTBOX_RULES.retryMs * 2 ** Math.min(extra, 4));
  return Math.round(base * (1 + retryJitterFraction(item.msgId)));
}

/** Adds an item, keeping the queue bounded: SOS is never evicted; oldest voice / oldest others go first. */
export function enqueue(items: OutboxItem[], item: OutboxItem): OutboxItem[] {
  let next = items.filter((i) => i.msgId !== item.msgId).concat(item);
  // Big media (voice clips, photos): keep only the newest 3 of each kind queued.
  if (item.ch === 'voice' || item.ch === 'photo') {
    const heavy = next.filter((i) => i.ch === item.ch);
    if (heavy.length > OUTBOX_RULES.maxVoiceItems) {
      const drop = new Set(heavy.slice(0, heavy.length - OUTBOX_RULES.maxVoiceItems).map((v) => v.msgId));
      next = next.filter((i) => !drop.has(i.msgId));
    }
  }
  while (next.length > OUTBOX_RULES.maxItems) {
    const idx = next.findIndex((i) => i.ch !== 'sos');
    if (idx < 0) break;
    next = next.slice(0, idx).concat(next.slice(idx + 1));
  }
  return next;
}

/** Items to (re)send now. `force` (a new link just appeared) ignores the interval but still waits 2 s between tries. */
/**
 * v11.2.0 (Gemini review): carry priority when links are scarce — SOS > location > text > voice/photo.
 * Lower number = sent first and evicted last.
 */
export function dtnPriority(ch: MeshChannel): number {
  switch (ch) {
    case 'sos':
    case 'sos_cancel':
      return 0;
    case 'anchor':
    case 'beacon_relay':
    case 'rollcall':
      return 1;
    case 'friend_carry':
    case 'chat':
    case 'chat_ctrl':
    case 'hajj_sync':
    case 'roster':
    case 'chime':
      return 2;
    case 'voice':
    case 'photo':
    case 'avatar':
      return 4;
    default:
      return 3;
  }
}

/** Due outbox items, highest priority first (stable within a priority). */
export function dueItems(items: OutboxItem[], now: number, force = false): OutboxItem[] {
  const due = items.filter((i) => {
    if (i.expiresMs && now >= i.expiresMs) return false;
    if ((i.ch !== 'sos' || i.guardian) && isFullyAcked(i)) return false;
    if (i.attempts === 0) return true;
    const gap = now - i.lastSentMs;
    return force ? gap >= 2000 : gap >= retryIntervalMs(i);
  });
  return due
    .map((item, idx) => ({ item, idx, pri: dtnPriority(item.ch) }))
    .sort((a, b) => a.pri - b.pri || a.idx - b.idx)
    .map((x) => x.item);
}

/**
 * Text reliability batch 1: the earliest time an item that a forced flush (`dueItems(..., force)`) skipped only because of
 * the 2 s gap since its last attempt becomes due for a forced resend; 0 if none. The flush re-arms its wake for that
 * time, so "a new link forces a resend after 2 s" holds instead of falling to the 15 s+ retry interval.
 */
export function forceHeldUntil(items: OutboxItem[], due: readonly OutboxItem[], now: number): number {
  let at = 0;
  for (const i of items) {
    if (i.attempts === 0 || due.includes(i)) continue;
    const t = i.lastSentMs + 2000;
    if (t <= now || dueItems([i], t, true).length === 0) continue;
    if (!at || t < at) at = t;
  }
  return at;
}

export function markSent(items: OutboxItem[], msgId: string, now: number, links: number): OutboxItem[] {
  return items.map((i) => (i.msgId === msgId ? { ...i, attempts: i.attempts + 1, lastSentMs: now, lastLinks: links } : i));
}

/** Applies an ACK. Unknown senders of an "open" item become recipients (store-and-forward to late joiners). */
export function applyAck(items: OutboxItem[], msgId: string, from: number): { items: OutboxItem[]; changed: boolean } {
  let changed = false;
  const next = items.map((i) => {
    if (i.msgId !== msgId || i.ackedBy.includes(from)) return i;
    changed = true;
    const recipients = i.recipients.includes(from) ? i.recipients : i.recipients.concat(from);
    return { ...i, recipients, ackedBy: i.ackedBy.concat(from) };
  });
  return { items: next, changed };
}

/** A member heard for the first time joins the recipients of open items (they will get the retries). */
export function addLateMember(items: OutboxItem[], memberId: number): OutboxItem[] {
  return items.map((i) =>
    i.openRecipients && !i.recipients.includes(memberId) && i.ch !== 'ping' ? { ...i, recipients: i.recipients.concat(memberId) } : i,
  );
}

/** Drops expired and fully-acked items (SOS stays until cancelled). */
export function pruneOutbox(items: OutboxItem[], now: number): OutboxItem[] {
  return items.filter((i) => {
    if (i.expiresMs && now >= i.expiresMs) return false;
    if ((i.ch !== 'sos' || i.guardian) && isFullyAcked(i)) return false;
    return true;
  });
}

export function removeItem(items: OutboxItem[], msgId: string): OutboxItem[] {
  return items.filter((i) => i.msgId !== msgId);
}

// ------------------------------------------------------------------ Delivery status (chat ticks / honest UI)
export type DeliveryState = 'not_sent' | 'sent_waiting' | 'partial' | 'delivered' | 'expired';

export interface DeliveryRecord {
  msgId: string;
  recipients: number[];
  ackedBy: number[];
  attempts: number;
  lastLinks: number;
  expired: boolean;
}

export function deliveryState(r: DeliveryRecord): DeliveryState {
  const acked = new Set(r.ackedBy);
  const got = r.recipients.filter((x) => acked.has(x)).length;
  if (r.recipients.length > 0 && got === r.recipients.length) return 'delivered';
  if (got > 0) return 'partial';
  if (r.expired) return 'expired';
  if (r.attempts === 0 || r.lastLinks === 0) return 'not_sent';
  return 'sent_waiting';
}

// ------------------------------------------------------------------ SOS payload
export interface SosPayload {
  id: string;
  name: string;
  memberId: number;
  /** Repeat counter (receivers keep the newest). */
  seq: number;
  startedMs: number;
  lat?: number;
  lng?: number;
  accuracyM?: number;
  landmark?: string;
  gateId?: number;
  floor?: string;
  battery: number;
  note?: string;
}

export function isSosPayload(b: unknown): b is SosPayload {
  if (!b || typeof b !== 'object') return false;
  const s = b as Record<string, unknown>;
  return typeof s.id === 'string' && typeof s.name === 'string' && typeof s.memberId === 'number' && typeof s.battery === 'number';
}

/**
 * B3.4 task D: how long a receiver remembers that an SOS was cancelled. Longer than the bridge keeps sos / sos_cancel
 * frames (72 h) plus the frame clock window (24 h), so a replayed SOS frame can never re-open a cancelled alert.
 */
export const SOS_CANCEL_KEEP_MS = (72 + 24 + 6) * 3_600_000;

/**
 * B3.4 task D: 'last update' of an SOS alert is the sender's time of that repeat (the signed frame time), never the
 * time it reached this phone (a replayed backlog frame read 'last update 0s ago'). Never later than now, never before
 * the SOS started.
 */
export function sosUpdatedAt(frameTimestampMs: number, startedMs: number | undefined, now: number): number {
  const start = typeof startedMs === 'number' && Number.isFinite(startedMs) ? Math.min(startedMs, now) : null;
  if (!Number.isFinite(frameTimestampMs)) return start ?? now;
  const at = Math.min(frameTimestampMs, now);
  return start !== null ? Math.max(at, start) : at;
}

/** Receivers keep one alert per SOS id and update it with newer repeats (fresh location / battery). */
export function mergeSosAlert(current: SosPayload | undefined, incoming: SosPayload): SosPayload {
  if (!current || current.id !== incoming.id) return incoming;
  return incoming.seq >= current.seq ? incoming : current;
}
