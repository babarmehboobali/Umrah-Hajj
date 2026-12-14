// SmartPath Apps — confidential. Primitives the host injects (RoamMesh/Hajj: @noble; SDK tests: node:crypto).
// The SDK itself contains no cipher (infoengine.d.ts, SecureTransport).
export interface GroupCrypto {
  hkdfSha256(ikm: Uint8Array, salt: Uint8Array, info: Uint8Array, length: number): Uint8Array;
  sha256(data: Uint8Array): Uint8Array;
  chacha20poly1305Seal(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, plaintext: Uint8Array): Uint8Array; // ct ‖ tag16
  chacha20poly1305Open(key: Uint8Array, nonce: Uint8Array, aad: Uint8Array, wire: Uint8Array): Uint8Array | null;
  randomBytes(length: number): Uint8Array; // synchronous CSPRNG; throws if unavailable
}
