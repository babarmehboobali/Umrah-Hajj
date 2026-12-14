// Play Integrity attestation for umrah-mesh-bridge (prepared in 11.6.0; DISABLED until ATTEST_MODE is set).
//
// Modes (env.ATTEST_MODE):
//   "off"     (default) nothing changes for any client; /v1/attest/android answers 404.
//   "observe" clients MAY attest; requests without a valid session are still accepted but counted in logs.
//   "require" a request needs a valid signature under EITHER scheme (legacy HMAC or dk1 device key, see auth.js)
//             AND a valid attested session for that install (relay audit L5: not only behind the legacy HMAC).
//             Only turn this on once 11.5.0 (no attestation) is a small share of traffic: those clients will get 401.
//
// Flow: app asks Play Integrity (classic request) with nonce = base64url(sha256("<install>|<ts>")), POSTs the token
// to /v1/attest/android (a normally signed request, HMAC or dk1). The Worker decodes it with Google (service account), checks the
// verdict, and returns a 6 h session token bound to that install. Later requests send it as x-umb-session.
//
// Secrets (never committed): GOOGLE_SA_JSON (service account JSON with Play Integrity API access), ATTEST_SESSION_KEY.
// Vars: ATTEST_PACKAGE (default com.smartpathapps.umrahoffline), ATTEST_CERT_SHA256 (comma list of allowed signing-cert digests, base64url).

export const SESSION_TTL_MS = 6 * 60 * 60 * 1000;
export const TOKEN_MAX_AGE_MS = 10 * 60 * 1000;
const enc = new TextEncoder();

export function attestMode(env) {
  const m = String(env?.ATTEST_MODE || "off").toLowerCase();
  return m === "observe" || m === "require" ? m : "off";
}

function b64url(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += String.fromCharCode(bytes[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function fromB64url(str) {
  const s = atob(String(str).replace(/-/g, "+").replace(/_/g, "/"));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}
function eq(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}

export async function expectedRequestHash(install, tsStr) {
  const h = await crypto.subtle.digest("SHA-256", enc.encode(`${install.toLowerCase()}|${tsStr}`));
  return b64url(new Uint8Array(h));
}

/** Pure verdict check. `payload` is Google's tokenPayloadExternal. Returns { ok, reason }. */
export function evaluateVerdict(payload, expected) {
  const rd = payload?.requestDetails;
  const ai = payload?.appIntegrity;
  const di = payload?.deviceIntegrity;
  if (!rd || !ai || !di) return { ok: false, reason: "malformed" };
  if (rd.requestPackageName !== expected.packageName) return { ok: false, reason: "wrong_package" };
  const ts = Number(rd.timestampMillis);
  if (!Number.isFinite(ts) || Math.abs(expected.nowMs - ts) > TOKEN_MAX_AGE_MS) return { ok: false, reason: "stale_token" };
  if ((rd.requestHash ?? rd.nonce) !== expected.requestHash) return { ok: false, reason: "request_hash_mismatch" };
  if (ai.appRecognitionVerdict !== "PLAY_RECOGNIZED") return { ok: false, reason: "app_not_recognized" };
  if (ai.packageName !== expected.packageName) return { ok: false, reason: "wrong_package" };
  if (expected.certDigests?.length) {
    const have = Array.isArray(ai.certificateSha256Digest) ? ai.certificateSha256Digest : [];
    if (!have.some((d) => expected.certDigests.includes(d))) return { ok: false, reason: "wrong_certificate" };
  }
  const dv = Array.isArray(di.deviceRecognitionVerdict) ? di.deviceRecognitionVerdict : [];
  if (!dv.includes("MEETS_DEVICE_INTEGRITY")) return { ok: false, reason: "device_not_trusted" };
  return { ok: true, reason: "ok" };
}

async function hmacKey(secret) {
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}

export async function mintSession(secret, install, nowMs) {
  const exp = nowMs + SESSION_TTL_MS;
  const body = `${install.toLowerCase()}.${exp}`;
  const sig = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`rm-attest-v1|${body}`)));
  return { token: `${b64url(enc.encode(body))}.${b64url(sig)}`, exp };
}

export async function verifySession(secret, token, install, nowMs) {
  if (!secret || typeof token !== "string") return false;
  const [bodyB64, sigB64] = token.split(".");
  if (!bodyB64 || !sigB64) return false;
  let body;
  try {
    body = new TextDecoder().decode(fromB64url(bodyB64));
  } catch {
    return false;
  }
  const [inst, expStr] = body.split(".");
  if (inst !== install.toLowerCase() || !/^\d+$/.test(expStr || "") || Number(expStr) < nowMs) return false;
  const want = new Uint8Array(await crypto.subtle.sign("HMAC", await hmacKey(secret), enc.encode(`rm-attest-v1|${body}`)));
  try {
    return eq(want, fromB64url(sigB64));
  } catch {
    return false;
  }
}

/** Google OAuth access token from a service account JSON (RS256 JWT). */
export async function googleAccessToken(saJson, fetchImpl = fetch, nowSec = Math.floor(Date.now() / 1000)) {
  const sa = typeof saJson === "string" ? JSON.parse(saJson) : saJson;
  const header = b64url(enc.encode(JSON.stringify({ alg: "RS256", typ: "JWT" })));
  const claim = b64url(
    enc.encode(JSON.stringify({ iss: sa.client_email, scope: "https://www.googleapis.com/auth/playintegrity", aud: "https://oauth2.googleapis.com/token", iat: nowSec, exp: nowSec + 3000 })),
  );
  const pem = String(sa.private_key).replace(/-----[A-Z ]+-----/g, "").replace(/\s+/g, "");
  const key = await crypto.subtle.importKey("pkcs8", fromB64url(pem.replace(/\+/g, "-").replace(/\//g, "_")), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"]);
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, enc.encode(`${header}.${claim}`)));
  const res = await fetchImpl("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${header}.${claim}.${b64url(sig)}`,
  });
  if (!res.ok) throw new Error("google_token_failed");
  const j = await res.json();
  return j.access_token;
}

export async function decodeIntegrityToken(env, integrityToken, fetchImpl = fetch) {
  const pkg = env.ATTEST_PACKAGE || "com.smartpathapps.umrahoffline";
  const access = await googleAccessToken(env.GOOGLE_SA_JSON, fetchImpl);
  const res = await fetchImpl(`https://playintegrity.googleapis.com/v1/${encodeURIComponent(pkg)}:decodeIntegrityToken`, {
    method: "POST",
    headers: { authorization: `Bearer ${access}`, "content-type": "application/json" },
    body: JSON.stringify({ integrity_token: integrityToken }),
  });
  if (!res.ok) throw new Error(`decode_failed_${res.status}`);
  const j = await res.json();
  return j.tokenPayloadExternal;
}

/** POST /v1/attest/android body: { token, ts }. Caller has already HMAC-authenticated the request (auth.install). */
export async function handleAttestAndroid(env, install, bodyBytes, deps = {}) {
  const now = deps.nowMs ?? Date.now();
  if (attestMode(env) === "off") return { status: 404, body: { error: "not_found" } };
  if (!env.GOOGLE_SA_JSON || !env.ATTEST_SESSION_KEY) return { status: 503, body: { error: "attest_unconfigured" } };
  let req;
  try {
    req = JSON.parse(new TextDecoder().decode(bodyBytes));
  } catch {
    return { status: 400, body: { error: "invalid_json" } };
  }
  if (typeof req?.token !== "string" || req.token.length > 20000 || !/^\d{10,16}$/.test(String(req?.ts ?? ""))) {
    return { status: 400, body: { error: "invalid_request" } };
  }
  let payload;
  try {
    payload = await (deps.decode ?? decodeIntegrityToken)(env, req.token);
  } catch {
    return { status: 401, body: { error: "attest_failed" } };
  }
  const verdict = evaluateVerdict(payload, {
    packageName: env.ATTEST_PACKAGE || "com.smartpathapps.umrahoffline",
    requestHash: await expectedRequestHash(install, String(req.ts)),
    certDigests: String(env.ATTEST_CERT_SHA256 || "").split(",").map((s) => s.trim()).filter(Boolean),
    nowMs: now,
  });
  if (!verdict.ok) return { status: 401, body: { error: "attest_failed", reason: verdict.reason } };
  const { token, exp } = await mintSession(env.ATTEST_SESSION_KEY, install, now);
  return { status: 200, body: { ok: true, session: token, exp } };
}
