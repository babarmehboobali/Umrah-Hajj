/**
 * Signed records (documentation/identity/API_CONTRACT.md §2.5, D-03, D-04; RECOVERY.md §4.1, §4.5).
 *
 *   signed bytes = ASCII(t + "-v" + v) ‖ 0x00 ‖ JCS(record without its "sig" or "sigs" member)
 *
 * Every record is validated against the exact field list of §2.5 (unknown members refused), its JCS is computed from
 * the parsed value (never from transmitted text), and every signature is checked with SPIN-Ed25519-strict. An unknown
 * `t`/`v` is `UNSUPPORTED_VERSION`.
 */

import type { Ed25519Signer, Ed25519Verifier, Sha256 } from './crypto';
import { verifyEd25519Strict } from './ed25519strict';
import {
  checkDisplayName, codePointLength, concatBytes, fromBase64, fromHex, isScalarString, isTs, isVersion, matches, PERMS,
  PLATFORMS, toHex, utf8,
} from './encoding';
import type { PatternName } from './encoding';
import { accountIdFromPublicKey, deviceIdFromPublicKey, isAccountId } from './ids';
import { jcs, JcsError, parseJsonStrict } from './jcs';

export type RecordErrorCode = 'UNSUPPORTED_VERSION' | 'INVALID_REQUEST' | 'INVALID_IDENTITY';

export class RecordError extends Error {
  readonly code: RecordErrorCode;
  readonly reason: string;
  readonly field: string | undefined;
  constructor(code: RecordErrorCode, reason: string, field?: string) {
    super(field === undefined ? `${code}: ${reason}` : `${code}: ${reason} (${field})`);
    this.name = 'RecordError';
    this.code = code;
    this.reason = reason;
    this.field = field;
  }
}

export type JsonObject = Record<string, unknown>;

// ------------------------------------------------------------------------------------------------- field checks

/** Returns null when the value is acceptable, otherwise a short reason. */
type Check = (v: unknown) => string | null;

const pattern = (name: PatternName): Check => (v) => (matches(name, v) ? null : `not_${name}`);
const accountId: Check = (v) => (isAccountId(v) ? null : 'not_AccountId');
const x25519B64: Check = (v) => {
  if (!matches('X25519B64', v)) return 'not_X25519B64';
  try {
    fromBase64(v, 32);
    return null;
  } catch {
    return 'not_X25519B64';
  }
};
const ts: Check = (v) => (isTs(v) ? null : 'not_Ts');
const version: Check = (v) => (isVersion(v) ? null : 'not_Version');
const bool: Check = (v) => (typeof v === 'boolean' ? null : 'not_boolean');
const oneOf = (values: readonly (string | number)[]): Check => (v) => (values.includes(v as string | number) ? null : 'not_in_enum');
const nullable = (inner: Check): Check => (v) => (v === null ? null : inner(v));
const intRange = (min: number, max: number): Check => (v) => (typeof v === 'number' && Number.isInteger(v) && v >= min && v <= max ? null : 'out_of_range');
const displayName: Check = (v) => {
  const p = checkDisplayName(v);
  return p === null ? null : `display_name_${p}`;
};
const scalarText = (maxCp: number): Check => (v) =>
  typeof v === 'string' && isScalarString(v) && codePointLength(v) <= maxCp ? null : 'bad_text';
const zeros: Check = (v) => (typeof v === 'string' && /^0*$/.test(v) ? null : 'pad_not_zeros');
const plainObject: Check = (v) => (v !== null && typeof v === 'object' && !Array.isArray(v) ? null : 'not_object');
const hex64: Check = (v) => (typeof v === 'string' && /^[0-9a-f]{64}$/.test(v) ? null : 'not_hex64');

// Own-property tests only: `k in fields` would also find Object.prototype members (`constructor`, `toString`, ...), so
// such a member would pass as "known" and never be validated (inside `sigs`, outside the signed bytes, that would let
// a relay alter a record that still verifies).
const hasOwn = (o: object, k: string): boolean => Object.prototype.hasOwnProperty.call(o, k);

const objectOf = (fields: Record<string, Check>, optional: readonly string[] = []): Check => (v) => {
  if (plainObject(v) !== null) return 'not_object';
  const o = v as JsonObject;
  for (const k of Object.keys(o)) if (!hasOwn(fields, k)) return `unknown_member_${k}`;
  for (const k of Object.keys(fields)) {
    if (!hasOwn(o, k)) {
      if (optional.includes(k)) continue;
      return `missing_${k}`;
    }
    const r = fields[k]!(o[k]);
    if (r !== null) return `${k}_${r}`;
  }
  return null;
};

const perms: Check = (v) => {
  if (!Array.isArray(v) || v.length < 1 || v.length > 4) return 'perms_count';
  if (new Set(v).size !== v.length) return 'perms_not_unique';
  for (const p of v) if (!PERMS.includes(p as (typeof PERMS)[number])) return 'perm_unknown';
  return null;
};

// ------------------------------------------------------------------------------------------------- record specs

export type SignatureShape = 'sig' | 'sig_nullable' | 'sigs' | 'none';

interface RecordSpec {
  t: string;
  v: number;
  fields: Record<string, Check>;
  optional: readonly string[];
  shape: SignatureShape;
  /** Names inside `sigs` (shape `sigs`). */
  sigNames?: readonly string[];
  /** Cross-field rules after the per-field checks. */
  rule?: (r: JsonObject) => string | null;
  /** Maximum JCS size in bytes of the full record. */
  maxBytes?: number;
  /** Exact JCS size in bytes of the full record (padded records). */
  exactBytes?: number;
}

/** Card role values: the v1 profile link enum (RoamMesh/Hajj ProfileIdentity.ts VALID_PILGRIM_ROLES, compat §4). */
export const CARD_ROLES = ['pilgrim', 'group_leader', 'family_head', 'mutawwif', 'elderly'] as const;
export const PROFILE_REF_PREFIX = 'https://id.smartpathapps.com/a/';
export const DAY_MS = 86_400_000;

const sig = pattern('Sig');
const sigOrNull = nullable(sig);

const UNAME_CONFIRM_FIELDS = {
  username: pattern('Username'),
  account_id: accountId,
  claim_version: version,
  confirmed_at: ts,
  srv_kid: pattern('SrvKid'),
};

const SPECS: RecordSpec[] = [];
function spec(s: RecordSpec): RecordSpec {
  SPECS.push(s);
  return s;
}

const T = {
  card: 'smartpath-card',
  unameConfirm: 'smartpath-uname-confirm',
  deviceCert: 'smartpath-device-cert',
  unameClaim: 'smartpath-uname-claim',
  succession: 'smartpath-key-succession',
  recoveryAuth: 'smartpath-recovery-auth',
  recoveryProof: 'smartpath-recovery-proof',
  recoveryCancel: 'smartpath-recovery-cancel',
  recoveryState: 'smartpath-recovery-state',
  revocation: 'smartpath-revocation',
  linkRequest: 'smartpath-link-request',
  friendReq: 'smartpath-friend-req',
  friendAccept: 'smartpath-friend-accept',
  sealedResp: 'smartpath-sealed-resp',
  installProof: 'smartpath-install-proof',
  installApproval: 'smartpath-install-approval',
  vouch: 'smartpath-vouch',
  aliasLink: 'smartpath-alias-link',
  meta: 'smartpath-meta',
} as const;
export const RECORD_TYPES = T;

const unameConfirmCheck: Check = (v) => {
  const r = objectOf({ t: oneOf([T.unameConfirm]), v: oneOf([1]), ...UNAME_CONFIRM_FIELDS, sig }, [])(v);
  return r;
};

spec({
  t: T.unameConfirm, v: 1, shape: 'sig', optional: [],
  fields: { ...UNAME_CONFIRM_FIELDS },
});

const CARD_FIELDS: Record<string, Check> = {
  account_id: accountId,
  identity_version: version,
  key_version: version,
  ed25519_pk: pattern('Ed25519Pk'),
  x25519_pk: x25519B64,
  inbox_pk: pattern('X25519Hex'),
  member_id: intRange(1, 65535),
  display_name: displayName,
  username: nullable(pattern('Username')),
  username_status: oneOf(['confirmed', 'provisional', 'none']),
  uname_confirm: unameConfirmCheck,
  role: oneOf(CARD_ROLES),
  issued_at: ts,
  exp: ts,
  profile_ref: (v) => (typeof v === 'string' ? null : 'not_string'),
};
const CARD_OPTIONAL = ['member_id', 'uname_confirm', 'role', 'exp', 'profile_ref'] as const;
const cardRule = (r: JsonObject): string | null => {
  if (r.profile_ref !== undefined && r.profile_ref !== PROFILE_REF_PREFIX + (r.account_id as string)) return 'profile_ref_not_account_url';
  return null;
};
spec({ t: T.card, v: 2, shape: 'sig', optional: CARD_OPTIONAL, fields: CARD_FIELDS, rule: cardRule });

const cardCheck: Check = (v) => {
  const r = objectOf({ t: oneOf([T.card]), v: oneOf([2]), ...CARD_FIELDS, sig }, CARD_OPTIONAL)(v);
  return r ?? cardRule(v as JsonObject);
};

spec({
  t: T.deviceCert, v: 1, shape: 'sig', optional: ['exp'],
  fields: {
    account_id: accountId,
    key_version: version,
    device_id: pattern('DeviceId'),
    device_pk: pattern('Ed25519Pk'),
    app_package: pattern('AppPackage'),
    platform: oneOf(PLATFORMS),
    perms,
    link_nonce: nullable(pattern('Nonce')),
    issued_at: ts,
    exp: ts,
  },
  rule: (r) => {
    if (r.link_nonce !== null) {
      if (r.exp === undefined) return 'exp_required_with_link_nonce';
      if ((r.exp as number) > (r.issued_at as number) + DAY_MS) return 'exp_beyond_24h';
    }
    return null;
  },
});

spec({
  t: T.unameClaim, v: 1, shape: 'sig', optional: [],
  fields: {
    account_id: accountId,
    key_version: version,
    username: pattern('Username'),
    previous_username: nullable(pattern('Username')),
    requested_at: ts,
    operation_id: pattern('OperationId'),
  },
});

spec({
  t: T.succession, v: 1, shape: 'sigs', sigNames: ['from', 'to', 'recovery'], optional: [], maxBytes: 1024,
  fields: {
    account_id: accountId,
    from_key_version: version,
    from_pk: pattern('Ed25519Pk'),
    to_key_version: version,
    to_pk: pattern('Ed25519Pk'),
    authority: oneOf(['previous_key', 'recovery_key']),
    recovery_id: nullable(pattern('Id128')),
    reason: oneOf(['rotation', 'recovery', 'compromise']),
    issued_at: ts,
    sigs: objectOf({ from: sigOrNull, to: sig, recovery: sigOrNull }),
  },
  rule: (r) => {
    const sigs = r.sigs as JsonObject;
    if ((r.to_key_version as number) !== (r.from_key_version as number) + 1) return 'to_key_version_not_from_plus_one';
    if (r.authority === 'recovery_key') {
      if (r.recovery_id === null) return 'recovery_id_required';
      if (sigs.recovery === null || sigs.from !== null) return 'recovery_key_needs_sigs_recovery_only';
    } else {
      if (r.recovery_id !== null) return 'recovery_id_must_be_null';
      if (sigs.from === null || sigs.recovery !== null) return 'previous_key_needs_sigs_from_only';
    }
    return null;
  },
});

spec({
  t: T.recoveryAuth, v: 1, shape: 'sigs', sigNames: ['key', 'prev_recovery'], optional: [],
  fields: {
    account_id: accountId,
    key_version: version,
    recovery_id: pattern('Id128'),
    recovery_pk: pattern('Ed25519Pk'),
    recovery_box_pk: pattern('X25519Hex'),
    prev_recovery_id: nullable(pattern('Id128')),
    issued_at: ts,
    sigs: objectOf({ key: sig, prev_recovery: sigOrNull }),
  },
  rule: (r) => ((r.prev_recovery_id === null) !== ((r.sigs as JsonObject).prev_recovery === null) ? 'prev_recovery_sig_and_id_must_match' : null),
});

spec({
  t: T.recoveryProof, v: 1, shape: 'sig', optional: [],
  fields: {
    account_id: accountId,
    recovery_id: pattern('Id128'),
    challenge_id: pattern('Id128'),
    nonce: pattern('Nonce'),
    new_device_id: pattern('DeviceId'),
  },
});

spec({
  t: T.recoveryCancel, v: 1, shape: 'sig', optional: [],
  fields: {
    account_id: accountId,
    key_version: version,
    target: oneOf(['recovery_request', 'pending_credential']),
    target_id: pattern('Id128'),
    issued_at: ts,
  },
});

export const RECOVERY_STATE_BYTES = 1024;
spec({
  t: T.recoveryState, v: 1, shape: 'none', optional: [], exactBytes: RECOVERY_STATE_BYTES,
  fields: {
    account_id: accountId,
    recovery_id: pattern('Id128'),
    challenge_id: pattern('Id128'),
    nonce: pattern('Nonce'),
    key_version: version,
    current_pk: pattern('Ed25519Pk'),
    identity_version: version,
    username: nullable(pattern('Username')),
    display_name: nullable(displayName),
    contested: bool,
    window_s: oneOf([172_800, 604_800]),
    suspended: bool,
    pad: zeros,
  },
});

const REVOCATION_SIGNER: Record<string, [string, Check]> = {
  account_key: ['key_version', version],
  device: ['device_id', pattern('DeviceId')],
  server: ['srv_kid', pattern('SrvKid')],
  succession: ['to_key_version', version],
};
spec({
  t: T.revocation, v: 1, shape: 'sig_nullable', optional: [],
  fields: {
    account_id: accountId,
    device_id: pattern('DeviceId'),
    identity_version: version,
    reason: oneOf(['lost', 'stolen', 'replaced', 'user_removed', 'compromised', 'moderation', 'account_deleted', 'key_superseded']),
    revoked_at: ts,
    signer: (v) => {
      if (plainObject(v) !== null) return 'not_object';
      const o = v as JsonObject;
      if (typeof o.kind !== 'string' || !hasOwn(REVOCATION_SIGNER, o.kind)) return 'kind_unknown';
      const kind = REVOCATION_SIGNER[o.kind]!;
      return objectOf({ kind: oneOf([o.kind as string]), [kind[0]]: kind[1] })(v);
    },
  },
  rule: (r) => {
    const succession = (r.signer as JsonObject).kind === 'succession';
    if (succession !== (r.sig === null)) return 'sig_null_only_for_succession';
    return null;
  },
});

spec({
  t: T.linkRequest, v: 1, shape: 'sig', optional: [],
  fields: {
    device_id: pattern('DeviceId'),
    device_pk: pattern('Ed25519Pk'),
    app_package: pattern('AppPackage'),
    platform: oneOf(PLATFORMS),
    nonce: pattern('Nonce'),
    created_at: ts,
    exp: ts,
  },
  rule: (r) => ((r.exp as number) > (r.created_at as number) + 600_000 ? 'exp_beyond_10_minutes' : null),
});

const legacyPacket: Check = (v) =>
  typeof v === 'string' && isScalarString(v) && v.startsWith('HUR_FR1:') && codePointLength(v) <= 1500 ? null : 'not_hur_fr1_packet';

spec({
  t: T.friendReq, v: 1, shape: 'sig', optional: ['note'],
  fields: {
    request_id: pattern('Id128'),
    to_account_id: accountId,
    from_card: cardCheck,
    legacy_packet: legacyPacket,
    note: scalarText(140),
    created_at: ts,
    exp: ts,
  },
  rule: (r) => ((r.exp as number) > (r.created_at as number) + 14 * DAY_MS ? 'exp_beyond_14_days' : null),
});

spec({
  t: T.friendAccept, v: 1, shape: 'sig', optional: [],
  fields: {
    request_id: pattern('Id128'),
    to_account_id: accountId,
    from_card: cardCheck,
    legacy_packet: legacyPacket,
    created_at: ts,
  },
});

export const SEALED_RESPONSE_BYTES = 7168;
spec({
  t: T.sealedResp, v: 1, shape: 'sig', optional: [], exactBytes: SEALED_RESPONSE_BYTES,
  fields: {
    request_id: pattern('Id128'),
    request_digest: hex64,
    status: intRange(100, 599),
    retry_after_s: nullable(intRange(1, 86_400)),
    replayed: bool,
    body: plainObject,
    sealed_omitted: (v) =>
      Array.isArray(v) && v.every((s) => typeof s === 'string' && /^[a-z_.]{1,40}$/.test(s)) && new Set(v).size === v.length ? null : 'bad_sections',
    pad: zeros,
    server_time: ts,
    srv_kid: pattern('SrvKid'),
  },
});

spec({
  t: T.installProof, v: 1, shape: 'sig', optional: [],
  fields: {
    installation_id: pattern('DeviceId'),
    installation_pk: pattern('Ed25519Pk'),
    device_id: pattern('DeviceId'),
    app_package: pattern('AppPackage'),
    issued_at: ts,
  },
});

spec({
  t: T.installApproval, v: 1, shape: 'sig', optional: [],
  fields: {
    installation_id: pattern('DeviceId'),
    approver_account_id: accountId,
    approver_key_version: version,
    new_account_id: accountId,
    nonce: pattern('Nonce'),
    issued_at: ts,
    exp: ts,
  },
  rule: (r) => ((r.exp as number) > (r.issued_at as number) + 2 * DAY_MS ? 'exp_beyond_48h' : null),
});

spec({
  t: T.vouch, v: 1, shape: 'sig', optional: [],
  fields: {
    voucher_account_id: accountId,
    voucher_key_version: version,
    vouchee_account_id: accountId,
    nonce: pattern('Nonce'),
    issued_at: ts,
    exp: ts,
  },
  rule: (r) => ((r.exp as number) > (r.issued_at as number) + 2 * DAY_MS ? 'exp_beyond_48h' : null),
});

spec({
  t: T.aliasLink, v: 1, shape: 'sigs', sigNames: ['primary', 'alias'], optional: [],
  fields: {
    primary_account_id: accountId,
    primary_pk: pattern('Ed25519Pk'),
    alias_account_id: accountId,
    alias_pk: pattern('Ed25519Pk'),
    issued_at: ts,
    sigs: objectOf({ primary: sig, alias: sig }),
  },
});

const metaKeys = (pkCheck: Check): Check => (v) => {
  if (!Array.isArray(v) || v.length < 1 || v.length > 4) return 'keys_count';
  for (const k of v) {
    const r = objectOf({ kid: pattern('SrvKid'), pk: pkCheck, not_after: ts })(k);
    if (r !== null) return r;
  }
  return null;
};
spec({
  t: T.meta, v: 1, shape: 'sig', optional: [],
  fields: {
    // ASSUMPTION (spec gives no type): api_versions is an array of "major.minor" strings such as "1.0" (§6.27).
    api_versions: (v) => (Array.isArray(v) && v.length >= 1 && v.every((s) => typeof s === 'string' && /^[0-9]{1,3}\.[0-9]{1,3}$/.test(s)) ? null : 'bad_api_versions'),
    sign_keys: metaKeys(pattern('Ed25519Pk')),
    box_keys: metaKeys(pattern('X25519Hex')),
    issued_at: ts,
  },
});

function specFor(t: unknown, v: unknown): RecordSpec {
  const s = SPECS.find((x) => x.t === t && x.v === v);
  if (s === undefined) throw new RecordError('UNSUPPORTED_VERSION', 'unknown_t_or_v');
  return s;
}

export function isKnownRecordType(t: string, v: number): boolean {
  return SPECS.some((x) => x.t === t && x.v === v);
}

// ------------------------------------------------------------------------------------------------- canonical bytes

function withoutSignatures(record: JsonObject): JsonObject {
  const out: JsonObject = {};
  for (const k of Object.keys(record)) if (k !== 'sig' && k !== 'sigs') out[k] = record[k];
  return out;
}

/** ASCII(t + "-v" + v) ‖ 0x00 ‖ JCS(record without "sig"/"sigs"). */
export function signedBytes(record: JsonObject): Uint8Array {
  const t = record.t;
  const v = record.v;
  if (typeof t !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(t) || !isVersion(v)) throw new RecordError('INVALID_REQUEST', 'bad_t_or_v');
  let body: string;
  try {
    body = jcs(withoutSignatures(record));
  } catch (e) {
    if (e instanceof JcsError) throw new RecordError('INVALID_REQUEST', 'not_canonicalisable', e.path);
    throw e;
  }
  return concatBytes(utf8(`${t}-v${v}`), new Uint8Array([0]), utf8(body));
}

export interface ValidateOptions {
  /** Cards only: `directory` (sent to the server: no member_id, ≤ 2,048 bytes) or `qr` (member_id allowed). */
  cardForm?: 'directory' | 'qr';
}

/** Schema check of a parsed record against §2.5. Throws RecordError. */
export function validateRecord(record: unknown, opts: ValidateOptions = {}): JsonObject {
  if (plainObject(record) !== null) throw new RecordError('INVALID_REQUEST', 'not_object');
  const r = record as JsonObject;
  const s = specFor(r.t, r.v);
  const fields: Record<string, Check> = { t: oneOf([s.t]), v: oneOf([s.v]), ...s.fields };
  if (s.shape === 'sig') fields.sig = sig;
  if (s.shape === 'sig_nullable') fields.sig = sigOrNull;
  const problem = objectOf(fields, s.optional)(r);
  if (problem !== null) throw new RecordError('INVALID_REQUEST', problem);
  const ruleProblem = s.rule?.(r) ?? null;
  if (ruleProblem !== null) throw new RecordError('INVALID_REQUEST', ruleProblem);
  let size: number;
  try {
    size = utf8(jcs(r)).length;
  } catch (e) {
    if (e instanceof JcsError) throw new RecordError('INVALID_REQUEST', 'not_canonicalisable', e.path);
    throw e;
  }
  if (s.maxBytes !== undefined && size > s.maxBytes) throw new RecordError('INVALID_REQUEST', 'too_large');
  if (s.exactBytes !== undefined && size !== s.exactBytes) throw new RecordError('INVALID_REQUEST', 'wrong_padded_size');
  if (s.t === T.card && (opts.cardForm ?? 'directory') === 'directory') {
    if (r.member_id !== undefined) throw new RecordError('INVALID_REQUEST', 'member_id_in_directory_form', 'member_id');
    if (size > 2048) throw new RecordError('INVALID_REQUEST', 'too_large');
  }
  return r;
}

/** Parses transmitted text (duplicate members refused), validates it and returns the parsed record. */
export function parseRecord(text: string, opts: ValidateOptions = {}): JsonObject {
  let parsed: unknown;
  try {
    parsed = parseJsonStrict(text);
  } catch {
    throw new RecordError('INVALID_REQUEST', 'not_json');
  }
  return validateRecord(parsed, opts);
}

// ------------------------------------------------------------------------------------------------- building

export type SignerSeeds = Uint8Array | Record<string, Uint8Array | null>;

const PLACEHOLDER_SIG = '0'.repeat(128);

/**
 * Builds and signs a record: `fields` without sig/sigs. For single-signature records pass the seed; for `sigs` records
 * a map from signature name to seed (null for a signature that is null by the rules).
 */
export function buildRecord(c: Ed25519Signer, fields: JsonObject, seeds: SignerSeeds | null, opts: ValidateOptions = {}): JsonObject {
  const s = specFor(fields.t, fields.v);
  if ('sig' in fields || 'sigs' in fields) throw new RecordError('INVALID_REQUEST', 'fields_must_not_carry_signatures');
  const draft: JsonObject = { ...fields };
  if (s.shape === 'sig' || s.shape === 'sig_nullable') {
    if (s.shape === 'sig_nullable' && seeds === null) {
      draft.sig = null;
      return validateRecord(draft, opts);
    }
    if (!(seeds instanceof Uint8Array)) throw new RecordError('INVALID_REQUEST', 'single_seed_required');
    draft.sig = PLACEHOLDER_SIG;
    validateRecord(draft, opts);
    draft.sig = toHex(c.ed25519Sign(signedBytes(draft), seeds));
    return validateRecord(draft, opts);
  }
  if (s.shape === 'sigs') {
    if (seeds === null || seeds instanceof Uint8Array) throw new RecordError('INVALID_REQUEST', 'sigs_map_required');
    const placeholder: JsonObject = {};
    for (const name of s.sigNames!) placeholder[name] = seeds[name] ? PLACEHOLDER_SIG : null;
    draft.sigs = placeholder;
    validateRecord(draft, opts);
    const bytes = signedBytes(draft);
    const sigs: JsonObject = {};
    for (const name of s.sigNames!) {
      const seed = seeds[name];
      sigs[name] = seed ? toHex(c.ed25519Sign(bytes, seed)) : null;
    }
    draft.sigs = sigs;
    return validateRecord(draft, opts);
  }
  return validateRecord(draft, opts);
}

/**
 * Pads an unsigned or signed record with `pad` zeros so its full JCS (with its 128-hex sig) is exactly `target` bytes,
 * then signs it when a seed is given (recovery-state: 1,024 unsigned; sealed-resp: 7,168 signed, §2.6).
 */
export function buildPaddedRecord(c: Ed25519Signer, fields: JsonObject, target: number, seed: Uint8Array | null): JsonObject {
  const s = specFor(fields.t, fields.v);
  const draft: JsonObject = { ...fields, pad: '' };
  if (s.shape === 'sig') draft.sig = PLACEHOLDER_SIG;
  let size: number;
  try {
    size = utf8(jcs(draft)).length;
  } catch (e) {
    if (e instanceof JcsError) throw new RecordError('INVALID_REQUEST', 'not_canonicalisable', e.path);
    throw e;
  }
  if (size > target) throw new RecordError('INVALID_REQUEST', 'overflow');
  draft.pad = '0'.repeat(target - size);
  if (s.shape === 'sig') {
    if (seed === null) throw new RecordError('INVALID_REQUEST', 'single_seed_required');
    draft.sig = toHex(c.ed25519Sign(signedBytes(draft), seed));
  }
  return validateRecord(draft);
}

// ------------------------------------------------------------------------------------------------- verification

export type VerifyFailure = { ok: false; code: RecordErrorCode; reason: string };
export type VerifyOk = { ok: true; record: JsonObject; notes: string[] };
export type VerifyResult = VerifyOk | VerifyFailure;

export interface ServerKey {
  /** 16 hex = first 8 bytes of SHA-256(pk). */
  kid: string;
  pk: Uint8Array;
}

export interface VerifyContext extends ValidateOptions {
  /** Epoch ms; enables expiry checks (card exp, link-request exp, approval/vouch/friend-req exp, linked cert exp). */
  now?: number;
  /** Account key of (account_id, key_version), from a verified chain (verifyKeyHistory) or pinned contact. */
  accountKey?: (accountId: string, keyVersion: number) => Uint8Array | null | undefined;
  /** Highest key_version verified for the account: records signed under an older one are stale (D-25, R-02). */
  currentKeyVersion?: (accountId: string) => number | undefined;
  /** Pinned srv-sign keys (current and next). */
  serverSignKeys?: readonly ServerKey[];
  /** Pinned srv-mod keys (moderation revocations only). */
  serverModKeys?: readonly ServerKey[];
  /** Identity device key of a device_id (device-signed revocations). */
  deviceKey?: (deviceId: string) => Uint8Array | null | undefined;
  /** recovery_pk of a recovery_id (recovery proofs; rollover co-signature). */
  recoveryKey?: (recoveryId: string) => Uint8Array | null | undefined;
}

export function serverKid(c: Sha256, pk: Uint8Array): string {
  return toHex(c.sha256(pk).subarray(0, 8));
}

/** recovery_id = hex(SHA-256("spin-recovery-id-v1|" ‖ recovery_pk)[0..16]) (RECOVERY §4.1, V-02). */
export function recoveryIdFromPublicKey(c: Sha256, recoveryPk: Uint8Array): string {
  return toHex(c.sha256(concatBytes(utf8('spin-recovery-id-v1|'), recoveryPk)).subarray(0, 16));
}

type Crypto = Sha256 & Ed25519Verifier;

class Fail extends Error {
  readonly code: RecordErrorCode;
  readonly reason: string;
  constructor(code: RecordErrorCode, reason: string) {
    super(reason);
    this.code = code;
    this.reason = reason;
  }
}

function checkSig(c: Crypto, sigHex: unknown, bytes: Uint8Array, pk: Uint8Array | null | undefined, what: string): void {
  if (!pk) throw new Fail('INVALID_IDENTITY', `${what}_key_unknown`);
  if (typeof sigHex !== 'string') throw new Fail('INVALID_IDENTITY', `${what}_signature_missing`);
  const r = verifyEd25519Strict(c, fromHex(sigHex, 64), bytes, pk);
  if (!r.ok) throw new Fail('INVALID_IDENTITY', `${what}_signature_${r.reason}`);
}

function serverKeyFor(c: Sha256, keys: readonly ServerKey[] | undefined, kid: string): Uint8Array {
  const k = keys?.find((x) => x.kid === kid);
  if (!k) throw new Fail('INVALID_IDENTITY', 'server_key_not_pinned');
  if (serverKid(c, k.pk) !== kid) throw new Fail('INVALID_IDENTITY', 'server_kid_mismatch');
  return k.pk;
}

function resolveAccountKey(c: Crypto, ctx: VerifyContext, accountId: string, keyVersion: number, claimedPkHex?: string): Uint8Array {
  const current = ctx.currentKeyVersion?.(accountId);
  if (current !== undefined && keyVersion < current) throw new Fail('INVALID_IDENTITY', 'stale_key_version');
  let pk = ctx.accountKey?.(accountId, keyVersion) ?? null;
  if (!pk && keyVersion === 1 && claimedPkHex !== undefined) {
    // Genesis binding (§2.5): account_id == base32(SHA-256("smartpath-account-v1|" ‖ ed25519_pk)).
    const claimed = fromHex(claimedPkHex, 32);
    if (accountIdFromPublicKey(c, claimed) !== accountId) throw new Fail('INVALID_IDENTITY', 'account_id_key_mismatch');
    pk = claimed;
  }
  if (!pk) throw new Fail('INVALID_IDENTITY', 'account_key_unknown');
  if (claimedPkHex !== undefined && toHex(pk) !== claimedPkHex) throw new Fail('INVALID_IDENTITY', 'account_key_mismatch');
  return pk;
}

function checkNotExpired(ctx: VerifyContext, exp: unknown, reason: string): void {
  if (ctx.now !== undefined && typeof exp === 'number' && ctx.now > exp) throw new Fail('INVALID_IDENTITY', reason);
}

function verifyCardInner(c: Crypto, card: JsonObject, ctx: VerifyContext, notes: string[]): void {
  const pk = resolveAccountKey(c, ctx, card.account_id as string, card.key_version as number, card.ed25519_pk as string);
  checkSig(c, card.sig, signedBytes(card), pk, 'card');
  checkNotExpired(ctx, card.exp, 'card_expired');
  const uc = card.uname_confirm as JsonObject | undefined;
  if (uc !== undefined) {
    if (uc.account_id !== card.account_id || uc.username !== card.username) throw new Fail('INVALID_IDENTITY', 'uname_confirm_mismatch');
    checkSig(c, uc.sig, signedBytes(uc), serverKeyFor(c, ctx.serverSignKeys, uc.srv_kid as string), 'uname_confirm');
    notes.push('uname_confirm_verified');
  }
}

/**
 * Full verification of one record: schema, then the signer rules of §2.5 for its type. Successions are verified as a
 * chain with verifyKeyHistory; a succession passed here is checked on its own (sigs.from/sigs.to, and sigs.recovery
 * when ctx.recoveryKey knows the recovery_pk).
 */
export function verifyRecord(c: Crypto, record: unknown, ctx: VerifyContext = {}): VerifyResult {
  const notes: string[] = [];
  try {
    const r = validateRecord(record, ctx);
    const bytes = signedBytes(r);
    switch (r.t) {
      case T.card:
        verifyCardInner(c, r, ctx, notes);
        break;
      case T.unameConfirm:
      case T.sealedResp:
        checkSig(c, r.sig, bytes, serverKeyFor(c, ctx.serverSignKeys, r.srv_kid as string), 'server');
        break;
      case T.meta: {
        const keys = ctx.serverSignKeys ?? [];
        if (!keys.some((k) => verifyEd25519Strict(c, fromHex(r.sig as string, 64), bytes, k.pk).ok)) throw new Fail('INVALID_IDENTITY', 'meta_not_signed_by_pinned_key');
        for (const k of r.sign_keys as JsonObject[]) {
          if (serverKid(c, fromHex(k.pk as string, 32)) !== k.kid) throw new Fail('INVALID_IDENTITY', 'server_kid_mismatch');
        }
        break;
      }
      case T.deviceCert: {
        if (deviceIdFromPublicKey(c, fromHex(r.device_pk as string, 32)) !== r.device_id) throw new Fail('INVALID_IDENTITY', 'device_id_key_mismatch');
        const pk = resolveAccountKey(c, ctx, r.account_id as string, r.key_version as number);
        checkSig(c, r.sig, bytes, pk, 'device_cert');
        if (r.link_nonce !== null) checkNotExpired(ctx, r.exp, 'cert_expired');
        break;
      }
      case T.unameClaim:
      case T.recoveryCancel:
        checkSig(c, r.sig, bytes, resolveAccountKey(c, ctx, r.account_id as string, r.key_version as number), 'account');
        break;
      case T.recoveryAuth: {
        if (recoveryIdFromPublicKey(c, fromHex(r.recovery_pk as string, 32)) !== r.recovery_id) throw new Fail('INVALID_IDENTITY', 'recovery_id_key_mismatch');
        const sigs = r.sigs as JsonObject;
        checkSig(c, sigs.key, bytes, resolveAccountKey(c, ctx, r.account_id as string, r.key_version as number), 'recovery_auth_key');
        if (r.prev_recovery_id !== null) {
          const prev = ctx.recoveryKey?.(r.prev_recovery_id as string);
          if (prev) checkSig(c, sigs.prev_recovery, bytes, prev, 'prev_recovery');
          else notes.push('prev_recovery_not_checked');
        }
        break;
      }
      case T.recoveryProof: {
        const pk = ctx.recoveryKey?.(r.recovery_id as string);
        if (pk && recoveryIdFromPublicKey(c, pk) !== r.recovery_id) throw new Fail('INVALID_IDENTITY', 'recovery_id_key_mismatch');
        checkSig(c, r.sig, bytes, pk, 'recovery_proof');
        break;
      }
      case T.succession:
        verifySuccessionSignatures(c, r, ctx.recoveryKey?.((r.recovery_id as string | null) ?? '') ?? null);
        break;
      case T.revocation: {
        const signer = r.signer as JsonObject;
        if (signer.kind === 'account_key') {
          checkSig(c, r.sig, bytes, resolveAccountKey(c, ctx, r.account_id as string, signer.key_version as number), 'revocation');
        } else if (signer.kind === 'device') {
          checkSig(c, r.sig, bytes, ctx.deviceKey?.(signer.device_id as string), 'revocation_device');
          notes.push('device_permission_checked_by_server');
        } else if (signer.kind === 'server') {
          checkSig(c, r.sig, bytes, serverKeyFor(c, ctx.serverModKeys, signer.srv_kid as string), 'revocation_server');
        } else {
          notes.push('authority_is_succession_record');
        }
        break;
      }
      case T.linkRequest: {
        const pk = fromHex(r.device_pk as string, 32);
        if (deviceIdFromPublicKey(c, pk) !== r.device_id) throw new Fail('INVALID_IDENTITY', 'device_id_key_mismatch');
        checkSig(c, r.sig, bytes, pk, 'link_request');
        checkNotExpired(ctx, r.exp, 'link_request_expired');
        break;
      }
      case T.friendReq:
      case T.friendAccept: {
        const card = r.from_card as JsonObject;
        verifyCardInner(c, card, { ...ctx }, notes);
        checkSig(c, r.sig, bytes, fromHex(card.ed25519_pk as string, 32), 'friend');
        if (r.t === T.friendReq) checkNotExpired(ctx, r.exp, 'friend_request_expired');
        break;
      }
      case T.installProof: {
        const pk = fromHex(r.installation_pk as string, 32);
        if (deviceIdFromPublicKey(c, pk) !== r.installation_id) throw new Fail('INVALID_IDENTITY', 'installation_id_key_mismatch');
        checkSig(c, r.sig, bytes, pk, 'install_proof');
        break;
      }
      case T.installApproval:
        checkSig(c, r.sig, bytes, resolveAccountKey(c, ctx, r.approver_account_id as string, r.approver_key_version as number), 'install_approval');
        checkNotExpired(ctx, r.exp, 'approval_expired');
        break;
      case T.vouch:
        checkSig(c, r.sig, bytes, resolveAccountKey(c, ctx, r.voucher_account_id as string, r.voucher_key_version as number), 'vouch');
        checkNotExpired(ctx, r.exp, 'vouch_expired');
        break;
      case T.aliasLink: {
        const sigs = r.sigs as JsonObject;
        checkSig(c, sigs.primary, bytes, fromHex(r.primary_pk as string, 32), 'alias_primary');
        checkSig(c, sigs.alias, bytes, fromHex(r.alias_pk as string, 32), 'alias_alias');
        notes.push('account_key_binding_checked_by_caller');
        break;
      }
      case T.recoveryState:
        notes.push('unsigned_record');
        break;
      default:
        throw new Fail('UNSUPPORTED_VERSION', 'unknown_t_or_v');
    }
    return { ok: true, record: r, notes };
  } catch (e) {
    if (e instanceof Fail || e instanceof RecordError) return { ok: false, code: e.code, reason: e.reason };
    throw e;
  }
}

function verifySuccessionSignatures(c: Crypto, s: JsonObject, recoveryPk: Uint8Array | null): void {
  const bytes = signedBytes(s);
  const sigs = s.sigs as JsonObject;
  if (s.authority === 'previous_key') {
    checkSig(c, sigs.from, bytes, fromHex(s.from_pk as string, 32), 'succession_from');
  } else {
    checkSig(c, sigs.recovery, bytes, recoveryPk, 'succession_recovery');
  }
  checkSig(c, sigs.to, bytes, fromHex(s.to_pk as string, 32), 'succession_to');
}

export interface KeyHistory {
  account_id: string;
  /** keys[i] is the hex account key of key_version first_version + i. */
  keys: string[];
  first_version: number;
  current_version: number;
  current_pk: string;
}

/**
 * Verifies a key-succession chain (RECOVERY.md §4.5; API §2.5): account_id = H(genesis pk) (or a pinned start key);
 * each succession's from_pk equals the previous key; `previous_key` authority needs sigs.from; `recovery_key` needs
 * sigs.recovery by a recovery_pk from a smartpath-recovery-auth whose sigs.key was made by the key current when it
 * was registered; sigs.to always. The rollover co-signature is not needed by contacts.
 */
export function verifyKeyHistory(
  c: Crypto,
  accountIdText: string,
  start: { genesis_pk: Uint8Array } | { key_version: number; pk: Uint8Array },
  successions: readonly unknown[],
  recoveryAuths: readonly unknown[] = [],
): { ok: true; history: KeyHistory } | VerifyFailure {
  try {
    let version: number;
    let pk: Uint8Array;
    if ('genesis_pk' in start) {
      if (accountIdFromPublicKey(c, start.genesis_pk) !== accountIdText) throw new Fail('INVALID_IDENTITY', 'account_id_key_mismatch');
      version = 1;
      pk = start.genesis_pk;
    } else {
      version = start.key_version;
      pk = start.pk;
    }
    const firstVersion = version;
    const keys = [toHex(pk)];
    const auths = recoveryAuths.map((a) => validateRecord(a));
    for (const raw of successions) {
      const s = validateRecord(raw);
      if (s.t !== T.succession) throw new Fail('INVALID_REQUEST', 'not_a_succession');
      if (s.account_id !== accountIdText) throw new Fail('INVALID_IDENTITY', 'succession_account_mismatch');
      if (s.from_key_version !== version || s.from_pk !== toHex(pk)) throw new Fail('INVALID_IDENTITY', 'bad_chain');
      let recoveryPk: Uint8Array | null = null;
      if (s.authority === 'recovery_key') {
        const auth = auths.find((a) => a.t === T.recoveryAuth && a.recovery_id === s.recovery_id && a.account_id === accountIdText);
        if (!auth) throw new Fail('INVALID_IDENTITY', 'recovery_auth_missing');
        const authVersion = auth.key_version as number;
        if (authVersion < firstVersion || authVersion > version) throw new Fail('INVALID_IDENTITY', 'recovery_auth_key_version');
        const authKey = fromHex(keys[authVersion - firstVersion]!, 32);
        const res = verifyRecord(c, auth, { accountKey: (_a, v) => (v === authVersion ? authKey : null) });
        if (!res.ok) throw new Fail(res.code, `recovery_auth_${res.reason}`);
        recoveryPk = fromHex(auth.recovery_pk as string, 32);
      }
      verifySuccessionSignatures(c, s, recoveryPk);
      version = s.to_key_version as number;
      pk = fromHex(s.to_pk as string, 32);
      keys.push(toHex(pk));
    }
    return { ok: true, history: { account_id: accountIdText, keys, first_version: firstVersion, current_version: version, current_pk: toHex(pk) } };
  } catch (e) {
    if (e instanceof Fail || e instanceof RecordError) return { ok: false, code: e.code, reason: e.reason };
    throw e;
  }
}

/** Account-key resolver over a verified KeyHistory, for VerifyContext.accountKey and currentKeyVersion. */
export function historyResolver(h: KeyHistory): Pick<VerifyContext, 'accountKey' | 'currentKeyVersion'> {
  return {
    accountKey: (a, v) => (a === h.account_id && v >= h.first_version && v <= h.current_version ? fromHex(h.keys[v - h.first_version]!, 32) : null),
    currentKeyVersion: (a) => (a === h.account_id ? h.current_version : undefined),
  };
}
