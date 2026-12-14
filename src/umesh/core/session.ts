/**
 * MeshSession — one end-to-end session between two paired devices that can run over several network paths at once
 * (a relayed path now, a direct one a moment later) and move between them without re-authenticating.
 *
 * The ideas are QUIC's, at application level: one key schedule and one packet-number space for the whole session,
 * so a record is accepted once no matter which path delivers it; a path is used for sending only after the peer
 * answered a challenge on that very path; the sender decides when to move and tells the peer with a PREFER record.
 *
 * Keys: X25519 between the two ephemeral keys exchanged in the (sealed, authenticated) offer and answer, mixed with
 * the pair key of the two long-term device keys, through HKDF-SHA256. Records: XChaCha20-Poly1305, counter nonce,
 * session id in the associated data.
 *
 * Signalling messages (carried as PAYLOAD_SIGNAL inside UME1 packets, by the hub inbox or the local mesh):
 *   OFFER  0x01 | sid[16] | ephPk[32] | caps[4] | descriptors (var16)      caps bit 0 = relayed attempt
 *   ANSWER 0x02 | sid[16] | ephPk[32] | caps[4] | descriptors (var16)
 *   EXTRA  0x03 | sid[16] | caps[4] | descriptors (var16)   further paths later (relay fallback, network change)
 *   BYE    0x04 | sid[16]
 */
import { Reader, UmeshFormatError, Writer, concat, ctEqual, toHex, utf8 } from './bytes';
import { aeadOpen, aeadSeal, counterNonce, dh, dhPublicKey, hkdf, randomBytes } from './crypto';
import type { Contact, DeviceIdentity } from './identity';
import { ReplayWindow } from './seen';

export const SIG_OFFER = 0x01;
export const SIG_ANSWER = 0x02;
export const SIG_EXTRA = 0x03;
export const SIG_BYE = 0x04;

export interface SignalMessage {
  type: number;
  sid: string;
  ephPk: Uint8Array | null;
  caps: number;
  descriptors: Uint8Array;
}

export function encodeSignal(m: { type: number; sid: Uint8Array; ephPk?: Uint8Array; caps?: number; descriptors?: Uint8Array }): Uint8Array {
  const w = new Writer().u8(m.type).fixed(m.sid, 16);
  if (m.type === SIG_OFFER || m.type === SIG_ANSWER) w.fixed(m.ephPk ?? new Uint8Array(0), 32);
  if (m.type !== SIG_BYE) w.u32((m.caps ?? 0) >>> 0).var16(m.descriptors ?? new Uint8Array(0));
  return w.done();
}

export function decodeSignal(bytes: Uint8Array): SignalMessage | null {
  try {
    const r = new Reader(bytes);
    const type = r.u8();
    if (type < SIG_OFFER || type > SIG_BYE) return null;
    const sid = toHex(r.bytes(16));
    let ephPk: Uint8Array | null = null;
    let caps = 0;
    if (type === SIG_OFFER || type === SIG_ANSWER) ephPk = r.bytes(32);
    if (type !== SIG_BYE) caps = r.u32();
    const descriptors = type === SIG_BYE ? new Uint8Array(0) : r.var16();
    r.end();
    return { type, sid, ephPk, caps, descriptors };
  } catch (e) {
    if (e instanceof UmeshFormatError) return null;
    throw e;
  }
}

// ---- record types (inside the seal)
const R_DATA = 0x01;
const R_CHALLENGE = 0x02;
const R_RESPONSE = 0x03;
const R_PREFER = 0x04;
const R_PING = 0x05;
const R_CLOSE = 0x06;
const FRAME = 0x30;

export const STREAM_CONTROL = 1;
export const STREAM_REALTIME = 2;
export const STREAM_BULK = 3;

export type PathKind = 'local' | 'direct' | 'relayed';

export interface PathInfo {
  id: string;
  kind: PathKind;
  /** Provider that carries a relayed path ("cloudflare", "oracle", …); '' for local and direct. */
  provider: string;
  metered: boolean;
  validated: boolean;
  rttMs: number | null;
  bytesSent: number;
  bytesReceived: number;
  lastHeardMs: number;
  addedMs: number;
}

interface PathState extends PathInfo {
  send: (frame: Uint8Array) => void;
  challenge: Uint8Array | null;
  challengeSentMs: number;
  challengeTries: number;
}

export interface SessionEvents {
  onData?: (stream: number, payload: Uint8Array, pathId: string) => void;
  onPathValidated?: (path: PathInfo) => void;
  onActivePath?: (pathId: string | null, reason: string) => void;
  onClosed?: (reason: string) => void;
}

export const SESSION = {
  challengeRetryMs: 2_000,
  challengeMaxTries: 5,
  /** A validated path that stays silent this long is no longer trusted for sending. */
  pathIdleMs: 30_000,
  keepaliveMs: 10_000,
  maxPaths: 6,
} as const;

export interface EphemeralKey {
  priv: Uint8Array;
  pk: Uint8Array;
}
export function newEphemeral(): EphemeralKey {
  const priv = randomBytes(32);
  return { priv, pk: dhPublicKey(priv) };
}
export function newSessionId(): Uint8Array {
  return randomBytes(16);
}

export class MeshSession {
  readonly sid: string;
  readonly peer: Contact;
  readonly role: 'offerer' | 'answerer';
  private readonly sidBytes: Uint8Array;
  private readonly sendKey: Uint8Array;
  private readonly recvKey: Uint8Array;
  private readonly now: () => number;
  private readonly ev: SessionEvents;
  private counter = 0;
  private readonly window = new ReplayWindow(2048);
  private paths = new Map<string, PathState>();
  private active: string | null = null;
  /** Path the peer asked us to use (it sent PREFER on it). */
  private peerPrefers: string | null = null;
  private highestPrefer = -1;
  private lastSentMs = 0;
  private closed = false;

  constructor(o: {
    identity: DeviceIdentity;
    peer: Contact;
    role: 'offerer' | 'answerer';
    sid: Uint8Array;
    myEphemeral: EphemeralKey;
    peerEphPk: Uint8Array;
    now: () => number;
    events?: SessionEvents;
  }) {
    this.sidBytes = o.sid;
    this.sid = toHex(o.sid);
    this.peer = o.peer;
    this.role = o.role;
    this.now = o.now;
    this.ev = o.events ?? {};
    const offerEph = o.role === 'offerer' ? o.myEphemeral.pk : o.peerEphPk;
    const answerEph = o.role === 'offerer' ? o.peerEphPk : o.myEphemeral.pk;
    if (ctEqual(offerEph, answerEph)) throw new UmeshFormatError('reflected ephemeral key');
    const ikm = concat(dh(o.myEphemeral.priv, o.peerEphPk), o.identity.pairKey(o.peer.dhPk));
    const okm = hkdf(ikm, o.sid, concat(utf8('umesh-session-v1'), offerEph, answerEph), 64);
    const o2a = okm.subarray(0, 32);
    const a2o = okm.subarray(32, 64);
    this.sendKey = o.role === 'offerer' ? o2a : a2o;
    this.recvKey = o.role === 'offerer' ? a2o : o2a;
  }

  // ----------------------------------------------------------------- records
  private seal(type: number, body: Uint8Array): Uint8Array {
    const counter = this.counter++;
    const head = new Writer().u8(FRAME).u48(counter).done();
    return concat(head, aeadSeal(this.sendKey, counterNonce(counter), concat(Uint8Array.of(type), body), concat(head, this.sidBytes)));
  }

  private transmit(p: PathState, type: number, body: Uint8Array): boolean {
    const frame = this.seal(type, body);
    try {
      p.send(frame);
    } catch {
      return false;
    }
    p.bytesSent += frame.length;
    this.lastSentMs = this.now();
    return true;
  }

  // ----------------------------------------------------------------- paths
  /** Registers a network path. It is challenged at once and used for sending only after the peer answers on it. */
  addPath(id: string, kind: PathKind, send: (frame: Uint8Array) => void, o: { provider?: string; metered?: boolean } = {}): boolean {
    if (this.closed || this.paths.has(id) || this.paths.size >= SESSION.maxPaths) return false;
    const t = this.now();
    this.paths.set(id, {
      id, kind, provider: o.provider ?? '', metered: o.metered === true, validated: false, rttMs: null, bytesSent: 0, bytesReceived: 0, lastHeardMs: 0, addedMs: t,
      send, challenge: null, challengeSentMs: 0, challengeTries: 0,
    });
    this.challengePath(id);
    return true;
  }

  removePath(id: string, reason = 'removed'): void {
    if (!this.paths.delete(id)) return;
    if (this.peerPrefers === id) this.peerPrefers = null;
    if (this.active === id) {
      this.active = null;
      this.reselect(reason);
    }
  }

  private challengePath(id: string): void {
    const p = this.paths.get(id);
    if (!p || this.closed) return;
    p.challenge = randomBytes(8);
    p.challengeSentMs = this.now();
    p.challengeTries += 1;
    this.transmit(p, R_CHALLENGE, p.challenge);
  }

  pathList(): PathInfo[] {
    return Array.from(this.paths.values()).map((p) => ({
      id: p.id, kind: p.kind, provider: p.provider, metered: p.metered, validated: p.validated, rttMs: p.rttMs, bytesSent: p.bytesSent, bytesReceived: p.bytesReceived,
      lastHeardMs: p.lastHeardMs, addedMs: p.addedMs,
    }));
  }

  get activePath(): string | null {
    return this.active;
  }

  /** Moves sending to a validated path and tells the peer to answer there. Returns false if the path is not usable. */
  setActivePath(id: string, reason = 'selected'): boolean {
    const p = this.paths.get(id);
    if (!p || !p.validated || this.closed) return false;
    if (this.active === id) return true;
    this.active = id;
    this.transmit(p, R_PREFER, new Uint8Array(0));
    if (this.ev.onActivePath) this.ev.onActivePath(id, reason);
    return true;
  }

  /** Fallback choice when the active path disappears: direct before local-radio before relayed, then lowest delay. */
  private reselect(reason: string): void {
    const rank = (k: PathKind): number => (k === 'direct' ? 0 : k === 'local' ? 1 : 2);
    const best = Array.from(this.paths.values())
      .filter((p) => p.validated)
      .sort((a, b) => rank(a.kind) - rank(b.kind) || (a.rttMs ?? 1e9) - (b.rttMs ?? 1e9))[0];
    if (best) this.setActivePath(best.id, reason);
    else if (this.ev.onActivePath) this.ev.onActivePath(null, reason);
  }

  // ----------------------------------------------------------------- sending
  /** Sends application data. Returns false when no validated path exists (the caller queues or reports). */
  send(stream: number, payload: Uint8Array, viaPath?: string): boolean {
    if (this.closed) return false;
    const p = this.paths.get(viaPath ?? this.active ?? '');
    if (!p || !p.validated) return false;
    return this.transmit(p, R_DATA, concat(Uint8Array.of(stream), payload));
  }

  // ----------------------------------------------------------------- receiving
  /** Bytes from a path. Unauthentic, replayed or malformed input is ignored. */
  onPathData(pathId: string, frame: Uint8Array): void {
    const p = this.paths.get(pathId);
    if (!p || this.closed || frame.length < 7 + 17 || frame[0] !== FRAME) return;
    const head = frame.subarray(0, 7);
    const counter = new Reader(head.subarray(1)).u48();
    if (!this.window.check(counter)) return;
    const pt = aeadOpen(this.recvKey, counterNonce(counter), frame.subarray(7), concat(head, this.sidBytes));
    if (!pt || !this.window.accept(counter)) return;
    const t = this.now();
    p.bytesReceived += frame.length;
    p.lastHeardMs = t;
    const type = pt[0]!;
    const body = pt.subarray(1);
    if (type === R_DATA) {
      if (body.length >= 1 && this.ev.onData) this.ev.onData(body[0]!, body.subarray(1), pathId);
    } else if (type === R_CHALLENGE) {
      if (body.length === 8) this.transmit(p, R_RESPONSE, body); // answered on the path it came from
    } else if (type === R_RESPONSE) {
      if (p.challenge && body.length === 8 && ctEqual(body, p.challenge)) {
        p.rttMs = p.rttMs === null ? t - p.challengeSentMs : Math.round(p.rttMs * 0.7 + (t - p.challengeSentMs) * 0.3);
        p.challenge = null;
        p.challengeTries = 0;
        const first = !p.validated;
        p.validated = true;
        if (first && this.ev.onPathValidated) this.ev.onPathValidated(this.pathList().find((x) => x.id === pathId)!);
        if (first && this.active === null) this.reselect('first_path');
      }
    } else if (type === R_PREFER) {
      // Only the newest PREFER counts (records may arrive out of order across paths).
      if (counter > this.highestPrefer) {
        this.highestPrefer = counter;
        this.peerPrefers = pathId;
      }
    } else if (type === R_CLOSE) {
      this.shutdown('peer_closed', false);
    }
  }

  /** Path the peer currently wants traffic on (diagnostics; our own sending follows `activePath`). */
  get peerPreferredPath(): string | null {
    return this.peerPrefers;
  }

  // ----------------------------------------------------------------- time
  tick(): void {
    if (this.closed) return;
    const t = this.now();
    for (const p of this.paths.values()) {
      if (p.challenge && t - p.challengeSentMs >= SESSION.challengeRetryMs) {
        if (p.challengeTries >= SESSION.challengeMaxTries) {
          // The path does not answer: it is not usable. A validated path that went quiet loses its status.
          const wasActive = this.active === p.id;
          p.challenge = null;
          p.challengeTries = 0;
          if (p.validated) {
            p.validated = false;
            if (wasActive) {
              this.active = null;
              this.reselect('path_lost');
            }
          }
        } else {
          this.challengePath(p.id);
        }
      } else if (!p.challenge && p.validated && t - Math.max(p.lastHeardMs, p.challengeSentMs) >= SESSION.keepaliveMs) {
        // Re-probe quiet paths: keeps NAT bindings open and measures delay for path selection.
        this.challengePath(p.id);
      } else if (!p.challenge && !p.validated && t - p.challengeSentMs >= SESSION.pathIdleMs) {
        this.challengePath(p.id);
      }
    }
    const a = this.active ? this.paths.get(this.active) : undefined;
    if (a && t - this.lastSentMs >= SESSION.keepaliveMs) this.transmit(a, R_PING, new Uint8Array(0));
  }

  close(reason = 'closed'): void {
    this.shutdown(reason, true);
  }

  private shutdown(reason: string, tellPeer: boolean): void {
    if (this.closed) return;
    if (tellPeer) for (const p of this.paths.values()) if (p.validated) this.transmit(p, R_CLOSE, new Uint8Array(0));
    this.closed = true;
    this.paths.clear();
    this.active = null;
    if (this.ev.onClosed) this.ev.onClosed(reason);
  }

  get isClosed(): boolean {
    return this.closed;
  }
}
