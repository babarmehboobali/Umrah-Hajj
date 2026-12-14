import * as Crypto from 'expo-crypto';
import * as FileSystem from 'expo-file-system/legacy';
import * as SecureStore from 'expo-secure-store';
import type { PermitCategory, PermitDocument } from '@/types';
import { expoAes256Gcm } from './vaultAeadExpo';
import {
  base64ToBytes,
  bytesEqual,
  bytesToBase64,
  isEncryptedVaultUri,
  openVaultBytes,
  plainNameForVaultUri,
  sealVaultBytes,
  VAULT_ENCRYPTED_SUFFIX,
  VAULT_IV_LEN,
  VAULT_KEY_LEN,
  type Aes256GcmProvider,
} from './vaultCrypto';

const VAULT_SUBDIR = 'permit_vault_files/';
const VIEW_SUBDIR = 'permit_vault_view/';
/** v11.1: 32-byte AES-256-GCM key for vault files, kept only in the phone's secure keystore. */
const VAULT_KEY_SLOT = 'umrah_permit_vault_aes256gcm_v11_1';

export const PERMIT_CATEGORIES: PermitCategory[] = [
  'passport',
  'visa',
  'nusuk_umrah',
  'nusuk_rawdah',
  'hotel',
  'train',
  'flight',
  'other',
];

export function sanitizeFileName(rawName: string): string {
  const cleaned = rawName.replace(/[^a-zA-Z0-9._-]/g, '_').replace(/_+/g, '_');
  return cleaned.length > 0 ? cleaned.slice(0, 80) : `document_${Date.now()}`;
}

export function getVaultDirectoryUri(): string {
  const base = FileSystem.documentDirectory ?? FileSystem.cacheDirectory ?? '';
  return `${base}${VAULT_SUBDIR}`;
}

function getViewDirectoryUri(): string {
  const base = FileSystem.cacheDirectory ?? FileSystem.documentDirectory ?? '';
  return `${base}${VIEW_SUBDIR}`;
}

export async function ensureVaultDirectory(): Promise<string> {
  const dir = getVaultDirectoryUri();
  if (!dir) return '';
  const info = await FileSystem.getInfoAsync(dir);
  if (!info.exists) {
    await FileSystem.makeDirectoryAsync(dir, { intermediates: true });
  }
  return dir;
}

let cachedKey: Uint8Array | null = null;

/**
 * Loads the vault key, creating it only when the secure store answered and has none.
 * If the secure store cannot be read, this throws instead of creating a new key (a new key would make
 * files saved with the old key unreadable).
 */
export async function getOrCreateVaultKey(): Promise<Uint8Array> {
  if (cachedKey) return cachedKey;
  const stored = await SecureStore.getItemAsync(VAULT_KEY_SLOT);
  if (stored) {
    const bytes = base64ToBytes(stored);
    if (bytes.length !== VAULT_KEY_LEN) throw new Error('vault key has the wrong length');
    cachedKey = bytes;
    return bytes;
  }
  const fresh = Crypto.getRandomBytes(VAULT_KEY_LEN);
  await SecureStore.setItemAsync(VAULT_KEY_SLOT, bytesToBase64(fresh), {
    keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
  });
  cachedKey = fresh;
  return fresh;
}

async function writeEncrypted(
  plain: Uint8Array,
  destUri: string,
  key: Uint8Array,
  aead: Aes256GcmProvider
): Promise<void> {
  const sealed = await sealVaultBytes(plain, key, Crypto.getRandomBytes(VAULT_IV_LEN), aead);
  // Verify the round trip before trusting the encrypted copy.
  const check = await openVaultBytes(sealed, key, aead);
  if (check.kind !== 'encrypted' || !bytesEqual(check.bytes, plain)) throw new Error('vault round-trip check failed');
  await FileSystem.writeAsStringAsync(destUri, bytesToBase64(sealed), { encoding: FileSystem.EncodingType.Base64 });
}

/**
 * Saves a picked file into the vault. v11.1: the copy is encrypted with AES-256-GCM. If encryption is not
 * possible on this phone (secure store or crypto unavailable), it falls back to a plain copy as in v11.0.
 */
export async function persistFileToVault(sourceUri: string, originalName: string): Promise<string> {
  const dir = await ensureVaultDirectory();
  if (!dir) return sourceUri;
  const safeName = `${Date.now()}_${sanitizeFileName(originalName)}`;
  try {
    const key = await getOrCreateVaultKey();
    const b64 = await FileSystem.readAsStringAsync(sourceUri, { encoding: FileSystem.EncodingType.Base64 });
    const destUri = `${dir}${safeName}${VAULT_ENCRYPTED_SUFFIX}`;
    await writeEncrypted(base64ToBytes(b64), destUri, key, expoAes256Gcm);
    return destUri;
  } catch {
    const destUri = `${dir}${safeName}`;
    await FileSystem.copyAsync({ from: sourceUri, to: destUri });
    return destUri;
  }
}

export interface VaultViewFile {
  /** File to open or share right now (a temporary decrypted copy for encrypted files). */
  viewUri: string;
  /** Set when a v11.0 plain vault file was re-saved encrypted; store this as the document's new fileUri. */
  migratedUri?: string;
  /** True when `viewUri` is a temporary copy that `cleanupVaultViewFiles()` removes. */
  temporary: boolean;
}

/**
 * Prepares a vault file for viewing/sharing. Encrypted files are decrypted to a temporary copy in the
 * cache folder. Plain v11.0 files are opened as they are and migrated to an encrypted copy (the plain file
 * is removed only after the encrypted copy has been verified).
 */
export async function prepareVaultFileForViewing(fileUri: string): Promise<VaultViewFile> {
  const vaultDir = getVaultDirectoryUri();
  if (!isEncryptedVaultUri(fileUri)) {
    if (!vaultDir || !fileUri.startsWith(vaultDir)) return { viewUri: fileUri, temporary: false };
    try {
      const key = await getOrCreateVaultKey();
      const b64 = await FileSystem.readAsStringAsync(fileUri, { encoding: FileSystem.EncodingType.Base64 });
      const migratedUri = `${fileUri}${VAULT_ENCRYPTED_SUFFIX}`;
      await writeEncrypted(base64ToBytes(b64), migratedUri, key, expoAes256Gcm);
      await FileSystem.deleteAsync(fileUri, { idempotent: true });
      const view = await decryptToViewCopy(migratedUri, key);
      return { viewUri: view, migratedUri, temporary: true };
    } catch {
      return { viewUri: fileUri, temporary: false };
    }
  }
  const key = await getOrCreateVaultKey();
  return { viewUri: await decryptToViewCopy(fileUri, key), temporary: true };
}

async function decryptToViewCopy(encryptedUri: string, key: Uint8Array): Promise<string> {
  const b64 = await FileSystem.readAsStringAsync(encryptedUri, { encoding: FileSystem.EncodingType.Base64 });
  const res = await openVaultBytes(base64ToBytes(b64), key, expoAes256Gcm);
  if (res.kind === 'failed') throw new Error(`vault file could not be opened (${res.reason})`);
  const viewDir = getViewDirectoryUri();
  const info = await FileSystem.getInfoAsync(viewDir);
  if (!info.exists) await FileSystem.makeDirectoryAsync(viewDir, { intermediates: true });
  const out = `${viewDir}${plainNameForVaultUri(encryptedUri)}`;
  await FileSystem.writeAsStringAsync(out, bytesToBase64(res.bytes), { encoding: FileSystem.EncodingType.Base64 });
  return out;
}

/** Removes temporary decrypted copies (call after sharing, on lock, and when the vault screen opens/closes). */
export async function cleanupVaultViewFiles(): Promise<void> {
  try {
    const dir = getViewDirectoryUri();
    if (!dir) return;
    const info = await FileSystem.getInfoAsync(dir);
    if (info.exists) await FileSystem.deleteAsync(dir, { idempotent: true });
  } catch {
    // Best effort: the OS also clears the cache folder.
  }
}

export async function deleteVaultFileIfLocal(fileUri?: string): Promise<void> {
  if (!fileUri) return;
  try {
    const dir = getVaultDirectoryUri();
    if (dir && fileUri.startsWith(dir)) {
      const info = await FileSystem.getInfoAsync(fileUri);
      if (info.exists) {
        await FileSystem.deleteAsync(fileUri, { idempotent: true });
      }
    }
  } catch {
    // Ignore filesystem cleanup errors if file was already removed externally
  }
}

export function filterPermitsByCategory(
  permits: PermitDocument[],
  category: PermitCategory | 'all'
): PermitDocument[] {
  if (category === 'all') return permits;
  return permits.filter((item) => item.category === category);
}
