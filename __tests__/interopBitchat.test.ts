/**
 * BitChat interop — vectors come from the PUBLIC-DOMAIN iOS repo permissionlesstech/bitchat @ 04995f68e470a18d1fc99f86fa326c2a87bab4f2:
 *  - docs/courier-test-vectors.json ("Generated from the iOS implementation and asserted by CourierVectorTests"):
 *    packetSigning.unsignedUnpadded / signingPreimage / signedWireLength / flags, signature.publicKey from signingSeed.
 *  - localPackages/BitFoundation/Tests/BitFoundationTests/BinaryProtocolTests.swift: route/version cases ported 1:1.
 * Hand-derived header vectors are annotated byte by byte from BinaryProtocol.swift.
 */
import { deflateRawSync } from 'zlib';
import { createHash } from 'crypto';
import { ed25519 } from '@noble/curves/ed25519';
import { decodePacket, encodePacket, signingPreimage, pad, unpad, optimalBlockSize, flagsByte, BitchatPacket } from '@/interop/bitchat/packet';
import { inflateRaw } from '@/interop/bitchat/inflate';
import { fragmentPacket, FragmentReassembler, parseFragment } from '@/interop/bitchat/fragment';
import { encodeAnnouncement, decodeAnnouncement } from '@/interop/bitchat/announce';
import { identityFromSeeds, signPacket, verifyPacket, peerIdFromNoiseKey } from '@/interop/bitchat/identity';
import { BitchatAdapter, bitchatPacketId, sanitizeForeignText } from '@/interop/bitchat/adapter';
import { BitchatFlags, BitchatType } from '@/interop/bitchat/constants';
import { InteropGateway, DEFAULT_RATE_LIMITS } from '@/interop/gateway';
import { DEFAULT_INTEROP_FLAGS, ALL_ON_INTEROP_FLAGS, ALL_OFF_INTEROP_FLAGS, InteropFlags } from '@/interop/flags';
import { isForeignTunnelBody } from '@/interop/types';
import { foreignBleLink } from '@/interop/nativeLink';
import { parseFrame } from '@/mesh/MeshProtocol';

const h = (s: string) => Uint8Array.from(Buffer.from(s, 'hex'));
const toHex = (b: Uint8Array) => Buffer.from(b).toString('hex');
const utf8 = (s: string) => new TextEncoder().encode(s);

// ---------------------------------------------------------------- golden vectors (courier-test-vectors.json)
const V = {
  envelope:
    '010010000102030405060708090a0b0c0d0e0f020008000001a3185c500003001e636f75726965722d766563746f722d636970686572746578742d303030310400010405000411223344',
  unsignedUnpadded:
    '010407000001977420dc0001004a112233445566778899aabbccddeeff00010010000102030405060708090a0b0c0d0e0f020008000001a3185c500003001e636f75726965722d766563746f722d636970686572746578742d303030310400010405000411223344',
  preimagePrefix:
    '010400000001977420dc0001004a112233445566778899aabbccddeeff00010010000102030405060708090a0b0c0d0e0f020008000001a3185c500003001e636f75726965722d766563746f722d636970686572746578742d303030310400010405000411223344',
  seed: '42'.repeat(32),
  publicKey: '2152f8d19b791d24453242e15f2eab6cb7cffa7b6a5ed30097960e069881db12',
};

const courierPacket = (): BitchatPacket => ({
  version: 1,
  type: 0x04,
  ttl: 7,
  timestamp: 1750000000000,
  senderID: h('1122334455667788'),
  recipientID: h('99aabbccddeeff00'),
  payload: h(V.envelope),
});

describe('BitChat BinaryProtocol — iOS golden vectors', () => {
  it('encodes the unsigned, unpadded courier deposit frame byte-for-byte (104 B)', () => {
    const e = encodePacket(courierPacket());
    expect(e.length).toBe(104);
    expect(toHex(e)).toBe(V.unsignedUnpadded);
    expect(flagsByte(e)).toBe(0x01);
  });

  it('builds the 256-byte signing pre-image: ttl=0, sig flag clear, PKCS#7 pad 152 × 0x98', () => {
    const pre = signingPreimage(courierPacket());
    expect(pre.length).toBe(256);
    expect(toHex(pre)).toBe(V.preimagePrefix + '98'.repeat(152));
    expect(pre[11]).toBe(0x01);
  });

  it('derives the vector Ed25519 public key from the seed (Ed25519, not X25519)', () => {
    expect(toHex(ed25519.getPublicKey(h(V.seed)))).toBe(V.publicKey);
  });

  it('signs to a 168-byte wire packet with flags 0x03 that verifies and decodes back', () => {
    const id = identityFromSeeds(h(V.seed), new Uint8Array(32).fill(7));
    const signed = signPacket(courierPacket(), id);
    const wire = encodePacket(signed);
    expect(wire.length).toBe(168);
    expect(wire[11]).toBe(BitchatFlags.hasRecipient | BitchatFlags.hasSignature);
    const back = decodePacket(wire)!;
    expect(back.ttl).toBe(7);
    expect(back.timestamp).toBe(1750000000000);
    expect(toHex(back.payload)).toBe(V.envelope);
    expect(verifyPacket(back, h(V.publicKey))).toBe(true);
    // TTL is outside the signature: a relay may decrement it.
    expect(verifyPacket({ ...back, ttl: 3 }, h(V.publicKey))).toBe(true);
    // …but the payload is not.
    const bad = { ...back, payload: back.payload.slice() };
    bad.payload[0] = bad.payload[0]! ^ 1;
    expect(verifyPacket(bad, h(V.publicKey))).toBe(false);
    // Signing the UNPADDED bytes (the documented trap) does not verify.
    const wrong = ed25519.sign(h(V.unsignedUnpadded.replace(/^010407/, '010400')), h(V.seed));
    expect(verifyPacket({ ...back, signature: wrong }, h(V.publicKey))).toBe(false);
  });
});

describe('BitChat BinaryProtocol — hand-derived header vector', () => {
  it('public message v1: 01 02 07 | ts BE | 00 | len 0002 | sender | "hi"', () => {
    const e = encodePacket({ version: 1, type: 0x02, ttl: 7, timestamp: 0x0102030405, senderID: h('a1b2c3d4e5f60708'), payload: utf8('hi') });
    expect(toHex(e)).toBe('010207' + '0000000102030405' + '00' + '0002' + 'a1b2c3d4e5f60708' + '6869');
  });
  it('v2 header uses a 4-byte length (16-byte header)', () => {
    const e = encodePacket({ version: 2, type: 0x02, ttl: 5, timestamp: 1, senderID: h('0011223344556677'), payload: utf8('abc') });
    expect(toHex(e.subarray(0, 16))).toBe('020205' + '0000000000000001' + '00' + '00000003');
    expect(e.length).toBe(16 + 8 + 3);
  });
});

describe('BitChat BinaryProtocol — ported BinaryProtocolTests.swift cases', () => {
  const route = [h('0102030405060708'), h('1112131415161718'), h('2122232425262728')];
  it('packetWithRouteRoundTrip', () => {
    const e = encodePacket({ version: 2, type: 0x01, senderID: route[0]!, recipientID: route[2], timestamp: 1_720_000_000_000, payload: utf8('route-test'), ttl: 6, route });
    expect(e[11]! & BitchatFlags.hasRoute).not.toBe(0);
    const d = decodePacket(e)!;
    expect(d.version).toBe(2);
    expect(d.route!.map(toHex)).toEqual(route.map(toHex));
  });
  it('packetWithRoutePadsShortHop', () => {
    const dest = h('8899aabbccddeeff');
    const d = decodePacket(encodePacket({ version: 2, type: 0x02, senderID: h('0011223344556677'), recipientID: dest, timestamp: 1_730_000_000_000, payload: utf8('pad-test'), ttl: 5, route: [Uint8Array.from([0xaa, 0xbb, 0xcc]), dest] }))!;
    expect(toHex(d.route![0]!)).toBe('aabbcc0000000000');
  });
  it('v1PacketIgnoresRouteOnEncode', () => {
    const e = encodePacket({ version: 1, type: 0x01, senderID: route[0]!, recipientID: route[1], timestamp: 1_720_000_000_000, payload: utf8('v1-no-route'), ttl: 6, route: route.slice(0, 2) });
    expect(e[11]! & BitchatFlags.hasRoute).toBe(0);
    const d = decodePacket(e)!;
    expect(d.version).toBe(1);
    expect(d.route).toBeUndefined();
    expect(new TextDecoder().decode(d.payload)).toBe('v1-no-route');
  });
  it('v2PacketWithoutRouteDecodesCorrectly', () => {
    const e = encodePacket({ version: 2, type: 0x02, senderID: h('0011223344556677'), recipientID: h('8899aabbccddeeff'), timestamp: 1_750_000_000_000, payload: utf8('v2-no-route'), ttl: 5 });
    expect(e[11]! & BitchatFlags.hasRoute).toBe(0);
    const d = decodePacket(e)!;
    expect(d.route).toBeUndefined();
    expect(new TextDecoder().decode(d.payload)).toBe('v2-no-route');
  });
  it('packetWithRouteAndCompressedPayload — decodes a raw-DEFLATE payload with v2 4-byte original size', () => {
    const text = 'compress-me'.repeat(150);
    const comp = Uint8Array.from(deflateRawSync(Buffer.from(text)));
    const r = [h('0101010101010101'), h('0202020202020202')];
    // header(16) sender(8) recipient(8) route(1+16) origSize(4) comp
    const len = 4 + comp.length;
    const bytes = Buffer.concat([
      Buffer.from([2, 0x03, 7]),
      Buffer.from('000001952014f800', 'hex'), // 1_740_000_000_000
      Buffer.from([BitchatFlags.hasRecipient | BitchatFlags.isCompressed | BitchatFlags.hasRoute]),
      Buffer.from([(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255]),
      Buffer.from(r[0]!),
      Buffer.from(r[1]!),
      Buffer.from([2]),
      Buffer.from(r[0]!),
      Buffer.from(r[1]!),
      Buffer.from([0, 0, (text.length >> 8) & 255, text.length & 255]),
      Buffer.from(comp),
    ]);
    const d = decodePacket(Uint8Array.from(bytes))!;
    expect(d).not.toBeNull();
    expect(d.timestamp).toBe(1_740_000_000_000);
    expect(new TextDecoder().decode(d.payload)).toBe(text);
    expect(d.route!.map(toHex)).toEqual(r.map(toHex));
    expect(encodePacket(d)).toEqual(Uint8Array.from(bytes));
    const converted = decodePacket(encodePacket({ ...d, version: 1 }));
    expect(converted?.payload).toEqual(d.payload);
  });
  it('rejects impossible compression ratios and truncated frames without throwing', () => {
    const e = encodePacket({ version: 1, type: 0x02, ttl: 7, timestamp: 1, senderID: h('0011223344556677'), payload: utf8('hello') });
    for (let n = 0; n < e.length; n++) expect(decodePacket(e.subarray(0, n))).toBeNull();
    const bomb = Uint8Array.from([1, 2, 7, 0, 0, 0, 0, 0, 0, 0, 1, BitchatFlags.isCompressed, 0, 3, 0, 1, 2, 3, 4, 5, 6, 7, 0xff, 0xff, 0x03]);
    expect(decodePacket(bomb)).toBeNull();
    expect(decodePacket(new Uint8Array([9, 9, 9]))).toBeNull();
  });
});

describe('MessagePadding', () => {
  it('pads to the smallest block ≥ size+16 and unpads back', () => {
    expect(optimalBlockSize(104)).toBe(256);
    expect(optimalBlockSize(241)).toBe(512);
    expect(optimalBlockSize(3000)).toBe(3000);
    const d = utf8('abc');
    const p = pad(d, 256);
    expect(p.length).toBe(256);
    expect(p[255]).toBe(253);
    expect(toHex(unpad(p))).toBe(toHex(d));
  });
  it('decodes a padded frame (iOS decode-then-unpad order)', () => {
    const e = encodePacket({ version: 1, type: 0x02, ttl: 7, timestamp: 9, senderID: h('0011223344556677'), payload: utf8('padded') }, true);
    expect(e.length).toBe(256);
    expect(new TextDecoder().decode(decodePacket(e)!.payload)).toBe('padded');
  });
});

describe('raw inflate (clean-room RFC 1951)', () => {
  it('matches zlib deflateRaw for stored, fixed and dynamic blocks', () => {
    const samples = [Buffer.alloc(0), Buffer.from('a'), Buffer.from('hello hello hello hello '.repeat(40)), Buffer.from(Array.from({ length: 5000 }, (_, i) => (i * 7919) & 255))];
    for (const s of samples)
      for (const level of [0, 1, 6, 9]) {
        const c = deflateRawSync(s, { level });
        expect(Buffer.from(inflateRaw(Uint8Array.from(c), s.length)).equals(s)).toBe(true);
      }
  });
  it('enforces the output bound and rejects garbage', () => {
    const c = Uint8Array.from(deflateRawSync(Buffer.alloc(1000, 65)));
    expect(() => inflateRaw(c, 999)).toThrow();
    expect(() => inflateRaw(Uint8Array.from([0xff, 0xff, 0xff]), 100)).toThrow();
  });
});

describe('fragmentation (type 0x20)', () => {
  const big = (): BitchatPacket => ({ version: 1, type: 0x02, ttl: 7, timestamp: 1_760_000_000_000, senderID: h('0011223344556677'), payload: utf8('x'.repeat(1500)) });
  it('splits the encoded packet into 469-byte chunks with an 8+2+2+1 header', () => {
    const frags = fragmentPacket(big(), h('deadbeefcafebabe'));
    const fullLen = encodePacket(big()).length;
    expect(frags.length).toBe(Math.ceil(fullLen / 469));
    const f0 = parseFragment(frags[0]!)!;
    expect(f0.index).toBe(0);
    expect(f0.total).toBe(frags.length);
    expect(f0.originalType).toBe(0x02);
    expect(toHex(frags[1]!.payload.subarray(0, 13))).toBe('deadbeefcafebabe' + '0001' + '0004' + '02');
    expect(frags.every((f) => f.type === BitchatType.fragment && !f.signature && f.ttl === 7)).toBe(true);
  });
  it('reassembles out of order, ignores duplicates, and times out', () => {
    const frags = fragmentPacket(big(), h('0102030405060708'));
    const r = new FragmentReassembler();
    const order = [3, 1, 1, 0, 2];
    let out: BitchatPacket | null = null;
    for (const i of order) out = r.add(decodePacket(encodePacket(frags[i]!))!, 1000) ?? out;
    expect(out && new TextDecoder().decode(out.payload)).toBe('x'.repeat(1500));
    const r2 = new FragmentReassembler();
    r2.add(frags[0]!, 0);
    expect(r2.pending).toBe(1);
    expect(r2.add(frags[1]!, 31_000)).toBeNull();
    expect(r2.pending).toBe(1); // old set expired, new one started
  });
  it('drops a set whose fragments disagree on total/type', () => {
    const frags = fragmentPacket(big(), h('0102030405060708'));
    const r = new FragmentReassembler();
    r.add(frags[0]!, 0);
    const forged = { ...frags[1]!, payload: frags[1]!.payload.slice() };
    forged.payload[12] = 0x11;
    expect(r.add(forged, 1)).toBeNull();
    expect(r.pending).toBe(0);
  });
});

// ---------------------------------------------------------------- adapter + gateway
const alice = identityFromSeeds(new Uint8Array(32).fill(1), new Uint8Array(32).fill(2));
const gwA = identityFromSeeds(new Uint8Array(32).fill(3), new Uint8Array(32).fill(4));
const gwB = identityFromSeeds(new Uint8Array(32).fill(5), new Uint8Array(32).fill(6));
const ON: InteropFlags = { ...ALL_ON_INTEROP_FLAGS, enabled: true, bitchat: { ...ALL_ON_INTEROP_FLAGS.bitchat, enabled: true } };
const NOW = 1_770_000_000_000;
const rng = (n: number) => new Uint8Array(n).fill(9);

function aliceAnnounce(ts = NOW, ttl = 7) {
  const payload = encodeAnnouncement({ nickname: 'alice', noisePublicKey: alice.noisePublicKey, signingPublicKey: alice.signingPublicKey });
  return signPacket({ version: 1, type: 0x01, ttl, timestamp: ts, senderID: alice.peerID, payload }, alice);
}
function aliceMsg(text: string, ts = NOW, ttl = 7) {
  return signPacket({ version: 1, type: 0x02, ttl, timestamp: ts, senderID: alice.peerID, payload: utf8(text) }, alice);
}

/**
 * Independent fixture built on Node's raw DEFLATE and Ed25519 over the wire bytes.
 * Use a stored block so this also checks compression chosen by a different encoder.
 */
function compressedAliceFrame(packet: BitchatPacket, version: 1 | 2): Uint8Array {
  const compressed = deflateRawSync(packet.payload, { level: 0 });
  const lengthWidth = version === 1 ? 2 : 4;
  const wirePayloadLength = lengthWidth + compressed.length;
  const preimage = Buffer.alloc(12 + lengthWidth + 8 + wirePayloadLength);
  preimage[0] = version;
  preimage[1] = packet.type;
  preimage.writeBigUInt64BE(BigInt(packet.timestamp), 3);
  preimage[11] = BitchatFlags.isCompressed;
  preimage.writeUIntBE(wirePayloadLength, 12, lengthWidth);
  preimage.set(packet.senderID, 12 + lengthWidth);
  preimage.writeUIntBE(packet.payload.length, 20 + lengthWidth, lengthWidth);
  preimage.set(compressed, 20 + lengthWidth * 2);
  // These fixture sizes use the legacy 256-byte signing bucket.
  const padding = 256 - preimage.length;
  if (padding <= 0) throw new Error('Fixture must fit the 256-byte signing bucket');
  const signature = ed25519.sign(Buffer.concat([preimage, Buffer.alloc(padding, padding)]), alice.signingSeed);
  preimage[2] = packet.ttl;
  preimage[11] |= BitchatFlags.hasSignature;
  return Uint8Array.from(Buffer.concat([preimage, signature]));
}

describe('announce TLV + identity', () => {
  it('round-trips and derives the peer id from SHA-256(noise key)[0..8]', () => {
    const a = decodeAnnouncement(encodeAnnouncement({ nickname: 'زائر', noisePublicKey: alice.noisePublicKey, signingPublicKey: alice.signingPublicKey, directNeighbors: [h('0102030405060708')] }))!;
    expect(a.nickname).toBe('زائر');
    expect(toHex(a.directNeighbors![0]!)).toBe('0102030405060708');
    expect(toHex(peerIdFromNoiseKey(alice.noisePublicKey))).toBe(createHash('sha256').update(alice.noisePublicKey).digest('hex').slice(0, 16));
  });
  it('rejects announces with missing keys or truncated TLVs', () => {
    expect(decodeAnnouncement(Uint8Array.from([1, 1, 65]))).toBeNull();
    expect(decodeAnnouncement(Uint8Array.from([1, 5, 65]))).toBeNull();
  });
  it('packet id equals iOS PacketIdUtil: SHA-256(type‖sender‖BE64 ts‖payload)[0..16]', () => {
    const p = aliceMsg('id');
    const ts = Buffer.alloc(8);
    ts.writeBigUInt64BE(BigInt(NOW));
    const want = createHash('sha256').update(Buffer.from([2])).update(alice.peerID).update(ts).update(utf8('id')).digest('hex').slice(0, 32);
    expect(bitchatPacketId(p)).toBe(want);
  });
});

describe('BitchatAdapter', () => {
  it.each([1, 2] as const)('learns a signed compressed v%i announce and preserves the signed encoding through the tunnel', (version) => {
    const near = new BitchatAdapter(gwA, 469, rng);
    const far = new BitchatAdapter(gwB, 469, rng);
    const original = compressedAliceFrame(aliceAnnounce(), version);
    const [event] = near.ingest(original, NOW);
    expect(event).toMatchObject({ kind: 'peer', nick: 'alice' });
    if (event?.kind !== 'peer' || !event.tunnel) throw new Error('Verified announce must be eligible for tunneling');
    const forwarded = far.reemit(event.tunnel, NOW);
    const expected = original.slice();
    expected[2] = 6;
    expect(forwarded).toEqual([expected]);
    expect(far.ingest(expected, NOW)[0]).toMatchObject({ kind: 'peer', nick: 'alice' });
  });
  it('verifies the compressed encoding and detects a changed decoded payload or signature', () => {
    const wire = compressedAliceFrame(aliceMsg('Gate '.repeat(24)), 2);
    const packet = decodePacket(wire)!;
    expect(verifyPacket(packet, alice.signingPublicKey)).toBe(true);
    packet.payload[0] = packet.payload[0]! ^ 1;
    expect(verifyPacket(packet, alice.signingPublicKey)).toBe(false);
    wire[wire.length - 1] = wire[wire.length - 1]! ^ 1;
    expect(verifyPacket(decodePacket(wire)!, alice.signingPublicKey)).toBe(false);
  });
  it('learns a verified announce, then verifies and translates a public message', () => {
    const ad = new BitchatAdapter(gwA, 469, rng);
    const [peer] = ad.ingest(encodePacket(aliceAnnounce()), NOW);
    expect(peer).toMatchObject({ kind: 'peer', nick: 'alice' });
    const ev = ad.ingest(encodePacket(aliceMsg('Salam from Mina')), NOW)[0]!;
    expect(ev.kind).toBe('message');
    if (ev.kind !== 'message') return;
    expect(ev.msg).toMatchObject({ network: 'bitchat', senderNick: 'alice', text: 'Salam from Mina', verified: true });
    expect(ev.tunnel!.hl).toBe(6);
  });
  it('rejects a forged message once the sender key is known, and an announce whose id ≠ hash(noise key)', () => {
    const ad = new BitchatAdapter(gwA, 469, rng);
    ad.ingest(encodePacket(aliceAnnounce()), NOW);
    const forged = { ...aliceMsg('real'), payload: utf8('fake') };
    expect(ad.ingest(encodePacket(forged), NOW)[0]).toEqual({ kind: 'ignored', reason: 'bad-signature' });
    const spoof = { ...aliceAnnounce(), senderID: h('0000000000000001') };
    expect(ad.ingest(encodePacket(spoof), NOW)[0]).toEqual({ kind: 'ignored', reason: 'bad-announce' });
  });
  it('marks messages from a not-yet-announced sender unverified and drops unsigned ones', () => {
    const ad = new BitchatAdapter(gwA, 469, rng);
    const ev = ad.ingest(encodePacket(aliceMsg('hi')), NOW)[0]!;
    expect(ev.kind === 'message' && ev.msg.verified).toBe(false);
    const unsigned = { ...aliceMsg('x'), signature: undefined };
    expect(ad.ingest(encodePacket(unsigned), NOW)[0]!.kind).toBe('ignored');
  });
  it('ignores private/Noise/directed traffic and never tunnels last-hop or stale packets', () => {
    const ad = new BitchatAdapter(gwA, 469, rng);
    const noise = signPacket({ version: 1, type: 0x11, ttl: 7, timestamp: NOW, senderID: alice.peerID, recipientID: gwA.peerID, payload: utf8('ct') }, alice);
    expect(ad.ingest(encodePacket(noise), NOW)[0]!.kind).toBe('ignored');
    const hs = signPacket({ version: 1, type: 0x10, ttl: 7, timestamp: NOW, senderID: alice.peerID, payload: new Uint8Array(32) }, alice);
    expect(ad.ingest(encodePacket(hs), NOW)[0]).toEqual({ kind: 'ignored', reason: 'type-0x10' });
    const last = ad.ingest(encodePacket(aliceMsg('last hop', NOW, 1)), NOW)[0]!;
    expect(last.kind === 'message' && last.tunnel).toBeNull();
    const old = ad.ingest(encodePacket(aliceMsg('old', NOW - 16 * 60_000)), NOW)[0]!;
    expect(old.kind === 'message' && old.tunnel).toBeNull();
  });
  it('reassembles a fragmented long public message', () => {
    const ad = new BitchatAdapter(gwA, 469, rng);
    const long = aliceMsg('ي'.repeat(400)); // 800 bytes of UTF-8
    const frags = fragmentPacket(long, h('1111111111111111'));
    let got: unknown[] = [];
    for (const f of frags) got = got.concat(ad.ingest(encodePacket(f), NOW));
    expect(got).toHaveLength(1);
  });
  it('builds signed announces and public posts that another BitChat-compatible decoder verifies', () => {
    const ad = new BitchatAdapter(gwA, 469, rng);
    const other = new BitchatAdapter(gwB, 469, rng);
    for (const f of ad.buildAnnounce('Ahmad (Hajj Chat)', NOW)) other.ingest(f, NOW);
    const built = ad.buildPublicMessage('Gate 79 meeting point', NOW)!;
    const evs = built.frames.flatMap((f) => other.ingest(f, NOW));
    expect(evs[0]).toMatchObject({ kind: 'message', msg: { text: 'Gate 79 meeting point', verified: true, senderNick: 'Ahmad (Hajj Chat)' } });
  });
  it('sanitises bidi overrides, zero-width and control characters', () => {
    expect(sanitizeForeignText('a\u202Eb\u200Bc\u0007d\n')).toBe('abcd');
  });
});

describe('InteropGateway — flag, dedup, loops, TTL, rate limits', () => {
  const mk = (id: number, ident = gwA, flags = ON) => new InteropGateway(new BitchatAdapter(ident, 469, rng), id, flags, DEFAULT_RATE_LIMITS, NOW);

  it('is completely inert with all-OFF flags (what a user who turned everything off gets)', () => {
    const g = mk(1, gwA, ALL_OFF_INTEROP_FLAGS as InteropFlags);
    expect(g.onRadioFrame(encodePacket(aliceMsg('x')), NOW)).toEqual({ ui: [], tunnel: [] });
    expect(g.postPublic('x', NOW)).toBeNull();
    expect(g.onTunnel({}, NOW).frames).toHaveLength(0);
    expect(ALL_OFF_INTEROP_FLAGS.enabled).toBe(false);
    // Relay audit H2: the shipped default is OFF until consent (replaces the v11.4.1 default ON).
    expect(DEFAULT_INTEROP_FLAGS.enabled).toBe(false);
    expect(DEFAULT_INTEROP_FLAGS.bitchat.tunnel).toBe(false);
    expect(foreignBleLink.available).toBe(false);
  });

  it('carries a public message A-radio → our mesh → B-radio with the original signature and TTL−1, labelled', () => {
    const A = mk(101, gwA);
    const B = mk(202, gwB);
    const ann = A.onRadioFrame(encodePacket(aliceAnnounce()), NOW);
    expect(ann.tunnel).toHaveLength(1);
    B.onTunnel(JSON.parse(JSON.stringify(ann.tunnel[0])), NOW);
    const r = A.onRadioFrame(encodePacket(aliceMsg('lost child near gate 5', NOW, 5)), NOW);
    expect(r.ui[0]).toMatchObject({ label: 'via BitChat', via: 'radio', verified: true });
    const body = JSON.parse(JSON.stringify(r.tunnel[0]));
    expect(isForeignTunnelBody(body)).toBe(true);
    const t = B.onTunnel(body, NOW + 50);
    expect(t.ui[0]).toMatchObject({ via: 'tunnel', text: 'lost child near gate 5', verified: true });
    expect(t.frames).toHaveLength(1);
    const reemitted = decodePacket(t.frames[0]!)!;
    expect(reemitted.ttl).toBe(4);
    expect(verifyPacket(reemitted, alice.signingPublicKey)).toBe(true);
    expect(t.forward!.gw).toEqual([202]);
  });

  it('prevents loops and echoes: same body twice, own gw id, and radio-heard-then-tunnelled', () => {
    const A = mk(1);
    const B = mk(2, gwB);
    const r = A.onRadioFrame(encodePacket(aliceMsg('one')), NOW);
    const body = r.tunnel[0]!;
    expect(B.onTunnel(body, NOW).frames.length).toBe(1);
    expect(B.onTunnel(body, NOW).frames.length).toBe(0); // dedup
    expect(mk(3, gwB).onTunnel({ ...body, gw: [3] }, NOW).frames.length).toBe(0); // already injected by us
    expect(A.onTunnel(body, NOW).frames.length).toBe(0); // A heard it on radio: never echo back
    // B re-hearing (on its radio) the packet it injected is dropped by the shared dedup set
    const echo = B.onRadioFrame(encodePacket(aliceMsg('one')), NOW);
    expect(echo).toEqual({ ui: [], tunnel: [] });
  });

  it('refuses tunnel bodies whose hop budget is spent or whose raw bytes do not match the id', () => {
    const A = mk(1);
    const body = A.onRadioFrame(encodePacket(aliceMsg('two')), NOW).tunnel[0]!;
    expect(mk(2, gwB).onTunnel({ ...body, hl: 0 }, NOW).frames).toHaveLength(0);
    expect(mk(3, gwB).onTunnel({ ...body, fid: '0'.repeat(32) }, NOW).frames).toHaveLength(0);
    expect(mk(4, gwB).onTunnel({ ...body, raw: 'AAAA' }, NOW).frames).toHaveLength(0);
  });

  it('rate-limits a flooding foreign sender (burst 3, then ~6/min)', () => {
    const A = mk(1);
    let shown = 0;
    for (let i = 0; i < 20; i++) shown += A.onRadioFrame(encodePacket(aliceMsg(`spam ${i}`, NOW + i)), NOW + i).ui.length;
    expect(shown).toBe(3);
    shown += A.onRadioFrame(encodePacket(aliceMsg('later', NOW + 20_000)), NOW + 20_000).ui.length;
    expect(shown).toBe(4);
  });

  it('user posts are explicit, signed by the separate gateway key and tunnelled with our id in gw', () => {
    const A = mk(77);
    const p = A.postPublic('Meeting at King Fahd gate', NOW)!;
    expect(p.frames.length).toBe(1);
    expect(p.tunnel!.gw).toEqual([77]);
    expect(toHex(decodePacket(p.frames[0]!)!.senderID)).toBe(toHex(gwA.peerID));
    expect(A.onRadioFrame(p.frames[0]!, NOW).ui).toHaveLength(0); // own echo
  });
});

describe('mesh channel', () => {
  it("'interop' is a valid wire channel (older phones drop it as unknown)", () => {
    const f = parseFrame({ v: 2, id: 'abcdef0123', o: 5, ttl: 9, ch: 'interop', env: {} });
    expect(f?.ch).toBe('interop');
    expect(f?.ttl).toBe(4); // capped at the default 4 hops like any non-SOS channel
  });
});

describe('t476u/t477u: linked peers for People nearby + relaying their packets', () => {
  const mk = (id: number, ident = gwA, flags = ON) => new InteropGateway(new BitchatAdapter(ident, 469, rng), id, flags, DEFAULT_RATE_LIMITS, NOW);

  it('reports an announcing BitChat-protocol peer (labelled, nothing else implied)', () => {
    const r = mk(1).onRadioFrame(encodePacket(aliceAnnounce()), NOW);
    expect(r.peers).toEqual([{ network: 'bitchat', senderId: expect.any(String), nick: 'alice', via: 'radio' }]);
  });

  it('relays their public packets on their radio with TTL−1 and the original signature, deduped', () => {
    const g = mk(1);
    g.onRadioFrame(encodePacket(aliceAnnounce()), NOW);
    const r = g.onRadioFrame(encodePacket(aliceMsg('hello', NOW, 5)), NOW);
    expect(r.relay).toHaveLength(1);
    const p = decodePacket(r.relay![0]!)!;
    expect(p.ttl).toBe(4);
    expect(verifyPacket(p, alice.signingPublicKey)).toBe(true);
    expect(g.onRadioFrame(encodePacket(aliceMsg('hello', NOW, 5)), NOW).relay).toBeUndefined(); // dedup
  });

  it('never relays a packet whose hop budget is spent, nor with relaying (tunnel) off', () => {
    expect(mk(1).onRadioFrame(encodePacket(aliceMsg('last hop', NOW, 1)), NOW).relay).toBeUndefined();
    const off: InteropFlags = { ...ON, bitchat: { ...ON.bitchat, tunnel: false } };
    expect(mk(2, gwA, off).onRadioFrame(encodePacket(aliceMsg('x', NOW, 5)), NOW).relay).toBeUndefined();
  });

  it('caps relaying at the relay budget', () => {
    const g = mk(1);
    let n = 0;
    for (let i = 0; i < 40; i++) n += g.onRadioFrame(encodePacket(aliceMsg(`m${i}`, NOW, 5)), NOW).relay?.length ?? 0;
    expect(n).toBeLessThanOrEqual(10);
  });

  it('is inert with all-OFF flags (kid mode forces this)', () => {
    const r = mk(1, gwA, ALL_OFF_INTEROP_FLAGS as InteropFlags).onRadioFrame(encodePacket(aliceAnnounce()), NOW);
    expect(r).toEqual({ ui: [], tunnel: [] });
  });
});
