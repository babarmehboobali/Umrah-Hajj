/** dk1 device seed: 32 random bytes made once, kept in SecureStore under smartpath-bridge-device-v1. */
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { BRIDGE_DEVICE_SEED_SLOT, loadBridgeDeviceSigner, resetBridgeDeviceSignerForTests } from '@/mesh/bridgeDeviceAuth/deviceKey';
import { createBridgeDeviceSigner } from '@/mesh/bridgeDeviceAuth/signer';

const store = new Map<string, string>();
const getItem = SecureStore.getItemAsync as jest.Mock;
const setItem = SecureStore.setItemAsync as jest.Mock;

beforeEach(() => {
  store.clear();
  resetBridgeDeviceSignerForTests();
  getItem.mockReset().mockImplementation(async (k: string) => store.get(k) ?? null);
  setItem.mockReset().mockImplementation(async (k: string, v: string) => { store.set(k, v); });
  (Crypto.getRandomBytes as jest.Mock).mockClear();
});

describe('bridge device key', () => {
  it('creates a 32-byte seed once, stores it, and reuses it on the next start', async () => {
    const a = await loadBridgeDeviceSigner();
    expect(a).not.toBeNull();
    expect(Crypto.getRandomBytes).toHaveBeenCalledWith(32);
    expect(setItem).toHaveBeenCalledTimes(1);
    expect(setItem.mock.calls[0]![0]).toBe(BRIDGE_DEVICE_SEED_SLOT);
    expect(BRIDGE_DEVICE_SEED_SLOT).toBe('smartpath-bridge-device-v1');
    const stored = store.get(BRIDGE_DEVICE_SEED_SLOT)!;
    expect(stored).toMatch(/^[0-9a-f]{64}$/);
    expect(setItem.mock.calls[0]![2]).toEqual({ keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK });
    expect(a!.installId).toBe(createBridgeDeviceSigner(Buffer.from(stored, 'hex')).installId);

    expect(await loadBridgeDeviceSigner()).toBe(a); // same promise within the process
    resetBridgeDeviceSignerForTests(); // "next app start"
    const b = await loadBridgeDeviceSigner();
    expect(b!.installId).toBe(a!.installId);
    expect(setItem).toHaveBeenCalledTimes(1);
  });

  it('never overwrites a key it could not read, and stays off for that start', async () => {
    store.set(BRIDGE_DEVICE_SEED_SLOT, 'ab'.repeat(32));
    getItem.mockImplementationOnce(async () => { throw new Error('keystore locked'); });
    expect(await loadBridgeDeviceSigner()).toBeNull();
    expect(setItem).not.toHaveBeenCalled();
    const next = await loadBridgeDeviceSigner(); // retried, not cached as null
    expect(next!.installId).toBe(createBridgeDeviceSigner(Buffer.from('ab'.repeat(32), 'hex')).installId);
  });

  it('a key that cannot be stored is not used (it would change the install id every start)', async () => {
    setItem.mockImplementationOnce(async () => { throw new Error('no secure storage'); });
    expect(await loadBridgeDeviceSigner()).toBeNull();
  });
});
