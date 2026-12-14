import { DurableObject } from "cloudflare:workers";
import {
  ALARM_INTERVAL_MS,
  DEFAULT_LIST_LIMIT,
  MAX_BATCH_FRAMES,
  MAX_BODY_BYTES,
  MAX_DISTINCT_RT,
  MAX_FRAME_CHARS,
  MAX_LIST_LIMIT,
  MAX_ROOM_ROWS,
  MAX_SOCKETS_PER_ROOM,
  MAX_WS_MSG_PER_MIN,
  MS_PER_HOUR,
  RETENTION_HOURS,
  SOS_CHANNELS,
  canonicalString,
  isPublicNearbyFrame,
  isValidRt,
  validateFrame,
} from "./protocol.js";

import { attestMode, handleAttestAndroid } from "./attest.js";
import { authConfigured, authModes, authenticateRequest } from "./auth.js";
import { LinkInbox, handleLinkApi, handleLinkWebhook, handleLinkEmail, pollLinks } from "./links.js";

export { canonicalString, isPublicNearbyFrame, validateFrame, LinkInbox };

const JSON_HEADERS = {
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
};

function jsonResponse(payload, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: {
      ...JSON_HEADERS,
      ...extraHeaders,
    },
  });
}

function logEvent(level, event, meta = {}) {
  // Never log frame strings, payloads, or secrets.
  console.log(
    JSON.stringify({
      ts: Date.now(),
      level,
      event,
      ...meta,
    })
  );
}

function getTierConfig(env) {
  const tier = env.TIER === "paid" ? "paid" : "free";
  if (tier === "paid") {
    return {
      tier: "paid",
      perInstallPerMin: 600,
      pollMinIntervalSec: 5,
    };
  }
  return {
    tier: "free",
    perInstallPerMin: 120,
    pollMinIntervalSec: 15,
  };
}

/**
 * Checks Cloudflare Rate Limiting bindings (RL_INSTALL and RL_IP).
 */
async function checkRateLimits(request, env, installId) {
  if (env.RL_INSTALL && typeof env.RL_INSTALL.limit === "function") {
    const res = await env.RL_INSTALL.limit({ key: installId });
    if (!res.success) {
      return { ok: false, scope: "install" };
    }
  }

  const ip = request.headers.get("cf-connecting-ip") || "unknown";
  if (env.RL_IP && typeof env.RL_IP.limit === "function") {
    const res = await env.RL_IP.limit({ key: ip });
    if (!res.success) {
      return { ok: false, scope: "ip" };
    }
  }

  return { ok: true };
}

/**
 * Reads request body with a hard byte ceiling before parsing.
 */
async function readBoundedBody(request, maxBytes) {
  const contentLength = request.headers.get("content-length");
  if (contentLength !== null) {
    const declared = Number(contentLength);
    if (Number.isFinite(declared) && declared > maxBytes) {
      return { ok: false, reason: "body_too_large" };
    }
  }

  if (!request.body) {
    return { ok: true, bytes: new Uint8Array(0) };
  }

  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel("body_too_large");
        return { ok: false, reason: "body_too_large" };
      }
      chunks.push(value);
    }
  }

  const out = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return { ok: true, bytes: out };
}

/**
 * SQLite-backed Durable Object representing one routing tag (`rt`).
 */
export class MeshRoom extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.ctx = ctx;
    this.env = env;
    this.sql = ctx.storage.sql;
    this.alarmKnown = false;

    // Auto-respond to WebSocket 'ping' without waking the Durable Object
    this.ctx.setWebSocketAutoResponse(
      new WebSocketRequestResponsePair("ping", "pong")
    );

    this.ctx.blockConcurrencyWhile(async () => {
      this._initSchema();
    });
  }

  _initSchema() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS frames (
        seq INTEGER PRIMARY KEY AUTOINCREMENT,
        id TEXT UNIQUE NOT NULL,
        ch TEXT NOT NULL,
        ttl INTEGER NOT NULL,
        ts INTEGER NOT NULL,
        exp INTEGER NOT NULL,
        f TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_frames_exp ON frames(exp);
      CREATE INDEX IF NOT EXISTS idx_frames_ch_seq ON frames(ch, seq);
    `);
  }

  async _ensureAlarmScheduled() {
    if (this.alarmKnown) return;
    const existing = await this.ctx.storage.getAlarm();
    if (existing === null) {
      await this.ctx.storage.setAlarm(Date.now() + ALARM_INTERVAL_MS);
    }
    this.alarmKnown = true;
  }

  /**
   * RPC method: store validated frames for this room's `rt`, deduplicate by `id`,
   * enforce 2,000-row cap (evicting oldest non-SOS rows first), and broadcast
   * newly stored frames to other connected WebSockets.
   */
  async put(rt, validatedFrames, excludeWs = null) {
    if (!isValidRt(rt) || !Array.isArray(validatedFrames) || validatedFrames.length === 0) {
      return { accepted: 0, duplicates: 0, rejected: 0 };
    }

    const now = Date.now();
    let accepted = 0;
    let duplicates = 0;
    let rejected = 0;
    const storedForBroadcast = [];

    for (const item of validatedFrames) {
      // Re-validate defensively in case called directly via RPC
      const check =
        item && item.ok === true && item.id && item.ch && item.f
          ? item
          : validateFrame(item);

      if (!check.ok || check.rt !== rt) {
        rejected++;
        continue;
      }

      const retentionHours = SOS_CHANNELS.has(check.ch)
        ? RETENTION_HOURS.sos
        : RETENTION_HOURS.chat;
      const exp = now + retentionHours * MS_PER_HOUR;

      const cursor = this.sql.exec(
        `INSERT OR IGNORE INTO frames (id, ch, ttl, ts, exp, f)
         VALUES (?, ?, ?, ?, ?, ?)
         RETURNING seq`,
        check.id,
        check.ch,
        check.ttl,
        now,
        exp,
        check.f
      );

      const insertedRows = cursor.toArray();
      if (insertedRows.length > 0 && insertedRows[0]?.seq !== undefined) {
        accepted++;
        storedForBroadcast.push({
          seq: Number(insertedRows[0].seq),
          f: check.f,
        });
      } else {
        duplicates++;
      }
    }

    if (accepted > 0) {
      this._enforceCap();
      await this._ensureAlarmScheduled();
      this._broadcast(storedForBroadcast, excludeWs);
    }

    return { accepted, duplicates, rejected };
  }

  /**
   * Enforces the 2,000-row room cap by dropping the oldest NON-SOS rows first.
   */
  _enforceCap() {
    const countRow = this.sql.exec(`SELECT COUNT(*) AS cnt FROM frames`).one();
    const total = Number(countRow?.cnt ?? 0);
    if (total <= MAX_ROOM_ROWS) return;

    const excess = total - MAX_ROOM_ROWS;

    // Delete oldest non-SOS rows first
    this.sql.exec(
      `DELETE FROM frames
       WHERE seq IN (
         SELECT seq FROM frames
         WHERE ch NOT IN ('sos', 'sos_cancel')
         ORDER BY seq ASC
         LIMIT ?
       )`,
      excess
    );

    // If still above cap (e.g., >2000 active SOS frames), trim oldest remaining rows
    const postCountRow = this.sql.exec(`SELECT COUNT(*) AS cnt FROM frames`).one();
    const remainingTotal = Number(postCountRow?.cnt ?? 0);
    if (remainingTotal > MAX_ROOM_ROWS) {
      this.sql.exec(
        `DELETE FROM frames
         WHERE seq IN (
           SELECT seq FROM frames
           ORDER BY seq ASC
           LIMIT ?
         )`,
        remainingTotal - MAX_ROOM_ROWS
      );
    }
  }

  /**
   * RPC method: returns non-expired frames after `after` seq (and optionally `since` ms).
   */
  async list({ after = 0, since = 0, limit = DEFAULT_LIST_LIMIT } = {}) {
    const now = Date.now();
    const safeAfter =
      Number.isFinite(Number(after)) && Number(after) > 0
        ? Math.floor(Number(after))
        : 0;
    const safeSince =
      Number.isFinite(Number(since)) && Number(since) > 0
        ? Math.floor(Number(since))
        : 0;
    const safeLimit = Math.min(
      MAX_LIST_LIMIT,
      Math.max(1, Math.floor(Number(limit) || DEFAULT_LIST_LIMIT))
    );

    // Fetch safeLimit + 1 rows to accurately compute `more`
    const queryLimit = safeLimit + 1;
    let rows;

    if (safeSince > 0) {
      rows = this.sql
        .exec(
          `SELECT seq, f FROM frames
           WHERE exp > ? AND seq > ? AND ts >= ?
           ORDER BY seq ASC
           LIMIT ?`,
          now,
          safeAfter,
          safeSince,
          queryLimit
        )
        .toArray();
    } else {
      rows = this.sql
        .exec(
          `SELECT seq, f FROM frames
           WHERE exp > ? AND seq > ?
           ORDER BY seq ASC
           LIMIT ?`,
          now,
          safeAfter,
          queryLimit
        )
        .toArray();
    }

    const more = rows.length > safeLimit;
    const slice = more ? rows.slice(0, safeLimit) : rows;
    const frames = slice.map((r) => ({
      seq: Number(r.seq),
      f: String(r.f),
    }));

    const cursor =
      frames.length > 0 ? frames[frames.length - 1].seq : safeAfter;

    // Shared protocol rule: `head` is the canonical cursor high-water field (the roammesh-bridge Worker sends it
    // too). `latest` is the same value, kept for one release for Hajj builds of 2026-12-01 that read only it.
    const head = this._latestSeq();
    return { frames, cursor, more, head, latest: head };
  }

  /**
   * Stage 1 N1: the highest sequence this room ever issued (AUTOINCREMENT, never reused, also after frames expire).
   * A client whose cursor is above it knows the room's state was reset (new bridge, wiped storage) and starts over;
   * before, it kept asking for after=<old cursor> and skipped every frame until the sequence caught up.
   */
  _latestSeq() {
    try {
      const rows = this.sql.exec(`SELECT seq FROM sqlite_sequence WHERE name = 'frames'`).toArray();
      if (rows.length > 0) return Number(rows[0].seq) || 0;
    } catch {
      // sqlite_sequence not readable: fall back to the newest stored row
    }
    try {
      const rows = this.sql.exec(`SELECT MAX(seq) AS m FROM frames`).toArray();
      return Number(rows[0]?.m ?? 0) || 0;
    } catch {
      return 0;
    }
  }

  _broadcast(frames, excludeWs) {
    if (!frames || frames.length === 0) return;
    const sockets = this.ctx.getWebSockets();
    if (sockets.length === 0) return;

    const payload = JSON.stringify({ t: "frames", frames });
    for (const ws of sockets) {
      if (excludeWs && ws === excludeWs) continue;
      if (typeof ws.readyState === "number" && ws.readyState !== 1) continue;
      try {
        ws.send(payload);
      } catch {
        // Socket may have closed concurrently; ignore
      }
    }
  }

  /**
   * Handles WebSocket upgrade requests forwarded from the Worker entrypoint.
   */
  async fetch(request) {
    const upgradeHeader = request.headers.get("upgrade") || "";
    if (upgradeHeader.toLowerCase() !== "websocket") {
      return jsonResponse({ error: "expected_websocket" }, 426);
    }

    const currentSockets = this.ctx.getWebSockets();
    if (currentSockets.length >= MAX_SOCKETS_PER_ROOM) {
      return jsonResponse({ error: "room_full" }, 503);
    }

    const url = new URL(request.url);
    const rt = url.searchParams.get("rt") || "";
    const install =
      request.headers.get("x-umb-install") || url.searchParams.get("i") || "";

    if (!isValidRt(rt)) {
      return jsonResponse({ error: "invalid_rt" }, 400);
    }

    const pair = new WebSocketPair();
    const client = pair[0];
    const server = pair[1];

    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({
      rt,
      install: install.toLowerCase(),
      winStart: Date.now(),
      count: 0,
    });

    return new Response(null, {
      status: 101,
      webSocket: client,
    });
  }

  /**
   * Hibernation API: invoked when a connected client sends a WebSocket frame.
   */
  async webSocketMessage(ws, message) {
    const now = Date.now();
    const att = ws.deserializeAttachment() || {
      rt: "",
      install: "",
      winStart: now,
      count: 0,
    };

    // Per-socket sliding 60-second window rate limit (60 messages/min)
    if (now - att.winStart >= 60_000) {
      att.winStart = now;
      att.count = 1;
    } else {
      att.count += 1;
    }
    ws.serializeAttachment(att);

    if (att.count > MAX_WS_MSG_PER_MIN) {
      try {
        ws.send(JSON.stringify({ t: "error", code: "rate_limited" }));
        ws.close(1008, "rate_limited");
      } catch {
        // Ignore close errors
      }
      return;
    }

    if (typeof message !== "string") {
      try {
        ws.send(JSON.stringify({ t: "error", code: "binary_unsupported" }));
      } catch {}
      return;
    }

    // Fallback if client sends literal 'ping'
    if (message === "ping") {
      try {
        ws.send("pong");
      } catch {}
      return;
    }

    if (message.length > MAX_BODY_BYTES) {
      try {
        ws.send(JSON.stringify({ t: "error", code: "payload_too_large" }));
      } catch {}
      return;
    }

    let msg;
    try {
      msg = JSON.parse(message);
    } catch {
      try {
        ws.send(JSON.stringify({ t: "error", code: "invalid_json" }));
      } catch {}
      return;
    }

    if (!msg || typeof msg !== "object") {
      return;
    }

    if (msg.t === "up") {
      if (msg.rt !== att.rt) {
        try {
          ws.send(JSON.stringify({ t: "error", code: "rt_mismatch" }));
        } catch {}
        return;
      }

      if (!Array.isArray(msg.frames) || msg.frames.length > MAX_BATCH_FRAMES) {
        try {
          ws.send(JSON.stringify({ t: "error", code: "invalid_batch" }));
        } catch {}
        return;
      }

      const valid = [];
      let preRejected = 0;

      for (const item of msg.frames) {
        const res = validateFrame(item);
        if (!res.ok || res.rt !== att.rt) {
          preRejected++;
        } else if (await isPublicNearbyFrame(res)) {
          // RoamMesh public Nearby frames are local-only: never stored or forwarded.
          preRejected++;
        } else {
          valid.push(res);
        }
      }

      const putRes =
        valid.length > 0
          ? await this.put(att.rt, valid, ws)
          : { accepted: 0, duplicates: 0, rejected: 0 };

      try {
        ws.send(
          JSON.stringify({
            t: "ack",
            accepted: putRes.accepted,
            duplicates: putRes.duplicates,
            rejected: preRejected + putRes.rejected,
          })
        );
      } catch {}
      return;
    }

    if (msg.t === "sync") {
      const listRes = await this.list({
        after: msg.after,
        since: msg.since,
        limit: msg.limit,
      });

      try {
        ws.send(
          JSON.stringify({
            t: "frames",
            frames: listRes.frames,
            cursor: listRes.cursor,
            more: listRes.more,
            head: listRes.head,
            latest: listRes.latest,
          })
        );
      } catch {}
      return;
    }

    try {
      ws.send(JSON.stringify({ t: "error", code: "unknown_type" }));
    } catch {}
  }

  async webSocketClose(ws, code, reason) {
    const safeCode = code === 1005 || code === 1006 ? 1000 : code;
    try {
      ws.close(safeCode, reason || "bye");
    } catch {
      // Already closed
    }
  }

  async webSocketError(ws) {
    try {
      ws.close(1011, "socket_error");
    } catch {
      // Already closed
    }
  }

  /**
   * Alarm handler: deletes expired rows. Re-arms hourly only while rows remain.
   * When empty, calls `deleteAll()` so the Durable Object incurs zero idle storage.
   */
  async alarm() {
    const now = Date.now();
    this.sql.exec(`DELETE FROM frames WHERE exp <= ?`, now);

    const row = this.sql.exec(`SELECT COUNT(*) AS cnt FROM frames`).one();
    const remaining = Number(row?.cnt ?? 0);

    if (remaining > 0) {
      this.alarmKnown = true;
      await this.ctx.storage.setAlarm(now + ALARM_INTERVAL_MS);
    } else {
      this.alarmKnown = false;
      await this.ctx.storage.deleteAll();
    }
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const { pathname } = url;
    const method = request.method.toUpperCase();

    try {
      // 1. Public Health Endpoint
      if (method === "GET" && (pathname === "/" || pathname === "/v1/health")) {
        const tierCfg = getTierConfig(env);
        return jsonResponse({
          ok: true,
          service: "umrah-mesh-bridge",
          api: 1,
          configured: authConfigured(env),
          // Accepted request schemes (AUTH_MODES): "device" (dk1), "device,hmac", "hmac", or "invalid".
          auth: authModes(env).label,
          tier: tierCfg.tier,
          maxFrameChars: MAX_FRAME_CHARS,
          maxBatch: MAX_BATCH_FRAMES,
          retentionHours: RETENTION_HOURS,
          perInstallPerMin: tierCfg.perInstallPerMin,
          pollMinIntervalSec: tierCfg.pollMinIntervalSec,
          attest: attestMode(env),
        });
      }

      // 2. Read bounded body for POST endpoints before signature verification
      let rawBodyBytes = new Uint8Array(0);
      if (method === "POST") {
        const bodyRes = await readBoundedBody(request, MAX_BODY_BYTES);
        if (!bodyRes.ok) {
          return jsonResponse({ error: "payload_too_large" }, 413);
        }
        rawBodyBytes = bodyRes.bytes;
      }

      // 2b. Linked-network webhooks carry their own secret (e.g. Telegram secret_token)
      if (pathname.startsWith("/v1/links/") && pathname.endsWith("/webhook")) {
        const hook = await handleLinkWebhook(request, url, env, rawBodyBytes);
        if (hook) return hook;
      }

      // 3. Authenticate all /v1/* operational routes
      if (
        pathname === "/v1/frames" ||
        pathname === "/v1/ws" ||
        pathname === "/v1/attest/android" ||
        pathname.startsWith("/v1/links/")
      ) {
        const auth = await authenticateRequest(request, url, env, rawBodyBytes, { log: logEvent });
        if (!auth.ok) {
          logEvent("info", "auth_refused", { path: pathname, reason: auth.reason });
          return jsonResponse({ error: "unauthorized" }, 401);
        }

        const rl = await checkRateLimits(request, env, auth.install);
        if (!rl.ok) {
          return jsonResponse(
            { error: "rate_limited" },
            429,
            { "retry-after": "60" }
          );
        }

        // POST /v1/attest/android (404 unless ATTEST_MODE is observe/require)
        if (method === "POST" && pathname === "/v1/attest/android") {
          const out = await handleAttestAndroid(env, auth.install, rawBodyBytes);
          return jsonResponse(out.body, out.status);
        }

        // POST /v1/frames
        if (method === "POST" && pathname === "/v1/frames") {
          let payload;
          try {
            const bodyText = new TextDecoder().decode(rawBodyBytes);
            payload = JSON.parse(bodyText);
          } catch {
            return jsonResponse({ error: "invalid_json" }, 400);
          }

          if (!payload || !Array.isArray(payload.frames)) {
            return jsonResponse({ error: "invalid_frames_array" }, 400);
          }

          if (payload.frames.length > MAX_BATCH_FRAMES) {
            return jsonResponse({ error: "batch_too_large" }, 400);
          }

          const byRt = new Map();
          let rejected = 0;

          for (const item of payload.frames) {
            const check = validateFrame(item);
            if (!check.ok) {
              rejected++;
              continue;
            }
            if (await isPublicNearbyFrame(check)) {
              // RoamMesh public Nearby frames are local-only: never stored or forwarded.
              rejected++;
              continue;
            }
            if (!byRt.has(check.rt)) {
              if (byRt.size >= MAX_DISTINCT_RT) {
                return jsonResponse({ error: "too_many_distinct_rt" }, 400);
              }
              byRt.set(check.rt, []);
            }
            byRt.get(check.rt).push(check);
          }

          let accepted = 0;
          let duplicates = 0;

          const tasks = [];
          for (const [rt, items] of byRt.entries()) {
            const stub = env.ROOMS.getByName(rt);
            tasks.push(stub.put(rt, items));
          }

          const results = await Promise.all(tasks);
          for (const res of results) {
            accepted += res.accepted || 0;
            duplicates += res.duplicates || 0;
            rejected += res.rejected || 0;
          }

          return jsonResponse({
            ok: true,
            accepted,
            duplicates,
            rejected,
          });
        }

        // GET /v1/frames
        if (method === "GET" && pathname === "/v1/frames") {
          const rt = url.searchParams.get("rt") || "";
          if (!isValidRt(rt)) {
            return jsonResponse({ error: "invalid_rt" }, 400);
          }

          const afterParam = url.searchParams.get("after");
          const sinceParam = url.searchParams.get("since");
          const limitParam = url.searchParams.get("limit");

          const after = afterParam !== null ? Number(afterParam) : 0;
          const since = sinceParam !== null ? Number(sinceParam) : 0;
          const limit =
            limitParam !== null ? Number(limitParam) : DEFAULT_LIST_LIMIT;

          if (
            !Number.isFinite(after) ||
            after < 0 ||
            !Number.isFinite(since) ||
            since < 0 ||
            !Number.isFinite(limit) ||
            limit < 1 ||
            limit > MAX_LIST_LIMIT
          ) {
            return jsonResponse({ error: "invalid_query_params" }, 400);
          }

          const stub = env.ROOMS.getByName(rt);
          const listRes = await stub.list({ after, since, limit });

          return jsonResponse({
            ok: true,
            rt,
            frames: listRes.frames,
            cursor: listRes.cursor,
            more: listRes.more,
            head: listRes.head,
            latest: listRes.latest,
          });
        }

        // /v1/links/* (status, send, inbox) — public linked-network bridges (app 11.5.0+)
        if (pathname.startsWith("/v1/links/")) {
          const linkRes = await handleLinkApi(request, url, env, rawBodyBytes, auth.install);
          if (linkRes) return linkRes;
          return jsonResponse({ error: "not_found" }, 404);
        }

        // GET /v1/ws
        if (method === "GET" && pathname === "/v1/ws") {
          const rt = url.searchParams.get("rt") || "";
          if (!isValidRt(rt)) {
            return jsonResponse({ error: "invalid_rt" }, 400);
          }

          const stub = env.ROOMS.getByName(rt);
          return stub.fetch(request);
        }

        return jsonResponse({ error: "method_not_allowed" }, 405);
      }

      return jsonResponse({ error: "not_found" }, 404);
    } catch (err) {
      logEvent("error", "unhandled_exception", {
        path: pathname,
        method,
        message: err instanceof Error ? err.message : "unknown_error",
      });
      return jsonResponse({ error: "internal" }, 500);
    }
  },

  // Poll Matrix /sync + Briar gateway every minute (cron in wrangler.jsonc)
  async scheduled(_controller, env, ctx) {
    ctx.waitUntil(pollLinks(env).catch((e) => logEvent("error", "link_poll_failed", { message: e instanceof Error ? e.message : "unknown" })));
  },

  // Email Routing → Delta Chat / e-mail replies
  async email(message, env) {
    await handleLinkEmail(message, env);
  }
};
