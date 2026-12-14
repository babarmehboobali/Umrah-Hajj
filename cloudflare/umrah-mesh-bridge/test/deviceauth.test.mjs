// dk1 + AUTH_MODES in the Worker's request authentication (src/auth.js). Signing uses node:crypto Ed25519; one test
// also signs with the app's vendored client (src/mesh/bridgeDeviceAuth/deviceAuth.ts, Node strips the types).
// Run: node --test test/
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import nodeCrypto from "node:crypto";
import { allowedHosts, authConfigured, authModes, authenticateRequest } from "../src/auth.js";
import { canonicalString } from "../src/protocol.js";
import { mintSession } from "../src/attest.js";
import * as appClient from "../../../src/mesh/bridgeDeviceAuth/deviceAuth.ts";

const NOW = 1_796_150_000_000;
const HOST = "127.0.0.1:8788";
const HMAC_KEY = "test-only-hmac-key-not-a-secret";
const LEGACY_INSTALL = "0123456789abcdef0123456789abcdef";

const PKCS8_ED25519_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");
const privKey = (seed) => nodeCrypto.createPrivateKey({ key: Buffer.concat([PKCS8_ED25519_PREFIX, Buffer.from(seed)]), format: "der", type: "pkcs8" });
const nodeImpl = {
  sha256: (d) => new Uint8Array(nodeCrypto.createHash("sha256").update(d).digest()),
  ed25519PublicKey: (seed) => new Uint8Array(Buffer.from(nodeCrypto.createPublicKey(privKey(seed)).export({ format: "jwk" }).x, "base64url")),
  ed25519Sign: (msg, seed) => new Uint8Array(nodeCrypto.sign(null, msg, privKey(seed))),
};
const SEED_A = Uint8Array.from({ length: 32 }, (_, i) => i);
const SEED_B = Uint8Array.from({ length: 32 }, (_, i) => 200 - i);

/** Minimal dk1 signer with node:crypto only (independent of the vendored client). */
function signDk1Node(seed, { method, host, path, query = {}, ts, body = "" }) {
  const pub = nodeImpl.ed25519PublicKey(seed);
  const install = nodeCrypto.createHash("sha256").update(Buffer.concat([Buffer.from("umb-dk1-install|"), Buffer.from(pub)])).digest("hex").slice(0, 32);
  const entries = Object.entries(query).map(([k, v]) => [k, String(v)]).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : a[1] < b[1] ? -1 : a[1] > b[1] ? 1 : 0));
  const q = entries.map(([k, v]) => `${encodeURIComponent(k)}=${encodeURIComponent(v)}`).join("&");
  const canonical = ["umb-dk1", host.toLowerCase(), method, q ? `${path}?${q}` : path, String(ts), install, nodeCrypto.createHash("sha256").update(body).digest("hex")].join("\n");
  const sig = Buffer.from(nodeImpl.ed25519Sign(Buffer.from(canonical), seed)).toString("hex");
  const pubB64 = Buffer.from(pub).toString("base64url");
  return { install, headers: { "x-umb-auth": "dk1", "x-umb-install": install, "x-umb-ts": String(ts), "x-umb-pub": pubB64, "x-umb-sig": sig }, query: { a: "dk1", i: install, ts: String(ts), pub: pubB64, sig } };
}

function hmacHeaders(method, url, body, ts = NOW, key = HMAC_KEY) {
  const bodyHash = nodeCrypto.createHash("sha256").update(body).digest("hex");
  const canonical = canonicalString(method, url, String(ts), LEGACY_INSTALL, bodyHash);
  const sig = nodeCrypto.createHmac("sha256", key).update(canonical).digest("hex");
  return { "x-umb-install": LEGACY_INSTALL, "x-umb-ts": String(ts), "x-umb-sig": sig };
}

function req(method, urlStr, headers, body = "") {
  const url = new URL(urlStr);
  const request = new Request(url, { method, headers, body: method === "GET" ? undefined : body });
  return { request, url, bytes: new TextEncoder().encode(body) };
}

const auth = (r, env, nowMs = NOW) => authenticateRequest(r.request, r.url, env, r.bytes, { nowMs });
const BODY = JSON.stringify({ frames: [{ rt: "a".repeat(32), f: '{"v":2,"id":"abcdefgh","o":1,"ttl":4,"ch":"chat","env":{}}' }] });

describe("AUTH_MODES", () => {
  it("defaults (spec: empty or unset = hmac, today's behaviour); explicit values; junk fails closed", () => {
    // Stage 1 review: an empty AUTH_MODES used to turn dk1 on ("device,hmac" with a key, "device" without), so a plain
    // deploy of this Worker accepted self-made identities in production without an owner decision.
    assert.deepEqual(authModes({ APP_HMAC_KEY: HMAC_KEY }), { device: false, hmac: true, valid: true, label: "hmac" });
    assert.deepEqual(authModes({}), { device: false, hmac: true, valid: true, label: "hmac" });
    assert.deepEqual(authModes({ AUTH_MODES: "", APP_HMAC_KEY: HMAC_KEY }), { device: false, hmac: true, valid: true, label: "hmac" });
    assert.deepEqual(authModes({ AUTH_MODES: "   " }), { device: false, hmac: true, valid: true, label: "hmac" });
    assert.deepEqual(authModes({ AUTH_MODES: "device" }), { device: true, hmac: false, valid: true, label: "device" });
    assert.deepEqual(authModes({ AUTH_MODES: " HMAC , device " }), { device: true, hmac: true, valid: true, label: "device,hmac" });
    assert.deepEqual(authModes({ AUTH_MODES: "hmac" }), { device: false, hmac: true, valid: true, label: "hmac" });
    assert.equal(authModes({ AUTH_MODES: "devise" }).valid, false);
    assert.equal(authModes({ AUTH_MODES: "device,open" }).valid, false);
    assert.equal(authConfigured({}), false); // no key and no explicit dk1: nothing can authenticate (as before dk1)
    assert.equal(authConfigured({ APP_HMAC_KEY: HMAC_KEY }), true);
    assert.equal(authConfigured({ AUTH_MODES: "hmac" }), false);
    assert.equal(authConfigured({ AUTH_MODES: "hmac", APP_HMAC_KEY: HMAC_KEY }), true);
    assert.deepEqual(allowedHosts({ BRIDGE_HOSTS: " A.example.dev , 10.0.2.2:8787,," }), ["a.example.dev", "10.0.2.2:8787"]);
    assert.deepEqual(allowedHosts({}), []);
  });
});

/** dk1 needs an explicit AUTH_MODES (empty = legacy hmac only). */
const DEV = { AUTH_MODES: "device" };

describe("dk1 accepted", () => {
  it("POST with headers, without any APP_HMAC_KEY (missing key never blocks dk1)", async () => {
    const s = signDk1Node(SEED_A, { method: "POST", host: HOST, path: "/v1/frames", ts: NOW, body: BODY });
    const r = req("POST", `http://${HOST}/v1/frames`, s.headers, BODY);
    assert.deepEqual(await auth(r, { AUTH_MODES: "device,hmac" }), { ok: true, install: s.install, scheme: "dk1" });
    assert.deepEqual(await auth(r, { AUTH_MODES: "device" }), { ok: true, install: s.install, scheme: "dk1" });
  });

  it("GET with query in another order, and the WebSocket query form", async () => {
    const query = { rt: "b".repeat(32), after: 5, limit: 50 };
    const s = signDk1Node(SEED_A, { method: "GET", host: HOST, path: "/v1/frames", query, ts: NOW });
    const r = req("GET", `http://${HOST}/v1/frames?limit=50&rt=${"b".repeat(32)}&after=5`, s.headers);
    assert.equal((await auth(r, DEV)).ok, true);
    const ws = signDk1Node(SEED_B, { method: "GET", host: HOST, path: "/v1/ws", query: { rt: "c".repeat(32) }, ts: NOW });
    const wsUrl = new URL(`http://${HOST}/v1/ws?rt=${"c".repeat(32)}`);
    for (const [k, v] of Object.entries(ws.query)) wsUrl.searchParams.set(k, v);
    const rw = req("GET", wsUrl.toString(), { upgrade: "websocket" });
    assert.deepEqual(await auth(rw, DEV), { ok: true, install: ws.install, scheme: "dk1" });
  });

  it("a request signed by the app's vendored client verifies", async () => {
    const sig = appClient.signDk1(nodeImpl, SEED_A, { method: "POST", host: HOST, path: "/v1/frames", ts: NOW, body: BODY });
    const r = req("POST", `http://${HOST}/v1/frames`, sig.headers, BODY);
    assert.deepEqual(await auth(r, { AUTH_MODES: "device" }), { ok: true, install: sig.install, scheme: "dk1" });
  });

  it("host allow-list: listed host accepted, other host refused", async () => {
    const s = signDk1Node(SEED_A, { method: "POST", host: HOST, path: "/v1/frames", ts: NOW, body: BODY });
    const r = req("POST", `http://${HOST}/v1/frames`, s.headers, BODY);
    assert.equal((await auth(r, { ...DEV, BRIDGE_HOSTS: `bridge.example.dev, ${HOST}` })).ok, true);
    assert.equal((await auth(r, { ...DEV, BRIDGE_HOSTS: "bridge.example.dev" })).reason, "wrong_host");
  });
});

describe("dk1 refused", () => {
  const s = signDk1Node(SEED_A, { method: "POST", host: HOST, path: "/v1/frames", ts: NOW, body: BODY });

  it("tampered body, path, pub or signature", async () => {
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, s.headers, BODY.replace("abcdefgh", "abcdefgi")), DEV)).reason, "signature_mismatch");
    assert.equal((await auth(req("POST", `http://${HOST}/v1/framez`, s.headers, BODY), DEV)).reason, "signature_mismatch");
    const other = signDk1Node(SEED_B, { method: "POST", host: HOST, path: "/v1/frames", ts: NOW, body: BODY });
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, { ...s.headers, "x-umb-pub": other.headers["x-umb-pub"] }, BODY), DEV)).reason, "install_key_mismatch");
    const flipped = s.headers["x-umb-sig"].slice(0, -1) + (s.headers["x-umb-sig"].endsWith("0") ? "1" : "0");
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, { ...s.headers, "x-umb-sig": flipped }, BODY), DEV)).reason, "signature_mismatch");
  });

  it("clock skew beyond 10 minutes, either way", async () => {
    const r = req("POST", `http://${HOST}/v1/frames`, s.headers, BODY);
    assert.equal((await auth(r, DEV, NOW + 10 * 60_000)).ok, true);
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, s.headers, BODY), DEV, NOW + 10 * 60_000 + 1)).reason, "timestamp_skew");
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, s.headers, BODY), DEV, NOW - 11 * 60_000)).reason, "timestamp_skew");
  });

  it("signed for another host (replay against a different bridge)", async () => {
    assert.equal((await auth(req("POST", "http://10.0.2.2:8787/v1/frames", s.headers, BODY), DEV)).reason, "signature_mismatch");
  });

  it("refused when AUTH_MODES is hmac only, or invalid", async () => {
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, s.headers, BODY), { AUTH_MODES: "hmac", APP_HMAC_KEY: HMAC_KEY })).reason, "device_auth_disabled");
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, s.headers, BODY), { AUTH_MODES: "anything" })).reason, "auth_modes_invalid");
  });
  it("refused when AUTH_MODES is empty or unset, with or without APP_HMAC_KEY (dk1 needs an explicit opt-in)", async () => {
    for (const env of [{}, { AUTH_MODES: "" }, { APP_HMAC_KEY: HMAC_KEY }, { AUTH_MODES: "", APP_HMAC_KEY: HMAC_KEY }]) {
      assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, s.headers, BODY), env)).reason, "device_auth_disabled");
    }
  });
});

describe("legacy HMAC by mode", () => {
  const url = `http://${HOST}/v1/frames`;
  it("refused under device (also with APP_HMAC_KEY set); by default without a key the Worker is unconfigured", async () => {
    assert.equal((await auth(req("POST", url, hmacHeaders("POST", url, BODY), BODY), { AUTH_MODES: "device", APP_HMAC_KEY: HMAC_KEY })).reason, "hmac_auth_disabled");
    assert.equal((await auth(req("POST", url, hmacHeaders("POST", url, BODY), BODY), {})).reason, "server_unconfigured");
  });
  it("accepted under device,hmac (explicit and default with a key) and hmac; wrong key refused", async () => {
    for (const env of [{ AUTH_MODES: "device,hmac", APP_HMAC_KEY: HMAC_KEY }, { APP_HMAC_KEY: HMAC_KEY }, { AUTH_MODES: "hmac", APP_HMAC_KEY: HMAC_KEY }]) {
      assert.deepEqual(await auth(req("POST", url, hmacHeaders("POST", url, BODY), BODY), env), { ok: true, install: LEGACY_INSTALL, scheme: "hmac" });
    }
    assert.equal((await auth(req("POST", url, hmacHeaders("POST", url, BODY, NOW, "wrong-key"), BODY), { APP_HMAC_KEY: HMAC_KEY })).reason, "signature_mismatch");
    assert.equal((await auth(req("POST", url, hmacHeaders("POST", url, BODY), BODY), { AUTH_MODES: "device,hmac" })).reason, "server_unconfigured");
  });
  it("both schemes side by side under device,hmac", async () => {
    const env = { AUTH_MODES: "device,hmac", APP_HMAC_KEY: HMAC_KEY };
    const s = signDk1Node(SEED_A, { method: "POST", host: HOST, path: "/v1/frames", ts: NOW, body: BODY });
    assert.equal((await auth(req("POST", url, s.headers, BODY), env)).scheme, "dk1");
    assert.equal((await auth(req("POST", url, hmacHeaders("POST", url, BODY), BODY), env)).scheme, "hmac");
  });
});

describe("attestation keeps working with the dk1 install id", () => {
  const SESSION_KEY = "test-only-session-key";
  it("require: refused without a session, accepted with a session minted for the dk1 install id", async () => {
    const s = signDk1Node(SEED_A, { method: "POST", host: HOST, path: "/v1/frames", ts: NOW, body: BODY });
    const env = { ...DEV, ATTEST_MODE: "require", ATTEST_SESSION_KEY: SESSION_KEY };
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, s.headers, BODY), env)).reason, "attestation_required");
    const { token } = await mintSession(SESSION_KEY, s.install, NOW);
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, { ...s.headers, "x-umb-session": token }, BODY), env)).ok, true);
    const other = await mintSession(SESSION_KEY, "f".repeat(32), NOW);
    assert.equal((await auth(req("POST", `http://${HOST}/v1/frames`, { ...s.headers, "x-umb-session": other.token }, BODY), env)).reason, "attestation_required");
    // The attestation call itself needs no session.
    const a = signDk1Node(SEED_A, { method: "POST", host: HOST, path: "/v1/attest/android", ts: NOW, body: "{}" });
    assert.equal((await auth(req("POST", `http://${HOST}/v1/attest/android`, a.headers, "{}"), env)).ok, true);
  });
});
