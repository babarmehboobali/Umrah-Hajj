/**
 * 01B (B3) friend-to-friend call channel. Lets two FRIENDS call each other without sharing a group.
 *
 * Signalling path:
 *  - invite (+ fresh call key) → the friend channel (Double-Ratchet sealed, authenticated, forward-secret);
 *  - everything after the invite (ring, accept, decline, busy, alive, end, cancel, audio) → the fast native "live"
 *    channel, protected per call with friendCallCrypto (XChaCha20-Poly1305, per-direction keys, replay window).
 * The call state machine stays the shared, tested CallProtocol reducer (CallEngine); this module only moves frames and
 * proves who they are from. Dependencies are injected so it stays unit-testable and free of import cycles.
 */
import type { CallAudioBody, CallSignalBody } from '@/mesh/CallProtocol';
import { CALL_TERMINAL_WINDOW_MS, isCallAudioBody, isCallSignalBody } from '@/mesh/CallProtocol';
import { privateTransmissionBlocked } from '@/engines/PrivateTransmissionAuthority';
import { fromBase64, toBase64 } from '@/crypto/bytes';
import {
  FC_INVITE_MAX_AGE_MS,
  FC_KEY_BYTES,
  FC_NONCE_BYTES,
  ReplayWindow,
  deriveCallKeys,
  frameAad,
  isFriendCallWire,
  openCallFrame,
  sealCallFrame,
  type CallKeys,
  type FriendCallWire,
} from './friendCallCrypto';

/** The invite as carried inside the friend channel (v3 payload `{ k: 'call', ... }`). */
export interface FriendCallInvite {
  k: 'call';
  cid: string;
  /** base64 32-byte call key */
  key: string;
  at: number;
}

export function isFriendCallInvite(v: unknown): v is FriendCallInvite {
  if (!v || typeof v !== 'object') return false;
  const p = v as Record<string, unknown>;
  return p.k === 'call' && typeof p.cid === 'string' && /^[a-z0-9]{4,40}$/i.test(p.cid) && typeof p.key === 'string' && p.key.length <= 64 && typeof p.at === 'number' && Number.isFinite(p.at);
}

export interface FriendCallDeps {
  /** Broadcast a protected frame on the native fast "live" channel; returns links. */
  sendLive: (wire: FriendCallWire, stillAuthorized: () => boolean) => Promise<number>;
  myUserId: () => string;
  selfMemberId: () => number;
  peerAllowed: (userId: string, memberId: number) => boolean;
  /** Hand an authenticated body to the call engine (CallEngine.accept). */
  deliver: (fromMemberId: number, body: CallSignalBody | CallAudioBody) => boolean;
  random: (n: number) => Uint8Array;
  now: () => number;
}

export interface FriendCallRouteBinding {
  readonly userId: string;
  readonly peerMemberId: number;
}

interface Entry extends FriendCallRouteBinding {
  routeBinding: FriendCallRouteBinding;
  userId: string;
  peerMemberId: number;
  me: string;
  callKey: Uint8Array;
  keys: CallKeys;
  txSeq: number;
  replay: ReplayWindow;
  lastAt: number;
  releaseTimer?: ReturnType<typeof setTimeout>;
}

const IDLE_GC_MS = 3 * 60_000;
const MAX_CALLS = 8;

export class FriendCallChannel {
  private deps: FriendCallDeps | null = null;
  /** Set by the friend-chat module (it owns the forward-secret sessions); late-bound to avoid an import cycle. */
  private sendInvite: ((userId: string, invite: FriendCallInvite, stillAuthorized: () => boolean) => Promise<boolean>) | null = null;
  private calls = new Map<string, Entry>();

  private protectedStorageReady(): boolean {
    return !privateTransmissionBlocked();
  }

  configure(deps: FriendCallDeps): void {
    this.deps = deps;
  }

  setInviteSender(fn: (userId: string, invite: FriendCallInvite, stillAuthorized: () => boolean) => Promise<boolean>): void {
    this.sendInvite = fn;
  }

  owns(cid: string | null | undefined): boolean {
    return !!cid && this.calls.has(cid);
  }

  binding(cid: string, peerMemberId: number): FriendCallRouteBinding | null {
    const entry = this.calls.get(cid);
    return entry?.peerMemberId === peerMemberId && entry.me === this.deps?.myUserId() &&
      this.deps?.peerAllowed(entry.userId, peerMemberId)
      ? entry.routeBinding : null;
  }

  /** Caller side: register a new outgoing friend call before the engine dials. */
  registerOutgoing(cid: string, userId: string, peerMemberId: number): boolean {
    const d = this.deps;
    if (!d || !this.protectedStorageReady() || this.calls.has(cid) || !d.peerAllowed(userId, peerMemberId)) return false;
    this.gc(d.now());
    const me = d.myUserId();
    if (!me || me === userId) return false;
    const callKey = d.random(FC_KEY_BYTES);
    this.calls.set(cid, { routeBinding: { userId, peerMemberId }, userId, peerMemberId, me, callKey, keys: deriveCallKeys(callKey, cid, me, userId, true), txSeq: 0, replay: new ReplayWindow(), lastAt: d.now() });
    return true;
  }

  /** Called by the call engine transport for every outgoing body of a friend call. */
  async send(body: CallSignalBody | CallAudioBody, binding: FriendCallRouteBinding, authorize: () => boolean = () => true): Promise<number> {
    const d = this.deps;
    const e = this.calls.get(body.cid);
    const terminal = body.k === 'call' && (body.t === 'end' || body.t === 'cancel');
    if (!d || !e) return 0;
    const stillAuthorized = () => authorize() && this.binding(body.cid, body.to) === binding &&
      (terminal || this.protectedStorageReady());
    if (!stillAuthorized()) return 0;
    e.lastAt = d.now();
    if (body.k === 'call' && body.t === 'invite') {
      if (!this.sendInvite) return 0;
      const ok = await this.sendInvite(e.userId, { k: 'call', cid: body.cid, key: toBase64(e.callKey), at: d.now() }, stillAuthorized);
      return ok ? 1 : 0;
    }
    const seq = e.txSeq++;
    const nonce = d.random(FC_NONCE_BYTES);
    const pt = new TextEncoder().encode(JSON.stringify(body));
    const ct = sealCallFrame(e.keys.tx, nonce, frameAad(body.cid, e.me, e.userId, seq), pt);
    return d.sendLive({ fc: 1, c: body.cid, s: seq, n: toBase64(nonce), x: toBase64(ct) }, stillAuthorized);
  }

  /**
   * Callee side: an authenticated invite from a friend (already opened by the friend channel, so `userId` is proven).
   * Re-sent invites of the same call are ignored. Stale invites (old outbox re-sends) are ignored.
   */
  onInvite(userId: string, peerMemberId: number, inv: FriendCallInvite, peerName: string): boolean {
    const d = this.deps;
    if (!d || !this.protectedStorageReady() || !d.peerAllowed(userId, peerMemberId)) return false;
    const now = d.now();
    if (Math.abs(now - inv.at) > FC_INVITE_MAX_AGE_MS) return false;
    if (this.calls.has(inv.cid)) return this.binding(inv.cid, peerMemberId)?.userId === userId;
    let key: Uint8Array;
    try {
      key = fromBase64(inv.key);
    } catch {
      return false;
    }
    if (key.length !== FC_KEY_BYTES) return false;
    this.gc(now);
    const me = d.myUserId();
    if (!me || me === userId) return false;
    this.calls.set(inv.cid, { routeBinding: { userId, peerMemberId }, userId, peerMemberId, me, callKey: key, keys: deriveCallKeys(key, inv.cid, me, userId, false), txSeq: 0, replay: new ReplayWindow(), lastAt: now });
    // The name shown is OUR contact name for this friend, never a name chosen by the sender.
    const body: CallSignalBody = { k: 'call', t: 'invite', cid: inv.cid, to: d.selfMemberId(), n: peerName.slice(0, 40), at: inv.at };
    d.deliver(peerMemberId, body);
    return true;
  }

  /** A frame from the native live channel. Returns true when it was a friend-call frame (handled or dropped). */
  onLive(raw: unknown): boolean {
    if (!isFriendCallWire(raw)) return false;
    const d = this.deps;
    const e = this.calls.get(raw.c);
    if (!d || !e || this.binding(raw.c, e.peerMemberId) !== e.routeBinding) return true;
    if (!e.replay.check(raw.s)) return true;
    let nonce: Uint8Array;
    let ct: Uint8Array;
    try {
      nonce = fromBase64(raw.n);
      ct = fromBase64(raw.x);
    } catch {
      return true;
    }
    const pt = openCallFrame(e.keys.rx, nonce, frameAad(raw.c, e.userId, e.me, raw.s), ct);
    if (!pt) return true;
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder().decode(pt));
    } catch {
      return true;
    }
    if (!body || typeof body !== 'object' || (body as { cid?: unknown }).cid !== raw.c) return true;
    // Authenticated for THIS recipient by the key and AAD: address it to us in the engine's numbering.
    const addressed = { ...(body as object), to: d.selfMemberId() };
    if (!isCallSignalBody(addressed) && !isCallAudioBody(addressed)) return true;
    // An invite never travels on the live channel (it carries the key on the friend channel).
    if (addressed.k === 'call' && addressed.t === 'invite') return true;
    e.replay.commit(raw.s);
    if (!this.protectedStorageReady() &&
        (addressed.k !== 'call' || (addressed.t !== 'end' && addressed.t !== 'cancel'))) return true;
    e.lastAt = d.now();
    d.deliver(e.peerMemberId, addressed);
    return true;
  }

  /** Friend user id of a registered call (for capability / UI checks). */
  friendOf(cid: string | null | undefined): string | null {
    return (cid && this.calls.get(cid)?.userId) || null;
  }

  /** Keep the key briefly so delayed ring/accept messages and terminal retries stay on the friend channel. */
  finish(cid: string): void {
    const entry = this.calls.get(cid);
    if (!entry || entry.releaseTimer !== undefined) return;
    entry.releaseTimer = setTimeout(() => {
      if (this.calls.get(cid) === entry) this.forget(cid);
    }, CALL_TERMINAL_WINDOW_MS);
  }

  forget(cid: string): void {
    const timer = this.calls.get(cid)?.releaseTimer;
    if (timer !== undefined) clearTimeout(timer);
    this.calls.delete(cid);
  }

  private gc(now: number): void {
    for (const [cid, e] of this.calls) if (now - e.lastAt > IDLE_GC_MS) this.forget(cid);
    while (this.calls.size >= MAX_CALLS) {
      const oldest = [...this.calls.entries()].sort((a, b) => a[1].lastAt - b[1].lastAt)[0];
      if (!oldest) break;
      this.forget(oldest[0]);
    }
  }
}

export const friendCallChannel = new FriendCallChannel();
