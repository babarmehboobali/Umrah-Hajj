/** RN adapters for DtnPersistence (kept separate so the logic stays pure and testable). */
import { secureGetItem, secureRemoveItem, secureSetItem } from '@/store/secureKv';
import * as SecureStore from 'expo-secure-store';
import { DtnPersistence, type KvStore } from './DtnPersistence';

// 1.3.0 / 11.8.0: the store-and-forward cache lives in the SQLCipher-encrypted DB (migrated from AsyncStorage).
const asyncStore: KvStore = {
  getItem: (k) => secureGetItem(k),
  setItem: (k, v) => secureSetItem(k, v),
  removeItem: (k) => secureRemoveItem(k),
};

const secureStore: KvStore = {
  getItem: (k) => SecureStore.getItemAsync(k),
  setItem: (k, v) => SecureStore.setItemAsync(k, v, { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK }),
};

export function createDtnPersistence(): DtnPersistence {
  return new DtnPersistence(asyncStore, secureStore);
}
