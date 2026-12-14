// SmartPath bridge device authentication, scheme `dk1` (Worker side). Spec: relay/BRIDGE_DEVICE_AUTH.md.
//
// Pure ES module, Web Crypto only (Cloudflare Workers / workerd, Node 24). No secret is needed: the install id must
// equal H(public key) and the Ed25519 signature must cover the request (host, method, path, sorted query, timestamp,
// install id, body hash). Copy this file next to the bridge Worker's worker.js; keep it byte-identical to the SDK copy.

export const DK1 = "dk1";
export const DK1_INSTALL_LABEL = "umb-dk1-install|";
export const DK1_CANONICAL_PREFIX = "umb-dk1";
export const DK1_UNSIGNED_QUERY_KEYS = new Set(["sig", "i", "ts", "ses", "pub", "a"]);
export const DK1_DEFAULT_SKEW_MS = 10 * 60 * 1000;

const te = new TextEncoder();

function toHex(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i++) s += bytes[i].toString(16).padStart(2, "0");
  return s;
}

function fromHex(hex) {
  if (typeof hex !== "string" || hex.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(hex)) return null;
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(hex.slice(2 * i, 2 * i + 2), 16);
  return out;
}

function fromBase64Url(str) {
  if (typeof str !== "string" || !/^[A-Za-z0-9_-]*$/.test(str)) return null;
  try {
    const pad = str.length % 4 === 2 ? "==" : str.length % 4 === 3 ? "=" : str.length % 4 === 1 ? null : "";
    if (pad === null) return null;
    const bin = atob(str.replace(/-/g, "+").replace(/_/g, "/") + pad);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  } catch {
    return null;
  }
}

async function sha256(bytes) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
}

export async function installIdForPublicKey(publicKey) {
  const label = te.encode(DK1_INSTALL_LABEL);
  const data = new Uint8Array(label.length + publicKey.length);
  data.set(label, 0);
  data.set(publicKey, label.length);
  return toHex((await sha256(data)).subarray(0, 16));
}

export function dk1CanonicalQuery(url) {
  const entries = [];
  for (const [k, v] of url.searchParams.entries()) {
    if (DK1_UNSIGNED_QUERY_KEYS.has(k)) continue;
    entries.push([k, v]);
  }
  entries.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  return entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
}

export async function dk1Canonical(method, url, ts, install, bodyBytes) {
  const query = dk1CanonicalQuery(url);
  const pathPart = query ? `${url.pathname}?${query}` : url.pathname;
  const bodyHash = toHex(await sha256(bodyBytes ?? new Uint8Array(0)));
  return [DK1_CANONICAL_PREFIX, url.host.toLowerCase(), String(method).toUpperCase(), pathPart, String(ts), install, bodyHash].join("\n");
}

/** True when the request names scheme dk1 (header x-umb-auth or query a). */
export function isDk1Request(request, url) {
  return (request.headers.get("x-umb-auth") || url.searchParams.get("a") || "") === DK1;
}

/**
 * Verifies a dk1 request. Returns { ok: true, install } or { ok: false, reason }.
 * opts.nowMs (default Date.now()), opts.skewMs (default 10 min), opts.allowedHosts (array of lowercase host[:port];
 * empty or absent = any host the platform routes here).
 */
export async function verifyDk1(request, url, bodyBytes, opts = {}) {
  const h = (name, q) => request.headers.get(name) || url.searchParams.get(q) || "";
  const install = h("x-umb-install", "i").toLowerCase();
  const tsStr = h("x-umb-ts", "ts");
  const pubStr = h("x-umb-pub", "pub");
  const sigHex = h("x-umb-sig", "sig");
  if (!install || !tsStr || !pubStr || !sigHex) return { ok: false, reason: "missing_auth" };
  if (!/^[0-9a-f]{32}$/.test(install)) return { ok: false, reason: "invalid_install_id" };
  if (!/^\d{10,16}$/.test(tsStr)) return { ok: false, reason: "invalid_timestamp" };
  const now = opts.nowMs ?? Date.now();
  if (Math.abs(now - Number(tsStr)) > (opts.skewMs ?? DK1_DEFAULT_SKEW_MS)) return { ok: false, reason: "timestamp_skew" };
  const hosts = opts.allowedHosts ?? [];
  if (hosts.length > 0 && !hosts.includes(url.host.toLowerCase())) return { ok: false, reason: "wrong_host" };
  const pub = fromBase64Url(pubStr);
  if (!pub || pub.length !== 32) return { ok: false, reason: "invalid_public_key" };
  const sig = fromHex(sigHex);
  if (!sig || sig.length !== 64) return { ok: false, reason: "invalid_sig_format" };
  if ((await installIdForPublicKey(pub)) !== install) return { ok: false, reason: "install_key_mismatch" };
  let key;
  try {
    key = await crypto.subtle.importKey("raw", pub, { name: "Ed25519" }, false, ["verify"]);
  } catch {
    return { ok: false, reason: "invalid_public_key" };
  }
  const canonical = await dk1Canonical(request.method, url, tsStr, install, bodyBytes);
  let valid = false;
  try {
    valid = await crypto.subtle.verify({ name: "Ed25519" }, key, sig, te.encode(canonical));
  } catch {
    valid = false;
  }
  return valid ? { ok: true, install } : { ok: false, reason: "signature_mismatch" };
}
