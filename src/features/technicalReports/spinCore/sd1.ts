/**
 * Request signatures (documentation/identity/API_CONTRACT.md §2.2, §2.3, §2.6).
 *
 * sd1, per request, by the identity device key (the dk1 construction of relay/BRIDGE_DEVICE_AUTH.md with its own
 * prefix and the idempotency key added):
 *
 *   spin-sd1 \n host \n METHOD \n path[?sortedQuery] \n ts \n device_id \n operation_id-or-"-" \n sha256hex(body)
 *
 * sd1 has no query-credential form: the spec puts the credentials only in headers ("no credential keys are in
 * queries"); in sealed mode the same headers travel inside the box, lowercase (§2.6).
 *
 * sc1, the outer header of POST /v1/sealed, by the gateway's carrier key:
 *
 *   spin-sc1 \n host \n POST \n /v1/sealed \n ts \n carrier_pk \n sha256hex(body)
 *
 * The challenge string of §2.3: "spin-auth-v1\n" + host + "\n" + challenge_id + "\n" + nonce + "\n" + device_id.
 */

import type { Ed25519Signer, Ed25519Verifier, Sha256 } from './crypto';
import { verifyEd25519Strict } from './ed25519strict';
import { fromHex, isTs, matches, toHex, utf8 } from './encoding';
import { deviceIdFromPublicKey } from './ids';
import { jcsBytes } from './jcs';

export const SD1 = 'sd1';
export const SD1_PREFIX = 'spin-sd1';
export const SC1 = 'sc1';
export const SC1_PREFIX = 'spin-sc1';
export const AUTH_PREFIX = 'spin-auth-v1';
/** Direct transport window, |now − ts| ≤ 300 s (§2.2). */
export const DIRECT_WINDOW_MS = 300_000;
/** Sealed transport: now − 86,400 s ≤ ts ≤ now + 300 s (§2.2, R-25). */
export const SEALED_PAST_MS = 86_400_000;
export const METHODS: ReadonlySet<string> = new Set(['GET', 'POST', 'PATCH', 'PUT', 'DELETE']);

export class Sd1Error extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = 'Sd1Error';
    this.code = code;
  }
}

export type QueryValue = string | number | undefined;

export interface Sd1Request {
  method: string;
  /** Request host, lowercase, with the port only when it is not the default. In sealed mode the identity host. */
  host: string;
  /** Path without query (`/v1/accounts/sync`). */
  path: string;
  query?: Record<string, QueryValue>;
  /** Epoch milliseconds (server-corrected clock). */
  ts: number;
  /**
   * The body: a JSON object (sent as its JCS, the SDK's only form, §2.6), or exact bytes. Absent for GET.
   */
  body?: Record<string, unknown> | Uint8Array;
  /** operation_id; taken from `body.operation_id` when omitted. Must equal it when both are present. */
  operationId?: string;
  /** Adds X-Spin-Pub (unregistered device: register, link start/status, recovery, rescue rotation, challenge). */
  includePublicKey?: boolean;
}

export interface Sd1Signature {
  device_id: string;
  ts: string;
  sig: string;
  operation_id: string | null;
  pub: string;
  canonical: string;
  /** The exact body bytes that were hashed; send these. */
  bodyBytes: Uint8Array;
  /** HTTP header form (direct transport). */
  headers: Record<string, string>;
  /** Lowercase form for the `headers` member of a sealed plaintext (§2.6). */
  sealedHeaders: Record<string, string>;
}

const HOST_RE = /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*(?::([1-9][0-9]{0,4}))?$/;

export function normalizeHost(host: string): string {
  if (typeof host !== 'string') throw new Sd1Error('INVALID_HOST', 'host must be a string');
  const h = host.toLowerCase();
  const m = HOST_RE.exec(h);
  if (!m) throw new Sd1Error('INVALID_HOST', 'host must be a DNS name or IPv4 address with an optional port');
  if (m[1] !== undefined) {
    const port = Number(m[1]);
    if (port > 65535) throw new Sd1Error('INVALID_HOST', 'port out of range');
    if (port === 443) throw new Sd1Error('INVALID_HOST', 'the default HTTPS port is never written in the canonical host');
  }
  return h;
}

function checkPath(path: string): void {
  if (typeof path !== 'string' || !/^\/[A-Za-z0-9._~!$&'()*+,;=:@%/-]*$/.test(path)) {
    throw new Sd1Error('INVALID_PATH', 'path must start with "/" and carry no query, fragment, space or control character');
  }
}

/** The dk1 rule: sort by key then value (UTF-16 code units), percent-encode, `&`-join. */
export function sd1CanonicalQuery(query: Record<string, QueryValue> | undefined): string {
  const entries: Array<[string, string]> = [];
  for (const key of Object.keys(query ?? {})) {
    const raw = query![key];
    if (raw === undefined) continue;
    if (key.length === 0) throw new Sd1Error('INVALID_QUERY', 'empty query key');
    if (typeof raw === 'number' ? !Number.isSafeInteger(raw) : typeof raw !== 'string') {
      throw new Sd1Error('INVALID_QUERY', `query value of ${key} must be a string or an integer`);
    }
    entries.push([key, String(raw)]);
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

function bodyBytesOf(method: string, body: Sd1Request['body']): Uint8Array {
  if (body === undefined) return new Uint8Array(0);
  if (method === 'GET') throw new Sd1Error('BODY_NOT_ALLOWED', 'GET carries no body');
  if (body instanceof Uint8Array) return body;
  if (body === null || typeof body !== 'object' || Array.isArray(body)) throw new Sd1Error('INVALID_BODY', 'body must be a JSON object or bytes');
  return jcsBytes(body, { profile: 'general' });
}

function resolveOperationId(req: Sd1Request): string | null {
  const fromBody = req.body !== undefined && !(req.body instanceof Uint8Array) ? (req.body as Record<string, unknown>).operation_id : undefined;
  if (fromBody !== undefined && !matches('OperationId', fromBody)) throw new Sd1Error('INVALID_OPERATION_ID', 'body.operation_id must be 32 lowercase hex');
  if (req.operationId !== undefined) {
    if (!matches('OperationId', req.operationId)) throw new Sd1Error('INVALID_OPERATION_ID', 'operation_id must be 32 lowercase hex');
    if (fromBody !== undefined && fromBody !== req.operationId) throw new Sd1Error('OPERATION_ID_MISMATCH', 'X-Spin-Op must equal body.operation_id');
    return req.operationId;
  }
  return (fromBody as string | undefined) ?? null;
}

export function sd1Canonical(c: Sha256, p: { host: string; method: string; path: string; query?: Record<string, QueryValue>; ts: number; deviceId: string; operationId: string | null; bodyBytes: Uint8Array }): string {
  const q = sd1CanonicalQuery(p.query);
  return [
    SD1_PREFIX,
    p.host,
    p.method,
    q.length > 0 ? `${p.path}?${q}` : p.path,
    String(p.ts),
    p.deviceId,
    p.operationId ?? '-',
    toHex(c.sha256(p.bodyBytes)),
  ].join('\n');
}

export function signSd1(c: Sha256 & Ed25519Signer, deviceSeed: Uint8Array, req: Sd1Request): Sd1Signature {
  if (!(deviceSeed instanceof Uint8Array) || deviceSeed.length !== 32) throw new Sd1Error('INVALID_SEED', 'device seed must be 32 bytes');
  const method = typeof req.method === 'string' ? req.method.toUpperCase() : '';
  if (!METHODS.has(method)) throw new Sd1Error('INVALID_METHOD', 'unsupported HTTP method');
  const host = normalizeHost(req.host);
  checkPath(req.path);
  if (!isTs(req.ts)) throw new Sd1Error('INVALID_TS', 'ts must be an integer epoch-millisecond Ts');
  const operationId = resolveOperationId(req);
  const bodyBytes = bodyBytesOf(method, req.body);
  sd1CanonicalQuery(req.query); // validates
  const pk = c.ed25519PublicKey(deviceSeed);
  const deviceId = deviceIdFromPublicKey(c, pk);
  const canonical = sd1Canonical(c, { host, method, path: req.path, query: req.query, ts: req.ts, deviceId, operationId, bodyBytes });
  const sig = toHex(c.ed25519Sign(utf8(canonical), deviceSeed));
  const pub = toHex(pk);
  const ts = String(req.ts);
  const headers: Record<string, string> = { 'X-Spin-Auth': SD1, 'X-Spin-Device': deviceId, 'X-Spin-Ts': ts, 'X-Spin-Sig': sig };
  if (operationId !== null) headers['X-Spin-Op'] = operationId;
  if (req.includePublicKey === true) headers['X-Spin-Pub'] = pub;
  const sealedHeaders: Record<string, string> = {};
  for (const k of Object.keys(headers)) sealedHeaders[k.toLowerCase()] = headers[k]!;
  return { device_id: deviceId, ts, sig, operation_id: operationId, pub, canonical, bodyBytes, headers, sealedHeaders };
}

// ------------------------------------------------------------------------------------------------ shared verifier

export type Sd1Failure =
  | 'missing_auth'
  | 'malformed'
  | 'timestamp_window'
  | 'install_key_mismatch'
  | 'unknown_device'
  | 'operation_id_mismatch'
  | 'signature';

export interface Sd1VerifyRequest {
  method: string;
  host: string;
  path: string;
  query?: Record<string, QueryValue>;
  bodyBytes: Uint8Array;
  /** Header names in any case. */
  headers: Record<string, string | undefined>;
}

export interface Sd1VerifyOptions {
  now: number;
  sealed?: boolean;
  /** Registered `devices.device_public_key` for a device_id, when X-Spin-Pub is absent. */
  registeredKey?: (deviceId: string) => Uint8Array | null | undefined;
}

export type Sd1VerifyResult = { ok: true; device_id: string; operation_id: string | null } | { ok: false; reason: Sd1Failure };

/**
 * The server-side checks of §2.2 in their order, except revocation (a database lookup). Shared so that both sides run
 * the same canonicalisation; the vectors exercise it.
 */
export function verifySd1(c: Sha256 & Ed25519Verifier, req: Sd1VerifyRequest, opts: Sd1VerifyOptions): Sd1VerifyResult {
  const h: Record<string, string> = {};
  for (const k of Object.keys(req.headers)) {
    const v = req.headers[k];
    if (typeof v === 'string') h[k.toLowerCase()] = v;
  }
  const auth = h['x-spin-auth'];
  const device = h['x-spin-device'];
  const tsText = h['x-spin-ts'];
  const sigHex = h['x-spin-sig'];
  if (auth === undefined || device === undefined || tsText === undefined || sigHex === undefined) return { ok: false, reason: 'missing_auth' };
  const op = h['x-spin-op'];
  const pub = h['x-spin-pub'];
  if (
    auth !== SD1 || !matches('DeviceId', device) || !/^[1-9][0-9]{0,15}$/.test(tsText) || !matches('Sig', sigHex) ||
    (op !== undefined && !matches('OperationId', op)) || (pub !== undefined && !matches('Ed25519Pk', pub))
  ) {
    return { ok: false, reason: 'malformed' };
  }
  const ts = Number(tsText);
  const inWindow = opts.sealed === true ? ts >= opts.now - SEALED_PAST_MS && ts <= opts.now + DIRECT_WINDOW_MS : Math.abs(opts.now - ts) <= DIRECT_WINDOW_MS;
  if (!inWindow) return { ok: false, reason: 'timestamp_window' };
  let pk: Uint8Array | null | undefined;
  if (pub !== undefined) {
    pk = fromHex(pub, 32);
    if (deviceIdFromPublicKey(c, pk) !== device) return { ok: false, reason: 'install_key_mismatch' };
  } else {
    pk = opts.registeredKey?.(device);
    if (!pk) return { ok: false, reason: 'unknown_device' };
  }
  // X-Spin-Op must equal the body's operation_id when the body carries one.
  let bodyOp: unknown;
  if (req.bodyBytes.length > 0) {
    try {
      const parsed = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(req.bodyBytes)) as unknown;
      if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) bodyOp = (parsed as Record<string, unknown>).operation_id;
    } catch {
      bodyOp = undefined;
    }
  }
  if (bodyOp !== undefined && bodyOp !== op) return { ok: false, reason: 'operation_id_mismatch' };
  let host: string;
  try {
    host = normalizeHost(req.host);
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  let canonical: string;
  try {
    canonical = sd1Canonical(c, { host, method: req.method.toUpperCase(), path: req.path, query: req.query, ts, deviceId: device, operationId: op ?? null, bodyBytes: req.bodyBytes });
  } catch {
    return { ok: false, reason: 'malformed' };
  }
  const r = verifyEd25519Strict(c, fromHex(sigHex, 64), utf8(canonical), pk);
  if (!r.ok) return { ok: false, reason: 'signature' };
  return { ok: true, device_id: device, operation_id: op ?? null };
}

// ------------------------------------------------------------------------------------------------ sc1 (outer, §2.6)

export interface Sc1Signature {
  canonical: string;
  carrier_pk: string;
  headers: Record<string, string>;
}

export function sc1Canonical(c: Sha256, p: { host: string; ts: number; carrierPkHex: string; body: Uint8Array }): string {
  return [SC1_PREFIX, p.host, 'POST', '/v1/sealed', String(p.ts), p.carrierPkHex, toHex(c.sha256(p.body))].join('\n');
}

/** Signs the outer POST /v1/sealed request with the gateway's carrier key (never its identity device key). */
export function signSc1(c: Sha256 & Ed25519Signer, carrierSeed: Uint8Array, p: { host: string; ts: number; body: Uint8Array }): Sc1Signature {
  if (!(carrierSeed instanceof Uint8Array) || carrierSeed.length !== 32) throw new Sd1Error('INVALID_SEED', 'carrier seed must be 32 bytes');
  if (!isTs(p.ts)) throw new Sd1Error('INVALID_TS', 'ts must be an integer epoch-millisecond Ts');
  if (!(p.body instanceof Uint8Array)) throw new Sd1Error('INVALID_BODY', 'body must be the exact bytes sent');
  const host = normalizeHost(p.host);
  const carrierPk = toHex(c.ed25519PublicKey(carrierSeed));
  const canonical = sc1Canonical(c, { host, ts: p.ts, carrierPkHex: carrierPk, body: p.body });
  const sig = toHex(c.ed25519Sign(utf8(canonical), carrierSeed));
  return {
    canonical,
    carrier_pk: carrierPk,
    headers: { 'X-Spin-Auth': SC1, 'X-Spin-Carrier': carrierPk, 'X-Spin-Ts': String(p.ts), 'X-Spin-Sig': sig },
  };
}

// ------------------------------------------------------------------------------------------ challenge string (§2.3)

export interface ChallengeInput {
  host: string;
  challenge_id: string;
  nonce: string;
  device_id: string;
}

export function authChallengeMessage(p: ChallengeInput): string {
  const host = normalizeHost(p.host);
  if (!matches('Id128', p.challenge_id) || !matches('Nonce', p.nonce) || !matches('DeviceId', p.device_id)) {
    throw new Sd1Error('INVALID_CHALLENGE', 'challenge_id, nonce or device_id malformed');
  }
  return `${AUTH_PREFIX}\n${host}\n${p.challenge_id}\n${p.nonce}\n${p.device_id}`;
}

/** 128-hex signature for POST /v1/auth/verify. */
export function signAuthChallenge(c: Ed25519Signer, deviceSeed: Uint8Array, p: ChallengeInput): string {
  if (!(deviceSeed instanceof Uint8Array) || deviceSeed.length !== 32) throw new Sd1Error('INVALID_SEED', 'device seed must be 32 bytes');
  return toHex(c.ed25519Sign(utf8(authChallengeMessage(p)), deviceSeed));
}
