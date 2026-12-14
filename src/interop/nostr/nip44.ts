/**
 * NIP-44 v2 encryption, implemented from the public spec (github.com/nostr-protocol/nips/blob/master/44.md) with the
 * audited @noble primitives already in the app. Verified against the official vectors (paulmillr/nip44
 * nip44.vectors.json @ 671a1f04). Used ONLY for Nostr DMs; group traffic keeps our own sealing.
 */
import { secp256k1 } from '@noble/curves/secp256k1';
import { chacha20 } from '@noble/ciphers/chacha';
import { equalBytes } from '@noble/ciphers/utils';
import { extract as hkdfExtract, expand as hkdfExpand } from '@noble/hashes/hkdf';
import { hmac } from '@noble/hashes/hmac';
import { sha256 } from '@noble/hashes/sha256';
import { bytesToHex, hexToBytes, concatBytes } from '@noble/hashes/utils';
import { base64ToBytes, bytesToBase64 } from '@/engines/BeaconProtocol';

const SALT = new TextEncoder().encode('nip44-v2');
const MIN_PT = 1;
const MAX_PT = 65535;

export function getConversationKey(privHex: string, pubXOnlyHex: string): Uint8Array {
  const shared = secp256k1.getSharedSecret(privHex, '02' + pubXOnlyHex);
  return hkdfExtract(sha256, shared.subarray(1, 33), SALT);
}

export function getMessageKeys(conversationKey: Uint8Array, nonce: Uint8Array) {
  if (conversationKey.length !== 32) throw new Error('nip44: bad conversation key');
  if (nonce.length !== 32) throw new Error('nip44: bad nonce');
  const keys = hkdfExpand(sha256, conversationKey, nonce, 76);
  return { chachaKey: keys.subarray(0, 32), chachaNonce: keys.subarray(32, 44), hmacKey: keys.subarray(44, 76) };
}

export function calcPaddedLen(len: number): number {
  if (!Number.isSafeInteger(len) || len < 1) throw new Error('nip44: bad length');
  if (len <= 32) return 32;
  const nextPower = 1 << (Math.floor(Math.log2(len - 1)) + 1);
  const chunk = nextPower <= 256 ? 32 : nextPower / 8;
  return chunk * (Math.floor((len - 1) / chunk) + 1);
}

function pad(plaintext: string): Uint8Array {
  const u = new TextEncoder().encode(plaintext);
  if (u.length < MIN_PT || u.length > MAX_PT) throw new Error('nip44: invalid plaintext length');
  const out = new Uint8Array(2 + calcPaddedLen(u.length));
  out[0] = u.length >> 8;
  out[1] = u.length & 255;
  out.set(u, 2);
  return out;
}

function unpad(padded: Uint8Array): string {
  const len = (padded[0]! << 8) | padded[1]!;
  const u = padded.subarray(2, 2 + len);
  if (len < MIN_PT || len > MAX_PT || u.length !== len || padded.length !== 2 + calcPaddedLen(len)) throw new Error('nip44: invalid padding');
  return new TextDecoder('utf-8', { fatal: true }).decode(u);
}

export function encrypt(plaintext: string, conversationKey: Uint8Array, nonce: Uint8Array): string {
  const { chachaKey, chachaNonce, hmacKey } = getMessageKeys(conversationKey, nonce);
  const ct = chacha20(chachaKey, chachaNonce, pad(plaintext));
  const mac = hmac(sha256, hmacKey, concatBytes(nonce, ct));
  return bytesToBase64(concatBytes(Uint8Array.of(2), nonce, ct, mac));
}

export function decrypt(payload: string, conversationKey: Uint8Array): string {
  const plen = payload.length;
  if (plen < 132 || plen > 87472 || payload[0] === '#') throw new Error('nip44: invalid payload length');
  const data = base64ToBytes(payload);
  const dlen = data.length;
  if (dlen < 99 || dlen > 65603) throw new Error('nip44: invalid data length');
  if (data[0] !== 2) throw new Error('nip44: unknown version');
  const nonce = data.subarray(1, 33);
  const ct = data.subarray(33, dlen - 32);
  const mac = data.subarray(dlen - 32);
  const { chachaKey, chachaNonce, hmacKey } = getMessageKeys(conversationKey, nonce);
  if (!equalBytes(hmac(sha256, hmacKey, concatBytes(nonce, ct)), mac)) throw new Error('nip44: invalid MAC');
  return unpad(chacha20(chachaKey, chachaNonce, ct));
}

export { bytesToHex, hexToBytes };
