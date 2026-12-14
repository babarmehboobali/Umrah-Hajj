/**
 * The phone's dk1 bridge key: a 32-byte Ed25519 seed made once with expo-crypto and kept in SecureStore. It never
 * leaves the phone; the bridge sees only the public key and the install id derived from it.
 */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { bytesToHex, hexToBytes } from '@noble/hashes/utils';
import { createBridgeDeviceSigner, type BridgeDeviceSigner } from './signer';

export const BRIDGE_DEVICE_SEED_SLOT = 'smartpath-bridge-device-v1';
const SEED_HEX_RE = /^[0-9a-f]{64}$/;

let loading: Promise<BridgeDeviceSigner | null> | null = null;

async function loadSeed(): Promise<Uint8Array | null> {
  let stored: string | null;
  try {
    stored = await SecureStore.getItemAsync(BRIDGE_DEVICE_SEED_SLOT);
  } catch {
    // Unreadable now (not necessarily absent): never overwrite a key we could not read; this session stays off.
    return null;
  }
  if (stored && SEED_HEX_RE.test(stored)) return hexToBytes(stored);
  const fresh = Crypto.getRandomBytes(32);
  try {
    await SecureStore.setItemAsync(BRIDGE_DEVICE_SEED_SLOT, bytesToHex(fresh), { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
  } catch {
    return null; // a key that is not kept would give a new install id on every start
  }
  return fresh;
}

/** Loads (or creates once) the device key. Resolves null when secure storage is unavailable; never throws. */
export function loadBridgeDeviceSigner(): Promise<BridgeDeviceSigner | null> {
  if (!loading) {
    loading = loadSeed()
      .then((seed) => (seed ? createBridgeDeviceSigner(seed) : null))
      .catch(() => null)
      .then((signer) => {
        if (!signer) loading = null; // try again on the next start
        return signer;
      });
  }
  return loading;
}

export function resetBridgeDeviceSignerForTests(): void {
  loading = null;
}
