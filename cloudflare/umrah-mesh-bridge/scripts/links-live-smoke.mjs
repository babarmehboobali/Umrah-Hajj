// Live smoke of /v1/links/* on a deployed bridge. Key comes from env BRIDGE_KEY (never printed).
// Usage: BRIDGE_URL=https://<worker>.workers.dev BRIDGE_KEY=... node scripts/links-live-smoke.mjs
import crypto from "node:crypto";
import { canonicalString } from "../src/protocol.js";
const BASE = process.env.BRIDGE_URL, KEY = process.env.BRIDGE_KEY;
if (!BASE || !KEY) { console.error("set BRIDGE_URL and BRIDGE_KEY"); process.exit(2); }
const INSTALL = crypto.randomBytes(16).toString("hex");
const signed = async (method, path, body) => {
  const ts = String(Date.now()); const raw = body ? JSON.stringify(body) : "";
  const canon = canonicalString(method, new URL(BASE + path), ts, INSTALL, crypto.createHash("sha256").update(raw).digest("hex"));
  const sig = crypto.createHmac("sha256", KEY).update(canon).digest("hex");
  const r = await fetch(BASE + path, { method, body: raw || undefined, headers: { "content-type": "application/json", "x-umb-install": INSTALL, "x-umb-ts": ts, "x-umb-sig": sig } });
  return { status: r.status, json: await r.json().catch(() => null) };
};
const out = [];
const h = await fetch(BASE + "/v1/health"); out.push(["GET /v1/health", h.status, (await h.json()).service]);
const u = await fetch(BASE + "/v1/links/status"); out.push(["GET /v1/links/status unsigned", u.status]);
const st = await signed("GET", "/v1/links/status"); out.push(["GET /v1/links/status signed", st.status, JSON.stringify(st.json)]);
const msg = { v: 1, net: "matrix", msgId: "smoke_" + crypto.randomBytes(6).toString("hex"), kind: "text", from: "smoke", text: "smoke test", mirror: "public", ts: Date.now() };
if (!process.env.ALLOW_SEND) { const g = await signed("POST", "/v1/links/matrix/send", { ...msg, mirror: "grp_secret" }); out.push(["POST matrix send to a group mirror", g.status, JSON.stringify(g.json)]); }
const NET = process.env.SEND_NET || "matrix";
const s = process.env.ALLOW_SEND ? await signed("POST", `/v1/links/${NET}/send`, { ...msg, net: NET, text: process.env.SEND_TEXT || "bridge round-trip test" }) : await signed("POST", "/v1/links/telegram/send", { ...msg, net: "telegram" });
out.push([process.env.ALLOW_SEND ? `POST ${NET} send (public)` : "POST telegram send (unconfigured)", s.status, JSON.stringify(s.json)]);
const ib = await signed("GET", "/v1/links/inbox?mirror=public&after=0"); out.push(["GET inbox public", ib.status, `messages=${ib.json && ib.json.messages ? ib.json.messages.length : "?"}`, ib.json && ib.json.messages ? JSON.stringify(ib.json.messages.slice(-3).map((m) => ({ net: m.net, from: m.fromName, text: m.text }))) : ""]);
const ig = await signed("GET", "/v1/links/inbox?mirror=grp_secret&after=0"); out.push(["GET inbox group", ig.status]);
for (const r of out) console.log(r.join("  |  "));
