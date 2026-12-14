import { AESEncryptionKey, AESSealedData, aesDecryptAsync, aesEncryptAsync } from 'expo-crypto';
import type { Aes256GcmProvider } from './vaultCrypto';

/**
 * AES-256-GCM through expo-crypto's native module (Android javax.crypto, iOS CryptoKit).
 * Nothing cryptographic is implemented in JavaScript here.
 */
export const expoAes256Gcm: Aes256GcmProvider = {
  async encrypt(key, iv, plaintext, aad) {
    const k = await AESEncryptionKey.import(key);
    const sealed = await aesEncryptAsync(plaintext, k, { nonce: { bytes: iv }, additionalData: aad });
    return (await sealed.ciphertext({ includeTag: true, encoding: 'bytes' })) as Uint8Array;
  },
  async decrypt(key, iv, ciphertextWithTag, aad) {
    try {
      const k = await AESEncryptionKey.import(key);
      const sealed = AESSealedData.fromParts(iv, ciphertextWithTag, 16);
      return await aesDecryptAsync(sealed, k, { additionalData: aad, output: 'bytes' });
    } catch {
      return null;
    }
  },
};
