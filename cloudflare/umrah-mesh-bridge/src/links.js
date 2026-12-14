/**
 * Linked-network bridges for umrah-mesh-bridge (Telegram, Matrix, Delta Chat/e-mail, Briar-headless gateway).
 * Live from app 11.5.0. Mirrors src/interop/bridge/*.ts in the app repo (same request/parse logic).
 * PUBLIC ONLY: the Worker accepts the single "public" mirror; group chats are never sent to any linked network.
 *
 * Secrets (wrangler secret put …, NEVER committed):
 *   TELEGRAM_BOT_TOKEN, TELEGRAM_WEBHOOK_SECRET, MATRIX_HOMESERVER, MATRIX_ACCESS_TOKEN, MATRIX_BOT_USER,
 *   BRIAR_GATEWAY_URL, BRIAR_TOKEN, LINK_EMAIL_FROM, LINK_MIRRORS (JSON, see below).
 * LINK_MIRRORS = {"<mirrorId>": {"telegram":{"chatId":"-100…"}, "matrix":{"roomId":"!x:hs"},
 *                                "deltachat":{"to":"family@example.com"}, "briar":{"contactId":1}}}
 * A mirrorId is a 32-char capability derived on the phone from the group key (HMAC(groupKey,"link-mirror")),
 * so only group members can read or post to it. Every network is optional; a missing secret disables it.
 */
import { DurableObject } from "cloudflare:workers";

import {
  MIRROR,
  PUBLIC_MIRROR,
  LINK_SENDS_PER_MIN,
  linkStatus,
  isLinkOutbound,
  timingSafeStrEq,
  mirrorsFromEnv,
  msgIdFor,
  renderForMirror,
  buildDeltaChatEmail,
  telegramSend,
  matrixSend,
  briarSend,
  parseTelegramUpdate,
} from "./links-protocol.js";

export * from "./links-protocol.js";

const INBOX_RETENTION_MS = 48 * 3600 * 1000;
const INBOX_MAX_ROWS = 2000;

async function deltachatSend(env, to, m) {
  // Cloudflare Email Workers send_email binding: only delivers to VERIFIED destination addresses.
  const { EmailMessage } = await import("cloudflare:email");
  const raw = buildDeltaChatEmail(env.LINK_EMAIL_FROM, to, m, new Date());
  await env.LINK_EMAIL.send(new EmailMessage(env.LINK_EMAIL_FROM, to, raw));
  return new Response(null, { status: 200 });
}

/** Dispatch one validated outbound message. Returns {ok, status}. */
export async function dispatchOutbound(env, m) {
  const mirror = mirrorsFromEnv(env)[m.mirror];
  const cfg = mirror && mirror[m.net];
  if (!cfg) return { ok: false, status: "mirror_not_configured" };
  let res;
  switch (m.net) {
    case "telegram":
      if (!env.TELEGRAM_BOT_TOKEN) return { ok: false, status: "net_disabled" };
      res = await telegramSend(env, cfg.chatId, m);
      break;
    case "matrix":
      if (!env.MATRIX_ACCESS_TOKEN || !env.MATRIX_HOMESERVER) return { ok: false, status: "net_disabled" };
      res = await matrixSend(env, cfg.roomId, m);
      break;
    case "deltachat":
      if (!env.LINK_EMAIL || !env.LINK_EMAIL_FROM) return { ok: false, status: "net_disabled" };
      res = await deltachatSend(env, cfg.to, m);
      break;
    case "briar":
      if (!env.BRIAR_GATEWAY_URL || !env.BRIAR_TOKEN) return { ok: false, status: "net_disabled" };
      res = await briarSend(env, cfg.contactId, m);
      break;
    default:
      return { ok: false, status: "net_not_bridged" }; // nostr goes phone → relay directly
  }
  return { ok: res.ok, status: res.ok ? "sent" : `upstream_${res.status}` };
}

// ------------------------------------------------------------------ inbox Durable Object
export class LinkInbox extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    ctx.blockConcurrencyWhile(async () => {
      this.sql.exec("CREATE TABLE IF NOT EXISTS inbox (seq INTEGER PRIMARY KEY AUTOINCREMENT, msg_id TEXT UNIQUE, ts INTEGER, json TEXT)");
      this.sql.exec("CREATE TABLE IF NOT EXISTS kv (k TEXT PRIMARY KEY, v TEXT)");
    });
  }
  async put(msg) {
    const now = Date.now();
    this.sql.exec("DELETE FROM inbox WHERE ts < ?", now - INBOX_RETENTION_MS);
    this.sql.exec("INSERT OR IGNORE INTO inbox (msg_id, ts, json) VALUES (?, ?, ?)", msg.msgId, now, JSON.stringify(msg));
    this.sql.exec("DELETE FROM inbox WHERE seq <= (SELECT MAX(seq) FROM inbox) - ?", INBOX_MAX_ROWS);
    return true;
  }
  async list(after, limit) {
    const rows = this.sql.exec("SELECT seq, json FROM inbox WHERE seq > ? ORDER BY seq LIMIT ?", after, limit).toArray();
    return { messages: rows.map((r) => JSON.parse(r.json)), cursor: rows.length ? rows[rows.length - 1].seq : after };
  }
  async getKv(k) {
    const r = this.sql.exec("SELECT v FROM kv WHERE k = ?", k).toArray();
    return r.length ? r[0].v : null;
  }
  async setKv(k, v) {
    this.sql.exec("INSERT INTO kv (k, v) VALUES (?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v", k, v);
  }
}

function json(o, status = 200) {
  return new Response(JSON.stringify(o), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}

/** Unauthenticated-by-HMAC webhook paths (they carry their own secret). Returns a Response or null. */
export async function handleLinkWebhook(request, url, env, rawBodyBytes) {
  if (request.method === "POST" && url.pathname === "/v1/links/telegram/webhook") {
    const got = request.headers.get("x-telegram-bot-api-secret-token") || "";
    if (!env.TELEGRAM_WEBHOOK_SECRET || !timingSafeStrEq(got, env.TELEGRAM_WEBHOOK_SECRET)) return json({ error: "unauthorized" }, 401);
    let update;
    try {
      update = JSON.parse(new TextDecoder().decode(rawBodyBytes));
    } catch {
      return json({ ok: true }); // never make Telegram retry garbage
    }
    const inbound = await parseTelegramUpdate(update, env);
    if (inbound) await env.LINK_INBOX.getByName(inbound.mirror).put(inbound);
    return json({ ok: true });
  }
  return null;
}

/** HMAC-authenticated app routes (called after authenticateRequest + checkRateLimits). */
export async function handleLinkApi(request, url, env, rawBodyBytes, installId = "") {
  if (request.method === "GET" && url.pathname === "/v1/links/status") {
    return json({ ok: true, mirror: PUBLIC_MIRROR, nets: linkStatus(env), nostr: "phone_direct", sendsPerMin: LINK_SENDS_PER_MIN });
  }
  const send = /^\/v1\/links\/([a-z]+)\/send$/.exec(url.pathname);
  if (request.method === "POST" && send) {
    let m;
    try {
      m = JSON.parse(new TextDecoder().decode(rawBodyBytes));
    } catch {
      return json({ error: "invalid_json" }, 400);
    }
    if (!isLinkOutbound(m) || m.net !== send[1]) return json({ error: "invalid_message" }, 400);
    if (m.mirror !== PUBLIC_MIRROR) return json({ error: "public_only" }, 403);
    if (env.RL_LINK && typeof env.RL_LINK.limit === "function" && installId) {
      const rl = await env.RL_LINK.limit({ key: installId });
      if (!rl.success) return json({ error: "rate_limited" }, 429);
    }
    const r = await dispatchOutbound(env, m);
    return json(r, r.ok ? 200 : r.status === "mirror_not_configured" || r.status === "net_disabled" ? 404 : 502);
  }
  if (request.method === "GET" && url.pathname === "/v1/links/inbox") {
    const mirror = url.searchParams.get("mirror") || "";
    const after = Number(url.searchParams.get("after") || 0);
    if (!MIRROR.test(mirror) || !Number.isFinite(after) || after < 0) return json({ error: "invalid_query_params" }, 400);
    if (mirror !== PUBLIC_MIRROR) return json({ error: "public_only" }, 403);
    return json({ ok: true, ...(await env.LINK_INBOX.getByName(mirror).list(after, 100)) });
  }
  return null;
}

/** Cron: poll Matrix /sync and Briar REST for each configured mirror. */
export async function pollLinks(env) {
  const mirrors = mirrorsFromEnv(env);
  if (env.MATRIX_ACCESS_TOKEN && env.MATRIX_HOMESERVER) {
    const state = env.LINK_INBOX.getByName("__matrix_state__");
    const since = await state.getKv("next_batch");
    const hs = String(env.MATRIX_HOMESERVER).replace(/\/$/, "");
    const q = new URLSearchParams({ timeout: "0", filter: JSON.stringify({ presence: { types: [] }, account_data: { types: [] }, room: { timeline: { limit: 30 }, state: { types: [] }, ephemeral: { types: [] }, account_data: { types: [] } } }) });
    if (since) q.set("since", since);
    const res = await fetch(`${hs}/_matrix/client/v3/sync?${q}`, { headers: { authorization: `Bearer ${env.MATRIX_ACCESS_TOKEN}` } });
    if (res.ok) {
      const sync = await res.json();
      for (const [roomId, room] of Object.entries((sync.rooms && sync.rooms.join) || {})) {
        const mirror = Object.keys(mirrors).find((k) => mirrors[k].matrix && mirrors[k].matrix.roomId === roomId);
        if (!mirror || !since) continue; // first sync only records the cursor (no history flood)
        for (const e of (room.timeline && room.timeline.events) || []) {
          if (e.type !== "m.room.message" || e.sender === env.MATRIX_BOT_USER || !e.content || typeof e.content.body !== "string") continue;
          if (e.content.msgtype !== "m.text" && e.content.msgtype !== "m.notice") continue;
          await env.LINK_INBOX.getByName(mirror).put({ v: 1, net: "matrix", extId: e.event_id, msgId: await msgIdFor("mx:" + e.event_id), mirror, fromName: String(e.sender).slice(0, 64), text: e.content.body.slice(0, 4096), ts: e.origin_server_ts || Date.now() });
        }
      }
      if (typeof sync.next_batch === "string") await state.setKv("next_batch", sync.next_batch);
    }
  }
  if (env.BRIAR_GATEWAY_URL && env.BRIAR_TOKEN) {
    const base = String(env.BRIAR_GATEWAY_URL).replace(/\/$/, "");
    for (const [mirror, cfg] of Object.entries(mirrors)) {
      if (!cfg.briar) continue;
      const res = await fetch(`${base}/v1/messages/${Number(cfg.briar.contactId)}`, { headers: { authorization: `Bearer ${env.BRIAR_TOKEN}` } });
      if (!res.ok) continue;
      const list = await res.json();
      const cutoff = Date.now() - 10 * 60 * 1000;
      for (const d of Array.isArray(list) ? list : []) {
        if (d.local || d.type !== "PrivateMessage" || typeof d.text !== "string" || (d.timestamp || 0) < cutoff) continue;
        await env.LINK_INBOX.getByName(mirror).put({ v: 1, net: "briar", extId: d.id, msgId: await msgIdFor("br:" + d.id), mirror, fromName: `Briar #${cfg.briar.contactId}`, text: d.text.slice(0, 4096), ts: d.timestamp });
      }
    }
  }
}

/** Email Routing inbound (Delta Chat replies). Plain text/plain only; anything else is dropped. */
export async function handleLinkEmail(message, env) {
  const mirrors = mirrorsFromEnv(env);
  const from = String(message.from || "").toLowerCase();
  const mirror = Object.keys(mirrors).find((k) => mirrors[k].deltachat && String(mirrors[k].deltachat.to).toLowerCase() === from);
  if (!mirror) {
    message.setReject("unknown sender");
    return;
  }
  const raw = await new Response(message.raw).text();
  const sep = raw.search(/\r?\n\r?\n/);
  if (sep < 0 || raw.length > 64 * 1024) return;
  const head = raw.slice(0, sep).replace(/\r?\n[ \t]+/g, " ");
  const h = (n) => (new RegExp(`^${n}:\\s*(.*)$`, "im").exec(head) || [])[1];
  if (!/^text\/plain/i.test(h("Content-Type") || "text/plain")) return;
  let text = raw.slice(sep).replace(/^\r?\n\r?\n/, "");
  const cte = (h("Content-Transfer-Encoding") || "7bit").toLowerCase();
  if (cte === "base64") text = new TextDecoder().decode(Uint8Array.from(atob(text.replace(/\s+/g, "")), (c) => c.charCodeAt(0)));
  else if (cte === "quoted-printable") text = new TextDecoder().decode(Uint8Array.from(text.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_, x) => String.fromCharCode(parseInt(x, 16))), (c) => c.charCodeAt(0)));
  const mid = h("Message-ID") || `${from}:${Date.now()}`;
  await env.LINK_INBOX.getByName(mirror).put({ v: 1, net: "deltachat", extId: mid.slice(0, 256), msgId: await msgIdFor("dc:" + mid), mirror, fromName: from.slice(0, 64), text: text.trim().slice(0, 4096), ts: Date.parse(h("Date") || "") || Date.now() });
}
