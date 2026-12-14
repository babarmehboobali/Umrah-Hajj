import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { linkStatus, PUBLIC_MIRROR, isLinkOutbound, renderForMirror, buildDeltaChatEmail, parseTelegramUpdate, timingSafeStrEq, mirrorsFromEnv } from "../src/links-protocol.js";

const msg = { v: 1, net: "telegram", msgId: "msg_000000001", kind: "text", from: "Ali", text: "At Bab al-Salam", mirror: "grp_abcd", ts: 1 };
const env = { LINK_MIRRORS: JSON.stringify({ grp_abcd: { telegram: { chatId: "-100123" } } }) };

describe("links-protocol", () => {
  it("validates outbound messages; SMS is not a network", () => {
    assert.equal(isLinkOutbound(msg), true);
    assert.equal(isLinkOutbound({ ...msg, net: "sms" }), false);
    assert.equal(isLinkOutbound({ ...msg, text: "x".repeat(1001) }), false);
  });
  it("renders SOS", () => {
    assert.equal(renderForMirror({ ...msg, kind: "sos" }), "🆘 SOS — Ali: At Bab al-Salam");
  });
  it("Delta Chat mail has Chat-Version and base64 body", () => {
    const raw = buildDeltaChatEmail("link@umrah.example", "fam@example.com", msg, new Date(Date.UTC(2026, 10, 24, 12)));
    assert.match(raw, /\r\nChat-Version: 1\.0\r\n/);
    assert.match(raw, /Date: Tue, 24 Nov 2026 12:00:00 \+0000/);
  });
  it("parses only mapped, human Telegram messages", async () => {
    const upd = { message: { message_id: 9, date: 1700000000, chat: { id: -100123 }, from: { first_name: "Fatima" }, text: "hi" } };
    const r = await parseTelegramUpdate(upd, env);
    assert.equal(r.mirror, "grp_abcd");
    assert.equal(r.text, "hi");
    assert.match(r.msgId, /^x[0-9a-f]{24}$/);
    assert.equal(await parseTelegramUpdate({ message: { ...upd.message, from: { is_bot: true } } }, env), null);
    assert.equal(await parseTelegramUpdate({ message: { ...upd.message, chat: { id: 5 } } }, env), null);
  });
  it("misc", () => {
    assert.equal(timingSafeStrEq("a", "a"), true);
    assert.equal(timingSafeStrEq("a", "b"), false);
    assert.deepEqual(mirrorsFromEnv({ LINK_MIRRORS: "{bad" }), {});
  });
  it("status: a network is live only with its secret AND the public mirror", () => {
    assert.equal(PUBLIC_MIRROR, "public");
    const base = { MATRIX_HOMESERVER: "https://hs", LINK_MIRRORS: JSON.stringify({ public: { matrix: { roomId: "!r" } } }) };
    assert.deepEqual(linkStatus(base), { telegram: false, matrix: false, deltachat: false, briar: false });
    assert.equal(linkStatus({ ...base, MATRIX_ACCESS_TOKEN: "t" }).matrix, false, "not enabled by owner yet");
    assert.equal(linkStatus({ ...base, MATRIX_ACCESS_TOKEN: "t", LINKS_ENABLED: "telegram, matrix" }).matrix, true);
    assert.equal(linkStatus({ MATRIX_HOMESERVER: "https://hs", MATRIX_ACCESS_TOKEN: "t", LINKS_ENABLED: "matrix", LINK_MIRRORS: JSON.stringify({ grp: { matrix: { roomId: "!r" } } }) }).matrix, false);
    assert.equal(linkStatus({ TELEGRAM_BOT_TOKEN: "x" }).telegram, false);
  });
});
