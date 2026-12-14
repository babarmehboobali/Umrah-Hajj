/**
 * Nostr NIP-01 / NIP-44 / NIP-17. NIP-44 vectors: __tests__/fixtures/nip44.vectors.json (official vectors from
 * paulmillr/nip44 @ 671a1f04, mirrored in nostr-protocol/nips). BIP-340 vector 0 from bitcoin/bips bip-0340/test-vectors.csv.
 */
import { createHash } from 'crypto';
import vectors from './fixtures/nip44.vectors.json';
import { getConversationKey, getMessageKeys, calcPaddedLen, encrypt, decrypt } from '@/interop/nostr/nip44';
import {
  finalizeEvent,
  verifyEvent,
  eventId,
  getPublicKey,
  textNote,
  parseRelayMessage,
  giftWrapDm,
  unwrapDm,
  NostrRelayClient,
  KIND_GIFT_WRAP,
  type WsLike,
} from '@/interop/nostr/nip01';
import { hexToBytes, bytesToHex } from '@noble/hashes/utils';
import { schnorr } from '@noble/curves/secp256k1';

const v = vectors.v2;

describe('NIP-44 v2 official vectors', () => {
  test.each(v.valid.get_conversation_key.map((x) => [x.sec1.slice(0, 8), x] as const))('conversation key %s', (_, x) => {
    expect(bytesToHex(getConversationKey(x.sec1, x.pub2))).toBe(x.conversation_key);
  });
  test('message keys', () => {
    const ck = hexToBytes(v.valid.get_message_keys.conversation_key);
    for (const k of v.valid.get_message_keys.keys) {
      const mk = getMessageKeys(ck, hexToBytes(k.nonce));
      expect(bytesToHex(mk.chachaKey)).toBe(k.chacha_key);
      expect(bytesToHex(mk.chachaNonce)).toBe(k.chacha_nonce);
      expect(bytesToHex(mk.hmacKey)).toBe(k.hmac_key);
    }
  });
  test('padded length', () => {
    for (const [len, padded] of v.valid.calc_padded_len) expect(calcPaddedLen(len!)).toBe(padded);
  });
  test.each(v.valid.encrypt_decrypt.map((x, i) => [i, x] as const))('encrypt/decrypt #%d', (_, x) => {
    const ck = getConversationKey(x.sec1, getPublicKey(x.sec2));
    expect(bytesToHex(ck)).toBe(x.conversation_key);
    expect(encrypt(x.plaintext, ck, hexToBytes(x.nonce))).toBe(x.payload);
    expect(decrypt(x.payload, ck)).toBe(x.plaintext);
    // symmetric: the other side derives the same key
    expect(decrypt(x.payload, getConversationKey(x.sec2, getPublicKey(x.sec1)))).toBe(x.plaintext);
  });
  test.each(v.invalid.decrypt.map((x) => [x.note, x] as const))('rejects: %s', (_, x) => {
    expect(() => decrypt(x.payload, hexToBytes(x.conversation_key))).toThrow();
  });
  test.each(v.invalid.get_conversation_key.map((x) => [x.note, x] as const))('rejects key: %s', (_, x) => {
    expect(() => getConversationKey(x.sec1, x.pub2)).toThrow();
  });
  test('rejects empty and >65535-byte plaintexts', () => {
    const ck = new Uint8Array(32).fill(1);
    for (const len of v.invalid.encrypt_msg_lengths) expect(() => encrypt('a'.repeat(len), ck, new Uint8Array(32))).toThrow();
  });
});

describe('NIP-01 events', () => {
  const sec = '0000000000000000000000000000000000000000000000000000000000000003';
  test('BIP-340 vector 0 via @noble (sanity of the primitive we rely on)', () => {
    expect(getPublicKey(sec).toUpperCase()).toBe('F9308A019258C31049344F85F89D5229B531C845836F99B08601F113BCE036F9');
    const sig = schnorr.sign(new Uint8Array(32), sec, new Uint8Array(32));
    expect(bytesToHex(sig).toUpperCase()).toBe(
      'E907831F80848D1069A5371B402410364BDF1C5F8307B0084C55F1CE2DCA821525F66A4A85EA8B71E482A74F382D2CE5EBEEE8FDB2172F477DF4900D310536C0',
    );
  });
  test('id is sha256 of the canonical array; sign + verify; tamper fails', () => {
    const e = finalizeEvent(textNote('Labbaik — "quoted"\n', 1_700_000_000, [['t', 'umrah']]), sec, new Uint8Array(32));
    const canon = JSON.stringify([0, e.pubkey, 1_700_000_000, 1, [['t', 'umrah']], 'Labbaik — "quoted"\n']);
    expect(e.id).toBe(createHash('sha256').update(canon, 'utf8').digest('hex'));
    expect(eventId(e)).toBe(e.id);
    expect(verifyEvent(e)).toBe(true);
    expect(verifyEvent({ ...e, content: 'x' })).toBe(false);
    expect(verifyEvent({ ...e, sig: e.sig.replace(/^./, e.sig[0] === 'a' ? 'b' : 'a') })).toBe(false);
    expect(verifyEvent({ ...e, tags: [[1]] })).toBe(false);
    expect(verifyEvent(null)).toBe(false);
  });
  test('relay message parsing', () => {
    const e = finalizeEvent(textNote('hi', 1), sec, new Uint8Array(32));
    expect(parseRelayMessage(JSON.stringify(['EVENT', 's1', e]))).toEqual({ type: 'EVENT', sub: 's1', event: e });
    expect(parseRelayMessage(JSON.stringify(['EVENT', 's1', { ...e, content: 'forged' }]))).toEqual({ type: 'invalid' });
    expect(parseRelayMessage(JSON.stringify(['OK', e.id, false, 'rate-limited: slow down']))).toEqual({ type: 'OK', id: e.id, ok: false, message: 'rate-limited: slow down' });
    expect(parseRelayMessage('["EOSE","s1"]')).toEqual({ type: 'EOSE', sub: 's1' });
    expect(parseRelayMessage('["NOTICE","x"]')).toEqual({ type: 'NOTICE', message: 'x' });
    expect(parseRelayMessage('not json')).toEqual({ type: 'invalid' });
    expect(parseRelayMessage('["AUTH","c"]')).toEqual({ type: 'invalid' });
  });
});

describe('NIP-17 gift-wrapped DMs', () => {
  const alice = '0000000000000000000000000000000000000000000000000000000000000005';
  const bob = '0000000000000000000000000000000000000000000000000000000000000007';
  const eve = '0000000000000000000000000000000000000000000000000000000000000009';
  const r = { ephemeralSecret: new Uint8Array(32).fill(0x11), sealNonce: new Uint8Array(32).fill(1), wrapNonce: new Uint8Array(32).fill(2), sealJitter: 100, wrapJitter: 200 };
  test('wrap → unwrap; outer event hides the sender; only the recipient can open', () => {
    const w = giftWrapDm(alice, getPublicKey(bob), 'Meet at gate 79', 1_700_000_000, r);
    expect(w.kind).toBe(KIND_GIFT_WRAP);
    expect(w.pubkey).not.toBe(getPublicKey(alice));
    expect(w.tags).toEqual([['p', getPublicKey(bob)]]);
    expect(w.created_at).toBe(1_700_000_000 - 200);
    expect(verifyEvent(w)).toBe(true);
    expect(unwrapDm(bob, w)).toEqual({ from: getPublicKey(alice), text: 'Meet at gate 79', createdAt: 1_700_000_000 });
    expect(unwrapDm(eve, w)).toBeNull();
    expect(unwrapDm(bob, { ...w, content: w.content.slice(0, -4) + 'AAAA' })).toBeNull();
  });
});

describe('NostrRelayClient', () => {
  class FakeWs implements WsLike {
    sent: string[] = [];
    onopen: (() => void) | null = null;
    onmessage: ((ev: { data: unknown }) => void) | null = null;
    onclose: (() => void) | null = null;
    onerror: ((e: unknown) => void) | null = null;
    send(d: string) {
      this.sent.push(d);
    }
    close() {
      this.onclose?.();
    }
  }
  test('requires wss, publishes and resolves on OK, delivers verified events only', async () => {
    expect(() => new NostrRelayClient('ws://x', () => new FakeWs(), () => {})).toThrow();
    const ws = new FakeWs();
    const got: string[] = [];
    const c = new NostrRelayClient('wss://relay.example', () => ws, (_s, e) => got.push(e.content));
    const opened = c.open();
    ws.onopen!();
    await opened;
    const sec = '0000000000000000000000000000000000000000000000000000000000000003';
    const e = finalizeEvent(textNote('x', 5), sec, new Uint8Array(32));
    const p = c.publish(e, 1000);
    expect(JSON.parse(ws.sent[0]!)).toEqual(['EVENT', e]);
    ws.onmessage!({ data: JSON.stringify(['OK', e.id, true, '']) });
    await expect(p).resolves.toEqual({ ok: true, message: '' });
    c.subscribe('s', { kinds: [1] });
    expect(JSON.parse(ws.sent[1]!)).toEqual(['REQ', 's', { kinds: [1] }]);
    ws.onmessage!({ data: JSON.stringify(['EVENT', 's', e]) });
    ws.onmessage!({ data: JSON.stringify(['EVENT', 's', { ...e, content: 'forged' }]) });
    expect(got).toEqual(['x']);
    const p2 = c.publish(finalizeEvent(textNote('y', 6), sec, new Uint8Array(32)), 1000);
    ws.close();
    await expect(p2).resolves.toEqual({ ok: false, message: 'closed' });
  });
});
