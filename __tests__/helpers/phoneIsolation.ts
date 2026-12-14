/**
 * A4 harness guard (2026-12-07): every simulated phone must run on its own storage modules.
 *
 * Root cause of the A4 multi-phone failures (work/astra-final-integration/stage-a4/root-cause.md): Jest 30 lets an
 * isolateModules block inherit module mocks instantiated OUTSIDE it. One require outside isolateModules bound the
 * '@/store/secureKv' mock to one phone's disk, and every later phone silently read and wrote that phone's persisted
 * stores (including its profile and identity). These checks fail when that happens; they never relax anything.
 *
 * Call phoneStorageModules() INSIDE the phone's jest.isolateModules callback, after its doMock calls.
 */
export interface PhoneStorageModules {
  secureKv: Record<string, unknown>;
  secureStore: Record<string, unknown>;
  asyncStorage: Record<string, unknown>;
}

const seen = new WeakSet<object>();

export function phoneStorageModules(): PhoneStorageModules {
  /* eslint-disable @typescript-eslint/no-require-imports */
  return {
    secureKv: require('@/store/secureKv'),
    secureStore: require('expo-secure-store'),
    asyncStorage: require('@react-native-async-storage/async-storage'),
  };
  /* eslint-enable @typescript-eslint/no-require-imports */
}

/** Each phone's storage module instances are new: never shared with any phone built before it in this test file. */
export function assertOwnStorageModules(label: string, mods: PhoneStorageModules): void {
  for (const [name, mod] of Object.entries(mods)) {
    const obj = mod as object;
    if (seen.has(obj)) throw new Error(`${label}: ${name} is shared with an earlier simulated phone (module mock leaked across isolateModules)`);
  }
  for (const mod of Object.values(mods)) seen.add(mod as object);
}

/**
 * With a per-phone disk: a nonce written through this phone's own secureKv, expo-secure-store and AsyncStorage lands on
 * this phone's disk (and is removed again).
 */
export async function assertWritesLandOnOwnDisk(label: string, mods: PhoneStorageModules, disk: Map<string, string>): Promise<void> {
  const nonce = `nonce-${label}-${Math.random().toString(36).slice(2)}`;
  const kv = mods.secureKv as { secureSetItem(k: string, v: string): Promise<void>; secureRemoveItem(k: string): Promise<void> };
  const ss = mods.secureStore as { setItemAsync(k: string, v: string): Promise<void>; deleteItemAsync(k: string): Promise<void> };
  const as = mods.asyncStorage as { setItem(k: string, v: string): Promise<void>; removeItem(k: string): Promise<void> };
  const k = '__phone_isolation_probe__';
  await kv.secureSetItem(k, nonce);
  await ss.setItemAsync(k, nonce);
  await as.setItem(k, nonce);
  const landed = [...disk.values()].filter((v) => v === nonce).length;
  await kv.secureRemoveItem(k);
  await ss.deleteItemAsync(k);
  await as.removeItem(k);
  if (landed !== 3) throw new Error(`${label}: ${3 - landed} of 3 storage writes did not land on this phone's own disk`);
}
