/**
 * P0-A / A4 (owner directive 2026-12-07, Stage 2): start-up check of identity continuity, kept free of UI so it can be
 * tested on the host. An established identity (profile signing seed, X25519 private-message key) is never replaced
 * silently. When one is lost or changed, the identity recovery screen explains it; a new identity is created only after
 * the user confirmed it, and nothing else (protected store, messages, friends, backups) is touched.
 */
import {
  PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED, assessProfileIdentity, confirmNewProfileIdentity, deriveUserIdFromPublicKeyHex,
  profileIdentity, profileIdentityBindingProtected, profileRecordContradictsKey, profileRecordKeyMismatch,
} from '@/engines/ProfileIdentity';
import { secureGetItem, secureSetItem } from '@/store/secureKv';
import { isPersistedValueCurrent } from '@/store/persistStorage';
import { useAppStore } from '@/store/useAppStore';
import { DM_KEY_CHANGED_RECOVERY_REQUIRED, confirmNewDirectKey, directKeys } from '@/engines/DirectKeys';
import { identityRestoreKnownClear, identityRestoreOrphanedJournal, identityRestorePending } from '@/engines/IdentityRestoreJournal';
import { keepUnderNewRecordName } from '@/engines/historicalRecordName';
// A5: registers how an interrupted identity restore is finished at start-up (IdentityRestoreJournal post applier).
import '@/engines/IdentityBackup';

export type IdentityProblem = 'lost' | 'changed';
export interface IdentityRecoveryNeed {
  /** The profile signing identity (user id). */
  profile: IdentityProblem | null;
  /** The private-message (X25519) key. */
  privateKey: IdentityProblem | null;
}

/** Bounded like the secure boot check: a Keystore call that never settles must not hide the app (or SOS) forever. */
export const IDENTITY_CHECK_TIMEOUT_MS = 15_000;

/**
 * null when nothing needs the user's decision. "Cannot tell right now" (a busy Keystore, a profile that is not loaded)
 * is not a recovery case: the app runs, identity-bound actions fail closed and are retried later.
 */
export async function checkIdentityRecovery(timeoutMs: number = IDENTITY_CHECK_TIMEOUT_MS): Promise<IdentityRecoveryNeed | null> {
  const check = async (): Promise<IdentityRecoveryNeed | null> => {
    let profile: IdentityProblem | null = null;
    try {
      const a = await assessProfileIdentity();
      if (a.state === 'recovery-required') profile = 'lost';
      else if (a.state === 'changed') profile = 'changed';
    } catch {
      profile = null;
    }
    await directKeys.ensure();
    const dm = directKeys.recoveryState();
    const privateKey: IdentityProblem | null = dm === null ? null : dm === DM_KEY_CHANGED_RECOVERY_REQUIRED ? 'changed' : 'lost';
    return profile || privateKey ? { profile, privateKey } : null;
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), timeoutMs);
  });
  try {
    return await Promise.race([check().catch(() => null), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/**
 * A4 r3 (owner decision 2026-12-07): what the identity gate shows at start-up.
 *  - 'needed': an established identity is lost or changed (the recovery screen; the user decides).
 *  - 'unavailable': no identity is active because secure storage (encrypted store or Keystore) does not work right now,
 *    or the check did not finish within the provisional 15 s threshold. A Retry screen explains that secure storage is
 *    temporarily unavailable (never that data was lost); nothing is created, used or advertised meanwhile.
 *  - 'ok': the profile identity and the private-message key are active.
 * Never creates anything beyond what ensure() may create (a first install only once secure storage works).
 */
export type IdentityStartup = { kind: 'ok' } | { kind: 'needed'; need: IdentityRecoveryNeed } | { kind: 'unavailable' };

export async function checkIdentityStartup(timeoutMs: number = IDENTITY_CHECK_TIMEOUT_MS): Promise<IdentityStartup> {
  const check = async (): Promise<IdentityStartup> => {
    // A5 fix r5 (owner authorization 2026-12-08): a restore journal left without its note (review r4 X1 defect) keeps
    // every identity inactive (protected recovery state) before anything is loaded.
    // A5 r6 deepfix (A5-D20-3): the verdict is honoured. An orphaned journal is the protected state ('unavailable':
    // nothing loaded, nothing offered for confirmation, nothing deleted); a check that cannot read the journal (locked
    // store, read error) rejects, which the catch below also reports as 'unavailable' (never 'ok').
    if (await identityRestoreOrphanedJournal()) return { kind: 'unavailable' };
    const need = await checkIdentityRecovery(timeoutMs);
    if (need) return { kind: 'needed', need };
    try {
      await profileIdentity.ensure();
    } catch {
      const p = profileIdentity.recoveryState();
      if (p !== null) return { kind: 'needed', need: { profile: p === PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED ? 'changed' : 'lost', privateKey: null } };
      return { kind: 'unavailable' };
    }
    await directKeys.ensure();
    if (directKeys.publicKey() === null) {
      const dm = directKeys.recoveryState();
      if (dm !== null) return { kind: 'needed', need: { profile: null, privateKey: dm === DM_KEY_CHANGED_RECOVERY_REQUIRED ? 'changed' : 'lost' } };
      return { kind: 'unavailable' };
    }
    // A5 r6 deepfix: never 'ok' unless the restore barrier is still known clear after the asynchronous checks (a
    // restore or recovery that started meanwhile, or an orphan found by a load, is not reported as ok).
    if (!identityRestoreKnownClear() || (await identityRestorePending())) return { kind: 'unavailable' };
    return { kind: 'ok' };
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<IdentityStartup>((resolve) => {
    timer = setTimeout(() => resolve({ kind: 'unavailable' }), timeoutMs);
  });
  try {
    return await Promise.race([check().catch((): IdentityStartup => ({ kind: 'unavailable' })), timeout]);
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** A5 fix r2: the user id a contradicting profile recorded is kept (encrypted store, never removed by the app). */
export const PROFILE_USER_ID_REPLACED_PREFIX = 'smartpath_profile_user_id_replaced_v1_';

/**
 * A5 fix r2 (review r2 Hajj FAIL 1): the profile records this phone's own verified signing key next to another
 * identity's user id (ProfileIdentity reports CHANGED; the key is not active). Only after the user's confirmation on the
 * recovery screen: the recorded user id is kept first (written and read back), then the profile records the key's own
 * user id (verified on disk). No key is created or replaced. Nothing happens for any other recovery case.
 */
async function settleContradictingProfileRecord(): Promise<void> {
  let a: Awaited<ReturnType<typeof assessProfileIdentity>>;
  try {
    a = await assessProfileIdentity();
  } catch {
    return;
  }
  // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C3): only the A5 fix r2 case is settled here, i.e. the profile
  // records THIS key (the key binding agrees) next to another key's user id. A profile that records another signing key
  // (or another key's user id without a key) is never rewritten by a confirmation: protected recovery.
  if (a.state !== 'changed' || profileRecordKeyMismatch(a.storedPublicKeyHex)) return;
  if (!profileRecordContradictsKey(a.storedPublicKeyHex)) return;
  const old = String(useAppStore.getState().profile.userId ?? '');
  // A5 r6 deepfix (architectural risk 6): a collision-resistant name, never written over an existing record.
  try {
    await keepUnderNewRecordName(PROFILE_USER_ID_REPLACED_PREFIX, old, (n) => secureGetItem(n), (n, v) => secureSetItem(n, v));
  } catch {
    throw new Error('PROFILE_USER_ID_NOT_KEPT');
  }
  const userId = deriveUserIdFromPublicKeyHex(a.storedPublicKeyHex);
  useAppStore.getState().updateProfile({ userId } as never);
  if (!(await isPersistedValueCurrent(useAppStore, (s) => (s.profile?.userId === userId ? userId : undefined)))) {
    throw new Error('PROFILE_USER_ID_NOT_PERSISTED');
  }
}

/**
 * Only after the user confirmed the warning on the recovery screen. Creates (or, for a changed key, accepts) the new
 * identity. The protected store is left unchanged (messages, friends, the old profile record and backups are kept; the
 * app always answers and signs with the loaded key, and the profile editor records the new id when opened). True on
 * success; on failure nothing that was there before is changed or removed, and the screen stays.
 */
export async function confirmIdentityRecovery(confirmed: boolean): Promise<boolean> {
  if (confirmed !== true) return false;
  const first = await checkIdentityRecovery();
  if (!first) return false;
  // A5 r6 owner decision 2026-12-08 (STRICT A5-BIND-1, C3/C4): a confirmation never activates, accepts or replaces an
  // identity the hydrated profile record contradicts; nothing is written (protected recovery until authenticated
  // evidence, e.g. restoring the matching encrypted backup, establishes the binding).
  if (profileIdentityBindingProtected()) return false;
  try {
    // A5 fix r2: a profile record that contradicts this phone's own key is settled first (no new identity for it).
    if (first.profile === 'changed') await settleContradictingProfileRecord();
    const need = first.profile === 'changed' ? await checkIdentityRecovery() : first;
    if (!need) return true;
    // A5 r6 decision: confirmNewProfileIdentity itself refuses a binding mismatch (PROFILE_IDENTITY_BINDING_MISMATCH),
    // including a NEW identity while the profile records another one; that failure is reported (false), never settled.
    if (need.profile) await confirmNewProfileIdentity(true);
    if (need.privateKey) await confirmNewDirectKey(true);
    return (await checkIdentityRecovery()) === null;
  } catch {
    return false;
  }
}

/** For "Report a problem": the codes only, no keys, ids or personal data. */
export function identityProblemReport(need: IdentityRecoveryNeed, appVersion: string | undefined): string {
  const code = (p: IdentityProblem | null, lost: string, changed: string) => (p === 'lost' ? lost : p === 'changed' ? changed : 'ok');
  return [
    'SmartPath identity problem',
    `profile: ${code(need.profile, 'PROFILE_IDENTITY_RECOVERY_REQUIRED', PROFILE_IDENTITY_CHANGED_RECOVERY_REQUIRED)}`,
    `private key: ${code(need.privateKey, 'DM_KEY_RECOVERY_REQUIRED', DM_KEY_CHANGED_RECOVERY_REQUIRED)}`,
    `app: ${appVersion ?? 'unknown'}`,
  ].join('\n');
}

/** True while this process has seen the profile identity in a recovery state (used by the "later" path). */
export function identityRecoveryPending(): boolean {
  return profileIdentity.recoveryState() !== null || directKeys.recoveryState() !== null;
}
