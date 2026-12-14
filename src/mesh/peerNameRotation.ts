/**
 * v1.1.0 / v11.5.0 (security audit 25 Nov 2026): rotate the opaque radio peer name periodically.
 *
 * The advertised BLE / Nearby / Multipeer name used to change only when the radio restarted, so a passive scanner
 * in a crowd could follow one phone for hours. Now the radio picks a fresh random hex name about every 20 minutes,
 * but ONLY when the phone is idle: never during an active call, an SOS (mine or a member's), a media transfer, or
 * while this phone sent a frame in the last minute. Pure rules here; P2PMeshBridge applies them.
 *
 * Note: the "#memberId" suffix stays (the sister app uses it to decide which phone connects first). It is a small
 * per-group number, not the user's name, and changes when the user joins another group.
 */
export const PEER_NAME_ROTATE_MS = 20 * 60_000;
/** 11.6.0: the interval is re-rolled each time between 15 and 20 minutes so the rotation moment is not predictable. */
export const PEER_NAME_ROTATE_MIN_MS = 15 * 60_000;
export function nextPeerNameRotateMs(rand: () => number = Math.random): number {
  const r = Math.min(0.999999, Math.max(0, rand()));
  return PEER_NAME_ROTATE_MIN_MS + Math.floor(r * (PEER_NAME_ROTATE_MS - PEER_NAME_ROTATE_MIN_MS + 1));
}
/**
 * Nothing SENT by this phone for this long counts as idle. Received traffic is ignored on purpose: in a crowd other
 * groups' relayed frames never stop, and rotation must still happen there (that is where tracking matters).
 */
export const PEER_NAME_IDLE_MS = 60_000;
/** How often the bridge checks the rule. */
export const PEER_NAME_CHECK_MS = 60_000;

export interface RotationState {
  now: number;
  lastRotatedAt: number;
  lastTrafficAt: number;
  /** Optional per-cycle interval from nextPeerNameRotateMs(); defaults to the 20 min maximum. */
  rotateAfterMs?: number;
  callActive: boolean;
  sosActive: boolean;
  transferActive: boolean;
  /** 1.4.0 / 11.9.0 (audit P0-3): messages, receipts or accepts are still waiting for delivery: do not drop the links now. */
  waitingMessages?: boolean;
}

export type RotationDecision = 'rotate' | 'not_due' | 'busy_call' | 'busy_sos' | 'busy_transfer' | 'busy_traffic' | 'busy_outbox';

export function peerNameRotationDecision(s: RotationState): RotationDecision {
  if (s.now - s.lastRotatedAt < (s.rotateAfterMs ?? PEER_NAME_ROTATE_MS)) return 'not_due';
  if (s.sosActive) return 'busy_sos';
  if (s.callActive) return 'busy_call';
  if (s.transferActive) return 'busy_transfer';
  if (s.waitingMessages) return 'busy_outbox';
  if (s.now - s.lastTrafficAt < PEER_NAME_IDLE_MS) return 'busy_traffic';
  return 'rotate';
}
