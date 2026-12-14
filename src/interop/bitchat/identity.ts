/**
 * Gateway identity on the BitChat mesh. SEPARATE from our app identity (no key reuse, no linkage):
 * a fresh Ed25519 signing key + X25519 "Noise static" key, kept only for the BitChat profile.
 * Peer ID = first 8 bytes of SHA-256(noise static public key) (WHITEPAPER.md §3; PeerID.swift init(publicKey:)).
 * We never perform Noise handshakes, so the X25519 private key is only used to publish a well-formed announce.
 */
import { ed25519, x25519 } from '@noble/curves/ed25519';
import { sha256 } from '@noble/hashes/sha256';
import * as Crypto from 'expo-crypto';
import { BitchatPacket, signingPreimage } from './packet';

export interface BitchatIdentity {
  signingSeed: Uint8Array; // 32 B Ed25519 seed (secret)
  signingPublicKey: Uint8Array;
  noisePrivateKey: Uint8Array; // 32 B X25519 (secret, unused beyond key publication)
  noisePublicKey: Uint8Array;
  peerID: Uint8Array; // 8 B
}

export function peerIdFromNoiseKey(noisePublicKey: Uint8Array): Uint8Array {
  return sha256(noisePublicKey).slice(0, 8);
}

export function identityFromSeeds(signingSeed: Uint8Array, noisePrivateKey: Uint8Array): BitchatIdentity {
  const noisePublicKey = x25519.getPublicKey(noisePrivateKey);
  return {
    signingSeed,
    signingPublicKey: ed25519.getPublicKey(signingSeed),
    noisePrivateKey,
    noisePublicKey,
    peerID: peerIdFromNoiseKey(noisePublicKey),
  };
}

/** Fresh gateway identity from the platform CSPRNG (expo-crypto, Hermes-safe — same source as ProfileIdentity). */
export function newIdentity(randomBytes: (n: number) => Uint8Array = (n) => Crypto.getRandomBytes(n)): BitchatIdentity {
  return identityFromSeeds(randomBytes(32), randomBytes(32));
}

export function signPacket(p: BitchatPacket, id: BitchatIdentity): BitchatPacket {
  return { ...p, signature: ed25519.sign(signingPreimage(p), id.signingSeed) };
}

export function verifyPacket(p: BitchatPacket, signingPublicKey: Uint8Array): boolean {
  if (!p.signature || p.signature.length !== 64 || signingPublicKey.length !== 32) return false;
  try {
    return ed25519.verify(p.signature, signingPreimage(p), signingPublicKey);
  } catch {
    return false;
  }
}
