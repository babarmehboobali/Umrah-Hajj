// Local end-to-end test of /v1/links/* against `wrangler dev` with a MOCK Matrix homeserver (no real secrets).
// Usage: node scripts/links-local-test.mjs   (spawns wrangler dev on :8799 and a mock HS on :8798)
import { spawn } from "node:child_process";
import http from "node:http";
import crypto from "node:crypto";
import assert from "node:assert/strict";
import { canonicalString } from "../src/protocol.js";

const KEY = "local-test-key-not-a-secret-0123456789";
const BASE = "http://127.0.0.1:8799";
const INSTALL = "0123456789abcdef0123456789abcdef";
const sent = [];
let syncCalls = 0;
const hs = http.createServer((req, res) => {
  let b = "";
  req.on("data", (c) => (b += c));
  req.on("end", () => {
    if (req.headers.authorization !== "Bearer mock-token") { res.writeHead(401); return res.end("{}"); }
    if (req.method === "PUT" && req.url.includes("/send/m.room.message/")) {
      sent.push({ url: req.url, body: JSON.parse(b) });
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ event_id: "$e" + sent.length }));
    }
    if (req.url.startsWith("/_matrix/client/v3/sync")) {
      syncCalls++;
      const since = new URL(req.url, "http://x").searchParams.get("since");
      const events = since ? [
        { type: "m.room.message", sender: "@alice:example.org", event_id: "$in1", origin_server_ts: Date.now(), content: { msgtype: "m.text", body: "hello from Element" } },
        { type: "m.room.message", sender: "@bot:example.org", event_id: "$own", origin_server_ts: Date.now(), content: { msgtype: "m.text", body: "own echo" } },
      ] : [];
      res.writeHead(200, { "content-type": "application/json" });
      return res.end(JSON.stringify({ next_batch: "nb" + syncCalls, rooms: { join: { "!room": { timeline: { events } } } } }));
    }
    res.writeHead(404); res.end("{}");
  });
});
await new Promise((r) => hs.listen(8798, "127.0.0.1", r));

const vars = {
  APP_HMAC_KEY: KEY,
  MATRIX_HOMESERVER: "http://127.0.0.1:8798",
  MATRIX_ACCESS_TOKEN: "mock-token",
  MATRIX_BOT_USER: "@bot:example.org",
  LINKS_ENABLED: "matrix",
  LINK_MIRRORS: JSON.stringify({ public: { matrix: { roomId: "!room" } }, grp_secret: { matrix: { roomId: "!room" } } }),
};
const args = ["wrangler", "dev", "--local", "--port", "8799", "--ip", "127.0.0.1", "--test-scheduled", "--show-interactive-dev-session=false"];
for (const [k, v] of Object.entries(vars)) args.push("--var", `${k}:${v}`);
const wr = spawn("npx", ["-y", "wrangler@4.168.0", ...args.slice(1)], { detached: true, stdio: ["ignore", "pipe", "pipe"], env: { ...process.env, WRANGLER_SEND_METRICS: "false" } });
let log = "";
wr.stdout.on("data", (d) => (log += d));
wr.stderr.on("data", (d) => (log += d));
const stop = () => { try { process.kill(-wr.pid, "SIGTERM"); } catch {} hs.close(); setTimeout(() => process.exit(process.exitCode ?? 0), 500); };
try {
  for (let i = 0; i < 90; i++) {
    try { const r = await fetch(BASE + "/health"); if (r.status < 500) break; } catch {}
    await new Promise((r) => setTimeout(r, 1000));
  }
  const signed = async (method, path, body) => {
    const ts = String(Date.now());
    const raw = body ? JSON.stringify(body) : "";
    const bodyHash = crypto.createHash("sha256").update(raw).digest("hex");
    const canon = canonicalString(method, new URL(BASE + path), ts, INSTALL, bodyHash);
    const sig = crypto.createHmac("sha256", KEY).update(canon).digest("hex");
    const r = await fetch(BASE + path, { method, body: raw || undefined, headers: { "content-type": "application/json", "x-umb-install": INSTALL, "x-umb-ts": ts, "x-umb-sig": sig } });
    return { status: r.status, json: await r.json().catch(() => null) };
  };
  const results = [];
  const check = (name, fn) => { fn(); results.push("PASS " + name); };

  const unauth = await fetch(BASE + "/v1/links/status");
  check("status without HMAC is 401", () => assert.equal(unauth.status, 401));
  const st = await signed("GET", "/v1/links/status");
  check("status reports matrix live, others off", () => { assert.equal(st.status, 200); assert.deepEqual(st.json.nets, { telegram: false, matrix: true, deltachat: false, briar: false }); });

  const msg = { v: 1, net: "matrix", msgId: "msg_local_0001", kind: "text", from: "Ali", text: "salam from the app", mirror: "public", ts: Date.now() };
  const s1 = await signed("POST", "/v1/links/matrix/send", msg);
  check("public matrix send relayed", () => { assert.equal(s1.status, 200); assert.equal(s1.json.status, "sent"); assert.equal(sent.length, 1); assert.equal(sent[0].body.body, "Ali: salam from the app"); });
  const sos = await signed("POST", "/v1/links/matrix/send", { ...msg, msgId: "msg_local_0002", kind: "sos", text: "needs help near Gate 79" });
  check("SOS rendered as m.notice", () => { assert.equal(sos.status, 200); assert.equal(sent[1].body.msgtype, "m.notice"); assert.match(sent[1].body.body, /^🆘 SOS — Ali:/); });
  const grp = await signed("POST", "/v1/links/matrix/send", { ...msg, msgId: "msg_local_0003", mirror: "grp_secret" });
  check("group mirror refused (public only)", () => { assert.equal(grp.status, 403); assert.equal(sent.length, 2); });
  const tg = await signed("POST", "/v1/links/telegram/send", { ...msg, net: "telegram", msgId: "msg_local_0004" });
  check("unconfigured telegram -> 404 net_disabled/mirror", () => assert.equal(tg.status, 404));
  const bad = await signed("POST", "/v1/links/matrix/send", { ...msg, net: "telegram" });
  check("net/path mismatch -> 400", () => assert.equal(bad.status, 400));

  // cron: first run records cursor only, second ingests foreign message (not our own echo)
  await fetch(BASE + "/__scheduled?cron=*+*+*+*+*");
  await new Promise((r) => setTimeout(r, 1500));
  await fetch(BASE + "/__scheduled?cron=*+*+*+*+*");
  await new Promise((r) => setTimeout(r, 1500));
  const inbox = await signed("GET", "/v1/links/inbox?mirror=public&after=0");
  check("cron sync -> inbox has the Element message only", () => { assert.equal(inbox.status, 200); assert.equal(inbox.json.messages.length, 1); assert.equal(inbox.json.messages[0].text, "hello from Element"); assert.equal(inbox.json.messages[0].net, "matrix"); });
  const inboxGrp = await signed("GET", "/v1/links/inbox?mirror=grp_secret&after=0");
  check("group inbox refused", () => assert.equal(inboxGrp.status, 403));

  // per-install link rate limit (6/min): 2 sends done + 1 refused group (counted after mirror check? no) -> keep sending
  let limited = false;
  for (let i = 0; i < 8 && !limited; i++) { const r = await signed("POST", "/v1/links/matrix/send", { ...msg, msgId: `msg_local_rl_${i}` }); if (r.status === 429) limited = true; }
  check("per-install link send rate limit hits 429", () => assert.equal(limited, true));
  const tgHook = await fetch(BASE + "/v1/links/telegram/webhook", { method: "POST", body: "{}" });
  check("telegram webhook without secret -> 401", () => assert.equal(tgHook.status, 401));
  console.log(results.join("\n"));
  console.log(`ALL ${results.length} LOCAL LINK TESTS PASSED`);
} catch (e) {
  console.error("FAILED:", e);
  console.error(log.slice(-4000));
  process.exitCode = 1;
} finally {
  stop();
}
