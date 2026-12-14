import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';

interface ElderlySettingsState {
  voiceGuidanceEnabled: boolean;
  setVoiceGuidanceEnabled: (enabled: boolean) => void;
}

export const useElderlySettingsStore = create<ElderlySettingsState>()(
  persist(
    (set) => ({
      voiceGuidanceEnabled: false,
      setVoiceGuidanceEnabled: (enabled) => set({ voiceGuidanceEnabled: enabled }),
    }),
    {
      name: 'umrah_offline_elderly_settings_v1',
      storage: createJSONStorage(() => persistStateStorage),
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useElderlySettingsStore);
