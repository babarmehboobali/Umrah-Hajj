import { createHash } from 'crypto';
import { ZeroTrustSecurityEngine } from '@/engines/ZeroTrustSecurity';

jest.mock('expo-crypto', () => require('./nodeExpoCrypto'));
const Crypto = jest.requireMock<typeof import('expo-crypto')>('expo-crypto');

const key = Buffer.alloc(32, 19).toString('base64');
const hash = (input: string) => createHash('sha256').update(input, 'utf8').digest();
const nonceHex = '019faabbccddeeffe0102345';
const senderId = 927;

function legacyVector(length: number) {
  const timestampMs = Date.now();
  const plaintext = Uint8Array.from({ length }, (_, i) => (i * 43 + 19) % 256);
  const ciphertext = Buffer.from(plaintext);
  for (let offset = 0; offset < length; offset += 32) {
    const bytes = hash(`${key}:${nonceHex}:${offset / 32}`);
    for (let i = 0; i < bytes.length && offset + i < length; i++) {
      ciphertext[offset + i] = ciphertext[offset + i]! ^ bytes[i]!;
    }
  }
  const ciphertextBase64 = ciphertext.toString('base64');
  const signatureHex = hash(`${key}|${nonceHex}|${senderId}|${timestampMs}|${ciphertextBase64}`).toString('hex');
  return { plaintext, envelope: { nonceHex, senderId, timestampMs, ciphertextBase64, signatureHex } };
}

it('opens authenticated short legacy text while native digest work is delayed', async () => {
  jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
  const nativeDigest = Crypto.digestStringAsync;
  const digest = jest.spyOn(Crypto, 'digestStringAsync').mockImplementation(async (...args) => {
    if (args[1].startsWith(`${key}:${nonceHex}:`)) await new Promise(resolve => setTimeout(resolve, 200));
    return nativeDigest(...args);
  });
  try {
    const receiver = new ZeroTrustSecurityEngine();
    const { plaintext, envelope } = legacyVector(641);
    expect(await receiver.verifySignatureOnly(envelope, key)).toBe(true);
    expect(receiver.acceptFresh(envelope)).toBe(true);
    const start = Date.now();
    let completedMs: number | undefined;
    const pending = receiver.decryptVerified(envelope, key).then(result => {
      completedMs = Date.now() - start;
      return result;
    });
    await jest.advanceTimersByTimeAsync(4_500);
    expect(await pending).toEqual(plaintext);
    expect(receiver.acceptFresh(envelope)).toBe(false);
    expect(completedMs).toBe(0);
  } finally {
    digest.mockRestore();
    jest.useRealTimers();
  }
});

it.each([0, 1, 31, 32, 33, 1024, 1025])('opens the same verified v1 ciphertext at %i bytes', async length => {
  const { plaintext, envelope } = legacyVector(length);
  const receiver = new ZeroTrustSecurityEngine();
  expect(await receiver.verifySignatureOnly(envelope, key)).toBe(true);
  expect(await receiver.decryptVerified(envelope, key)).toEqual(plaintext);
  expect(await receiver.verifySignatureOnly({ ...envelope, signatureHex: '0'.repeat(64) }, key)).toBe(false);
});

it('keeps large v1 receive on the existing yielding native path', async () => {
  const { plaintext, envelope } = legacyVector(1025);
  const receiver = new ZeroTrustSecurityEngine();
  const digest = jest.spyOn(Crypto, 'digestStringAsync');
  try {
    expect(await receiver.decryptVerified(envelope, key)).toEqual(plaintext);
    expect(digest).toHaveBeenCalledTimes(33);
  } finally {
    digest.mockRestore();
  }
});
