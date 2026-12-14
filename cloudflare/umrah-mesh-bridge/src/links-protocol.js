/**
 * Pure helpers for linked-network bridges (no Cloudflare-only imports, so they run under `node --test`).
 * Mirrors src/interop/bridge/*.ts in the app. Live since app 11.5.0 (status-driven: a network without its secret
 * and public mirror reports false in GET /v1/links/status and the app keeps it "Not available yet").
 */
export const LINK_TEXT_MAX = 1000;
export const APP_DISPLAY_NAME = "Hajj & Umrah Offline Chat";
const NETS = ["telegram", "matrix", "deltachat", "briar", "nostr"];
export const MSG_ID = /^[A-Za-z0-9_-]{8,64}$/;
export const MIRROR = /^[A-Za-z0-9_-]{4,64}$/;
/**
 * The ONLY mirror this Worker serves. Linked networks carry PUBLIC posts only (never group chats, which stay
 * end-to-end encrypted on our own mesh/bridge), so every bridged network maps to one public channel per app.
 */
export const PUBLIC_MIRROR = "public";
/** Networks the Worker relays (Nostr is phone-direct over wss and never touches the Worker). */
export const BRIDGED_NETS = ["telegram", "matrix", "deltachat", "briar"];
/** Max link posts per install per minute (separate from the frame rate limits). */
export const LINK_SENDS_PER_MIN = 6;

export function isLinkOutbound(o) {
  return (
    !!o && typeof o === "object" && o.v === 1 && NETS.includes(o.net) &&
    typeof o.msgId === "string" && MSG_ID.test(o.msgId) &&
    (o.kind === "text" || o.kind === "sos") &&
    typeof o.from === "string" && o.from.length <= 64 &&
    typeof o.text === "string" && o.text.length > 0 && o.text.length <= LINK_TEXT_MAX &&
    typeof o.mirror === "string" && MIRROR.test(o.mirror) &&
    typeof o.ts === "number" && Number.isFinite(o.ts)
  );
}

export function renderForMirror(m) {
  const head = m.kind === "sos" ? "🆘 SOS — " : "";
  return `${head}${m.from}: ${m.text}`.slice(0, LINK_TEXT_MAX + 80);
}

export function timingSafeStrEq(a, b) {
  if (typeof a !== "string" || typeof b !== "string" || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

export function mirrorsFromEnv(env) {
  try {
    const m = JSON.parse(env.LINK_MIRRORS || "{}");
    return m && typeof m === "object" ? m : {};
  } catch {
    return {};
  }
}

/** Which bridged networks are fully configured (secret + public mirror) right now. Pure: reads env only. */
/**
 * Which bridged networks the APP should show as available. A network is live only when (1) its secret and public
 * mirror are configured AND (2) the owner listed it in LINKS_ENABLED (comma list) after a verified round-trip.
 * Sending (dispatchOutbound) needs only (1), so a round-trip can be tested before the app is told.
 */
export function linkStatus(env) {
  const pub = mirrorsFromEnv(env)[PUBLIC_MIRROR] || {};
  const has = (v) => typeof v === "string" && v.length > 0;
  const on = new Set(String(env.LINKS_ENABLED || "").split(",").map((x) => x.trim()).filter(Boolean));
  return {
    telegram: on.has("telegram") && has(env.TELEGRAM_BOT_TOKEN) && !!(pub.telegram && pub.telegram.chatId),
    matrix: on.has("matrix") && has(env.MATRIX_ACCESS_TOKEN) && has(env.MATRIX_HOMESERVER) && !!(pub.matrix && pub.matrix.roomId),
    deltachat: on.has("deltachat") && !!env.LINK_EMAIL && has(env.LINK_EMAIL_FROM) && !!(pub.deltachat && pub.deltachat.to),
    briar: on.has("briar") && has(env.BRIAR_GATEWAY_URL) && has(env.BRIAR_TOKEN) && !!(pub.briar && pub.briar.contactId),
  };
}

export async function msgIdFor(ext) {
  const d = new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(ext)));
  return "x" + Array.from(d.subarray(0, 12), (b) => b.toString(16).padStart(2, "0")).join("");
}

// ------------------------------------------------------------------ outbound requests
export function telegramSend(env, chatId, m) {
  return fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ chat_id: chatId, text: renderForMirror(m).slice(0, 4096), disable_web_page_preview: true }),
  });
}

export function matrixSend(env, roomId, m) {
  const hs = String(env.MATRIX_HOMESERVER).replace(/\/$/, "");
  return fetch(`${hs}/_matrix/client/v3/rooms/${encodeURIComponent(roomId)}/send/m.room.message/${encodeURIComponent(m.msgId)}`, {
    method: "PUT",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.MATRIX_ACCESS_TOKEN}` },
    body: JSON.stringify({ msgtype: m.kind === "sos" ? "m.notice" : "m.text", body: renderForMirror(m) }),
  });
}

export function briarSend(env, contactId, m) {
  const base = String(env.BRIAR_GATEWAY_URL).replace(/\/$/, "");
  return fetch(`${base}/v1/messages/${Number(contactId)}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${env.BRIAR_TOKEN}` },
    body: JSON.stringify({ text: renderForMirror(m) }),
  });
}

function b64utf8(s) {
  let bin = "";
  for (const b of new TextEncoder().encode(s)) bin += String.fromCharCode(b);
  return btoa(bin);
}

export function buildDeltaChatEmail(fromAddr, toAddr, m, date) {
  const body = b64utf8(renderForMirror(m).replace(/\r?\n/g, "\r\n")).replace(/.{76}/g, "$&\r\n");
  const domain = fromAddr.split("@")[1];
  return [
    `From: ${APP_DISPLAY_NAME} <${fromAddr}>`,
    `To: <${toAddr}>`,
    `Subject: ${m.kind === "sos" ? "SOS" : "Message from your group"}`,
    `Date: ${date.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: <${m.msgId}@${domain}>`,
    "Chat-Version: 1.0",
    "MIME-Version: 1.0",
    "Content-Type: text/plain; charset=utf-8",
    "Content-Transfer-Encoding: base64",
    "",
    body,
    "",
  ].join("\r\n");
}

// ------------------------------------------------------------------ inbound parsing
export async function parseTelegramUpdate(update, env) {
  const msg = update && update.message;
  if (!msg || typeof msg.text !== "string" || !msg.chat || typeof msg.message_id !== "number") return null;
  if (msg.from && msg.from.is_bot) return null;
  const chatId = String(msg.chat.id);
  const mirrors = mirrorsFromEnv(env);
  const mirror = Object.keys(mirrors).find((k) => mirrors[k].telegram && String(mirrors[k].telegram.chatId) === chatId);
  if (!mirror) return null;
  const extId = `${chatId}:${msg.message_id}`;
  return { v: 1, net: "telegram", extId, msgId: await msgIdFor("tg:" + extId), mirror, fromName: String((msg.from && (msg.from.first_name || msg.from.username)) || "Telegram").slice(0, 64), text: msg.text.slice(0, 4096), ts: typeof msg.date === "number" ? msg.date * 1000 : Date.now() };
}

