/**
 * App glue for the vendored dk1 client (deviceAuth.ts, SDK 69e2b53): crypto from @noble and the request host.
 * Pure (no native modules), so the bridge, the attestation call and the tests share it.
 */
import { ed25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import { installIdForPublicKey, signDk1, type DeviceAuthCrypto, type Dk1Request, type Dk1Signature } from './deviceAuth';

export const nobleDeviceAuthCrypto: DeviceAuthCrypto = {
  sha256: (data) => sha256(data),
  ed25519PublicKey: (seed) => ed25519.getPublicKey(seed),
  ed25519Sign: (message, seed) => ed25519.sign(message, seed),
};

/** One device identity for the mesh bridge: the derived install id and a signer for dk1 requests. */
export interface BridgeDeviceSigner {
  readonly installId: string;
  sign(req: Dk1Request): Dk1Signature;
}

export function createBridgeDeviceSigner(seed: Uint8Array, c: DeviceAuthCrypto = nobleDeviceAuthCrypto): BridgeDeviceSigner {
  if (seed.length !== 32) throw new Error('dk1: secret seed must be 32 bytes');
  const secret = seed.slice();
  const installId = installIdForPublicKey(c, c.ed25519PublicKey(secret));
  return { installId, sign: (req) => signDk1(c, secret, req) };
}

/**
 * The host the bridge sees (what a Worker's `new URL(request.url).host` gives): lowercase host with the port only when
 * it is not the scheme's default, without user info. Regex instead of `URL` because React Native's URL is partial.
 */
export function bridgeHostForUrl(url: string): string {
  const m = /^([a-z][a-z0-9+.-]*):\/\/([^/?#]*)/i.exec(url.trim());
  if (!m) return '';
  const scheme = m[1]!.toLowerCase();
  let host = m[2]!.replace(/^.*@/, '').toLowerCase();
  if ((scheme === 'https' || scheme === 'wss') && host.endsWith(':443')) host = host.slice(0, -4);
  if ((scheme === 'http' || scheme === 'ws') && host.endsWith(':80')) host = host.slice(0, -3);
  return host;
}
