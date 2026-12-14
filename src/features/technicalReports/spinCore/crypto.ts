/**
 * Injected platform services. The host app provides them (libsodium or @noble primitives, the platform CSPRNG,
 * SecureStore/AsyncStorage, the wall clock); the SDK core never imports a crypto or storage library, so it runs
 * unchanged in React Native, Node and tests (the same pattern as relay/client/deviceAuth.ts).
 */

export interface Sha256 {
  sha256(data: Uint8Array): Uint8Array;
}

export interface Ed25519Signer {
  /** 32-byte Ed25519 public key for a 32-byte secret seed. */
  ed25519PublicKey(secretSeed: Uint8Array): Uint8Array;
  /** 64-byte Ed25519 signature (RFC 8032, pure). */
  ed25519Sign(message: Uint8Array, secretSeed: Uint8Array): Uint8Array;
}

export interface Ed25519Verifier {
  /**
   * SPIN-Ed25519-strict step 4 only (API §2.1a): the **cofactorless** equation encode([S]B − [k]A) == R with
   * k = SHA-512(R ‖ A ‖ M) mod L, and S < L. Steps 1–3 (canonical S, canonical A and R, no small-order A or R) are
   * applied by the SDK itself (ed25519strict.ts) before this is called, so the host adapter cannot weaken them.
   * Those checks look at the bytes only, so this must return false (or throw) when A or R does not decode to a curve
   * point; OpenSSL and @noble/curves (zip215: false, or its point API) both do.
   * node:crypto (OpenSSL) satisfies this directly; @noble/curves needs an explicit cofactorless check through its point
   * API because its `verify` is cofactored.
   */
  ed25519VerifyCofactorless(signature: Uint8Array, message: Uint8Array, publicKey: Uint8Array): boolean;
}

export interface HmacSha256 {
  hmacSha256(key: Uint8Array, data: Uint8Array): Uint8Array;
}

export interface X25519 {
  /** X25519 public key for a 32-byte private scalar (clamped by the implementation, as libsodium does). */
  x25519PublicKey(secret: Uint8Array): Uint8Array;
}

export interface SealedBoxCrypto {
  /** libsodium `crypto_box_seal(plaintext, recipientPk)` (API §2.6, D-12). */
  boxSeal(plaintext: Uint8Array, recipientPublicKey: Uint8Array): Uint8Array;
  /** libsodium `crypto_box_seal_open`; null when the box does not open. */
  boxSealOpen(box: Uint8Array, recipientPublicKey: Uint8Array, recipientSecret: Uint8Array): Uint8Array | null;
}

export interface RandomSource {
  /** Platform CSPRNG. */
  randomBytes(n: number): Uint8Array;
}

export interface Clock {
  /** Epoch milliseconds. */
  now(): number;
}
