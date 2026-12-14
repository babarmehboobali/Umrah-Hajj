/**
 * B3.3 (review: storage fail-closed must be reachable): the volunteer ledger's backing store. Unlike the zustand
 * persistStateStorage (which swallows every error so the UI keeps running in memory), this passes read and write errors
 * through, so the ledger can fail closed (storage_corrupt on an unreadable key, storage_write_failed on a failed write).
 */
import { secureGetItem, secureSetItem } from '@/store/secureKv';
import type { AsyncKv } from './volunteerLedger';

export const LEDGER_KV: AsyncKv = Object.freeze({
  getItem: (key: string) => secureGetItem(key),
  setItem: (key: string, value: string) => secureSetItem(key, value),
});
