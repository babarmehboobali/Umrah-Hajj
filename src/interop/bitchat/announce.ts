/**
 * BitChat announce (type 0x01) payload TLV — clean-room from public-domain iOS bitchat/Protocols/Packets.swift @ 04995f68.
 * TLV = type(1) length(1) value. 0x01 nickname (UTF-8 ≤255 B), 0x02 Noise static public key (X25519, 32 B),
 * 0x03 Ed25519 signing public key (32 B), 0x04 direct neighbours (8-byte IDs, ≤10), 0x05 capabilities, 0x06 bridge geohash.
 * Unknown TLVs are skipped by length.
 */
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: true });

export interface BitchatAnnouncement {
  nickname: string;
  noisePublicKey: Uint8Array;
  signingPublicKey: Uint8Array;
  directNeighbors?: Uint8Array[];
}

export function encodeAnnouncement(a: BitchatAnnouncement): Uint8Array {
  const nick = enc.encode(a.nickname);
  if (nick.length > 255) throw new Error('bitchat: nickname too long');
  const parts: number[] = [];
  const tlv = (t: number, v: Uint8Array) => {
    parts.push(t, v.length, ...v);
  };
  tlv(0x01, nick);
  tlv(0x02, a.noisePublicKey);
  tlv(0x03, a.signingPublicKey);
  const n = (a.directNeighbors ?? []).slice(0, 10).filter((x) => x.length === 8);
  if (n.length) {
    const flat = new Uint8Array(n.length * 8);
    n.forEach((x, i) => flat.set(x, i * 8));
    tlv(0x04, flat);
  }
  return Uint8Array.from(parts);
}

export function decodeAnnouncement(payload: Uint8Array): BitchatAnnouncement | null {
  let o = 0;
  let nickname: string | undefined;
  let noise: Uint8Array | undefined;
  let signing: Uint8Array | undefined;
  let neighbors: Uint8Array[] | undefined;
  while (o + 2 <= payload.length) {
    const t = payload[o]!;
    const len = payload[o + 1]!;
    o += 2;
    if (o + len > payload.length) return null;
    const v = payload.subarray(o, o + len);
    o += len;
    if (t === 0x01) {
      try {
        nickname = dec.decode(v);
      } catch {
        return null;
      }
    } else if (t === 0x02) noise = v.slice();
    else if (t === 0x03) signing = v.slice();
    else if (t === 0x04 && len % 8 === 0) {
      neighbors = [];
      for (let i = 0; i < len; i += 8) neighbors.push(v.slice(i, i + 8));
    }
  }
  if (nickname === undefined || !noise || !signing || noise.length !== 32 || signing.length !== 32) return null;
  return { nickname, noisePublicKey: noise, signingPublicKey: signing, directNeighbors: neighbors };
}
