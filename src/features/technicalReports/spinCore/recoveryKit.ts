/**
 * Recovery kit SPRK1 (documentation/identity/RECOVERY.md §4.1 step 1–3, §4.4 step 1; IR-12, IT-19).
 *
 * Fields of the printed kit, exactly:
 *   Kit version    "SPRK1" (title "SmartPath recovery kit SPRK1", QR prefix spin-rk1:)
 *   SmartPath ID   the 52-character account_id in 13 groups of 4, then a 2-character account check: the first 10 bits
 *                  of SHA-256("spin-rk-account-v1|" ‖ account_id text) in Crockford base32; QR `spin-rk1:<id>:<check>`
 *   Recovery code  32 Crockford base32 characters (160 bits) in 8 groups of 4, then 1 Crockford check symbol
 *                  (value mod 37); printed only, never in the QR
 *   Created        date (informational)
 *   Instructions   fixed text
 *
 * Derivations (§4.1 step 2), with account_id_bytes the 32 bytes behind the account_id:
 *   recovery_seed  = HKDF-SHA256(ikm = code_bytes, salt = "smartpath-recovery-v1",     info = account_id_bytes, L = 32)
 *   box_seed       = HKDF-SHA256(ikm = code_bytes, salt = "smartpath-recovery-box-v1", info = account_id_bytes, L = 32)
 *   recovery_pk    = Ed25519 public key of recovery_seed; recovery_box_pk = X25519 public key of box_seed (clamped)
 *   recovery_id    = hex(SHA-256("spin-recovery-id-v1|" ‖ recovery_pk)[0..16])
 *
 * Secrets never reach logs: RecoveryCode and Secret print as "[redacted]" through toString, toJSON and Node's inspect,
 * and KitError messages never contain the input.
 */

import type { Ed25519Signer, HmacSha256, RandomSource, Sha256, X25519 } from './crypto';
import { concatBytes, toHex, utf8 } from './encoding';
import { parseAccountId } from './ids';
import { recoveryIdFromPublicKey } from './records';

export const KIT_VERSION = 'SPRK1';
export const KIT_TITLE = 'SmartPath recovery kit SPRK1';
export const KIT_QR_PREFIX = 'spin-rk1:';
export const KIT_ACCOUNT_CHECK_LABEL = 'spin-rk-account-v1|';
export const KIT_INSTRUCTIONS = 'Keep this kit like a property deed. Whoever has it can take this account back from your phone.';
export const RECOVERY_CODE_BYTES = 20;

/** Crockford base32 data symbols and the five extra check symbols for values 32–36. */
export const CROCKFORD = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';
export const CROCKFORD_CHECK = CROCKFORD + '*~$=U';

export type KitErrorCode =
  | 'KIT_UNSUPPORTED_VERSION'
  | 'KIT_INCOMPLETE'
  | 'KIT_MALFORMED_QR'
  | 'KIT_MALFORMED_ACCOUNT_ID'
  | 'KIT_ACCOUNT_CHECK_FAILED'
  | 'KIT_MALFORMED_CODE'
  | 'KIT_CODE_CHECK_FAILED';

export type KitField = 'version' | 'smartpath_id' | 'recovery_code';
/** What the app shows (RECOVERY §4.4 step 1); three messages on purpose. */
export type KitMessageKey = 'update_app' | 'field_check_failed' | 'needs_both_fields';

export const KIT_MESSAGES: Record<KitMessageKey, string> = {
  update_app: 'Update SmartPath to read this kit.',
  field_check_failed: 'This field does not pass its check; type it again.',
  needs_both_fields: 'A recovery needs both the SmartPath ID and the recovery code.',
};

const MESSAGE_FOR: Record<KitErrorCode, KitMessageKey> = {
  KIT_UNSUPPORTED_VERSION: 'update_app',
  KIT_INCOMPLETE: 'needs_both_fields',
  KIT_MALFORMED_QR: 'field_check_failed',
  KIT_MALFORMED_ACCOUNT_ID: 'field_check_failed',
  KIT_ACCOUNT_CHECK_FAILED: 'field_check_failed',
  KIT_MALFORMED_CODE: 'field_check_failed',
  KIT_CODE_CHECK_FAILED: 'field_check_failed',
};

export class KitError extends Error {
  readonly code: KitErrorCode;
  readonly field: KitField;
  readonly messageKey: KitMessageKey;
  constructor(code: KitErrorCode, field: KitField) {
    // Never include the input: it may be (part of) the recovery code.
    super(`${code} (${field})`);
    this.name = 'KitError';
    this.code = code;
    this.field = field;
    this.messageKey = MESSAGE_FOR[code];
  }
}

const REDACTED = '[redacted]';
const INSPECT = Symbol.for('nodejs.util.inspect.custom');

/** Secret bytes that refuse to print. `wipe()` zeroes them. */
export class Secret {
  #bytes: Uint8Array;
  constructor(bytes: Uint8Array) {
    this.#bytes = new Uint8Array(bytes);
  }
  /** A copy of the secret bytes, for the crypto adapter only. */
  bytes(): Uint8Array {
    return new Uint8Array(this.#bytes);
  }
  get length(): number {
    return this.#bytes.length;
  }
  wipe(): void {
    this.#bytes.fill(0);
  }
  toString(): string {
    return REDACTED;
  }
  toJSON(): string {
    return REDACTED;
  }
  [INSPECT](): string {
    return REDACTED;
  }
}

/** The 160-bit recovery code. Prints as "[redacted]"; `display()` is for the one screen and the printout. */
export class RecoveryCode extends Secret {
  constructor(bytes: Uint8Array) {
    if (!(bytes instanceof Uint8Array) || bytes.length !== RECOVERY_CODE_BYTES) throw new KitError('KIT_MALFORMED_CODE', 'recovery_code');
    super(bytes);
  }
  /** "XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-C": 8 groups of 4 and the check symbol. */
  display(): string {
    const b = this.bytes();
    const data = crockfordEncode(b);
    const out = `${data.match(/.{4}/g)!.join('-')}-${checkSymbol(b)}`;
    b.fill(0);
    return out;
  }
  /** The 8 groups without the check symbol (for "re-enter two random groups"). */
  groups(): string[] {
    const b = this.bytes();
    const g = crockfordEncode(b).match(/.{4}/g)!;
    b.fill(0);
    return g;
  }
}

// ------------------------------------------------------------------------------------------------- Crockford base32

/** Big-endian 5-bit groups; 20 bytes give exactly 32 symbols. */
export function crockfordEncode(bytes: Uint8Array): string {
  if (bytes.length % 5 !== 0) throw new Error('crockfordEncode: length must be a multiple of 5 bytes');
  let out = '';
  let acc = 0;
  let bits = 0;
  for (let i = 0; i < bytes.length; i++) {
    acc = ((acc << 8) | bytes[i]!) & 0xffff;
    bits += 8;
    while (bits >= 5) {
      out += CROCKFORD[(acc >>> (bits - 5)) & 31]!;
      bits -= 5;
    }
  }
  return out;
}

/** Crockford decoding of one symbol: case-insensitive, O→0, I and L→1; -1 when not a data symbol. */
function crockfordValue(ch: string): number {
  const u = ch.toUpperCase();
  const mapped = u === 'O' ? '0' : u === 'I' || u === 'L' ? '1' : u;
  return CROCKFORD.indexOf(mapped);
}

function checkValue(ch: string): number {
  const v = crockfordValue(ch);
  if (v >= 0) return v;
  return CROCKFORD_CHECK.indexOf(ch.toUpperCase());
}

function crockfordDecode(symbols: string): Uint8Array | null {
  if (symbols.length % 8 !== 0) return null;
  const out = new Uint8Array((symbols.length * 5) / 8);
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (const ch of symbols) {
    const v = crockfordValue(ch);
    if (v < 0) return null;
    acc = ((acc << 5) | v) & 0xffff;
    bits += 5;
    if (bits >= 8) {
      out[o++] = (acc >>> (bits - 8)) & 255;
      bits -= 8;
    }
  }
  return out;
}

/** Crockford check symbol: the big-endian value of the bytes mod 37. */
export function checkSymbol(bytes: Uint8Array): string {
  let r = 0;
  for (let i = 0; i < bytes.length; i++) r = (r * 256 + bytes[i]!) % 37;
  return CROCKFORD_CHECK[r]!;
}

// ------------------------------------------------------------------------------------------------- recovery code

export function generateRecoveryCode(rng: RandomSource): RecoveryCode {
  const b = rng.randomBytes(RECOVERY_CODE_BYTES);
  if (!(b instanceof Uint8Array) || b.length !== RECOVERY_CODE_BYTES) throw new Error('CSPRNG returned the wrong length');
  const code = new RecoveryCode(b);
  b.fill(0);
  return code;
}

/** Parses a typed recovery code: spaces and hyphens ignored, case-insensitive, Crockford aliases accepted. */
export function parseRecoveryCode(input: string | null | undefined): RecoveryCode {
  if (input === null || input === undefined || input.trim() === '') throw new KitError('KIT_INCOMPLETE', 'recovery_code');
  const compact = input.replace(/[\s-]+/g, '');
  if (compact.length !== 33) throw new KitError('KIT_MALFORMED_CODE', 'recovery_code');
  const bytes = crockfordDecode(compact.slice(0, 32));
  const check = checkValue(compact[32]!);
  if (bytes === null || check < 0) throw new KitError('KIT_MALFORMED_CODE', 'recovery_code');
  if (CROCKFORD_CHECK[check] !== checkSymbol(bytes)) {
    bytes.fill(0);
    throw new KitError('KIT_CODE_CHECK_FAILED', 'recovery_code');
  }
  const code = new RecoveryCode(bytes);
  bytes.fill(0);
  return code;
}

/** Two distinct group indexes (0–7) the user must re-enter to confirm the printout (§4.1 step 1). */
export function pickConfirmationGroups(rng: RandomSource): [number, number] {
  const r = rng.randomBytes(2);
  const a = r[0]! % 8;
  let b = r[1]! % 7;
  if (b >= a) b++;
  return [a, b];
}

export function confirmGroups(code: RecoveryCode, indexes: readonly number[], answers: readonly string[]): boolean {
  const g = code.groups();
  if (indexes.length !== answers.length) return false;
  let ok = true;
  for (let i = 0; i < indexes.length; i++) {
    const expected = g[indexes[i]!];
    const typed = (answers[i] ?? '').replace(/[\s-]+/g, '');
    const decoded = [...typed].map((ch) => CROCKFORD[crockfordValue(ch)] ?? '?').join('');
    if (expected === undefined || decoded !== expected) ok = false;
  }
  return ok;
}

// ------------------------------------------------------------------------------------------------- SmartPath ID

/** First 10 bits of SHA-256("spin-rk-account-v1|" ‖ account_id text), two Crockford symbols. */
export function accountCheck(c: Sha256, accountId: string): string {
  parseAccountId(accountId);
  const h = c.sha256(utf8(KIT_ACCOUNT_CHECK_LABEL + accountId));
  const ten = (h[0]! << 2) | (h[1]! >> 6);
  return CROCKFORD[(ten >> 5) & 31]! + CROCKFORD[ten & 31]!;
}

/** "aaaa bbbb … mmmm CC": 13 groups of four and the account check. */
export function formatKitSmartPathId(c: Sha256, accountId: string): string {
  parseAccountId(accountId);
  return `${accountId.match(/.{4}/g)!.join(' ')} ${accountCheck(c, accountId)}`;
}

export function kitQr(c: Sha256, accountId: string): string {
  return `${KIT_QR_PREFIX}${accountId}:${accountCheck(c, accountId)}`;
}

function checkedAccountId(c: Sha256, id: string, check: string): string {
  try {
    parseAccountId(id);
  } catch {
    throw new KitError('KIT_MALFORMED_ACCOUNT_ID', 'smartpath_id');
  }
  if (check.length !== 2) throw new KitError('KIT_MALFORMED_ACCOUNT_ID', 'smartpath_id');
  const typed = [...check].map((ch) => CROCKFORD[crockfordValue(ch)] ?? '?').join('');
  if (typed !== accountCheck(c, id)) throw new KitError('KIT_ACCOUNT_CHECK_FAILED', 'smartpath_id');
  return id;
}

/** Typed SmartPath ID with its check: separators ignored, letters case-insensitive (human input). */
export function parseKitSmartPathId(c: Sha256, input: string | null | undefined): string {
  if (input === null || input === undefined || input.trim() === '') throw new KitError('KIT_INCOMPLETE', 'smartpath_id');
  const compact = input.replace(/[\s-]+/g, '');
  if (compact.length !== 54) throw new KitError('KIT_MALFORMED_ACCOUNT_ID', 'smartpath_id');
  return checkedAccountId(c, compact.slice(0, 52).toLowerCase(), compact.slice(52));
}

/** The kit QR: exactly `spin-rk1:<account_id>:<check>`; another `spin-rkN:` is an unsupported version. */
export function parseKitQr(c: Sha256, text: string | null | undefined): string {
  if (text === null || text === undefined || text === '') throw new KitError('KIT_INCOMPLETE', 'smartpath_id');
  const version = /^spin-rk([0-9]+):/.exec(text);
  if (version === null) throw new KitError('KIT_MALFORMED_QR', 'smartpath_id');
  if (version[1] !== '1') throw new KitError('KIT_UNSUPPORTED_VERSION', 'version');
  const m = /^spin-rk1:([a-z2-7]{52}):([0-9A-Za-z]{2})$/.exec(text);
  if (m === null) throw new KitError('KIT_MALFORMED_QR', 'smartpath_id');
  return checkedAccountId(c, m[1]!, m[2]!);
}

// ------------------------------------------------------------------------------------------------- whole kit

export interface KitInput {
  /** Version label as read from the kit title or chosen by the app (`SPRK1`); omitted when only fields were typed. */
  version?: string;
  /** Scanned QR text. */
  qr?: string;
  /** Typed SmartPath ID with its 2-character check. */
  smartPathId?: string;
  /** Typed recovery code with its check symbol. */
  recoveryCode?: string;
}

export interface DecodedKit {
  version: 'SPRK1';
  account_id: string;
  account_id_bytes: Uint8Array;
  code: RecoveryCode;
}

/**
 * RECOVERY §4.4 step 1: checks the kit before anything is sent. Order: version, presence of both fields, SmartPath ID
 * (QR preferred when both are given and must agree), recovery code.
 */
export function decodeKit(c: Sha256, input: KitInput): DecodedKit {
  if (input.version !== undefined && input.version !== KIT_VERSION) throw new KitError('KIT_UNSUPPORTED_VERSION', 'version');
  if (input.qr !== undefined && /^spin-rk([0-9]+):/.test(input.qr) && !input.qr.startsWith(KIT_QR_PREFIX)) {
    throw new KitError('KIT_UNSUPPORTED_VERSION', 'version');
  }
  const hasId = (input.qr ?? '') !== '' || (input.smartPathId ?? '').trim() !== '';
  const hasCode = (input.recoveryCode ?? '').trim() !== '';
  if (!hasId) throw new KitError('KIT_INCOMPLETE', 'smartpath_id');
  if (!hasCode) throw new KitError('KIT_INCOMPLETE', 'recovery_code');
  let accountId: string;
  if ((input.qr ?? '') !== '') {
    accountId = parseKitQr(c, input.qr);
    if ((input.smartPathId ?? '').trim() !== '' && parseKitSmartPathId(c, input.smartPathId) !== accountId) {
      throw new KitError('KIT_ACCOUNT_CHECK_FAILED', 'smartpath_id');
    }
  } else {
    accountId = parseKitSmartPathId(c, input.smartPathId);
  }
  const code = parseRecoveryCode(input.recoveryCode);
  return { version: KIT_VERSION, account_id: accountId, account_id_bytes: parseAccountId(accountId), code };
}

export interface RenderedKit {
  version: 'SPRK1';
  title: string;
  smartPathId: string;
  accountCheck: string;
  qr: string;
  recoveryCode: string;
  created: string;
  instructions: string;
  /** Printable text (the code appears here: print or save it, never log it). */
  text: string;
}

/** The printable kit. `created` is informational (ISO date, YYYY-MM-DD). */
export function renderKit(c: Sha256, accountId: string, code: RecoveryCode, createdMs: number): RenderedKit {
  const created = new Date(createdMs).toISOString().slice(0, 10);
  const smartPathId = formatKitSmartPathId(c, accountId);
  const recoveryCode = code.display();
  const text = [
    KIT_TITLE,
    '',
    `SmartPath ID: ${smartPathId}`,
    `Recovery code: ${recoveryCode}`,
    `Created: ${created}`,
    '',
    KIT_INSTRUCTIONS,
  ].join('\n');
  return {
    version: KIT_VERSION, title: KIT_TITLE, smartPathId, accountCheck: accountCheck(c, accountId), qr: kitQr(c, accountId), recoveryCode,
    created, instructions: KIT_INSTRUCTIONS, text,
  };
}

// ------------------------------------------------------------------------------------------------- derivation

/** HKDF-SHA256 (RFC 5869) on the injected HMAC. */
export function hkdfSha256(c: HmacSha256, ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Uint8Array {
  if (length < 1 || length > 255 * 32) throw new Error('hkdf: bad length');
  const prk = c.hmacSha256(salt, ikm);
  const out = new Uint8Array(length);
  let prev: Uint8Array = new Uint8Array(0);
  for (let i = 0, o = 0; o < length; i++) {
    prev = c.hmacSha256(prk, concatBytes(prev, info, new Uint8Array([i + 1])));
    out.set(prev.subarray(0, Math.min(32, length - o)), o);
    o += 32;
  }
  prk.fill(0);
  return out;
}

export interface RecoveryKeys {
  recovery_seed: Secret;
  recovery_pk: string;
  box_seed: Secret;
  recovery_box_pk: string;
  recovery_id: string;
}

export function deriveRecoveryKeys(c: Sha256 & HmacSha256 & Ed25519Signer & X25519, code: RecoveryCode, accountIdBytes: Uint8Array): RecoveryKeys {
  if (!(accountIdBytes instanceof Uint8Array) || accountIdBytes.length !== 32) throw new Error('account_id_bytes must be 32 bytes');
  const ikm = code.bytes();
  const recoverySeed = hkdfSha256(c, ikm, utf8('smartpath-recovery-v1'), accountIdBytes, 32);
  const boxSeed = hkdfSha256(c, ikm, utf8('smartpath-recovery-box-v1'), accountIdBytes, 32);
  ikm.fill(0);
  const recoveryPk = c.ed25519PublicKey(recoverySeed);
  const boxPk = c.x25519PublicKey(boxSeed);
  const keys: RecoveryKeys = {
    recovery_seed: new Secret(recoverySeed),
    recovery_pk: toHex(recoveryPk),
    box_seed: new Secret(boxSeed),
    recovery_box_pk: toHex(boxPk),
    recovery_id: recoveryIdFromPublicKey(c, recoveryPk),
  };
  recoverySeed.fill(0);
  boxSeed.fill(0);
  return keys;
}
