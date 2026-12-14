/**
 * A5 r6 final correction — owner decision 2026-12-08 "STRICT group-membership verification" (item 3; directive section 8,
 * GROUP-01).
 *
 * A group record applied by an identity restore (IdentityBackup.applyRestorePost) comes from a backup of unknown age.
 * Nothing on this phone can tell whether this identity was removed, demoted or re-keyed out of the group after the
 * backup was made. So the group is restored INACTIVE (`restoreVerification.state === 'pending'`): its record, key slot,
 * messages and conversations are kept (historical decryption), but this phone sends nothing in it except the protocol
 * frames needed to receive evidence (hello / ack) and independent SOS, performs no admin action and makes no roster or
 * Guardian signature for it.
 *
 * Authenticated evidence (the existing protocol: signed roster events over `ch: 'roster'`, admitted by
 * P2PMeshBridge.handleIncomingRosterEvents -> RosterSyncBridge.ingestEvents -> RosterLog.replayRosterLog, which verifies
 * every Ed25519 signature and admits a mutation only when its actor is an admin in the state before it): the group
 * becomes active when its replayed roster
 *   - contains an accepted ADMIN mutation (add, remove, promote, demote, rename, photo, rotate) whose signed time is at or
 *     after the restore and whose actor is not this phone's own roster signer, and
 *   - lists this phone's current roster signer as a member.
 * A member replaying an older log (all of it signed before the restore) is not evidence, a non-admin's event is rejected
 * by the replay, a leave is self-signed (not admin evidence), and a state that no longer lists this phone keeps the group
 * inactive. There is no automatic activation with a warning.
 *
 * Limits (stated, not hidden): the existing protocol has no challenge-bound freshness, so "after the restore" relies on
 * the admin's signed timestamp (an admin clock running ahead could make an older admin event look fresh; a non-admin
 * cannot forge one). The local authorization generation, the group membership epoch (roster `ver`), the sender/ratchet
 * state and peer-authenticated revocation knowledge stay separate: activating a group here does not change any of them.
 */
import type { RosterEvent, RosterState } from './RosterLog';

export interface RestoreVerificationPending {
  state: 'pending';
  /** When this phone applied the group from a backup (evidence must be signed at or after it). */
  restoredAtMs: number;
}

export interface RestoreVerificationVerified {
  state: 'verified';
  restoredAtMs: number;
  verifiedAtMs: number;
  evidence: { type: RosterEvent['type']; actor: string; ver: number; ts: number };
}

export type RestoreVerification = RestoreVerificationPending | RestoreVerificationVerified;

const ADMIN_EVIDENCE_TYPES = new Set<RosterEvent['type']>(['add', 'remove', 'promote', 'demote', 'rename', 'photo', 'rotate']);

/** True while a group restored from a backup has no authenticated evidence yet (inactive). */
export function isRestoredGroupPending(group: { restoreVerification?: unknown } | null | undefined): boolean {
  const v = group?.restoreVerification as { state?: unknown } | undefined;
  return !!v && v.state !== 'verified';
}

export type RestoredGroupEvidence =
  | { verdict: 'accepted'; event: RosterEvent }
  | { verdict: 'no_signer' | 'no_roster' | 'not_member' | 'insufficient' };

/** Decides whether the replayed roster is authenticated evidence for a group restored at `restoredAtMs` (see above). */
export function restoredGroupEvidence(state: RosterState | undefined, restoredAtMs: number, selfRosterPk: string | null | undefined): RestoredGroupEvidence {
  const self = typeof selfRosterPk === 'string' ? selfRosterPk.toLowerCase() : '';
  if (!/^[0-9a-f]{64}$/.test(self)) return { verdict: 'no_signer' };
  if (!state || state.ver === 0) return { verdict: 'no_roster' };
  const member = Object.keys(state.members).some((k) => k.toLowerCase() === self);
  if (!member) return { verdict: 'not_member' };
  const evidence = state.acceptedEvents.find((e) =>
    ADMIN_EVIDENCE_TYPES.has(e.type) && typeof e.ts === 'number' && Number.isFinite(e.ts) && e.ts >= restoredAtMs && e.actor.toLowerCase() !== self);
  return evidence ? { verdict: 'accepted', event: evidence } : { verdict: 'insufficient' };
}
