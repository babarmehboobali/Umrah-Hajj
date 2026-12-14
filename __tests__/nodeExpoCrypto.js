// Real (unmocked) expo-crypto stand-in backed by Node's CSPRNG + SHA-256, for flow tests.
const nodeCrypto = require('crypto');
module.exports = {
  getRandomBytes: (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
  getRandomBytesAsync: async (n) => new Uint8Array(nodeCrypto.randomBytes(n)),
  getRandomValues: (a) => { nodeCrypto.randomFillSync(a); return a; },
  randomUUID: () => nodeCrypto.randomUUID(),
  digestStringAsync: async (_alg, data) => nodeCrypto.createHash('sha256').update(String(data), 'utf8').digest('hex'),
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
};
