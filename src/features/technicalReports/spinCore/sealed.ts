/**
 * Sealed (gateway) carriage, client side (documentation/identity/API_CONTRACT.md §2.6, V-03, V-04, V-05, R-30).
 *
 * Request: the plaintext is the JCS of
 *   { v: 1, request_id, method, path, query, headers (sd1, lowercase), body (embedded object), resp_pk, pad }
 * padded with `pad` ("0" characters) to exactly one bucket: 1,024, 2,048, 4,096 or 7,168 bytes, then
 * `crypto_box_seal(plaintext, srv_box_pk)` (injected). The outer body is {"v":1,"kid":<16 hex>,"box":<base64url>}.
 * Every attempt is a fresh seal: new request_id, new resp key, new sd1 timestamp and signature (V-05).
 *
 * Response: `crypto_box_seal(JCS(smartpath-sealed-resp record), resp_pk)`; the record's JCS is exactly 7,168 bytes for
 * every path and outcome. The app checks the srv-sign signature, request_id and request_digest (= SHA-256 of the
 * request plaintext) before using `status` and `body` (§9: only a verified response moves an operation to done).
 *
 * Work stamp (API §7, D-42, D-58, D-69; post-freeze clarification PF-W1 in identity/README.md): an optional `work`
 * member of the plaintext, `{hour, s}` or `{hour, bits, ticket, s}`, the same fields as `X-Spin-Work` on a direct
 * request. It is not part of the request digest. See `workMember` below for the exact encoding.
 *
 * Not built here (left open by the spec, see identity/README.md): GET requests in sealed mode (the spec embeds "the
 * request body as an object" and does not say what a body-less GET carries) and the registration split of the request
 * overflow rule (an outbox-level decision).
 */

import type { Ed25519Signer, Ed25519Verifier, RandomSource, SealedBoxCrypto, Sha256, X25519 } from './crypto';
import { fromBase64Url, fromHex, isTs, matches, toBase64Url, toHex, utf8 } from './encoding';
import { jcs, jcsBytes, parseJsonStrict } from './jcs';
import { buildPaddedRecord, RECORD_TYPES, SEALED_RESPONSE_BYTES, verifyRecord } from './records';
import type { JsonObject, ServerKey } from './records';
import { Secret } from './recoveryKit';
import { signSd1 } from './sd1';

export const SEALED_BUCKETS = [1024, 2048, 4096, 7168] as const;
export const SEALED_MAX_PLAINTEXT = 7168;
export { SEALED_RESPONSE_BYTES };

/** POST paths of the sealed column of API §2.4 (GET /v1/accounts/me and GET /v1/devices: see the module note). */
export const SEALED_POST_PATHS: ReadonlySet<string> = new Set([
  '/v1/accounts/register', '/v1/accounts/sync', '/v1/accounts/rotate', '/v1/accounts/delete',
  '/v1/usernames/check', '/v1/usernames/claim', '/v1/usernames/change',
  '/v1/directory/lookup', '/v1/directory/search',
  '/v1/devices/link/confirm', '/v1/devices/revoke', '/v1/devices/revocations/sync',
  '/v1/recovery/start', '/v1/recovery/complete', '/v1/recovery/status',
  '/v1/friends/request', '/v1/friends/accept', '/v1/friends/reject', '/v1/friends/block',
  '/v1/reports', '/v1/accounts/verification/start', '/v1/accounts/verification/complete', '/v1/appeals',
]);

export type SealedErrorCode =
  | 'SEALED_PATH_NOT_CARRIED'
  | 'SEALED_GET_UNSPECIFIED'
  | 'SEALED_OVERFLOW'
  | 'INVALID_SRV_BOX_KEY'
  | 'BOX_UNREADABLE'
  | 'WRONG_SIZE'
  | 'NOT_CANONICAL'
  | 'INVALID_RECORD'
  | 'BAD_SIGNATURE'
  | 'REQUEST_ID_MISMATCH'
  | 'REQUEST_DIGEST_MISMATCH'
  | 'INVALID_OUTER_RESPONSE'
  | 'INVALID_PLAINTEXT'
  | 'INVALID_WORK';

export class SealedError extends Error {
  readonly code: SealedErrorCode;
  constructor(code: SealedErrorCode, message: string) {
    super(message);
    this.name = 'SealedError';
    this.code = code;
  }
}

export interface SealedRequestInput {
  method: string;
  path: string;
  query?: Record<string, string>;
  /** The request body object (the same JCS bytes the direct transport sends). */
  body: JsonObject;
  /** The configured identity host (never the gateway's). */
  host: string;
  /** Server-corrected epoch ms of this attempt. */
  ts: number;
  /** X-Spin-Pub: only while the device is not registered (register, recovery start/complete/status, rescue rotation). */
  includePublicKey?: boolean;
  /** API §7 work stamp, carried as the plaintext's `work` member (see `workMember`). */
  work?: WorkStamp;
}

export interface SrvBoxKey {
  kid: string;
  /** X25519 public key. */
  pk: Uint8Array;
}

export interface SealedAttempt {
  request_id: string;
  resp_pk: string;
  /** The response key's secret; prints as [redacted]. Keep only until the response is opened. */
  resp_secret: Secret;
  plaintext: Uint8Array;
  /** SHA-256 hex of the plaintext bytes. */
  request_digest: string;
  bucket: number;
  /** The outer POST /v1/sealed body bytes (the gateway signs these with sc1). */
  outer_body: Uint8Array;
  operation_id: string | null;
}

/** The plaintext object before padding; exported for the vectors. */
export function sealedPlaintextObject(p: {
  request_id: string; method: string; path: string; query: Record<string, string>; headers: Record<string, string>;
  body: JsonObject; resp_pk: string; pad: string; work?: WorkStamp;
}): JsonObject {
  const obj: JsonObject = { v: 1, request_id: p.request_id, method: p.method, path: p.path, query: p.query, headers: p.headers, body: p.body, resp_pk: p.resp_pk, pad: p.pad };
  if (p.work !== undefined) obj.work = workMember(p.work);
  return obj;
}

/** Pads to the smallest bucket that fits; throws SEALED_OVERFLOW beyond 7,168 bytes (request overflow rule, V-04). */
export function padToBucket(obj: JsonObject): { plaintext: Uint8Array; bucket: number } {
  const unpadded = utf8(jcs({ ...obj, pad: '' }, { profile: 'general' })).length;
  const bucket = SEALED_BUCKETS.find((b) => b >= unpadded);
  if (bucket === undefined) throw new SealedError('SEALED_OVERFLOW', 'the request does not fit the largest bucket; keep it queued for a direct connection or split it');
  const plaintext = jcsBytes({ ...obj, pad: '0'.repeat(bucket - unpadded) }, { profile: 'general' });
  if (plaintext.length !== bucket) throw new SealedError('INVALID_PLAINTEXT', 'padding did not reach the bucket');
  return { plaintext, bucket };
}

type SealCrypto = Sha256 & Ed25519Signer & X25519 & SealedBoxCrypto & RandomSource;

/**
 * Builds one fresh sealed attempt (V-05). Call it again for every retry; never resend an old box.
 * `fixed` is for vectors only (deterministic request_id and response key).
 */
export function sealRequest(
  c: SealCrypto,
  deviceSeed: Uint8Array,
  input: SealedRequestInput,
  srvBox: SrvBoxKey,
  fixed?: { request_id: string; resp_secret: Uint8Array },
): SealedAttempt {
  const method = input.method.toUpperCase();
  if (method === 'GET') throw new SealedError('SEALED_GET_UNSPECIFIED', 'the spec does not define the sealed form of a body-less GET');
  if (method !== 'POST' || !SEALED_POST_PATHS.has(input.path)) throw new SealedError('SEALED_PATH_NOT_CARRIED', 'this endpoint is not carried in sealed mode (API §2.4)');
  if (!matches('SrvKid', srvBox.kid) || !(srvBox.pk instanceof Uint8Array) || srvBox.pk.length !== 32) throw new SealedError('INVALID_SRV_BOX_KEY', 'srv-box key must be a 16-hex kid and 32 bytes');
  const query = input.query ?? {};
  const work = input.work === undefined ? undefined : workMember(input.work);
  const sd1 = signSd1(c, deviceSeed, { method, host: input.host, path: input.path, query, ts: input.ts, body: input.body, includePublicKey: input.includePublicKey });
  const requestId = fixed?.request_id ?? toHex(c.randomBytes(16));
  if (!matches('Id128', requestId)) throw new SealedError('INVALID_PLAINTEXT', 'request_id must be 32 hex');
  const respSecretBytes = fixed?.resp_secret ?? c.randomBytes(32);
  const respPk = toHex(c.x25519PublicKey(respSecretBytes));
  const obj = sealedPlaintextObject({ request_id: requestId, method, path: input.path, query, headers: sd1.sealedHeaders, body: input.body, resp_pk: respPk, pad: '' });
  if (work !== undefined) obj.work = work;
  const { plaintext, bucket } = padToBucket(obj);
  const box = c.boxSeal(plaintext, srvBox.pk);
  const outer = jcsBytes({ v: 1, kid: srvBox.kid, box: toBase64Url(box) });
  const attempt: SealedAttempt = {
    request_id: requestId,
    resp_pk: respPk,
    resp_secret: new Secret(respSecretBytes),
    plaintext,
    request_digest: toHex(c.sha256(plaintext)),
    bucket,
    outer_body: outer,
    operation_id: sd1.operation_id,
  };
  if (fixed === undefined) respSecretBytes.fill(0);
  return attempt;
}

/** Server-side / test helper: validates a decrypted request plaintext (bucket size, members, canonical form). */
export function parseSealedPlaintext(plaintext: Uint8Array): JsonObject {
  if (!(SEALED_BUCKETS as readonly number[]).includes(plaintext.length)) throw new SealedError('INVALID_PLAINTEXT', 'length is not a bucket size');
  let obj: unknown;
  try {
    obj = parseJsonStrict(new TextDecoder('utf-8', { fatal: true }).decode(plaintext));
  } catch {
    throw new SealedError('INVALID_PLAINTEXT', 'not JSON');
  }
  if (obj === null || typeof obj !== 'object' || Array.isArray(obj)) throw new SealedError('INVALID_PLAINTEXT', 'not an object');
  const o = obj as JsonObject;
  const keys = Object.keys(o).filter((k) => k !== 'work').sort().join(',');
  if (keys !== 'body,headers,method,pad,path,query,request_id,resp_pk,v') throw new SealedError('INVALID_PLAINTEXT', 'unexpected members');
  if (Object.hasOwn(o, 'work') && parseWorkMember(o.work) === null) throw new SealedError('INVALID_PLAINTEXT', 'bad work member');
  if (o.v !== 1 || !matches('Id128', o.request_id) || !matches('X25519Hex', o.resp_pk) || typeof o.pad !== 'string' || !/^0*$/.test(o.pad)) {
    throw new SealedError('INVALID_PLAINTEXT', 'bad member value');
  }
  if (jcs(o, { profile: 'general' }) !== new TextDecoder().decode(plaintext)) throw new SealedError('NOT_CANONICAL', 'plaintext is not canonical JCS');
  return o;
}

// ------------------------------------------------------------------------------------------------- work stamp

/**
 * API §7 work stamp (D-42, D-58, D-69). Post-freeze clarification PF-W1 (identity/README.md), taken from the frozen text
 * and the server's parsers (`workOf` in src/routes/sealed.ts, `parseWork` and `stampMeets` in
 * src/policy/source-pressure.ts of the identity server):
 *
 * - `hour` is the UTC hour number floor(epoch_ms / 3,600,000): an integer, 0 <= hour < 10^10. In the `work` member and
 *   in the 428 `details.hour` it is a JSON integer; in `X-Spin-Work` and in the hash it is ASCII decimal without sign,
 *   leading zeros or exponent (JSON number serialisation of the same integer).
 * - `digest` is the 32 raw bytes of the API §3 request digest of the body (SHA-256(JCS(body)) without a top-level
 *   `integrity_token`, `IdentityOutbox` entry `request_digest`), never the sealed plaintext digest.
 * - `s` is 16 bytes, written as 32 lowercase hex. The stamp meets `bits` when
 *   SHA-256("spin-pow-v1|" ‖ digest bytes ‖ ASCII decimal hour ‖ s bytes) has at least `bits` leading zero bits (most
 *   significant bit of the first byte first).
 * - `bits` (0–99, a JSON integer) and `ticket` (22 base64url characters, opaque, copied from the 428 `details.ticket`)
 *   travel together or not at all: `{hour, bits, ticket, s}` or `{hour, s}`. No other member is allowed.
 * - Direct form: `X-Spin-Work: <hour>.<bits>.<ticket>.<s>` or `<hour>.<s>`. Sealed form: the plaintext's `work` member
 *   with the same values; it is not part of the request digest.
 */
export const WORK_STAMP_PREFIX = 'spin-pow-v1|';
export const WORK_HOUR_MS = 3_600_000;
export const WORK_HOUR_LIMIT = 10_000_000_000;
export const WORK_MAX_BITS = 99;

export interface WorkStamp {
  hour: number;
  /** 16 bytes as 32 lowercase hex. */
  s: string;
  /** Present exactly when `ticket` is: the bits the 428 asked for. */
  bits?: number;
  /** The 428's `details.ticket`, copied unchanged. */
  ticket?: string;
}

/** What a 428 `WORK_REQUIRED` asks for (`details`). */
export interface WorkChallenge {
  bits: number;
  hour: number;
  ticket?: string;
}

const isWorkHour = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) < WORK_HOUR_LIMIT;
const isWorkBits = (x: unknown): x is number => Number.isSafeInteger(x) && (x as number) >= 0 && (x as number) <= WORK_MAX_BITS;
const isWorkS = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{32}$/.test(x);
const isTicket = (x: unknown): x is string => typeof x === 'string' && /^[A-Za-z0-9_-]{22}$/.test(x);
const isDigest = (x: unknown): x is string => typeof x === 'string' && /^[0-9a-f]{64}$/.test(x);

/** The UTC hour number of an epoch-ms time. */
export function workHour(epochMs: number): number {
  if (!Number.isFinite(epochMs) || epochMs < 0) throw new SealedError('INVALID_WORK', 'time must be a non-negative epoch ms');
  const hour = Math.floor(epochMs / WORK_HOUR_MS);
  if (!isWorkHour(hour)) throw new SealedError('INVALID_WORK', 'hour out of range');
  return hour;
}

/** The validated stamp, or null: exactly the forms the server accepts. */
export function parseWorkMember(value: unknown): WorkStamp | null {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) return null;
  const w = value as Record<string, unknown>;
  const names = Object.keys(w).sort().join(',');
  if (!isWorkHour(w.hour) || !isWorkS(w.s)) return null;
  if (names === 'hour,s') return { hour: w.hour, s: w.s };
  if (names === 'bits,hour,s,ticket' && isWorkBits(w.bits) && isTicket(w.ticket)) return { hour: w.hour, bits: w.bits, ticket: w.ticket, s: w.s };
  return null;
}

/** The plaintext's `work` member; throws INVALID_WORK for anything the server would refuse. */
export function workMember(stamp: WorkStamp): JsonObject {
  const p = parseWorkMember(stamp === null || typeof stamp !== 'object' ? stamp
    : Object.fromEntries(Object.entries(stamp).filter(([, v]) => v !== undefined)));
  if (p === null) throw new SealedError('INVALID_WORK', 'work is {hour, s} or {hour, bits, ticket, s} (hour 0..10^10-1, bits 0..99, 22-character ticket, 32-hex s)');
  return p.ticket === undefined ? { hour: p.hour, s: p.s } : { hour: p.hour, bits: p.bits as number, ticket: p.ticket, s: p.s };
}

/** `X-Spin-Work` value of the same stamp (direct requests). */
export function workHeader(stamp: WorkStamp): string {
  const m = workMember(stamp);
  return m.ticket === undefined ? `${m.hour}.${m.s}` : `${m.hour}.${m.bits}.${m.ticket}.${m.s}`;
}

/** The 428 `WORK_REQUIRED` `details` → what to compute; null when they are not usable. */
export function workChallengeOf(details: unknown): WorkChallenge | null {
  if (details === null || typeof details !== 'object' || Array.isArray(details)) return null;
  const d = details as Record<string, unknown>;
  if (!isWorkBits(d.bits) || !isWorkHour(d.hour)) return null;
  if (d.ticket === undefined) return { bits: d.bits, hour: d.hour };
  return isTicket(d.ticket) ? { bits: d.bits, hour: d.hour, ticket: d.ticket } : null;
}

/** "spin-pow-v1|" ‖ digest bytes ‖ ASCII decimal hour; the stamp's 16 bytes follow. */
export function workPreimagePrefix(digest: string, hour: number): Uint8Array {
  if (!isDigest(digest)) throw new SealedError('INVALID_WORK', 'digest must be 64 lowercase hex (the API §3 request digest)');
  if (!isWorkHour(hour)) throw new SealedError('INVALID_WORK', 'hour out of range');
  const head = utf8(WORK_STAMP_PREFIX);
  const tail = utf8(String(hour));
  const out = new Uint8Array(head.length + 32 + tail.length);
  out.set(head, 0);
  out.set(fromHex(digest, 32), head.length);
  out.set(tail, head.length + 32);
  return out;
}

function leadingZeroBits(hash: Uint8Array): number {
  let zeros = 0;
  for (const byte of hash) {
    if (byte === 0) { zeros += 8; continue; }
    return zeros + Math.clz32(byte) - 24;
  }
  return zeros;
}

/** True when the stamp has at least `bits` leading zero bits for (digest, hour). */
export function workStampMeets(c: Sha256, digest: string, hour: number, s: string, bits: number): boolean {
  if (!isWorkS(s)) throw new SealedError('INVALID_WORK', 's must be 32 lowercase hex');
  if (!isWorkBits(bits)) throw new SealedError('INVALID_WORK', 'bits out of range');
  const prefix = workPreimagePrefix(digest, hour);
  const buf = new Uint8Array(prefix.length + 16);
  buf.set(prefix, 0);
  buf.set(fromHex(s, 16), prefix.length);
  return leadingZeroBits(c.sha256(buf)) >= bits;
}

export type WorkSolveResult =
  | { found: true; stamp: WorkStamp; attempts: number }
  /** Not found within `maxAttempts`: call again with `from: next` to continue where this call stopped. */
  | { found: false; attempts: number; next: Uint8Array };

/**
 * Searches for a stamp meeting `challenge.bits` (on average 2^bits hashes). Candidates count up from `from`, a 16-byte
 * big-endian counter; by default a fresh random start, so a resend never repeats a spent stamp (stamps are single
 * use, D-58). Bounded by `maxAttempts` (default 2^20) so the app can run it in background slices. The result carries
 * the challenge's `ticket` and `bits` when it had a ticket, and is the `{hour, s}` form otherwise.
 */
export function solveWorkStamp(
  c: Sha256 & RandomSource,
  digest: string,
  challenge: WorkChallenge,
  opts: { from?: Uint8Array; maxAttempts?: number } = {},
): WorkSolveResult {
  if (challenge === null || typeof challenge !== 'object' || !isWorkBits(challenge.bits)) throw new SealedError('INVALID_WORK', 'bits out of range');
  if (challenge.ticket !== undefined && !isTicket(challenge.ticket)) throw new SealedError('INVALID_WORK', 'ticket must be 22 base64url characters');
  const prefix = workPreimagePrefix(digest, challenge.hour);
  const max = opts.maxAttempts ?? 1 << 20;
  if (!Number.isSafeInteger(max) || max < 1) throw new SealedError('INVALID_WORK', 'maxAttempts must be a positive integer');
  const start = opts.from ?? c.randomBytes(16);
  if (!(start instanceof Uint8Array) || start.length !== 16) throw new SealedError('INVALID_WORK', 'from must be 16 bytes');
  const buf = new Uint8Array(prefix.length + 16);
  buf.set(prefix, 0);
  buf.set(start, prefix.length);
  const s = buf.subarray(prefix.length);
  for (let attempts = 1; attempts <= max; attempts++) {
    if (leadingZeroBits(c.sha256(buf)) >= challenge.bits) {
      const hex = toHex(s);
      const stamp: WorkStamp = challenge.ticket === undefined ? { hour: challenge.hour, s: hex } : { hour: challenge.hour, bits: challenge.bits, ticket: challenge.ticket, s: hex };
      return { found: true, stamp, attempts };
    }
    for (let i = 15; i >= 0; i--) {
      s[i] = (s[i]! + 1) & 0xff;
      if (s[i] !== 0) break;
    }
  }
  return { found: false, attempts: max, next: Uint8Array.from(s) };
}

// ------------------------------------------------------------------------------------------------- responses

export interface VerifiedSealedResponse {
  readonly request_id: string;
  readonly status: number;
  readonly retry_after_s: number | null;
  readonly replayed: boolean;
  readonly body: JsonObject;
  readonly sealed_omitted: readonly string[];
  readonly server_time: number;
}

const VERIFIED = new WeakSet<object>();

/** True only for objects returned by openSealedResponse (the outbox accepts nothing else as a sealed success). */
export function isVerifiedSealedResponse(x: unknown): x is VerifiedSealedResponse {
  return typeof x === 'object' && x !== null && VERIFIED.has(x);
}

/** Outer 200 body `{"v":1,"box":"<base64url>"}` → box bytes. */
export function parseOuterResponse(text: string): Uint8Array {
  let o: unknown;
  try {
    o = parseJsonStrict(text);
  } catch {
    throw new SealedError('INVALID_OUTER_RESPONSE', 'not JSON');
  }
  if (o === null || typeof o !== 'object' || Array.isArray(o)) throw new SealedError('INVALID_OUTER_RESPONSE', 'not an object');
  const r = o as JsonObject;
  if (r.v !== 1 || typeof r.box !== 'string' || Object.keys(r).length !== 2) throw new SealedError('INVALID_OUTER_RESPONSE', 'expected {v:1, box}');
  try {
    return fromBase64Url(r.box);
  } catch {
    throw new SealedError('INVALID_OUTER_RESPONSE', 'box is not canonical base64url');
  }
}

export function openSealedResponse(
  c: Sha256 & Ed25519Verifier & SealedBoxCrypto,
  attempt: Pick<SealedAttempt, 'request_id' | 'request_digest' | 'resp_pk' | 'resp_secret'>,
  box: Uint8Array,
  serverSignKeys: readonly ServerKey[],
): VerifiedSealedResponse {
  const secret = attempt.resp_secret.bytes();
  let pt: Uint8Array | null;
  try {
    pt = c.boxSealOpen(box, fromHex(attempt.resp_pk, 32), secret);
  } finally {
    secret.fill(0);
  }
  if (pt === null) throw new SealedError('BOX_UNREADABLE', 'the response box does not open with this attempt\'s key');
  if (pt.length !== SEALED_RESPONSE_BYTES) throw new SealedError('WRONG_SIZE', 'a sealed response record is exactly 7,168 bytes');
  let parsed: unknown;
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(pt);
    parsed = parseJsonStrict(text);
  } catch {
    throw new SealedError('INVALID_RECORD', 'not JSON');
  }
  let canonical: string;
  try {
    canonical = jcs(parsed);
  } catch {
    throw new SealedError('INVALID_RECORD', 'outside the record profile');
  }
  if (canonical !== text) throw new SealedError('NOT_CANONICAL', 'response is not canonical JCS');
  const rec = parsed as JsonObject;
  if (rec.t !== RECORD_TYPES.sealedResp) throw new SealedError('INVALID_RECORD', 'not a smartpath-sealed-resp record');
  const v = verifyRecord(c, rec, { serverSignKeys });
  if (!v.ok) throw new SealedError(v.code === 'INVALID_IDENTITY' ? 'BAD_SIGNATURE' : 'INVALID_RECORD', v.reason);
  if (rec.request_id !== attempt.request_id) throw new SealedError('REQUEST_ID_MISMATCH', 'response answers another attempt');
  if (rec.request_digest !== attempt.request_digest) throw new SealedError('REQUEST_DIGEST_MISMATCH', 'response answers another plaintext');
  const out: VerifiedSealedResponse = Object.freeze({
    request_id: rec.request_id as string,
    status: rec.status as number,
    retry_after_s: rec.retry_after_s as number | null,
    replayed: rec.replayed as boolean,
    body: rec.body as JsonObject,
    sealed_omitted: Object.freeze([...(rec.sealed_omitted as string[])]),
    server_time: rec.server_time as number,
  });
  VERIFIED.add(out);
  return out;
}

/**
 * Server-side reference (and test helper): the padded, srv-sign-signed response record of §2.6. Throws when it does
 * not fit (the server's overflow rule must shrink the body first).
 */
export function buildSealedResponseRecord(
  c: Sha256 & Ed25519Signer,
  srvSignSeed: Uint8Array,
  r: { request_id: string; request_digest: string; status: number; retry_after_s: number | null; replayed: boolean; body: JsonObject; sealed_omitted: string[]; server_time: number },
): JsonObject {
  if (!isTs(r.server_time)) throw new SealedError('INVALID_RECORD', 'server_time');
  const srvKid = toHex(c.sha256(c.ed25519PublicKey(srvSignSeed)).subarray(0, 8));
  try {
    return buildPaddedRecord(c, { t: RECORD_TYPES.sealedResp, v: 1, ...r, srv_kid: srvKid }, SEALED_RESPONSE_BYTES, srvSignSeed);
  } catch (e) {
    throw new SealedError((e as { reason?: string }).reason === 'overflow' ? 'SEALED_OVERFLOW' : 'INVALID_RECORD', (e as Error).message);
  }
}
