/**
 * Primitives and storage the rm-ie-v1 group kit needs (the SDK kit contains no cipher; section 10, R3).
 * Loaded only through ieGroupRuntime / the QA self-test, never by flag-off code paths.
 */
import { chacha20poly1305 } from '@noble/ciphers/chacha';
import { hkdf } from '@noble/hashes/hkdf';
import { sha256 } from '@noble/hashes/sha256';
import * as Crypto from 'expo-crypto';
import type { GroupCrypto } from '@modules/smartpath-infoengine/src/group/crypto';
import type { KvPort } from '@modules/smartpath-infoengine/src/group/replay';
import { secureGetItem, secureSetItem } from '@/store/secureKv';

export const nobleGroupCrypto: GroupCrypto = {
  hkdfSha256: (ikm, salt, info, length) => hkdf(sha256, ikm, salt, info, length),
  sha256: (data) => sha256(data),
  chacha20poly1305Seal: (key, nonce, aad, plaintext) => chacha20poly1305(key, nonce, aad).encrypt(plaintext),
  chacha20poly1305Open: (key, nonce, aad, wire) => {
    try {
      return chacha20poly1305(key, nonce, aad).decrypt(wire);
    } catch {
      return null;
    }
  },
  // Synchronous CSPRNG (the same call as friendSessions / DirectKeys). Throws rather than return short output.
  randomBytes: (n) => {
    const b = Crypto.getRandomBytes(n);
    if (!(b instanceof Uint8Array) || b.length !== n) throw new Error('randomBytes: unexpected output');
    return b;
  },
};

/** SQLCipher-backed secureKv (src/store/secureKv.ts); the replay window uses one key, smartpath-ie-replay-v1. */
export const secureKvPort: KvPort = { get: (k) => secureGetItem(k), set: (k, v) => secureSetItem(k, v) };
