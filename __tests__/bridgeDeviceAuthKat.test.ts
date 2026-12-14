/**
 * dk1 known-answer vector from the SDK (relay/test/deviceauth.test.mjs, commit 69e2b53), reproduced with the app's
 * crypto (@noble/curves ed25519 + @noble/hashes sha256). Ed25519 is deterministic, so every value must match exactly.
 */
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { hexToBytes } from '@noble/hashes/utils';
import { dk1Canonical, installIdForPublicKey, signDk1, toBase64Url, type DeviceAuthCrypto } from '@/mesh/bridgeDeviceAuth/deviceAuth';
import { bridgeHostForUrl, createBridgeDeviceSigner, nobleDeviceAuthCrypto } from '@/mesh/bridgeDeviceAuth/signer';

const KAT = {
  seedHex: '000102030405060708090a0b0c0d0e0f101112131415161718191a1b1c1d1e1f',
  request: { method: 'POST', host: '10.0.2.2:8787', path: '/v1/frames', ts: 1796150000000, body: '{"frames":[]}' },
  publicKeyB64Url: 'A6EHv_POEL4dcN0Y50vAmWfk1jCbpQ1fHdyGZBJVMbg',
  install: 'f041d8be6b622b3ee6c93d6ceb350fe4',
  sig: 'c454bc1f3e798818bb55e67f90cf24cd514c63e376f647206bf002da9c55008591d66f7ca5d17fa1b3ca658206bc3e3a1a23937fcf95f6997648266d4407dd06',
};

// Independent of src/mesh/bridgeDeviceAuth/signer.ts: noble called directly.
const noble: DeviceAuthCrypto = {
  sha256: (d) => sha256(d),
  ed25519PublicKey: (seed) => ed25519.getPublicKey(seed),
  ed25519Sign: (msg, seed) => ed25519.sign(msg, seed),
};

describe('dk1 known-answer vector with @noble', () => {
  const seed = hexToBytes(KAT.seedHex);

  it('public key, install id and signature match the SDK vector byte for byte', () => {
    const pub = ed25519.getPublicKey(seed);
    expect(toBase64Url(pub)).toBe(KAT.publicKeyB64Url);
    expect(installIdForPublicKey(noble, pub)).toBe(KAT.install);
    const out = signDk1(noble, seed, KAT.request);
    expect(out.pub).toBe(KAT.publicKeyB64Url);
    expect(out.install).toBe(KAT.install);
    expect(out.sig).toBe(KAT.sig);
    expect(out.headers).toEqual({ 'x-umb-auth': 'dk1', 'x-umb-install': KAT.install, 'x-umb-ts': '1796150000000', 'x-umb-pub': KAT.publicKeyB64Url, 'x-umb-sig': KAT.sig });
    expect(out.query).toEqual({ a: 'dk1', i: KAT.install, ts: '1796150000000', pub: KAT.publicKeyB64Url, sig: KAT.sig });
  });

  it('the signature verifies over the canonical string, and not over a changed one', () => {
    const canonical = dk1Canonical(noble, KAT.request, KAT.install);
    expect(canonical.split('\n').slice(0, 6)).toEqual(['umb-dk1', '10.0.2.2:8787', 'POST', '/v1/frames', '1796150000000', KAT.install]);
    const pub = ed25519.getPublicKey(seed);
    expect(ed25519.verify(hexToBytes(KAT.sig), new TextEncoder().encode(canonical), pub)).toBe(true);
    const other = dk1Canonical(noble, { ...KAT.request, host: '10.0.2.2:8788' }, KAT.install);
    expect(ed25519.verify(hexToBytes(KAT.sig), new TextEncoder().encode(other), pub)).toBe(false);
  });

  it('the app signer (signer.ts) gives the same install id and signature', () => {
    const signer = createBridgeDeviceSigner(seed);
    expect(signer.installId).toBe(KAT.install);
    expect(signer.sign(KAT.request).sig).toBe(KAT.sig);
    expect(signDk1(nobleDeviceAuthCrypto, seed, KAT.request).sig).toBe(KAT.sig);
    expect(() => createBridgeDeviceSigner(seed.slice(0, 31))).toThrow();
  });
});

describe('bridgeHostForUrl matches what a Worker reads from new URL(request.url).host', () => {
  it.each([
    'http://10.0.2.2:8787',
    'http://10.0.2.2:8787/',
    'http://127.0.0.1:8788/v1/frames?rt=x',
    'https://umrah-mesh-bridge.smartpathapps.workers.dev',
    'https://Bridge.Example.dev:443/path',
    'http://localhost:80',
    'ws://10.0.2.2:8787/v1/ws?rt=a',
    'wss://bridge.example.dev:443/v1/ws',
    'https://staging.example.dev:8443',
    'http://[::1]:8787/',
    'http://user@10.0.2.2:8787/',
  ])('%s', (u) => {
    expect(bridgeHostForUrl(u)).toBe(new URL(u).host);
  });
  it('is empty for something that is not a URL', () => {
    expect(bridgeHostForUrl('')).toBe('');
    expect(bridgeHostForUrl('10.0.2.2:8787')).toBe('');
  });
});
