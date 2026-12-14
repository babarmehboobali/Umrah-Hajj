/**
 * SPIN identifiers (ARCHITECTURE.md §2, decisions D-01 and D-02; MIGRATION.md M1 step 2).
 *
 *   account_id_bytes = SHA-256("smartpath-account-v1|" ‖ genesis Ed25519 public key)        32 bytes
 *   account_id       = base32_rfc4648_lower_nopad(account_id_bytes)                          52 chars, last 'a' or 'q'
 *   device_id        = hex(SHA-256("spin-device-v1|" ‖ identity device public key)[0..16])   32 hex chars
 *
 * For every existing install the genesis key is the existing profile Ed25519 key (slot `umrah_identity_ed25519_v10_2`),
 * which is read and never changed.
 */

import type { Sha256 } from './crypto';
import { concatBytes, EncodingError, fromBase32, fromHex, matches, toBase32, toHex, utf8 } from './encoding';

export const ACCOUNT_ID_LABEL = 'smartpath-account-v1|';
export const DEVICE_ID_LABEL = 'spin-device-v1|';

export class IdError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'IdError';
    this.code = code;
  }
}

function requireKey(pk: Uint8Array, what: string): void {
  if (!(pk instanceof Uint8Array) || pk.length !== 32) throw new IdError('INVALID_PUBLIC_KEY', `${what} must be 32 bytes`);
}

export function accountIdBytesFromPublicKey(c: Sha256, genesisPublicKey: Uint8Array): Uint8Array {
  requireKey(genesisPublicKey, 'genesis public key');
  return c.sha256(concatBytes(utf8(ACCOUNT_ID_LABEL), genesisPublicKey));
}

export function accountIdFromPublicKey(c: Sha256, genesisPublicKey: Uint8Array): string {
  return toBase32(accountIdBytesFromPublicKey(c, genesisPublicKey));
}

/** The 32 bytes behind an account_id; refuses anything that is not the canonical 52-character form. */
export function parseAccountId(accountId: unknown): Uint8Array {
  if (!matches('AccountId', accountId)) throw new IdError('INVALID_ACCOUNT_ID', 'account_id must be 52 canonical base32 characters');
  try {
    return fromBase32(accountId, 32);
  } catch (e) {
    if (e instanceof EncodingError) throw new IdError('INVALID_ACCOUNT_ID', e.message);
    throw e;
  }
}

export function isAccountId(v: unknown): v is string {
  try {
    parseAccountId(v);
    return true;
  } catch {
    return false;
  }
}

/** key_version 1 binding (API §2.5): account_id == base32(SHA-256(label ‖ pk)). */
export function accountIdMatchesKey(c: Sha256, accountId: string, genesisPublicKey: Uint8Array): boolean {
  if (!(genesisPublicKey instanceof Uint8Array) || genesisPublicKey.length !== 32) return false;
  return accountIdFromPublicKey(c, genesisPublicKey) === accountId;
}

export function deviceIdFromPublicKey(c: Sha256, devicePublicKey: Uint8Array): string {
  requireKey(devicePublicKey, 'device public key');
  return toHex(c.sha256(concatBytes(utf8(DEVICE_ID_LABEL), devicePublicKey)).subarray(0, 16));
}

/** device_id == H(device_pk) for a hex public key; false for any malformed input. */
export function deviceIdMatchesKey(c: Sha256, deviceId: string, devicePkHex: string): boolean {
  if (!matches('DeviceId', deviceId) || !matches('Ed25519Pk', devicePkHex)) return false;
  return deviceIdFromPublicKey(c, fromHex(devicePkHex, 32)) === deviceId;
}

/** "SmartPath ID" display form: the full account_id in 13 groups of four (ARCHITECTURE §2, human forms). */
export function formatSmartPathId(accountId: string): string {
  parseAccountId(accountId);
  return accountId.match(/.{1,4}/g)!.join(' ');
}

/**
 * Typed SmartPath ID: spaces and hyphens between groups are ignored and letters are lowercased (human input);
 * the result must then be the full canonical account_id. The short form is never accepted (ARCHITECTURE §2).
 */
export function parseSmartPathIdInput(input: string): string {
  if (typeof input !== 'string') throw new IdError('INVALID_ACCOUNT_ID', 'expected text');
  const compact = input.replace(/[\s-]+/g, '').toLowerCase();
  parseAccountId(compact);
  return compact;
}

/** Display-only short form `xxxx-xxxx`; never a lookup key, never stored as an identifier. */
export function shortSmartPathId(accountId: string): string {
  parseAccountId(accountId);
  return `${accountId.slice(0, 4)}-${accountId.slice(4, 8)}`;
}

export interface MigratedAccount {
  account_id: string;
  key_version: 1;
  /** The existing profile key, hex, unchanged. */
  account_pk: string;
}

/** MIGRATION.md M1 step 2: account_id of an existing install from its profile Ed25519 public key (never modified). */
export function migrationAccountId(c: Sha256, profilePublicKey: Uint8Array): MigratedAccount {
  return { account_id: accountIdFromPublicKey(c, profilePublicKey), key_version: 1, account_pk: toHex(profilePublicKey) };
}
