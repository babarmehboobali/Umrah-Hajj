import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { isPublicNearbyFrame, publicNearbyKeyBase64, publicNearbyRoutingTags } from "../src/protocol.js";

const sha = (s) => createHash("sha256").update(s).digest();
const PUB = sha("roammesh-public-nearby-v1").toString("base64");

function frameSealedWith(keyB64) {
  const env = { nonceHex: "a1b2c3d4e5f60718293a4b5c", senderId: 4242, timestampMs: 1764000000000, ciphertextBase64: "QUJD" };
  env.signatureHex = sha(`${keyB64}|${env.nonceHex}|${env.senderId}|${env.timestampMs}|${env.ciphertextBase64}`).toString("hex");
  return JSON.stringify({ v: 2, id: "frame_pub00001", o: 4242, ttl: 3, ch: "chat", env });
}

describe("RoamMesh public Nearby drop (server-side backstop)", () => {
  it("derives the same well-known key as the app", async () => {
    assert.equal(await publicNearbyKeyBase64(), PUB);
  });
  it("drops a frame whose MAC verifies under the public key", async () => {
    assert.equal(await isPublicNearbyFrame({ rt: "0".repeat(32), f: frameSealedWith(PUB) }), true);
  });
  it("keeps a private-group frame", async () => {
    const other = sha("some private group key").toString("base64");
    assert.equal(await isPublicNearbyFrame({ rt: "0".repeat(32), f: frameSealedWith(other) }), false);
  });
  it("drops anything addressed to the public routing tag", async () => {
    const now = Date.UTC(2026, 10, 25);
    const tags = await publicNearbyRoutingTags(now);
    const day = Math.floor(now / 86_400_000);
    const rt = sha(`umrah-bridge-rt-v1|${PUB}|${day}`).toString("hex").slice(0, 32);
    assert.ok(tags.has(rt));
    const other = sha("x").toString("base64");
    assert.equal(await isPublicNearbyFrame({ rt, f: frameSealedWith(other) }, now), true);
  });
  it("never throws on junk", async () => {
    assert.equal(await isPublicNearbyFrame({ rt: 1, f: "{" }), false);
    assert.equal(await isPublicNearbyFrame(null), false);
  });
});
