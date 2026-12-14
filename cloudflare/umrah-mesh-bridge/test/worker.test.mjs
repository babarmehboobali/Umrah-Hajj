import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_FRAME_CHARS,
  canonicalString,
  validateFrame,
} from "../src/protocol.js";

function makeValidWireJson(overrides = {}) {
  const base = {
    v: 2,
    id: "frame_abc12345",
    ch: "chat",
    o: 1,
    ttl: 4,
    env: { n: "nonce", c: "ciphertext", m: "mac" },
    ...overrides,
  };
  return JSON.stringify(base);
}

describe("canonicalString", () => {
  it("formats basic path without query params", () => {
    const out = canonicalString(
      "post",
      "https://umrah-mesh-bridge.smartpathapps.workers.dev/v1/frames",
      1730000000000,
      "0123456789abcdef0123456789abcdef",
      "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
    assert.equal(
      out,
      "POST\n/v1/frames\n1730000000000\n0123456789abcdef0123456789abcdef\ne3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855"
    );
  });

  it("sorts query params by key and strips sig, i, and ts", () => {
    const url =
      "https://example.com/v1/frames?rt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa&sig=deadbeef&limit=50&i=11112222333344445555666677778888&after=10&ts=1730000000000";
    const out = canonicalString("GET", url, "1730000000000", "install123", "hash000");

    assert.equal(
      out,
      "GET\n/v1/frames?after=10&limit=50&rt=aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa\n1730000000000\ninstall123\nhash000"
    );
  });

  it("URL-encodes query parameter keys and values deterministically", () => {
    const url = "https://example.com/v1/frames?b=hello%20world&a=1%2B2";
    const out = canonicalString("GET", url, "100", "inst", "hash");
    assert.equal(
      out,
      "GET\n/v1/frames?a=1%2B2&b=hello%20world\n100\ninst\nhash"
    );
  });
});

describe("validateFrame", () => {
  const validRt = "0123456789abcdef0123456789abcdef";

  it("accepts a valid wire-v2 frame without optional f.rt", () => {
    const f = makeValidWireJson();
    const res = validateFrame({ rt: validRt, f });
    assert.equal(res.ok, true);
    assert.equal(res.rt, validRt);
    assert.equal(res.id, "frame_abc12345");
    assert.equal(res.ch, "chat");
    assert.equal(res.ttl, 4);
  });

  it("accepts a valid wire-v2 frame when optional f.rt matches outer rt", () => {
    const f = makeValidWireJson({ rt: validRt, ch: "sos", ttl: 6 });
    const res = validateFrame({ rt: validRt, f });
    assert.equal(res.ok, true);
    assert.equal(res.ch, "sos");
  });

  it("rejects when f.rt exists and does not match outer rt", () => {
    const f = makeValidWireJson({ rt: "ffffffffffffffffffffffffffffffff" });
    const res = validateFrame({ rt: validRt, f });
    assert.equal(res.ok, false);
    assert.equal(res.reason, "rt_mismatch");
  });

  it("rejects malformed routing tags", () => {
    const f = makeValidWireJson();
    assert.equal(validateFrame({ rt: "ABCDEF0123456789ABCDEF0123456789", f }).ok, false);
    assert.equal(validateFrame({ rt: "short", f }).ok, false);
    assert.equal(validateFrame({ rt: null, f }).ok, false);
  });

  it("rejects frames exceeding 32,768 chars or under 20 chars", () => {
    const tooShort = validateFrame({ rt: validRt, f: "{}" });
    assert.equal(tooShort.ok, false);
    assert.equal(tooShort.reason, "f_length_out_of_bounds");

    const bigPayload = "x".repeat(MAX_FRAME_CHARS);
    const tooLongF = makeValidWireJson({ env: { c: bigPayload } });
    assert.ok(tooLongF.length > MAX_FRAME_CHARS);
    const tooLong = validateFrame({ rt: validRt, f: tooLongF });
    assert.equal(tooLong.ok, false);
    assert.equal(tooLong.reason, "f_length_out_of_bounds");
  });

  it("rejects local-only channels like typing, hello, or beacon_relay", () => {
    for (const ch of ["typing", "hello", "avatar", "beacon_relay"]) {
      const f = makeValidWireJson({ ch });
      const res = validateFrame({ rt: validRt, f });
      assert.equal(res.ok, false);
      assert.equal(res.reason, "disallowed_channel");
    }
  });

  it("accepts chat_ctrl (B3.3: live-location updates and their end over the bridge)", () => {
    const res = validateFrame({ rt: validRt, f: makeValidWireJson({ ch: "chat_ctrl" }) });
    assert.equal(res.ok, true);
    assert.equal(res.ch, "chat_ctrl");
  });

  it("accepts read receipts (step 3, R6: shared RoamMesh/Hajj 'read' bridge channel)", () => {
    const res = validateFrame({ rt: validRt, f: makeValidWireJson({ ch: "read" }) });
    assert.equal(res.ok, true);
    assert.equal(res.ch, "read");
  });

  it("rejects invalid version, id, origin slot, ttl, or missing env", () => {
    assert.equal(
      validateFrame({ rt: validRt, f: makeValidWireJson({ v: 1 }) }).reason,
      "unsupported_version"
    );
    assert.equal(
      validateFrame({ rt: validRt, f: makeValidWireJson({ id: "bad!" }) }).reason,
      "invalid_frame_id"
    );
    assert.equal(
      validateFrame({ rt: validRt, f: makeValidWireJson({ o: 0 }) }).reason,
      "invalid_origin_slot"
    );
    assert.equal(
      validateFrame({ rt: validRt, f: makeValidWireJson({ o: 70000 }) }).reason,
      "invalid_origin_slot"
    );
    assert.equal(
      validateFrame({ rt: validRt, f: makeValidWireJson({ ttl: 7 }) }).reason,
      "invalid_ttl"
    );
    assert.equal(
      validateFrame({ rt: validRt, f: makeValidWireJson({ env: null }) }).reason,
      "missing_env_object"
    );
  });
});
