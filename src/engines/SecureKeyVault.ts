import * as SecureStore from 'expo-secure-store';

const LEGACY_GROUP_KEY_SLOT = 'umrah_mesh_aes256_key_v8';
const GROUP_KEY_PREFIX = 'umrah_mesh_aes256_key_v10_group_';

/** A5: the Keystore slot of one group's key (the identity restore journal writes it with a read-back). */
export function groupKeySlot(groupId: string): string {
  return slotForGroup(groupId);
}

function slotForGroup(groupId: string): string {
  const safe = groupId.replace(/[^a-zA-Z0-9._-]/g, '_');
  return `${GROUP_KEY_PREFIX}${safe}`;
}

export const secureKeyVault = {
  async saveGroupKey(k: string, groupId?: string): Promise<void> {
    try {
      const opts = { keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK };
      if (groupId) {
        await SecureStore.setItemAsync(slotForGroup(groupId), k, opts);
      }
      await SecureStore.setItemAsync(LEGACY_GROUP_KEY_SLOT, k, opts);
    } catch {}
  },

  /**
   * The group's own key slot. A5 r6 correction (Codex A5-VAULT-LEGACY / GROUP-01): the shared legacy single slot holds
   * the last key saved for ANY group, so it is migrated into this group's named slot only when it IS this group's own
   * recorded key (`recordKey`, the key in the group record). Otherwise nothing is copied and null is returned (the
   * caller keeps the group record's key); the legacy slot itself is never changed or removed (unproven historical
   * material stays inactive, never activated for another group).
   */
  async loadGroupKey(groupId?: string, recordKey?: string | null): Promise<string | null> {
    try {
      if (groupId) {
        const perGroup = await SecureStore.getItemAsync(slotForGroup(groupId));
        if (perGroup) return perGroup;
        // Migrate the legacy single-slot key to this group on first access, only when it is provably this group's key.
        const legacy = await SecureStore.getItemAsync(LEGACY_GROUP_KEY_SLOT);
        if (legacy && typeof recordKey === 'string' && recordKey !== '' && legacy === recordKey) {
          await SecureStore.setItemAsync(slotForGroup(groupId), legacy, {
            keychainAccessible: SecureStore.AFTER_FIRST_UNLOCK,
          });
          return legacy;
        }
        return null;
      }
      return await SecureStore.getItemAsync(LEGACY_GROUP_KEY_SLOT);
    } catch {
      return null;
    }
  },

  /**
   * A5 (backup): the group key, or null when none is stored. Unlike loadGroupKey, a read error is an error (a backup
   * never silently omits a key) and nothing is written (no legacy-slot migration during a backup).
   * A5 fix r4 (map 1.1): only this group's own slot. The shared legacy slot holds the last key saved for ANY group, so
   * it never binds a key to this group in a backup (the group record carries the group's own key).
   */
  async loadGroupKeyStrict(groupId: string): Promise<string | null> {
    return (await SecureStore.getItemAsync(slotForGroup(groupId))) || null;
  },

  async clearGroupKey(groupId?: string): Promise<void> {
    try {
      if (groupId) {
        await SecureStore.deleteItemAsync(slotForGroup(groupId));
      } else {
        await SecureStore.deleteItemAsync(LEGACY_GROUP_KEY_SLOT);
      }
    } catch {}
  },
};
