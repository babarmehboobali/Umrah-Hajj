/**
 * v11.3.0 direct in-app voice call — PURE protocol + state machine (unit-tested in __tests__/callProtocol.test.ts).
 *
 * Honest description: a call streams short Opus segments both ways over the same fast "live" side-channel as the
 * live walkie (Nearby / Wi-Fi Direct / LAN / Multipeer — never BLE GATT). Each side hears the other roughly
 * 1 s late ("near-live"); both can speak at once. Frames are sealed with the group key and addressed to one
 * member; other members' phones drop them. Nothing is relayed or stored.
 */

export const CALL_RING_TIMEOUT_MS = 35_000;
/** No audio/keep-alive from the other side for this long during a call = link lost. */
export const CALL_LINK_DROP_MS = 9_000;
/** Keep-alive while connected (also sent when muted / silent). */
export const CALL_KEEPALIVE_MS = 2_500;
/** Re-send the invite while ringing (fast links can drop single frames). */
export const CALL_INVITE_RESEND_MS = 3_000;
/** Retry small terminal signals until the remote engine acknowledges them. */
export const CALL_TERMINAL_RETRY_DELAYS_MS = [250, 750, 1_500] as const;
/** A delayed invite or response can arrive after the immediate retry burst. */
export const CALL_TERMINAL_WINDOW_MS = 45_000;
export const CALL_SEGMENT_MS = 600;
/** Playback backlog cap (segments) so delay never grows during a long call. */
export const CALL_MAX_BACKLOG = 3;
export const CALL_MAX_SEQ = 1_000_000;

export type CallSignalType = 'invite' | 'accept' | 'decline' | 'busy' | 'end' | 'cancel' | 'alive' | 'ring' | 'terminal_ack';

export interface CallSignalBody {
  k: 'call';
  t: CallSignalType;
  /** call id */
  cid: string;
  /** callee / addressed member */
  to: number;
  /** caller display name */
  n?: string;
  at: number;
}

export interface CallAudioBody {
  k: 'calla';
  cid: string;
  to: number;
  seq: number;
  op: string;
  at: number;
}

const SIGNALS: ReadonlySet<string> = new Set(['invite', 'accept', 'decline', 'busy', 'end', 'cancel', 'alive', 'ring', 'terminal_ack']);

function okCid(v: unknown): v is string {
  return typeof v === 'string' && v.length >= 4 && v.length <= 40 && /^[a-z0-9]+$/i.test(v);
}
function okId(v: unknown): v is number {
  return typeof v === 'number' && Number.isInteger(v) && v > 0 && v < 2 ** 31;
}

export function isCallSignalBody(raw: unknown): raw is CallSignalBody {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Record<string, unknown>;
  return (
    b.k === 'call' &&
    typeof b.t === 'string' &&
    SIGNALS.has(b.t) &&
    okCid(b.cid) &&
    okId(b.to) &&
    typeof b.at === 'number' &&
    Number.isFinite(b.at) &&
    (b.n === undefined || (typeof b.n === 'string' && b.n.length <= 60))
  );
}

export function isCallAudioBody(raw: unknown): raw is CallAudioBody {
  if (!raw || typeof raw !== 'object') return false;
  const b = raw as Record<string, unknown>;
  return (
    b.k === 'calla' &&
    okCid(b.cid) &&
    okId(b.to) &&
    typeof b.seq === 'number' &&
    Number.isInteger(b.seq) &&
    b.seq >= 0 &&
    b.seq <= CALL_MAX_SEQ &&
    typeof b.op === 'string' &&
    b.op.length > 0 &&
    b.op.length <= 12_000 &&
    typeof b.at === 'number' &&
    Number.isFinite(b.at)
  );
}

export function newCallId(rand: () => number = Math.random): string {
  return `c${Date.now().toString(36)}${Math.floor(rand() * 0xffffff).toString(36)}`;
}

// ------------------------------------------------------------------------------------------- state machine
export type CallPhase = 'idle' | 'calling' | 'ringing' | 'active' | 'ended';
export type CallEndReason =
  | 'hangup'
  | 'remote_hangup'
  | 'declined'
  | 'busy'
  | 'no_answer'
  | 'missed'
  | 'cancelled'
  | 'link_lost'
  | 'rejected_local';

export interface CallState {
  phase: CallPhase;
  cid: string | null;
  peerId: number | null;
  peerName: string;
  direction: 'out' | 'in' | null;
  startedMs: number;
  connectedMs: number;
  lastHeardMs: number;
  endReason: CallEndReason | null;
  remoteRinging?: boolean;
}

export const IDLE_CALL: CallState = {
  phase: 'idle',
  cid: null,
  peerId: null,
  peerName: '',
  direction: null,
  startedMs: 0,
  connectedMs: 0,
  lastHeardMs: 0,
  endReason: null,
};

export type CallEvent =
  | { type: 'dial'; cid: string; peerId: number; peerName: string; now: number }
  | { type: 'signal'; from: number; body: CallSignalBody; selfId: number; now: number }
  | { type: 'audio'; from: number; cid: string; now: number }
  | { type: 'accept'; now: number }
  | { type: 'decline'; now: number }
  | { type: 'hangup'; now: number }
  | { type: 'tick'; now: number }
  | { type: 'reset' };

export type CallEffect =
  | { kind: 'send'; t: CallSignalType; cid: string; to: number }
  | { kind: 'startAudio' }
  | { kind: 'stopAudio' }
  | { kind: 'startRing' }
  | { kind: 'stopRing' }
  /** Write a call note into the 1:1 chat ("Missed call", "No answer", "Call · 3:12"). */
  | { kind: 'log'; peerId: number; peerName: string; reason: CallEndReason; durationSec: number; direction: 'out' | 'in' };

export interface CallStep {
  state: CallState;
  effects: CallEffect[];
}

function end(s: CallState, reason: CallEndReason, now: number, extra: CallEffect[] = []): CallStep {
  const effects: CallEffect[] = [...extra];
  if (s.phase === 'active') effects.push({ kind: 'stopAudio' });
  if (s.phase === 'ringing') effects.push({ kind: 'stopRing' });
  if (s.peerId !== null && s.direction)
    effects.push({
      kind: 'log',
      peerId: s.peerId,
      peerName: s.peerName,
      reason,
      durationSec: s.phase === 'active' && s.connectedMs > 0 ? Math.max(0, Math.round((now - s.connectedMs) / 1000)) : 0,
      direction: s.direction,
    });
  return { state: { ...s, phase: 'ended', endReason: reason }, effects };
}

const busy = (s: CallState) => s.phase === 'calling' || s.phase === 'ringing' || s.phase === 'active';

export function callReducer(s: CallState, ev: CallEvent): CallStep {
  switch (ev.type) {
    case 'reset':
      return { state: IDLE_CALL, effects: [] };

    case 'dial': {
      if (busy(s)) return { state: s, effects: [] };
      const next: CallState = {
        ...IDLE_CALL,
        phase: 'calling',
        cid: ev.cid,
        peerId: ev.peerId,
        peerName: ev.peerName,
        direction: 'out',
        startedMs: ev.now,
        lastHeardMs: ev.now,
      };
      return { state: next, effects: [{ kind: 'send', t: 'invite', cid: ev.cid, to: ev.peerId }] };
    }

    case 'signal': {
      const b = ev.body;
      if (b.to !== ev.selfId) return { state: s, effects: [] }; // not for me
      if (b.t === 'invite') {
        if (s.cid === b.cid) return { state: s, effects: [] }; // re-sent invite
        if (busy(s)) return { state: s, effects: [{ kind: 'send', t: 'busy', cid: b.cid, to: ev.from }] };
        const next: CallState = {
          ...IDLE_CALL,
          phase: 'ringing',
          cid: b.cid,
          peerId: ev.from,
          peerName: (b.n ?? '').trim() || `#${ev.from}`,
          direction: 'in',
          startedMs: ev.now,
          lastHeardMs: ev.now,
        };
        return { state: next, effects: [{ kind: 'startRing' }, { kind: 'send', t: 'ring', cid: b.cid, to: ev.from }] };
      }
      // Everything else must belong to the current call and come from its peer.
      if (b.cid !== s.cid || ev.from !== s.peerId || !busy(s)) return { state: s, effects: [] };
      if (b.t === 'terminal_ack') return { state: s, effects: [] };
      const heard = { ...s, lastHeardMs: ev.now };
      switch (b.t) {
        case 'accept':
          if (s.phase !== 'calling') return { state: heard, effects: [] };
          return { state: { ...heard, phase: 'active', connectedMs: ev.now }, effects: [{ kind: 'startAudio' }] };
        case 'decline':
          return s.phase === 'calling' ? end(heard, 'declined', ev.now) : { state: heard, effects: [] };
        case 'busy':
          return s.phase === 'calling' ? end(heard, 'busy', ev.now) : { state: heard, effects: [] };
        case 'cancel':
        case 'end':
          // The callee can answer before the caller receives the accept.
          return end(heard, s.phase === 'ringing' ? 'missed' : 'remote_hangup', ev.now);
        case 'ring':
          return s.phase === 'calling' ? { state: { ...heard, remoteRinging: true }, effects: [] } : { state: heard, effects: [] };
        case 'alive':
        default:
          // A keep-alive from the callee means it answered even if the accept frame was lost.
          if (s.phase === 'calling') return { state: { ...heard, phase: 'active', connectedMs: ev.now }, effects: [{ kind: 'startAudio' }] };
          return { state: heard, effects: [] };
      }
    }

    case 'audio':
      if (ev.cid !== s.cid || ev.from !== s.peerId) return { state: s, effects: [] };
      // Audio before the accept frame (lost accept): the callee answered.
      if (s.phase === 'calling') return { state: { ...s, phase: 'active', connectedMs: ev.now, lastHeardMs: ev.now }, effects: [{ kind: 'startAudio' }] };
      if (s.phase !== 'active') return { state: s, effects: [] };
      return { state: { ...s, lastHeardMs: ev.now }, effects: [] };

    case 'accept':
      if (s.phase !== 'ringing' || s.cid === null || s.peerId === null) return { state: s, effects: [] };
      return {
        state: { ...s, phase: 'active', connectedMs: ev.now, lastHeardMs: ev.now },
        effects: [{ kind: 'stopRing' }, { kind: 'send', t: 'accept', cid: s.cid, to: s.peerId }, { kind: 'startAudio' }],
      };

    case 'decline':
      if (s.phase !== 'ringing' || s.cid === null || s.peerId === null) return { state: s, effects: [] };
      return end(s, 'rejected_local', ev.now, [{ kind: 'send', t: 'decline', cid: s.cid, to: s.peerId }]);

    case 'hangup':
      if (s.cid === null || s.peerId === null) return { state: s, effects: [] };
      if (s.phase === 'calling') return end(s, 'cancelled', ev.now, [{ kind: 'send', t: 'cancel', cid: s.cid, to: s.peerId }]);
      if (s.phase === 'active') return end(s, 'hangup', ev.now, [{ kind: 'send', t: 'end', cid: s.cid, to: s.peerId }]);
      if (s.phase === 'ringing') return end(s, 'rejected_local', ev.now, [{ kind: 'send', t: 'decline', cid: s.cid, to: s.peerId }]);
      return { state: s, effects: [] };

    case 'tick': {
      if ((s.phase === 'calling' || s.phase === 'ringing') && ev.now - s.startedMs >= CALL_RING_TIMEOUT_MS) {
        if (s.phase === 'calling') return end(s, 'no_answer', ev.now, [{ kind: 'send', t: 'cancel', cid: s.cid!, to: s.peerId! }]);
        return end(s, 'missed', ev.now);
      }
      if (s.phase === 'active' && ev.now - s.lastHeardMs >= CALL_LINK_DROP_MS) {
        return end(s, 'link_lost', ev.now, [{ kind: 'send', t: 'end', cid: s.cid!, to: s.peerId! }]);
      }
      return { state: s, effects: [] };
    }
  }
}

/**
 * Port of RoamMesh 5.1 (ChatGPT 5.1 candidate, reviewed and kept there): a malformed (NaN, negative) or FUTURE "last
 * heard" time is not evidence that the peer is in range. Before, `now - last > 30 s` was false for NaN and for any
 * future time, so such a value offered an in-app call that could never connect.
 */
export function validCallHearing(now: number, last: number): boolean {
  return Number.isFinite(now) && Number.isFinite(last) && last >= 0 && last <= now && now - last <= 30_000;
}

/** Which option(s) the Call button offers right now. */
export type CallOptions = { inApp: 'ok' | 'ble_only' | 'out_of_range' | 'unavailable'; phone: string | null };

export function callOptions(input: {
  peer: { transport?: string; lastHeardMs: number } | undefined;
  now: number;
  fastTransports: ReadonlySet<string>;
  nativeAvailable: boolean;
  sharedPhone: string | null | undefined;
  hasCellular: boolean;
}): CallOptions {
  const phone = input.sharedPhone && input.hasCellular ? input.sharedPhone : null;
  if (!input.nativeAvailable) return { inApp: 'unavailable', phone };
  const p = input.peer;
  if (!p || !validCallHearing(input.now, p.lastHeardMs)) return { inApp: 'out_of_range', phone };
  if (!p.transport || !input.fastTransports.has(p.transport)) return { inApp: 'ble_only', phone };
  return { inApp: 'ok', phone };
}

export type FriendCallDecision = 'ok' | 'not_live' | 'no_shared_group' | 'ble_only' | 'unavailable';
/** 01B: which channel carries the call when the decision is 'ok'. */
export type FriendCallRoute = 'friend' | 'group';
export interface FriendCallInput {
  link: 'live' | 'recent' | 'offline';
  groupPeer: { transport?: string; lastHeardMs: number } | undefined;
  now: number;
  fastTransports: ReadonlySet<string>;
  nativeAvailable: boolean;
  /**
   * 01B (B3): the friend-to-friend call channel. `friendCallCapable` = the friend advertised it and a forward-secret
   * session can carry the invite; `friendTransport` / `friendDirect` = how the friend was last heard (FriendLive).
   * A relayed hearing never counts: call audio is not relayed.
   */
  friendCallCapable?: boolean;
  friendTransport?: string;
  friendDirect?: boolean;
  requirePrivate?: boolean;
}
export function friendCallPlan(input: FriendCallInput): { decision: FriendCallDecision; route: FriendCallRoute | null } {
  if (!input.nativeAvailable) return { decision: 'unavailable', route: null };
  if (input.link !== 'live') return { decision: 'not_live', route: null };
  const friendFast = input.friendDirect === true && !!input.friendTransport && input.fastTransports.has(input.friendTransport);
  if (input.friendCallCapable && friendFast) return { decision: 'ok', route: 'friend' };
  if (input.requirePrivate) return { decision: input.friendCallCapable ? 'ble_only' : 'unavailable', route: null };
  const p = input.groupPeer;
  const groupFresh = !!p && validCallHearing(input.now,p.lastHeardMs);
  if (groupFresh && p!.transport && input.fastTransports.has(p!.transport)) return { decision: 'ok', route: 'group' };
  // Live, but no channel that can carry a call right now: say WHY before the tap (header + button use this too).
  if (!input.friendCallCapable && !groupFresh) return { decision: 'no_shared_group', route: null };
  return { decision: 'ble_only', route: null };
}
export function friendCallDecision(input: FriendCallInput): FriendCallDecision {
  return friendCallPlan(input).decision;
}
