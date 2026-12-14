export const MAX_FRAME_CHARS = 32768;
export const MIN_FRAME_CHARS = 20;
export const MAX_BATCH_FRAMES = 20;
export const MAX_DISTINCT_RT = 4;
export const MAX_BODY_BYTES = 200 * 1024; // 200 KB
export const MAX_LIST_LIMIT = 50;
export const DEFAULT_LIST_LIMIT = 50;
export const MAX_ROOM_ROWS = 20_000;
export const MAX_SOCKETS_PER_ROOM = 32_000;
export const MAX_WS_MSG_PER_MIN = 60;

export const RETENTION_HOURS = {
  chat: 24,
  sos: 72,
};

export const MS_PER_HOUR = 3600 * 1000;
export const AUTH_SKEW_MS = 10 * 60 * 1000; // 10 minutes
export const ALARM_INTERVAL_MS = 60 * 60 * 1000; // 1 hour

export const BRIDGE_CHANNELS = new Set([
  "chat",
  "voice",
  "anchor",
  "rollcall",
  "hajj_sync",
  "chime",
  "ack",
  "ping",
  "sos",
  "sos_cancel",
  "photo",
  // B3.3 (shared with RoamMesh): rich-chat controls, among them live-location updates and their end. Older apps drop
  // chat_ctrl frames they download.
  "chat_ctrl",
  // §99 step 3 (R6, shared with RoamMesh): read receipts. Older apps drop 'read' frames they download.
  "read",
]);

export const SOS_CHANNELS = new Set(["sos", "sos_cancel"]);

const RT_REGEX = /^[0-9a-f]{32}$/;
const ID_REGEX = /^[A-Za-z0-9_-]{8,64}$/;
const INSTALL_REGEX = /^[0-9a-f]{32}$/i;

/**
 * Validates routing tag format (32 lowercase hex chars).
 */
export function isValidRt(rt) {
  return typeof rt === "string" && RT_REGEX.test(rt);
}

/**
 * Validates install ID format (32 hex chars).
 */
export function isValidInstallId(installId) {
  return typeof installId === "string" && INSTALL_REGEX.test(installId);
}

/**
 * Builds the canonical string used for HMAC-SHA-256 request signing.
 * Excludes auth query parameters (`sig`, `i`, `ts`), sorts remaining params by key.
 */
export function canonicalString(method, urlOrPath, ts, install, bodyHashHex) {
  const upperMethod = String(method || "GET").toUpperCase();
  const parsed =
    urlOrPath instanceof URL
      ? urlOrPath
      : new URL(String(urlOrPath), "https://placeholder.local");

  const entries = [];
  for (const [k, v] of parsed.searchParams.entries()) {
    if (k === "sig" || k === "i" || k === "ts" || k === "ses") continue;
    entries.push([k, v]);
  }

  entries.sort((a, b) => {
    if (a[0] < b[0]) return -1;
    if (a[0] > b[0]) return 1;
    if (a[1] < b[1]) return -1;
    if (a[1] > b[1]) return 1;
    return 0;
  });

  const sortedQuery = entries
    .map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`)
    .join("&");

  const pathPart = sortedQuery
    ? `${parsed.pathname}?${sortedQuery}`
    : parsed.pathname;

  return `${upperMethod}\n${pathPart}\n${String(ts)}\n${String(install)}\n${String(bodyHashHex)}`;
}

/**
 * Validates a single incoming wire-v2 frame wrapper `{ rt, f }`.
 * Never inspects encrypted `env` payload contents.
 *
 * Returns:
 *   { ok: true, rt, id, ch, ttl, f }
 * or:
 *   { ok: false, reason: string }
 */
export function validateFrame(item) {
  if (!item || typeof item !== "object" || Array.isArray(item)) {
    return { ok: false, reason: "item_not_object" };
  }

  const { rt, f } = item;

  if (!isValidRt(rt)) {
    return { ok: false, reason: "invalid_rt" };
  }

  if (typeof f !== "string") {
    return { ok: false, reason: "f_not_string" };
  }

  if (f.length < MIN_FRAME_CHARS || f.length > MAX_FRAME_CHARS) {
    return { ok: false, reason: "f_length_out_of_bounds" };
  }

  let parsed;
  try {
    parsed = JSON.parse(f);
  } catch {
    return { ok: false, reason: "invalid_json" };
  }

  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { ok: false, reason: "json_not_object" };
  }

  if (parsed.v !== 2) {
    return { ok: false, reason: "unsupported_version" };
  }

  if (typeof parsed.id !== "string" || !ID_REGEX.test(parsed.id)) {
    return { ok: false, reason: "invalid_frame_id" };
  }

  if (typeof parsed.ch !== "string" || !BRIDGE_CHANNELS.has(parsed.ch)) {
    return { ok: false, reason: "disallowed_channel" };
  }

  if (
    typeof parsed.o !== "number" ||
    !Number.isInteger(parsed.o) ||
    parsed.o < 1 ||
    parsed.o > 65535
  ) {
    return { ok: false, reason: "invalid_origin_slot" };
  }

  if (
    typeof parsed.ttl !== "number" ||
    !Number.isInteger(parsed.ttl) ||
    parsed.ttl < 0 ||
    parsed.ttl > 6
  ) {
    return { ok: false, reason: "invalid_ttl" };
  }

  if (
    !parsed.env ||
    typeof parsed.env !== "object" ||
    Array.isArray(parsed.env)
  ) {
    return { ok: false, reason: "missing_env_object" };
  }

  if (parsed.rt !== undefined && parsed.rt !== rt) {
    return { ok: false, reason: "rt_mismatch" };
  }

  return {
    ok: true,
    rt,
    id: parsed.id,
    ch: parsed.ch,
    ttl: parsed.ttl,
    f,
  };
}


/**
 * RoamMesh public "Nearby" room (SPEC §5.3): its frames are sealed with a WELL-KNOWN key
 * (base64 SHA-256 of "roammesh-public-nearby-v1"). A public room is local by design, so the bridge never
 * stores or forwards those frames. Clients already refuse to send/accept them; this is the server-side backstop.
 * Detection = the envelope's MAC verifies under the public key (no decryption).
 */
export const PUBLIC_NEARBY_LABEL = "roammesh-public-nearby-v1";

async function sha256Bytes(text) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
}
function toBase64(bytes) {
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}
function toHex(bytes) {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

let publicKeyB64Promise = null;
export function publicNearbyKeyBase64() {
  if (!publicKeyB64Promise) publicKeyB64Promise = sha256Bytes(PUBLIC_NEARBY_LABEL).then(toBase64);
  return publicKeyB64Promise;
}

/** Routing tags clients would derive from the public key (today ± 1 day). */
export async function publicNearbyRoutingTags(nowMs = Date.now()) {
  const key = await publicNearbyKeyBase64();
  const day = Math.floor(nowMs / 86_400_000);
  const tags = new Set();
  for (const d of [day - 1, day, day + 1]) {
    tags.add(toHex(await sha256Bytes(`umrah-bridge-rt-v1|${key}|${d}`)).slice(0, 32));
  }
  return tags;
}

/** True when a validated frame (`check.f` JSON string) is a public Nearby frame and must be dropped. */
export async function isPublicNearbyFrame(check, nowMs = Date.now()) {
  try {
    if (check && typeof check.rt === "string" && (await publicNearbyRoutingTags(nowMs)).has(check.rt)) return true;
    const parsed = typeof check?.f === "string" ? JSON.parse(check.f) : null;
    const e = parsed && parsed.env;
    if (!e || typeof e.signatureHex !== "string") return false;
    const key = await publicNearbyKeyBase64();
    const mac = toHex(await sha256Bytes(`${key}|${e.nonceHex}|${e.senderId}|${e.timestampMs}|${e.ciphertextBase64}`));
    return mac === e.signatureHex;
  } catch {
    return false;
  }
}
