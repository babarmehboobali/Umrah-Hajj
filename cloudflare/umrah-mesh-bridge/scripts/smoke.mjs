import assert from "node:assert/strict";
import crypto from "node:crypto";
import { canonicalString } from "../src/protocol.js";

const secretKey = process.env.UMRAH_MESH_BRIDGE_KEY;
if (!secretKey) {
  console.error("Missing UMRAH_MESH_BRIDGE_KEY environment variable.");
  process.exit(1);
}

const baseUrl = (
  process.argv[2] || "https://umrah-mesh-bridge.smartpathapps.workers.dev"
).replace(/\/+$/, "");

function sha256Hex(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

function signRequest(method, fullUrl, ts, installId, bodyStr = "") {
  const bodyHash = sha256Hex(bodyStr);
  const canonical = canonicalString(method, fullUrl, ts, installId, bodyHash);
  return crypto.createHmac("sha256", secretKey).update(canonical).digest("hex");
}

function randomHex(bytes = 16) {
  return crypto.randomBytes(bytes).toString("hex");
}

function waitForWsMessage(ws, predicate, timeoutMs = 8000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      ws.removeEventListener("message", onMessage);
      reject(new Error("Timed out waiting for WebSocket message"));
    }, timeoutMs);

    function onMessage(event) {
      let data;
      try {
        data = JSON.parse(String(event.data));
      } catch {
        return;
      }
      if (predicate(data)) {
        clearTimeout(timer);
        ws.removeEventListener("message", onMessage);
        resolve(data);
      }
    }

    ws.addEventListener("message", onMessage);
  });
}

async function run() {
  console.log(`Running smoke tests against ${baseUrl} ...`);

  // 1. Health check
  const healthRes = await fetch(`${baseUrl}/v1/health`);
  assert.equal(healthRes.status, 200, "Health endpoint should return 200");
  const health = await healthRes.json();
  assert.equal(health.ok, true);
  assert.equal(health.configured, true, "APP_HMAC_KEY must be configured on Worker");
  console.log("1/7 GET /v1/health OK:", health.tier);

  const rt = randomHex(16);
  const installA = randomHex(16);
  const installB = randomHex(16);

  // 2. Open WebSocket on random routing tag
  const wsTs = String(Date.now());
  const wsBase = `${baseUrl.replace(/^http/, "ws")}/v1/ws?rt=${rt}`;
  const wsSig = signRequest("GET", wsBase, wsTs, installB, "");
  const wsUrl = `${wsBase}&i=${installB}&ts=${wsTs}&sig=${wsSig}`;

  const ws = new WebSocket(wsUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });
  console.log("2/7 WebSocket connected on rt:", rt);

  // Prepare push listener BEFORE posting
  const pushPromise = waitForWsMessage(
    ws,
    (msg) => msg.t === "frames" && Array.isArray(msg.frames) && msg.frames.length === 1
  );

  // 3. Signed POST of one valid opaque frame + one invalid frame
  const validFrameStr = JSON.stringify({
    v: 2,
    id: `smoke_${randomHex(8)}`,
    ch: "chat",
    o: 12,
    ttl: 4,
    rt,
    env: {
      n: randomHex(12),
      c: Buffer.from("opaque-ciphertext-blob").toString("base64"),
      m: randomHex(16),
    },
  });

  const invalidFrameStr = JSON.stringify({
    v: 2,
    id: `bad_${randomHex(8)}`,
    ch: "typing", // disallowed over bridge
    o: 12,
    ttl: 1,
    env: { c: "x" },
  });

  const postBody = JSON.stringify({
    frames: [
      { rt, f: validFrameStr },
      { rt, f: invalidFrameStr },
    ],
  });

  const postUrl = `${baseUrl}/v1/frames`;
  const postTs1 = String(Date.now());
  const postSig1 = signRequest("POST", postUrl, postTs1, installA, postBody);

  const postRes1 = await fetch(postUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-umb-install": installA,
      "x-umb-ts": postTs1,
      "x-umb-sig": postSig1,
    },
    body: postBody,
  });
  assert.equal(postRes1.status, 200);
  const postJson1 = await postRes1.json();
  assert.equal(postJson1.accepted, 1);
  assert.equal(postJson1.duplicates, 0);
  assert.equal(postJson1.rejected, 1);
  console.log("3/7 POST /v1/frames (accepted=1, rejected=1) OK");

  // 4. Verify WebSocket push received by subscriber socket
  const pushed = await pushPromise;
  assert.equal(pushed.frames[0].f, validFrameStr);
  assert.equal(pushed.frames[0].seq, 1);
  console.log("4/7 WebSocket real-time push received OK");

  // 5. Re-POST identical valid frame -> expect duplicates=1
  const dupBody = JSON.stringify({ frames: [{ rt, f: validFrameStr }] });
  const postTs2 = String(Date.now());
  const postSig2 = signRequest("POST", postUrl, postTs2, installA, dupBody);

  const postRes2 = await fetch(postUrl, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      "x-umb-install": installA,
      "x-umb-ts": postTs2,
      "x-umb-sig": postSig2,
    },
    body: dupBody,
  });
  assert.equal(postRes2.status, 200);
  const postJson2 = await postRes2.json();
  assert.equal(postJson2.accepted, 0);
  assert.equal(postJson2.duplicates, 1);
  console.log("5/7 Duplicate suppression (duplicates=1) OK");

  // 6. Signed GET poll returns the same frame
  const getUrl = `${baseUrl}/v1/frames?rt=${rt}&after=0&limit=10`;
  const getTs = String(Date.now());
  const getSig = signRequest("GET", getUrl, getTs, installB, "");

  const getRes = await fetch(getUrl, {
    headers: {
      "x-umb-install": installB,
      "x-umb-ts": getTs,
      "x-umb-sig": getSig,
    },
  });
  assert.equal(getRes.status, 200);
  const getJson = await getRes.json();
  assert.equal(getJson.ok, true);
  assert.equal(getJson.frames.length, 1);
  assert.equal(getJson.frames[0].f, validFrameStr);
  assert.equal(getJson.cursor, 1);
  assert.equal(getJson.more, false);
  console.log("6/7 GET /v1/frames poll OK");

  // 7. Security rejections: bad signature & stale timestamp -> 401
  const badSigRes = await fetch(getUrl, {
    headers: {
      "x-umb-install": installB,
      "x-umb-ts": getTs,
      "x-umb-sig": "0".repeat(64),
    },
  });
  assert.equal(badSigRes.status, 401);

  const staleTs = String(Date.now() - 15 * 60 * 1000);
  const staleSig = signRequest("GET", getUrl, staleTs, installB, "");
  const staleRes = await fetch(getUrl, {
    headers: {
      "x-umb-install": installB,
      "x-umb-ts": staleTs,
      "x-umb-sig": staleSig,
    },
  });
  assert.equal(staleRes.status, 401);
  console.log("7/7 Auth rejection (bad sig + stale ts -> 401) OK");

  ws.close();
  console.log("All smoke tests passed.");
}

run().catch((err) => {
  console.error("Smoke test failed:", err);
  process.exit(1);
});
