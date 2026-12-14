import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';
import { DEFAULT_PARTICIPATION, sanitizeSettings, type ParticipationSettings } from './core/participation';
import type { NodeStats } from './core/node';

/**
 * The user's participation choices (and nothing else). Stored with the app's normal preferences; no key material.
 * A stored value is always passed through sanitizeSettings, so a damaged or tampered store can only switch things off.
 */
interface UmeshState {
  participation: ParticipationSettings;
  stats: NodeStats | null;
  setParticipation: (next: Partial<ParticipationSettings>) => void;
  stopNow: () => void;
  setStats: (stats: NodeStats | null) => void;
}

export const useUmeshStore = create<UmeshState>()(
  persist(
    (set, get) => ({
      participation: { ...DEFAULT_PARTICIPATION },
      stats: null,
      setParticipation: (next) => set({ participation: sanitizeSettings({ ...get().participation, ...next }) }),
      stopNow: () => set({ participation: sanitizeSettings({ ...get().participation, stopped: true }) }),
      setStats: (stats) => set({ stats }),
    }),
    {
      name: 'umesh-participation-v1',
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({ participation: s.participation }),
      merge: (persisted, current) => ({ ...current, participation: sanitizeSettings((persisted as { participation?: unknown } | null)?.participation) }),
    },
  ),
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useUmeshStore);
