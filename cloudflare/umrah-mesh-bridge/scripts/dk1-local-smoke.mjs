// dk1 smoke test against a LOCAL bridge (wrangler dev --local, AUTH_MODES=device). Never point it at production.
// Signs with dk1 using node:crypto only; two throwaway identities (A sends, B listens on the WebSocket).
// Prints one JSON line per check (no seeds, no secrets) and exits non-zero if any check fails.
// usage: node scripts/dk1-local-smoke.mjs [http://127.0.0.1:8788]
import crypto from "node:crypto";
import http from "node:http";

const BASE = (process.argv[2] || "http://127.0.0.1:8788").replace(/\/+$/, "");
const base = new URL(BASE);
if (!["127.0.0.1", "localhost", "[::1]"].includes(base.hostname)) {
  console.error("dk1-local-smoke: local bridges only (127.0.0.1 / localhost).");
  process.exit(2);
}
const HOST = base.host;

const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
function identity() {
  const seed = crypto.randomBytes(32); // throwaway, never printed
  const priv = crypto.createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, seed]), format: "der", type: "pkcs8" });
  const pub = Buffer.from(crypto.createPublicKey(priv).export({ format: "jwk" }).x, "base64url");
  const install = crypto.createHash("sha256").update(Buffer.concat([Buffer.from("umb-dk1-install|"), pub])).digest("hex").slice(0, 32);
  return { priv, pub: pub.toString("base64url"), install };
}

function signDk1(id, { method, host = HOST, path, query = {}, ts = Date.now(), body = "" }) {
  const entries = Object.entries(query).map(([k, v]) => [k, String(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const q = entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const canonical = ["umb-dk1", host.toLowerCase(), method, q ? `${path}?${q}` : path, String(ts), id.install, crypto.createHash("sha256").update(body).digest("hex")].join("\n");
  const sig = crypto.sign(null, Buffer.from(canonical), id.priv).toString("hex");
  return {
    headers: { "x-umb-auth": "dk1", "x-umb-install": id.install, "x-umb-ts": String(ts), "x-umb-pub": id.pub, "x-umb-sig": sig },
    query: { a: "dk1", i: id.install, ts: String(ts), pub: id.pub, sig },
  };
}

const results = [];
function record(check, ok, detail = {}) {
  results.push(ok);
  console.log(JSON.stringify({ check, ok, ...detail }));
}

const rt = crypto.randomBytes(16).toString("hex");
const frameId = `dk1smoke_${crypto.randomBytes(6).toString("hex")}`;
const f = JSON.stringify({ v: 2, id: frameId, o: 1, ttl: 4, ch: "chat", rt, env: { c: crypto.randomBytes(24).toString("base64"), n: "local-smoke" } });
const body = JSON.stringify({ frames: [{ rt, f }] });

async function post(headers, payload = body, path = "/v1/frames") {
  const r = await fetch(`${BASE}${path}`, { method: "POST", headers: { "content-type": "application/json", ...headers }, body: payload });
  return { status: r.status, json: await r.json().catch(() => null) };
}

/** Raw HTTP with an explicit Host header (what an emulator sends when it reaches the Mac as 10.0.2.2). */
function postWithHost(hostHeader, headers, payload) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: base.hostname.replace(/^\[|\]$/g, ""), port: base.port || 80, path: "/v1/frames", method: "POST", headers: { host: hostHeader, "content-type": "application/json", "content-length": Buffer.byteLength(payload), ...headers } }, (res) => {
      let data = "";
      res.on("data", (c) => (data += c));
      res.on("end", () => resolve({ status: res.statusCode, body: data }));
    });
    req.on("error", reject);
    req.end(payload);
  });
}

async function run() {
  const A = identity();
  const B = identity();

  const health = await (await fetch(`${BASE}/v1/health`)).json();
  record("health", health.ok === true && health.auth === "device" && health.configured === true, { auth: health.auth, configured: health.configured, attest: health.attest });

  // B listens on the routing tag over the WebSocket (dk1 query form).
  const wsSig = signDk1(B, { method: "GET", path: "/v1/ws", query: { rt } });
  const wsUrl = new URL(`${BASE.replace(/^http/, "ws")}/v1/ws`);
  wsUrl.searchParams.set("rt", rt);
  for (const [k, v] of Object.entries(wsSig.query)) wsUrl.searchParams.set(k, v);
  const ws = new WebSocket(wsUrl);
  const pushed = new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("no push within 8 s")), 8000);
    ws.addEventListener("message", (ev) => {
      let m;
      try { m = JSON.parse(String(ev.data)); } catch { return; }
      if (m.t === "frames" && Array.isArray(m.frames) && m.frames.some((x) => x.f === f)) { clearTimeout(t); resolve(m); }
    });
    ws.addEventListener("error", () => { clearTimeout(t); reject(new Error("websocket error")); });
  });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("websocket did not open")), 8000);
    ws.addEventListener("open", () => { clearTimeout(t); resolve(); });
    ws.addEventListener("close", (ev) => { clearTimeout(t); reject(new Error(`websocket closed ${ev.code}`)); });
  });
  record("ws_open_dk1_query_B", true, { install: B.install });

  // A uploads with dk1 headers.
  const up = await post(signDk1(A, { method: "POST", path: "/v1/frames", body }).headers);
  record("post_frame_dk1_A", up.status === 200 && up.json?.ok === true && up.json?.accepted === 1, { status: up.status, response: up.json, install: A.install });

  const push = await pushed.then((m) => ({ ok: true, n: m.frames.length })).catch((e) => ({ ok: false, error: e.message }));
  record("ws_push_to_B", push.ok, push);

  // A reads it back with a dk1-signed GET.
  const query = { rt, after: 0, limit: 50 };
  const g = signDk1(A, { method: "GET", path: "/v1/frames", query });
  const gr = await fetch(`${BASE}/v1/frames?limit=50&rt=${rt}&after=0`, { headers: g.headers });
  const gj = await gr.json().catch(() => null);
  record("get_frame_dk1_A", gr.status === 200 && gj?.ok === true && gj.frames.some((x) => x.f === f), { status: gr.status, frames: gj?.frames?.length, cursor: gj?.cursor });

  // Duplicate upload is idempotent.
  const dup = await post(signDk1(A, { method: "POST", path: "/v1/frames", body }).headers);
  record("replay_is_duplicate", dup.status === 200 && dup.json?.accepted === 0 && dup.json?.duplicates === 1, { response: dup.json });

  // Legacy HMAC (a dummy key, as an extracted APK key would be) is refused under AUTH_MODES=device.
  const ts = Date.now();
  const legacyInstall = crypto.randomBytes(16).toString("hex");
  const canonical = `POST\n/v1/frames\n${ts}\n${legacyInstall}\n${crypto.createHash("sha256").update(body).digest("hex")}`;
  const legacySig = crypto.createHmac("sha256", "dummy-legacy-key-for-local-smoke").update(canonical).digest("hex");
  const legacy = await post({ "x-umb-install": legacyInstall, "x-umb-ts": String(ts), "x-umb-sig": legacySig });
  record("legacy_hmac_refused", legacy.status === 401, { status: legacy.status, response: legacy.json });

  // dk1 refusals.
  const good = signDk1(A, { method: "POST", path: "/v1/frames", body });
  const tampered = await post(good.headers, body.replace("local-smoke", "local-smokE"));
  record("dk1_tampered_body_refused", tampered.status === 401, { status: tampered.status });
  const skew = await post(signDk1(A, { method: "POST", path: "/v1/frames", body, ts: Date.now() - 11 * 60_000 }).headers);
  record("dk1_clock_skew_refused", skew.status === 401, { status: skew.status });
  const otherHost = await post(signDk1(A, { method: "POST", host: "bridge.example.dev", path: "/v1/frames", body }).headers);
  record("dk1_other_host_refused", otherHost.status === 401, { status: otherHost.status });
  const mixed = await post({ ...good.headers, "x-umb-pub": B.pub });
  record("dk1_key_swap_refused", mixed.status === 401, { status: mixed.status });

  // Emulator path: the request arrives with Host 10.0.2.2:8787; a signature for that host must verify.
  const emuBody = JSON.stringify({ frames: [{ rt, f: f.replace(frameId, `${frameId}e`) }] });
  const emu = await postWithHost("10.0.2.2:8787", signDk1(A, { method: "POST", host: "10.0.2.2:8787", path: "/v1/frames", body: emuBody }).headers, emuBody);
  record("dk1_emulator_host_header", emu.status === 200, { status: emu.status, body: emu.body });

  ws.close(1000, "done");
  const failed = results.filter((x) => !x).length;
  console.log(JSON.stringify({ summary: failed === 0 ? "PASS" : "FAIL", checks: results.length, failed, base: BASE }));
  process.exit(failed === 0 ? 0 : 1);
}

run().catch((e) => {
  console.log(JSON.stringify({ summary: "FAIL", error: e.message }));
  process.exit(1);
});
