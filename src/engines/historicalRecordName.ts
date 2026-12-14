/**
 * A5 r6 deepfix (owner authorization 2026-12-08, architectural risk 6: historical-key naming collisions). Records that
 * keep replaced or historical identity evidence (replaced markers, replaced key material, historical keys, quarantined
 * group keys) used a millisecond timestamp as their only distinguishing part, so two actions in one millisecond wrote
 * the same name and the second overwrote the first. Names now carry the timestamp (readable order) and 64 random bits,
 * and every writer checks that the name is still free before writing (a record is never overwritten).
 */
import * as Crypto from 'expo-crypto';

/** `<base36 ms>_<16 hex>`: unique per call (64 random bits), safe for Keystore, AsyncStorage and the encrypted store. */
export function uniqueRecordStamp(): string {
  const rand = Array.from(Crypto.getRandomBytes(8), (b) => b.toString(16).padStart(2, '0')).join('');
  return `${Date.now().toString(36)}_${rand}`;
}

/**
 * Keeps `value` under a new name `<prefix><stamp>` that holds nothing yet, then reads it back. Never overwrites an
 * existing record: a taken name is skipped (a fresh one is drawn); throws when the value did not land.
 */
export async function keepUnderNewRecordName(
  prefix: string,
  value: string,
  get: (name: string) => Promise<string | null>,
  set: (name: string, value: string) => Promise<void>,
): Promise<string> {
  for (let attempt = 0; attempt < 4; attempt++) {
    const name = `${prefix}${uniqueRecordStamp()}`;
    if ((await get(name)) !== null) continue;
    await set(name, value);
    if ((await get(name)) !== value) throw new Error('HISTORICAL_RECORD_NOT_KEPT');
    return name;
  }
  throw new Error('HISTORICAL_RECORD_NAME_UNAVAILABLE');
}
