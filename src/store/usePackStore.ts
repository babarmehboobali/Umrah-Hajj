import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';

export interface InstalledPack {
  id: string;
  version: string;
  path: string;
  sizeBytes: number;
  sha256: string;
  installedMs: number;
}

/** v10.2 Pack Store state: installed packs, paused downloads (resumable), Wi-Fi-only rule. */
interface PackState {
  wifiOnly: boolean;
  installed: Record<string, InstalledPack>;
  paused: Record<string, { version: string; resumeData: string }>;
  setWifiOnly: (v: boolean) => void;
  markInstalled: (p: InstalledPack) => void;
  remove: (id: string) => void;
  setPaused: (id: string, v: { version: string; resumeData: string } | null) => void;
}

export const usePackStore = create<PackState>()(
  persist(
    (set) => ({
      wifiOnly: true,
      installed: {},
      paused: {},
      setWifiOnly: (wifiOnly) => set({ wifiOnly }),
      markInstalled: (p) => set((s) => {
        const paused = { ...s.paused };
        delete paused[p.id];
        return { installed: { ...s.installed, [p.id]: p }, paused };
      }),
      remove: (id) => set((s) => {
        const installed = { ...s.installed };
        delete installed[id];
        const paused = { ...s.paused };
        delete paused[id];
        return { installed, paused };
      }),
      setPaused: (id, v) => set((s) => {
        const paused = { ...s.paused };
        if (v) paused[id] = v;
        else delete paused[id];
        return { paused };
      }),
    }),
    { name: 'umrah-packs-v10_2', storage: createJSONStorage(() => persistStateStorage) },
  ),
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(usePackStore);
