import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';
import { DEFAULT_PLATINUM_PACKS } from '@/engines/OfflinePackManager';
import type { OfflinePack, PermitDocument } from '@/types';
import { normalizeTier, type EntitlementTier } from '@/billing/entitlements';

export type { EntitlementTier };

const MAX_VAULT_PERMITS = 100;

interface VaultState {
  vaultLocked: boolean;
  entitlement: EntitlementTier;
  permits: PermitDocument[];
  packs: OfflinePack[];
  setVaultLocked: (locked: boolean) => void;
  setEntitlement: (tier: EntitlementTier) => void;
  addPermit: (doc: PermitDocument) => void;
  removePermit: (id: string) => void;
  /** v11.1: a v11.0 plain vault file was re-saved encrypted (migrate on read). */
  updatePermitFileUri: (id: string, fileUri: string) => void;
  updatePack: (id: string, patch: Partial<OfflinePack>) => void;
}

export const useVaultStore = create<VaultState>()(
  persist(
    (set) => ({
      vaultLocked: true,
      entitlement: 'free',
      permits: [],
      packs: DEFAULT_PLATINUM_PACKS,
      setVaultLocked: (vaultLocked) => set({ vaultLocked }),
      setEntitlement: (entitlement) => set({ entitlement: normalizeTier(entitlement) }),
      addPermit: (doc) =>
        set((s) => ({
          permits: [doc, ...s.permits].slice(0, MAX_VAULT_PERMITS),
        })),
      removePermit: (id) =>
        set((s) => ({
          permits: s.permits.filter((p) => p.id !== id),
        })),
      updatePermitFileUri: (id, fileUri) =>
        set((s) => ({
          permits: s.permits.map((p) => (p.id === id ? { ...p, fileUri } : p)),
        })),
      updatePack: (id, patch) =>
        set((s) => ({
          packs: s.packs.map((p) => (p.id === id ? { ...p, ...patch } : p)),
        })),
    }),
    {
      name: 'umrah-vault-store-v9',
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({ entitlement: s.entitlement, permits: s.permits }),
      // v10.1: tiers saved by v9/v10.0 (Platinum, Pro, Family, Mutawwif) become ad-free tiers.
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<VaultState>;
        return { ...current, ...p, entitlement: normalizeTier(p.entitlement) };
      },
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useVaultStore);
