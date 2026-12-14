import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';

export const MAX_MEDICINES = 30;
export const MAX_HEALTH_LOGS = 60;

export interface MedicineReminder {
  id: string;
  name: string;
  dose: string;
  /** 24-hour clock strings formatted as "HH:MM", e.g. ["08:00", "20:00"] */
  times: string[];
  /** Optional weekday numbers 0 (Sun) - 6 (Sat); empty/undefined means every day */
  daysOfWeek?: number[];
  enabled: boolean;
  createdAt: number;
}

export interface HealthLogEntry {
  id: string;
  kind: 'water' | 'medicine_taken' | 'medicine_skipped' | 'medicine_snoozed';
  label: string;
  timestamp: number;
}

export interface MedicalCardPrivacy {
  showMedicalNotes: boolean;
  showHotelRoom: boolean;
  showGpsOnCard: boolean;
}

interface HealthState {
  waterReminderEnabled: boolean;
  waterIntervalMin: number;
  lastWaterDrinkAt: number | null;
  medicines: MedicineReminder[];
  logs: HealthLogEntry[];
  cardPrivacy: MedicalCardPrivacy;

  setWaterReminderEnabled: (enabled: boolean) => void;
  setWaterIntervalMin: (minutes: number) => void;
  recordWaterDrink: (now?: number) => void;

  addMedicine: (med: Omit<MedicineReminder, 'id' | 'createdAt'>) => { ok: boolean; reason?: 'limit_reached' | 'invalid' };
  toggleMedicineEnabled: (id: string) => void;
  removeMedicine: (id: string) => void;
  logMedicineAction: (id: string, action: 'taken' | 'skipped' | 'snoozed', now?: number) => void;

  setCardPrivacy: (patch: Partial<MedicalCardPrivacy>) => void;
}

function clampInterval(min: number): number {
  if (!Number.isFinite(min)) return 30;
  return Math.max(15, Math.min(180, Math.round(min)));
}

function appendLog(logs: HealthLogEntry[], entry: HealthLogEntry): HealthLogEntry[] {
  return [entry, ...logs].slice(0, MAX_HEALTH_LOGS);
}

export const useHealthStore = create<HealthState>()(
  persist(
    (set, get) => ({
      waterReminderEnabled: false,
      waterIntervalMin: 30,
      lastWaterDrinkAt: null,
      medicines: [],
      logs: [],
      cardPrivacy: {
        showMedicalNotes: true,
        showHotelRoom: true,
        showGpsOnCard: false, // Privacy default: never expose live GPS on lock-screen card unless user opts in
      },

      setWaterReminderEnabled: (waterReminderEnabled) => set({ waterReminderEnabled }),

      setWaterIntervalMin: (minutes) => set({ waterIntervalMin: clampInterval(minutes) }),

      recordWaterDrink: (now = Date.now()) =>
        set((s) => ({
          lastWaterDrinkAt: now,
          logs: appendLog(s.logs, {
            id: `water-${now}`,
            kind: 'water',
            label: 'Water',
            timestamp: now,
          }),
        })),

      addMedicine: (med) => {
        const cleanName = med.name.trim();
        const cleanTimes = Array.from(
          new Set(
            med.times
              .map((t) => t.trim())
              .filter((t) => /^([01]\d|2[0-3]):([0-5]\d)$/.test(t))
          )
        ).sort();

        if (!cleanName || cleanTimes.length === 0) {
          return { ok: false, reason: 'invalid' };
        }
        if (get().medicines.length >= MAX_MEDICINES) {
          return { ok: false, reason: 'limit_reached' };
        }

        const now = Date.now();
        const created: MedicineReminder = {
          id: `med-${now}-${Math.random().toString(36).slice(2, 6)}`,
          name: cleanName,
          dose: med.dose.trim(),
          times: cleanTimes,
          daysOfWeek: med.daysOfWeek && med.daysOfWeek.length > 0 ? Array.from(new Set(med.daysOfWeek)).sort() : undefined,
          enabled: med.enabled,
          createdAt: now,
        };

        set((s) => ({
          medicines: [created, ...s.medicines].slice(0, MAX_MEDICINES),
        }));
        return { ok: true };
      },

      toggleMedicineEnabled: (id) =>
        set((s) => ({
          medicines: s.medicines.map((m) => (m.id === id ? { ...m, enabled: !m.enabled } : m)),
        })),

      removeMedicine: (id) =>
        set((s) => ({
          medicines: s.medicines.filter((m) => m.id !== id),
        })),

      logMedicineAction: (id, action, now = Date.now()) =>
        set((s) => {
          const med = s.medicines.find((m) => m.id === id);
          if (!med) return s;
          const kind =
            action === 'taken'
              ? 'medicine_taken'
              : action === 'skipped'
                ? 'medicine_skipped'
                : 'medicine_snoozed';
          return {
            logs: appendLog(s.logs, {
              id: `${kind}-${id}-${now}`,
              kind,
              label: med.dose ? `${med.name} (${med.dose})` : med.name,
              timestamp: now,
            }),
          };
        }),

      setCardPrivacy: (patch) =>
        set((s) => ({
          cardPrivacy: { ...s.cardPrivacy, ...patch },
        })),
    }),
    {
      name: 'umrah-health-store-v1',
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({
        waterReminderEnabled: s.waterReminderEnabled,
        waterIntervalMin: s.waterIntervalMin,
        lastWaterDrinkAt: s.lastWaterDrinkAt,
        medicines: s.medicines,
        logs: s.logs,
        cardPrivacy: s.cardPrivacy,
      }),
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useHealthStore);
