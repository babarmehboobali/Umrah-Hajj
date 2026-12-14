/**
 * A5 r6 final correction (owner decision 2026-12-08 "old-backup groups and final corrections", item 1; directive section
 * 4/5): the originating identity and local authorization generation of a queued protected operation.
 *
 * A protected operation (an admin delete signed with the roster key, a Guardian event signed with the profile key) is
 * tagged when it is admitted to the outgoing queue with
 *   - `signer`: the public key of the key that signed it (roster signer or profile identity), i.e. its originating
 *     cryptographic identity (concept A; never rotated here), and
 *   - `gen`: the durable local authorization generation (concept B, IdentityRestoreJournal.readAuthorizationGeneration).
 * At dequeue / retry and again at the final transport handoff the tag must equal the active signer of the same kind and
 * the current generation. An item whose tag does not match (another identity, or a restore committed since) or that has
 * no tag (queued by an older build) is quarantined: kept, inactive, visible to recovery, never transmitted and never
 * deleted. While the current values cannot be established (a restore is reserved or running, the encrypted store is
 * locked, the signer is not loaded) nothing is sent and nothing is quarantined ('unknown': decided later).
 *
 * The generation is cached per in-process authority epoch: every restore reservation, transaction, recovery and orphan
 * finding bumps the epoch, and the durable record only changes inside a restore transaction or a recovery, so a cached
 * value is never served across a generation change.
 */
import { identityAuthorityEpoch, identityAuthorityFence, readAuthorizationGeneration } from './IdentityRestoreJournal';

export type AuthorizationSignerKind = 'roster' | 'profile';

export interface AuthorizationTag {
  v: 1;
  kind: AuthorizationSignerKind;
  /** Lowercase hex public key of the key that signed the operation. */
  signer: string;
  /** Durable local authorization generation at admission. */
  gen: string;
}

export type AuthorizationVerdict = 'current' | 'unknown' | 'mismatch' | 'untagged';

let cached: { epoch: number; gen: string } | null = null;

/** The current generation if it is known for the current authority epoch (no restore running); otherwise null. */
export function authorizationGenerationSync(): string | null {
  if (!identityAuthorityFence()()) return null;
  return cached !== null && cached.epoch === identityAuthorityEpoch() ? cached.gen : null;
}

/** Establishes (and caches for this epoch) the current generation. null while it cannot be established. */
export async function loadAuthorizationGeneration(): Promise<string | null> {
  const known = authorizationGenerationSync();
  if (known !== null) return known;
  const fence = identityAuthorityFence();
  const epoch = identityAuthorityEpoch();
  if (!fence()) return null;
  const gen = await readAuthorizationGeneration();
  if (gen === null || !fence() || identityAuthorityEpoch() !== epoch) return null;
  cached = { epoch, gen };
  return gen;
}

/** A tag for an operation signed now by `signer` (null when the generation is not established for this epoch). */
export function makeAuthorizationTag(kind: AuthorizationSignerKind, signer: string | null | undefined): AuthorizationTag | null {
  const gen = authorizationGenerationSync();
  if (gen === null || typeof signer !== 'string' || !/^[0-9a-fA-F]{64}$/.test(signer)) return null;
  return { v: 1, kind, signer: signer.toLowerCase(), gen };
}

export function isAuthorizationTag(x: unknown): x is AuthorizationTag {
  const t = x as AuthorizationTag;
  return !!t && t.v === 1 && (t.kind === 'roster' || t.kind === 'profile') && typeof t.signer === 'string' &&
    /^[0-9a-f]{64}$/.test(t.signer) && typeof t.gen === 'string' && t.gen !== '';
}

/**
 * Synchronous verdict for a tag against the active signer of its kind (`currentSigner(kind)`, null when none is live).
 * 'unknown' never authorizes and never quarantines.
 */
export function authorizationVerdict(tag: unknown, currentSigner: (kind: AuthorizationSignerKind) => string | null): AuthorizationVerdict {
  if (!isAuthorizationTag(tag)) return 'untagged';
  const gen = authorizationGenerationSync();
  if (gen === null) return 'unknown';
  if (tag.gen !== gen) return 'mismatch';
  const signer = currentSigner(tag.kind);
  if (signer === null) return 'unknown';
  return signer.toLowerCase() === tag.signer ? 'current' : 'mismatch';
}
