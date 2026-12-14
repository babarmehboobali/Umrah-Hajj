/** v11.2.0: remembers the last radar zoom (null = auto-fit). */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';
import { clampRange } from './radarZoom';

interface RadarZoomState {
  /** null = auto-fit to the group */
  rangeM: number | null;
  setRange: (m: number | null) => void;
}

export const useRadarZoomStore = create<RadarZoomState>()(
  persist(
    (set) => ({
      rangeM: null,
      setRange: (m) => set({ rangeM: m === null ? null : clampRange(m) }),
    }),
    { name: 'umrah-radar-zoom-v11-2', storage: createJSONStorage(() => persistStateStorage) },
  ),
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useRadarZoomStore);
