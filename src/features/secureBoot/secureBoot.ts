/**
 * P0-A / A3 (owner decisions D1+D2+D3, 2026-12-07): start-up check of the protected (SQLCipher) store, kept free of UI
 * so it can be tested on the host. The app runtime (radios, queues, onboarding) is mounted only after the probe read
 * succeeded and every private store hydrated from it. Nothing here deletes, clears or resets stored data.
 */
import { retrySecureStorage, secureGetItem, secureStorageStatus, startNewProtectedStore } from '@/store/secureKv';
import { unloadedPersistedStores, unreadPersistedStoreNames } from '@/store/persistStorage';
import { deviceRegionCode, dialableNumbers, emergencyNumberFor } from '@/engines/EmergencyNumbers';
import { resolveAppLanguage } from '@/i18n/resolveLanguage';
import type { SupportedLanguage } from '@/types';

export type SecureBootState = 'checking' | 'safe' | 'blocked';
export const STORAGE_PROBE_KEY = '__smartpath_storage_bootstrap_probe__';

export interface PersistedStoreLike {
  persist: { rehydrate(): Promise<void> | void; hasHydrated(): boolean };
}

/**
 * Review D-4 (2026-12-07): the check is bounded. A protected store or SQLite open that never settles ends in 'blocked'
 * (Retry and the degraded SOS are shown) instead of a spinner without SOS.
 */
export const SECURE_BOOT_TIMEOUT_MS = 15_000;

// Activity and headless resume can start together. Zustand discards an earlier hydration
// when a second one starts. Serialize checks, never share an authorization or probe result.
let bootTail: Promise<void> = Promise.resolve();

/**
 * 'safe' only when the protected store opened (a probe read went through SQLCipher), every listed store hydrated from
 * it, and every other registered persisted store whose record has not been read yet (failed at start-up or still in
 * flight) loaded it too (review D-1). A thrown storage error is never treated as an empty account.
 */
export async function checkSecureBoot(
  stores: readonly PersistedStoreLike[],
  probe: () => Promise<unknown> = () => secureGetItem(STORAGE_PROBE_KEY),
  timeoutMs: number = SECURE_BOOT_TIMEOUT_MS,
): Promise<'safe' | 'blocked'> {
  let expired = false;
  const previous = bootTail;
  const check = async (): Promise<'safe' | 'blocked'> => {
    await previous;
    if (expired) return 'blocked';
    await probe();
    for (const store of stores) {
      if (expired) return 'blocked';
      await store.persist.rehydrate();
      if (!store.persist.hasHydrated()) return 'blocked';
    }
    if (expired) return 'blocked';
    for (const store of unloadedPersistedStores()) {
      if (expired) return 'blocked';
      await store.persist.rehydrate();
      if (!store.persist.hasHydrated()) return 'blocked';
    }
    return !expired && unreadPersistedStoreNames().length === 0 ? 'safe' : 'blocked';
  };
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<'blocked'>((resolve) => {
    timer = setTimeout(() => { expired = true; resolve('blocked'); }, timeoutMs);
  });
  const result = Promise.race([check().catch((): 'blocked' => 'blocked'), timeout]);
  // A waiter can expire before the running check. Its successor must still wait for that check.
  bootTail = Promise.all([previous, result]).then(() => undefined);
  try {
    return await result;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

/** The normal app runtime is mounted only in the safe state. */
export function shouldMountApp(state: SecureBootState): boolean {
  return state === 'safe';
}

/** Retry with the same key and database (e.g. after the phone was unlocked). */
export function retrySecureBoot(): void {
  retrySecureStorage();
}

/** D2: offered only when a retry cannot help (wrong, corrupt or missing key). */
export function canOfferNewProtectedStore(): boolean {
  return secureStorageStatus().recoveryRequired;
}

/** D2, after the user confirmed the warning. True when the new store opened; the old file is never touched. */
export async function chooseNewProtectedStore(): Promise<boolean> {
  try {
    await startNewProtectedStore();
    return true;
  } catch {
    return false;
  }
}

/** D3: emergency numbers for the phone's region (Saudi Arabia when unknown). Reads and stores nothing. */
export function degradedSosNumbers(region: string | null | undefined = deviceRegionCode()): string[] {
  return dialableNumbers(emergencyNumberFor(region));
}

/** The gate runs before any store loads, so it follows the phone's language (English when unsupported). */
export function storageGateLanguage(): SupportedLanguage {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const loc = require('expo-localization') as { getLocales?: () => Array<{ languageCode?: string | null }> };
    return resolveAppLanguage(loc.getLocales?.()[0]?.languageCode ?? 'en');
  } catch {
    return 'en';
  }
}

/** Text a user may choose to share from "Report a problem": the error code and app version only, no personal data. */
export function storageProblemReport(appVersion: string | undefined): string {
  const { mode, error } = secureStorageStatus();
  const code = (/SECURE_[A-Z_]+|sqlcipher missing/.exec(error)?.[0] ?? 'unknown');
  return `SmartPath storage problem\nmode: ${mode}\ncode: ${code}\napp: ${appVersion ?? 'unknown'}`;
}
