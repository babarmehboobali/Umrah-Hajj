/**
 * A5 (owner directive 2026-12-07, Stage 3): messages of the transactional identity restore on the backup screen.
 * English only for now: the 25 draft translations (owner decision D6, "translation under review") are an open item
 * of this stage; every language shows the English text until they land.
 *
 * A5 fix r5 (owner authorization 2026-12-08, section 5): the messages describe what was actually committed. Six outcomes:
 * restored without changing the identity or keys in use (restoredUnchanged), historical data kept aside while the
 * current keys were kept (historicalImported, keysKeptInactive, groupsHeld, groupsOnly), refused because the keys do not
 * match (ownership, differentRefused), pending recovery after an interruption (incomplete, recoveryPending), explicitly
 * authorized account change (identityChanged / identityNew, previousKeysKept), and failed with the verified data
 * preserved (rolledBack, unavailable). No message claims that nothing was replaced unless that is proven; "Nothing on
 * this phone was replaced or lost" (the r4 groupsHeld text) is gone: it was shown after an older backup's key replaced
 * this phone's. Localization backlog (D6): restoredUnchanged, keysRestored, groupsAdded, historicalImported,
 * keysKeptInactive, groupsHeld (reworded), identityChanged, identityNew, previousKeysKept, recoveryPending,
 * differentRefused, incomplete and ownership (reworded): English in every shipped locale until translated and reviewed.
 */
import type { SupportedLanguage } from '@/types';
import type { RestoreResult } from '@/engines/IdentityBackup';
import type { IdentityRestoreErrorCode } from '@/engines/IdentityRestoreJournal';

export interface BackupRestoreStrings {
  /** A backup of another identity than this phone's: shown before anything is changed. */
  otherTitle: string;
  /** "{backup}" and "{phone}" are replaced by the user ids. */
  otherBody: string;
  otherConfirm: string;
  cancel: string;
  /**
   * A5 fix r4: a backup without a signing key that could not be verified as this phone's: nothing of it was made active
   * (its groups are kept aside, encrypted and inactive), this phone's identity and groups are unchanged.
   */
  groupsOnly: string;
  /** A5 fix r4: restored, but some backup groups were kept aside (encrypted, inactive) instead of replacing this phone's. */
  groupsHeld: string;
  /** A5 fix r5: restored into this phone's own identity; the identity and keys in use were not changed. */
  restoredUnchanged: string;
  /** A5 fix r5: keys of this identity that were missing on this phone were put back. */
  keysRestored: string;
  /** A5 fix r5: groups from the backup were added. */
  groupsAdded: string;
  /** A5 fix r5: restored, but this phone kept the identity and keys it uses now (some backup parts kept aside). */
  historicalImported: string;
  /** A5 fix r5: the backup's (older or unordered) keys were not used: kept aside, encrypted and inactive. */
  keysKeptInactive: string;
  /** A5 fix r5: the user confirmed: this phone now uses the backup's identity instead of its own. */
  identityChanged: string;
  /** A5 fix r5: a phone without an identity now uses the backup's identity. */
  identityNew: string;
  /** A5 fix r5: the previous identity's keys are kept, encrypted and inactive. */
  previousKeysKept: string;
  /** A5 fix r5: an earlier interrupted restore is not finished yet: this one was refused, nothing changed. */
  recoveryPending: string;
  /** A5 fix r5: a backup of another identity was not restored (not confirmed): nothing changed. */
  differentRefused: string;
  /** Secure storage or the app data is not available right now: nothing was changed. */
  unavailable: string;
  /** A step failed and everything was rolled back. */
  rolledBack: string;
  /** A step failed and is finished or undone at the next start; no identity is used meanwhile. */
  incomplete: string;
  /** The backup is internally inconsistent (key, user id or checksum). */
  ownership: string;
  /** The backup was not created because a protected key or the app data could not be read. */
  exportBlocked: string;
}

const en: BackupRestoreStrings = {
  otherTitle: 'This backup belongs to another identity',
  otherBody:
    'The backup is for user ID {backup}; this phone uses {phone}. Restoring it replaces the identity on this phone: your friends will see {backup} again, and the current identity stops working here. Your messages stay on this phone and the current keys are kept on this phone. Nothing has been changed yet.',
  otherConfirm: 'Replace with the backup identity',
  cancel: 'Cancel',
  groupsOnly:
    'This older backup has no signing key and could not be confirmed as yours, so nothing from it was made active. The identity, groups and messages on this phone are unchanged. The groups from the backup are kept aside on this phone, encrypted and not in use.',
  groupsHeld:
    'Some groups in the backup were not used because this phone already has a newer or different key for them, you left them, or the group limit was reached. Those groups are kept aside on this phone, encrypted and not in use.',
  restoredUnchanged:
    'The backup was restored into this phone\'s own identity. The identity and keys in use on this phone were not changed.',
  keysRestored: 'Keys of this identity that were missing on this phone were put back from the backup.',
  groupsAdded: 'Groups from the backup that were not on this phone were added.',
  historicalImported:
    'The backup was restored, but this phone kept the identity and keys it uses now.',
  keysKeptInactive:
    'Keys in the backup are older than the ones this phone uses, or cannot be ordered against them, so they were not used. They are kept aside on this phone, encrypted and not in use.',
  identityChanged:
    'The backup was restored. As you confirmed, this phone now uses the identity from the backup instead of the one it used before.',
  identityNew: 'The backup was restored. This phone now uses the identity, keys and groups from the backup.',
  previousKeysKept:
    'The identity and keys this phone used before are kept on this phone, encrypted and not in use. Your messages stay on this phone.',
  recoveryPending:
    'An earlier restore on this phone was interrupted and is not finished yet, so this backup was not restored and nothing was changed. Close and reopen the app so the earlier restore can be finished or undone safely, then try again.',
  differentRefused: 'This backup belongs to another identity, so it was not restored. Nothing was changed.',
  unavailable:
    'The backup could not be restored right now because this phone\'s secure storage or app data is not available. Nothing was changed. Unlock your phone and try again.',
  rolledBack: 'The backup could not be restored. Everything was put back as it was. Nothing was lost. Please try again.',
  incomplete:
    'The restore was interrupted. It will be finished or undone safely when the app starts again. Until then private chat is paused. The data on this phone is kept.',
  ownership:
    'This backup was not restored because its keys do not match each other or this phone (the backup is damaged or inconsistent). Nothing was changed.',
  exportBlocked:
    'The backup was not created because a protected key or your app data could not be read right now. Nothing was changed. Unlock your phone and try again.',
};

export function backupRestoreStrings(_language: SupportedLanguage | string | undefined): BackupRestoreStrings {
  return en;
}

export function fillUserIds(text: string, backup: string, phone: string): string {
  return text.split('{backup}').join(backup || '?').split('{phone}').join(phone || '?');
}

/** A5 fix r5 (section 5): the message for a committed restore, built from what the restore actually committed. */
export function restoreResultMessage(s: BackupRestoreStrings, res: RestoreResult): string {
  if (res.mode === 'groups-only') return s.groupsOnly;
  const parts: string[] = [];
  if (res.outcome === 'identity_changed') {
    parts.push(res.mode === 'replace' ? s.identityChanged : s.identityNew);
    if (res.replacedKeysKept) parts.push(s.previousKeysKept);
    if (res.quarantinedGroups > 0) parts.push(s.groupsHeld);
    return parts.join(' ');
  }
  if (res.outcome === 'historical_imported') {
    parts.push(s.historicalImported);
    if (res.keysKeptInactive.length > 0) parts.push(s.keysKeptInactive);
    if (res.quarantinedGroups > 0) parts.push(s.groupsHeld);
  } else {
    parts.push(s.restoredUnchanged);
  }
  if (res.keysRestored.length > 0) parts.push(s.keysRestored);
  if (res.groups > 0) parts.push(s.groupsAdded);
  return parts.join(' ');
}

/** A5 fix r5 (section 5): the message for a refused or failed restore. */
export function restoreErrorMessage(s: BackupRestoreStrings, code: IdentityRestoreErrorCode): string {
  switch (code) {
    case 'unavailable': return s.unavailable;
    case 'incomplete': return s.incomplete;
    case 'recovery_pending': return s.recoveryPending;
    case 'ownership': return s.ownership;
    case 'different_identity': return s.differentRefused;
    default: return s.rolledBack;
  }
}
