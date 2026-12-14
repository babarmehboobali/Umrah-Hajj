// Request authentication for umrah-mesh-bridge (no Cloudflare runtime imports, so Node tests run it directly).
//
// Two schemes, chosen per request:
//   dk1   per-device Ed25519 signature, no server secret (src/deviceauth.js, vendored byte-identical from the SDK,
//         commit 69e2b53; spec relay/BRIDGE_DEVICE_AUTH.md). Used when the request says x-umb-auth: dk1 (or query a=dk1).
//   hmac  legacy: HMAC-SHA-256 with APP_HMAC_KEY, the one key compiled into every older APK.
//
// env.AUTH_MODES decides which are accepted: "device", "device,hmac" or "hmac". Empty or unset: "hmac", exactly the
// behaviour before dk1 (spec relay/BRIDGE_DEVICE_AUTH.md), so deploying this code changes nothing until someone sets
// the variable; dk1 is turned on only by an explicit value, which in production is an owner decision. Any other value
// accepts nothing (fail closed; /v1/health then reports auth "invalid"). env.BRIDGE_HOSTS: comma list of host[:port] dk1 signatures may name;
// empty = any host routed here.
//
// Play Integrity (ATTEST_MODE) and the rate limits apply after either scheme, keyed on the authenticated install id.

import { AUTH_SKEW_MS, canonicalString, isValidInstallId } from "./protocol.js";
import { attestMode, verifySession } from "./attest.js";
import { isDk1Request, verifyDk1 } from "./deviceauth.js";

const MODE_SETS = {
  device: { device: true, hmac: false },
  hmac: { device: false, hmac: true },
  "device,hmac": { device: true, hmac: true },
};

function hasHmacKey(env) {
  return typeof env?.APP_HMAC_KEY === "string" && env.APP_HMAC_KEY.length > 0;
}

/** { device, hmac, valid, label } from env.AUTH_MODES (see the header). */
export function authModes(env) {
  const raw = typeof env?.AUTH_MODES === "string" ? env.AUTH_MODES.trim().toLowerCase() : "";
  // Empty or unset: legacy HMAC only (with no APP_HMAC_KEY nothing authenticates: server_unconfigured, as before dk1).
  if (!raw) return { device: false, hmac: true, valid: true, label: "hmac" };
  const parts = [...new Set(raw.split(",").map((p) => p.trim()).filter(Boolean))].sort();
  const key = parts.join(",");
  const set = MODE_SETS[key];
  if (!set) return { device: false, hmac: false, valid: false, label: "invalid" };
  return { ...set, valid: true, label: key };
}

/** Lowercase host[:port] list from env.BRIDGE_HOSTS; empty means any host. */
export function allowedHosts(env) {
  const raw = typeof env?.BRIDGE_HOSTS === "string" ? env.BRIDGE_HOSTS : "";
  return raw.split(",").map((h) => h.trim().toLowerCase()).filter(Boolean);
}

/** What /v1/health reports: can this Worker authenticate anything at all? */
export function authConfigured(env) {
  const m = authModes(env);
  return m.valid && (m.device || (m.hmac && hasHmacKey(env)));
}

function bytesToHex(buffer) {
  const bytes = new Uint8Array(buffer);
  let out = "";
  for (let i = 0; i < bytes.length; i++) out += bytes[i].toString(16).padStart(2, "0");
  return out;
}

function hexToBytes(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || !/^[0-9a-fA-F]+$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  return out;
}

function constantTimeEqual(a, b) {
  if (!(a instanceof Uint8Array) || !(b instanceof Uint8Array)) return false;
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}

async function sha256Hex(data) {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  return bytesToHex(await crypto.subtle.digest("SHA-256", bytes));
}

let cachedHmacSecret = null;
let cachedHmacKey = null;

async function hmacSha256Bytes(secretKey, message) {
  const enc = new TextEncoder();
  if (!cachedHmacKey || cachedHmacSecret !== secretKey) {
    cachedHmacKey = await crypto.subtle.importKey("raw", enc.encode(secretKey), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
    cachedHmacSecret = secretKey;
  }
  return new Uint8Array(await crypto.subtle.sign("HMAC", cachedHmacKey, enc.encode(message)));
}

/** Legacy HMAC-SHA-256 check (unchanged rules), from headers or query parameters. */
async function verifyHmac(request, url, env, rawBodyBytes, nowMs) {
  const secret = env.APP_HMAC_KEY;
  if (!secret || typeof secret !== "string") return { ok: false, reason: "server_unconfigured" };

  const install = request.headers.get("x-umb-install") || url.searchParams.get("i") || "";
  const tsStr = request.headers.get("x-umb-ts") || url.searchParams.get("ts") || "";
  const sigHex = request.headers.get("x-umb-sig") || url.searchParams.get("sig") || "";

  if (!install || !tsStr || !sigHex) return { ok: false, reason: "missing_auth" };
  if (!isValidInstallId(install)) return { ok: false, reason: "invalid_install_id" };
  if (!/^\d{10,16}$/.test(tsStr)) return { ok: false, reason: "invalid_timestamp" };
  const tsNum = Number(tsStr);
  if (!Number.isFinite(tsNum) || Math.abs(nowMs - tsNum) > AUTH_SKEW_MS) return { ok: false, reason: "timestamp_skew" };

  const providedSigBytes = hexToBytes(sigHex);
  if (!providedSigBytes || providedSigBytes.length !== 32) return { ok: false, reason: "invalid_sig_format" };

  const bodyHash = await sha256Hex(rawBodyBytes ?? new Uint8Array(0));
  const canonical = canonicalString(request.method, url, tsStr, install, bodyHash);
  const expectedSigBytes = await hmacSha256Bytes(secret, canonical);
  if (!constantTimeEqual(providedSigBytes, expectedSigBytes)) return { ok: false, reason: "signature_mismatch" };
  return { ok: true, install: install.toLowerCase() };
}

/**
 * Authenticates an operational request. Returns { ok: true, install, scheme } or { ok: false, reason }.
 * opts.nowMs (default Date.now()) for tests; opts.log(level, event, meta) for the attestation "observe" log line.
 */
export async function authenticateRequest(request, url, env, rawBodyBytes, opts = {}) {
  const nowMs = opts.nowMs ?? Date.now();
  const modes = authModes(env);
  if (!modes.valid) return { ok: false, reason: "auth_modes_invalid" };

  let auth;
  if (isDk1Request(request, url)) {
    if (!modes.device) return { ok: false, reason: "device_auth_disabled" };
    const v = await verifyDk1(request, url, rawBodyBytes ?? new Uint8Array(0), { nowMs, allowedHosts: allowedHosts(env) });
    if (!v.ok) return v;
    auth = { ok: true, install: v.install, scheme: "dk1" };
  } else {
    if (!modes.hmac) return { ok: false, reason: "hmac_auth_disabled" };
    const v = await verifyHmac(request, url, env, rawBodyBytes, nowMs);
    if (!v.ok) return v;
    auth = { ...v, scheme: "hmac" };
  }

  // Play Integrity (prepared, off by default): in "require" mode a valid signature alone is not enough.
  const mode = attestMode(env);
  if (mode !== "off") {
    const isAttestCall = url.pathname === "/v1/attest/android";
    const session = request.headers.get("x-umb-session") || url.searchParams.get("ses") || "";
    const hasSession = session ? await verifySession(env.ATTEST_SESSION_KEY, session, auth.install, nowMs) : false;
    if (mode === "require" && !isAttestCall && !hasSession) return { ok: false, reason: "attestation_required" };
    if (mode === "observe" && !isAttestCall && !hasSession && opts.log) opts.log("info", "attest_missing", { path: url.pathname });
  }

  return auth;
}
