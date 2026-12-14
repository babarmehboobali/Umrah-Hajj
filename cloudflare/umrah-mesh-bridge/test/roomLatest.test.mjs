// Stage 1 N1: a phone kept its per-tag cursor (after=85) when the bridge's state was fresh, and would have skipped
// every frame until that tag's sequence passed 85. GET /v1/frames and the WebSocket 'frames' reply now carry `latest`,
// the highest sequence this room ever issued (AUTOINCREMENT: never reused, also after frames expire), so a client
// whose cursor is above it knows the room was reset. Runs MeshRoom on node:sqlite with a stub for cloudflare:workers.
import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { register } from "node:module";
import { DatabaseSync } from "node:sqlite";

register(
  "data:text/javascript," +
    encodeURIComponent(
      `export async function resolve(s, c, n) {
        if (s === "cloudflare:workers") return { url: "data:text/javascript,export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }", shortCircuit: true };
        return n(s, c);
      }`,
    ),
);
globalThis.WebSocketRequestResponsePair ??= class { constructor(a, b) { this.a = a; this.b = b; } };
const { MeshRoom, default: worker } = await import("../src/worker.js");
const nodeCrypto = await import("node:crypto");
const { canonicalString } = await import("../src/protocol.js");

function sqlOn(db) {
  return {
    exec(query, ...params) {
      const trimmed = query.trim();
      if (params.length === 0 && /;\s*\S/.test(trimmed.replace(/;\s*$/, ""))) {
        db.exec(trimmed);
        const empty = [];
        return { toArray: () => empty, one: () => { throw new Error("no rows"); } };
      }
      const st = db.prepare(trimmed);
      const rows = /^\s*(SELECT|INSERT[\s\S]*RETURNING|WITH)/i.test(trimmed) ? st.all(...params) : (st.run(...params), []);
      return {
        toArray: () => rows,
        one: () => {
          if (rows.length !== 1) throw new Error(`expected one row, got ${rows.length}`);
          return rows[0];
        },
      };
    },
  };
}

function room() {
  const db = new DatabaseSync(":memory:");
  const ctx = {
    storage: { sql: sqlOn(db), getAlarm: async () => 1, setAlarm: async () => {} },
    setWebSocketAutoResponse: () => {},
    blockConcurrencyWhile: (fn) => fn(),
    getWebSockets: () => [],
  };
  return { r: new MeshRoom(ctx, {}), db };
}

const RT = "0123456789abcdef0123456789abcdef";
const frame = (i) => ({ ok: true, rt: RT, id: `frame_${String(i).padStart(8, "0")}`, ch: "chat", ttl: 3, f: `{"v":2,"id":"frame_${i}","rt":"${RT}"}` });

describe("MeshRoom list(): latest sequence (Stage 1 N1)", () => {
  it("a fresh room reports latest 0; a client cursor above it can tell the room was reset", async () => {
    const { r } = room();
    const res = await r.list({ after: 85 });
    assert.deepEqual(res.frames, []);
    assert.equal(res.cursor, 85); // unchanged echo of `after` (older clients rely on it)
    assert.equal(res.latest, 0);
  });

  it("latest is the highest sequence ever issued, also when no frame is newer than the cursor", async () => {
    const { r } = room();
    await r.put(RT, [frame(1), frame(2), frame(3)]);
    const all = await r.list({ after: 0 });
    assert.equal(all.frames.length, 3);
    assert.equal(all.latest, 3);
    const none = await r.list({ after: 3 });
    assert.equal(none.frames.length, 0);
    assert.equal(none.latest, 3);
  });

  it("expired rows do not lower latest (AUTOINCREMENT never reuses a sequence)", async () => {
    const { r, db } = room();
    await r.put(RT, [frame(1), frame(2)]);
    db.exec("DELETE FROM frames");
    const res = await r.list({ after: 2 });
    assert.equal(res.latest, 2);
    await r.put(RT, [frame(3)]);
    const next = await r.list({ after: 2 });
    assert.equal(next.frames[0].seq, 3);
  });
});

// Shared bridge protocol rules (relay/BRIDGE_DEVICE_AUTH.md): the canonical cursor high-water field is `head`, the same
// name the roammesh-bridge Worker sends. A RoamMesh client reads only `head`, so a Hajj Worker that sent only `latest`
// could not tell it about a reset room. `latest` stays for one release for Hajj builds of 2026-12-01.
describe("cursor high-water field `head` (shared protocol rule)", () => {
  it("list() reports head, equal to the room's AUTOINCREMENT high-water mark (0 for a fresh room)", async () => {
    const { r, db } = room();
    assert.equal((await r.list({ after: 85 })).head, 0);
    await r.put(RT, [frame(1), frame(2)]);
    db.exec("DELETE FROM frames");
    const res = await r.list({ after: 0 });
    assert.equal(res.head, 2);
    assert.equal(res.latest, 2); // alias, one release
  });

  it("the WebSocket 'frames' reply to a sync carries head", async () => {
    const { r } = room();
    await r.put(RT, [frame(1), frame(2), frame(3)]);
    const sent = [];
    let att = { rt: RT, install: "0".repeat(32), winStart: Date.now(), count: 0 };
    const ws = { send: (d) => sent.push(d), close: () => {}, deserializeAttachment: () => att, serializeAttachment: (a) => { att = a; } };
    await r.webSocketMessage(ws, JSON.stringify({ t: "sync", after: 99 }));
    const reply = JSON.parse(sent[sent.length - 1]);
    assert.equal(reply.t, "frames");
    assert.equal(reply.head, 3);
    assert.equal(reply.latest, 3);
  });

  it("GET /v1/frames carries head", async () => {
    const { r } = room();
    await r.put(RT, [frame(1), frame(2)]);
    const KEY = "test-only-hmac-key-not-a-secret";
    const INSTALL = "0123456789abcdef0123456789abcdef";
    const url = new URL(`http://127.0.0.1:8788/v1/frames?rt=${RT}&after=40`);
    const ts = String(Date.now());
    const bodyHash = nodeCrypto.createHash("sha256").update("").digest("hex");
    const sig = nodeCrypto.createHmac("sha256", KEY).update(canonicalString("GET", url, ts, INSTALL, bodyHash)).digest("hex");
    const env = { AUTH_MODES: "hmac", APP_HMAC_KEY: KEY, ROOMS: { getByName: () => r } };
    const res = await worker.fetch(new Request(url, { headers: { "x-umb-install": INSTALL, "x-umb-ts": ts, "x-umb-sig": sig } }), env);
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.head, 2);
    assert.equal(body.latest, 2);
    assert.deepEqual(body.frames, []);
  });
});
