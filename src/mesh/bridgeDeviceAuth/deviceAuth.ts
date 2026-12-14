/**
 * SmartPath bridge device authentication, scheme `dk1` (client side). Spec: relay/BRIDGE_DEVICE_AUTH.md.
 *
 * Replaces the one HMAC key compiled into every APK with a per-device Ed25519 key generated on the phone. The install
 * id is derived from the public key, so the bridge needs no secret and no enrolment table: it checks that the id
 * matches the key and that the signature is valid. Crypto is injected by the host app (as in the group kit), so this
 * file has no dependencies and runs unchanged in React Native, Node and the SDK tests.
 *
 * Plain TypeScript with erasable syntax only (Node's type stripping can run it directly).
 */

export const DK1 = 'dk1';
export const DK1_INSTALL_LABEL = 'umb-dk1-install|';
export const DK1_CANONICAL_PREFIX = 'umb-dk1';
/** Query keys that carry the credentials themselves and are not signed. */
export const DK1_UNSIGNED_QUERY_KEYS: ReadonlySet<string> = new Set(['sig', 'i', 'ts', 'ses', 'pub', 'a']);

export interface DeviceAuthCrypto {
  sha256(data: Uint8Array): Uint8Array;
  /** 32-byte Ed25519 public key for a 32-byte secret seed. */
  ed25519PublicKey(secretSeed: Uint8Array): Uint8Array;
  /** 64-byte Ed25519 signature (RFC 8032, pure). */
  ed25519Sign(message: Uint8Array, secretSeed: Uint8Array): Uint8Array;
}

export interface Dk1Request {
  method: string;
  /** Host the request goes to, with the port when it is not the default (`roammesh-bridge.example.dev`, `10.0.2.2:8787`). */
  host: string;
  /** Path without query (`/v1/frames`). */
  path: string;
  /** Query parameters that are sent with the request (credential keys are ignored if present). */
  params?: Record<string, string | number | undefined>;
  /** Epoch milliseconds. */
  ts: number;
  /** Exact request body bytes or text (UTF-8); empty for GET and WebSocket upgrades. */
  body?: Uint8Array | string;
}

export interface Dk1Signature {
  install: string;
  ts: string;
  pub: string;
  sig: string;
  /** Header form, for HTTP requests. */
  headers: Record<string, string>;
  /** Query form, for WebSocket upgrades (the client cannot set headers there). Merge with the request's own params. */
  query: Record<string, string>;
}

const te = new TextEncoder();

export function toHex(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i++) s += bytes[i]!.toString(16).padStart(2, '0');
  return s;
}

export function toBase64Url(bytes: Uint8Array): string {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
  let out = '';
  let i = 0;
  for (; i + 2 < bytes.length; i += 3) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
    out += alphabet[(n >> 18) & 63]! + alphabet[(n >> 12) & 63]! + alphabet[(n >> 6) & 63]! + alphabet[n & 63]!;
  }
  const rest = bytes.length - i;
  if (rest === 1) {
    const n = bytes[i]! << 16;
    out += alphabet[(n >> 18) & 63]! + alphabet[(n >> 12) & 63]!;
  } else if (rest === 2) {
    const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
    out += alphabet[(n >> 18) & 63]! + alphabet[(n >> 12) & 63]! + alphabet[(n >> 6) & 63]!;
  }
  return out;
}

function concat(a: Uint8Array, b: Uint8Array): Uint8Array {
  const out = new Uint8Array(a.length + b.length);
  out.set(a, 0);
  out.set(b, a.length);
  return out;
}

/** 32 lowercase hex characters: the first 16 bytes of SHA-256("umb-dk1-install|" ‖ public key). */
export function installIdForPublicKey(c: DeviceAuthCrypto, publicKey: Uint8Array): string {
  if (publicKey.length !== 32) throw new Error('dk1: public key must be 32 bytes');
  return toHex(c.sha256(concat(te.encode(DK1_INSTALL_LABEL), publicKey)).subarray(0, 16));
}

/** Sorted, percent-encoded query without the credential keys (same rules as the legacy HMAC canonical string). */
export function dk1CanonicalQuery(params: Record<string, string | number | undefined> | undefined): string {
  const entries: Array<[string, string]> = [];
  for (const key of Object.keys(params ?? {})) {
    if (DK1_UNSIGNED_QUERY_KEYS.has(key)) continue;
    const raw = params![key];
    if (raw === undefined) continue;
    entries.push([key, String(raw)]);
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join('&');
}

/**
 * "umb-dk1\n" + host + "\n" + METHOD + "\n" + path[?query] + "\n" + ts + "\n" + install + "\n" + sha256hex(body).
 * Naming the host stops a signature made for one bridge from being replayed against another.
 */
export function dk1Canonical(c: DeviceAuthCrypto, req: Dk1Request, install: string): string {
  const query = dk1CanonicalQuery(req.params);
  const pathPart = query.length > 0 ? `${req.path}?${query}` : req.path;
  const body = req.body === undefined ? new Uint8Array(0) : typeof req.body === 'string' ? te.encode(req.body) : req.body;
  return [
    DK1_CANONICAL_PREFIX,
    req.host.toLowerCase(),
    req.method.toUpperCase(),
    pathPart,
    String(req.ts),
    install,
    toHex(c.sha256(body)),
  ].join('\n');
}

export function signDk1(c: DeviceAuthCrypto, secretSeed: Uint8Array, req: Dk1Request): Dk1Signature {
  if (secretSeed.length !== 32) throw new Error('dk1: secret seed must be 32 bytes');
  const publicKey = c.ed25519PublicKey(secretSeed);
  const install = installIdForPublicKey(c, publicKey);
  const sig = toHex(c.ed25519Sign(te.encode(dk1Canonical(c, req, install)), secretSeed));
  const pub = toBase64Url(publicKey);
  const ts = String(req.ts);
  return {
    install,
    ts,
    pub,
    sig,
    headers: { 'x-umb-auth': DK1, 'x-umb-install': install, 'x-umb-ts': ts, 'x-umb-pub': pub, 'x-umb-sig': sig },
    query: { a: DK1, i: install, ts, pub, sig },
  };
}
