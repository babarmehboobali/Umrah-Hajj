import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';
import {
  NusukPermit,
  NusukPermitType,
  scheduleNusukLocalNotifications,
  cancelScheduledNotificationIds,
} from '@/engines/TimingsEngine';

export const MAX_NUSUK_PERMITS = 20;

interface TimingsState {
  adhanReminderEnabled: boolean;
  adhanLeadMinutes: number;
  scheduledAdhanNotifId: string | null;
  permits: NusukPermit[];

  setAdhanReminderEnabled: (enabled: boolean) => void;
  setAdhanLeadMinutes: (minutes: number) => void;
  setScheduledAdhanNotifId: (id: string | null) => void;
  addPermit: (
    input: {
      type: NusukPermitType;
      label: string;
      windowStartMs: number;
      remind2h: boolean;
      remind15m: boolean;
    },
    quietMode: boolean
  ) => Promise<NusukPermit>;
  removePermit: (id: string) => Promise<void>;
}

export const useTimingsStore = create<TimingsState>()(
  persist(
    (set, get) => ({
      adhanReminderEnabled: false,
      adhanLeadMinutes: 10,
      scheduledAdhanNotifId: null,
      permits: [],

      setAdhanReminderEnabled: (enabled) => set({ adhanReminderEnabled: enabled }),
      setAdhanLeadMinutes: (minutes) =>
        set({ adhanLeadMinutes: Math.max(1, Math.min(60, Math.round(minutes))) }),
      setScheduledAdhanNotifId: (id) => set({ scheduledAdhanNotifId: id }),

      addPermit: async (input, quietMode) => {
        const id = `permit_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
        const basePermit: Omit<NusukPermit, 'notificationIds'> = {
          id,
          type: input.type,
          label: input.label.trim(),
          windowStartMs: input.windowStartMs,
          remind2h: input.remind2h,
          remind15m: input.remind15m,
        };

        const notificationIds = await scheduleNusukLocalNotifications(basePermit, quietMode);
        const created: NusukPermit = { ...basePermit, notificationIds };

        const current = get().permits;
        const next = [created, ...current].slice(0, MAX_NUSUK_PERMITS);

        // Cancel notifications on any evicted oldest permit
        if (current.length >= MAX_NUSUK_PERMITS) {
          const evicted = current.slice(MAX_NUSUK_PERMITS - 1);
          for (const old of evicted) {
            await cancelScheduledNotificationIds(old.notificationIds);
          }
        }

        set({ permits: next });
        return created;
      },

      removePermit: async (id) => {
        const existing = get().permits.find((p) => p.id === id);
        if (existing) {
          await cancelScheduledNotificationIds(existing.notificationIds);
        }
        set({ permits: get().permits.filter((p) => p.id !== id) });
      },
    }),
    {
      name: 'umrah_offline_timings_v1',
      storage: createJSONStorage(() => persistStateStorage),
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useTimingsStore);
