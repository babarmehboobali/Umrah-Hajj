/**
 * v11.1 permit-vault encryption at rest — PURE envelope logic (unit-tested, no React Native imports).
 *
 * No cipher is implemented here. The actual AES-256-GCM work is done by the platform's crypto provider
 * through `expo-crypto` (Android: javax.crypto / Conscrypt, iOS: CryptoKit) — see `vaultAeadExpo.ts`.
 * This file only frames the bytes:
 *
 *   "UVLT" (4 bytes) | version 0x02 (1 byte) | IV (12 bytes) | ciphertext | GCM tag (16 bytes)
 *
 * The 5-byte header is bound as additional authenticated data, so changing it makes decryption fail.
 * Files without the "UVLT" header are vault files saved by v11.0 and earlier (plain copies); they are
 * still opened and are re-saved encrypted ("migrate on read").
 */
export interface Aes256GcmProvider {
  /** Returns ciphertext with the 16-byte GCM tag appended. */
  encrypt(key: Uint8Array, iv: Uint8Array, plaintext: Uint8Array, aad: Uint8Array): Promise<Uint8Array>;
  /** Returns the plaintext, or null when authentication fails (wrong key, tampered or truncated data). */
  decrypt(key: Uint8Array, iv: Uint8Array, ciphertextWithTag: Uint8Array, aad: Uint8Array): Promise<Uint8Array | null>;
}

export const VAULT_MAGIC = new Uint8Array([0x55, 0x56, 0x4c, 0x54]); // "UVLT"
export const VAULT_VERSION_AES256GCM = 0x02;
export const VAULT_HEADER_LEN = 5;
export const VAULT_IV_LEN = 12;
export const VAULT_TAG_LEN = 16;
export const VAULT_KEY_LEN = 32;
/** File-name suffix for encrypted vault files. */
export const VAULT_ENCRYPTED_SUFFIX = '.uvlt';

export type VaultOpenResult =
  | { kind: 'encrypted'; bytes: Uint8Array }
  | { kind: 'legacy-plaintext'; bytes: Uint8Array }
  | { kind: 'failed'; reason: 'auth' | 'version' | 'truncated' | 'bad-key' };

export function hasVaultHeader(data: Uint8Array): boolean {
  if (data.length < VAULT_MAGIC.length) return false;
  for (let i = 0; i < VAULT_MAGIC.length; i++) if (data[i] !== VAULT_MAGIC[i]) return false;
  return true;
}

function header(): Uint8Array {
  const h = new Uint8Array(VAULT_HEADER_LEN);
  h.set(VAULT_MAGIC, 0);
  h[4] = VAULT_VERSION_AES256GCM;
  return h;
}

export async function sealVaultBytes(
  plaintext: Uint8Array,
  key: Uint8Array,
  iv: Uint8Array,
  aead: Aes256GcmProvider
): Promise<Uint8Array> {
  if (key.length !== VAULT_KEY_LEN) throw new Error('vault key must be 32 bytes');
  if (iv.length !== VAULT_IV_LEN) throw new Error('vault IV must be 12 bytes');
  const aad = header();
  const ct = await aead.encrypt(key, iv, plaintext, aad);
  if (ct.length !== plaintext.length + VAULT_TAG_LEN) throw new Error('unexpected AES-GCM output length');
  const out = new Uint8Array(VAULT_HEADER_LEN + VAULT_IV_LEN + ct.length);
  out.set(aad, 0);
  out.set(iv, VAULT_HEADER_LEN);
  out.set(ct, VAULT_HEADER_LEN + VAULT_IV_LEN);
  return out;
}

/**
 * Opens a vault file's bytes. Encrypted files are authenticated and decrypted; files without the header
 * are returned unchanged as legacy (v11.0) plain copies so the caller can migrate them.
 */
export async function openVaultBytes(data: Uint8Array, key: Uint8Array, aead: Aes256GcmProvider): Promise<VaultOpenResult> {
  if (!hasVaultHeader(data)) return { kind: 'legacy-plaintext', bytes: data };
  if (key.length !== VAULT_KEY_LEN) return { kind: 'failed', reason: 'bad-key' };
  if (data[4] !== VAULT_VERSION_AES256GCM) return { kind: 'failed', reason: 'version' };
  if (data.length < VAULT_HEADER_LEN + VAULT_IV_LEN + VAULT_TAG_LEN) return { kind: 'failed', reason: 'truncated' };
  const aad = data.subarray(0, VAULT_HEADER_LEN);
  const iv = data.subarray(VAULT_HEADER_LEN, VAULT_HEADER_LEN + VAULT_IV_LEN);
  const ct = data.subarray(VAULT_HEADER_LEN + VAULT_IV_LEN);
  let pt: Uint8Array | null = null;
  try {
    pt = await aead.decrypt(key, iv, ct, aad);
  } catch {
    pt = null;
  }
  return pt ? { kind: 'encrypted', bytes: pt } : { kind: 'failed', reason: 'auth' };
}

export function isEncryptedVaultUri(uri?: string): boolean {
  return typeof uri === 'string' && uri.endsWith(VAULT_ENCRYPTED_SUFFIX);
}

/** "123_passport.pdf.uvlt" -> "123_passport.pdf" (used for the temporary decrypted copy). */
export function plainNameForVaultUri(uri: string): string {
  const base = uri.slice(uri.lastIndexOf('/') + 1);
  return isEncryptedVaultUri(base) ? base.slice(0, -VAULT_ENCRYPTED_SUFFIX.length) : base;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let s = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    s += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return btoa(s);
}

export function base64ToBytes(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
