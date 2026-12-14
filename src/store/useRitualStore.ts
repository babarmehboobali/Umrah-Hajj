import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';
import type { RitualPhase } from '@/types';
import {
  addJamaratPebble,
  addRound,
  createEmptyJamaratLedger,
  totalJamaratPebbles,
  undoJamaratPebble,
  undoRound,
  type JamaratLedger,
  type JamaratPillar,
  type JamaratStoningDay,
  type JamaratTarget,
} from '@/engines/ritualCounter';
import { makeHajjTaskKey, type HajjDayNumber } from '@/engines/HajjEngine';
import { isDuplicateTap } from '@/features/worship/ritualCounterModel';

interface RitualState {
  phase: RitualPhase;
  tawafLap: number;
  saiLap: number;
  hajjDay: HajjDayNumber;
  completedHajjTasks: Record<string, boolean>;
  jamaratLedger: JamaratLedger;
  jamaratPebblesThrown: number;
  jamaratTarget: JamaratTarget;
  pocketMode: boolean;
  whisperAudio: boolean;
  sensorActive: boolean;
  lapProgressPct: number;
  stepCount: number;
  headingDeg: number;
  hydrationNudgeDue: boolean;
  /** Time of the last manual tap (persisted; shown on screen). */
  tawafLastTapAtMs: number | null;
  saiLastTapAtMs: number | null;
  /** Sensor-proposed laps not yet confirmed by the user (advisory only; not persisted). */
  sensorEstimateLaps: number;
  recordSensorLap: () => void;
  /**
   * "Use estimate": adds one round from the pending sensor estimate. ISL fix r2 (R2-6): the same duplicate-tap guard
   * as a manual tap; returns false (and changes nothing) for a duplicate tap or when no estimate is pending.
   */
  applySensorEstimate: (ritual: 'tawaf' | 'sai', nowMs?: number) => boolean;
  setPhase: (phase: RitualPhase) => void;
  setHajjDay: (day: HajjDayNumber) => void;
  toggleHajjTask: (day: HajjDayNumber, taskIndex: number) => void;
  resetHajjDayTasks: (day: HajjDayNumber) => void;
  throwJamaratPebble: (day?: JamaratStoningDay, pillar?: JamaratPillar) => void;
  undoJamaratPebbleAction: (day: JamaratStoningDay, pillar: JamaratPillar) => void;
  setJamaratTarget: (t: JamaratTarget) => void;
  resetJamarat: () => void;
  /** Adds one manual round. Returns false (and changes nothing) for a duplicate tap within DUPLICATE_TAP_MS. */
  incrementTawafLap: (nowMs?: number) => boolean;
  decrementTawafLap: () => void;
  /** Adds one manual length. Returns false (and changes nothing) for a duplicate tap within DUPLICATE_TAP_MS. */
  incrementSaiLap: (nowMs?: number) => boolean;
  decrementSaiLap: () => void;
  resetTawafCount: () => void;
  resetSaiCount: () => void;
  togglePocketMode: () => void;
  toggleWhisperAudio: () => void;
  setSensorActive: (active: boolean) => void;
  updateSensorTelemetry: (data: { lapProgressPct: number; stepCount: number; headingDeg: number; hydrationNudgeDue: boolean }) => void;
  dismissHydrationNudge: () => void;
  resetRitual: () => void;
}

export const useRitualStore = create<RitualState>()(
  persist(
    (set, get) => ({
      phase: 'tawaf',
      tawafLap: 0,
      saiLap: 0,
      hajjDay: 8,
      completedHajjTasks: {},
      jamaratLedger: createEmptyJamaratLedger(),
      jamaratPebblesThrown: 0,
      jamaratTarget: 49,
      pocketMode: true,
      whisperAudio: true,
      sensorActive: false,
      lapProgressPct: 0,
      stepCount: 0,
      headingDeg: 0,
      hydrationNudgeDue: false,
      tawafLastTapAtMs: null,
      saiLastTapAtMs: null,
      sensorEstimateLaps: 0,
      // Manual-first: a sensor-detected lap is only a proposal; the count changes when the user confirms it.
      recordSensorLap: () => set((s) => ({ sensorEstimateLaps: Math.min(7, s.sensorEstimateLaps + 1) })),
      applySensorEstimate: (ritual, nowMs = Date.now()) => {
        const s0 = get();
        if (s0.sensorEstimateLaps <= 0) return false;
        if (isDuplicateTap(ritual === 'sai' ? s0.saiLastTapAtMs : s0.tawafLastTapAtMs, nowMs)) return false;
        set((s) => {
          const pending = s.sensorEstimateLaps - 1;
          if (ritual === 'sai') {
            const r = addRound(s.saiLap);
            return r.completed
              ? { saiLap: 7, phase: 'halq_taqsir', lapProgressPct: 100, saiLastTapAtMs: nowMs, sensorEstimateLaps: pending }
              : { saiLap: r.value, lapProgressPct: 0, saiLastTapAtMs: nowMs, sensorEstimateLaps: pending };
          }
          const r = addRound(s.tawafLap);
          return r.completed
            ? { tawafLap: 7, phase: 'maqam_ibrahim', lapProgressPct: 100, tawafLastTapAtMs: nowMs, sensorEstimateLaps: pending }
            : { tawafLap: r.value, lapProgressPct: 0, tawafLastTapAtMs: nowMs, sensorEstimateLaps: pending };
        });
        return true;
      },
      setPhase: (phase) => set({ phase }),
      setHajjDay: (hajjDay) => set({ hajjDay }),
      toggleHajjTask: (day, taskIndex) =>
        set((s) => {
          const key = makeHajjTaskKey(day, taskIndex);
          const next = { ...s.completedHajjTasks };
          if (next[key]) {
            delete next[key];
          } else {
            next[key] = true;
          }
          return { completedHajjTasks: next };
        }),
      resetHajjDayTasks: (day) =>
        set((s) => {
          const next: Record<string, boolean> = {};
          const prefix = `d${day}_`;
          for (const [k, v] of Object.entries(s.completedHajjTasks)) {
            if (!k.startsWith(prefix)) next[k] = v;
          }
          return { completedHajjTasks: next };
        }),
      throwJamaratPebble: (day = 10, pillar = 'aqabah') =>
        set((s) => {
          const nextLedger = addJamaratPebble(s.jamaratLedger, day, pillar, s.jamaratTarget);
          const total = totalJamaratPebbles(nextLedger, s.jamaratTarget);
          return { jamaratLedger: nextLedger, jamaratPebblesThrown: total };
        }),
      undoJamaratPebbleAction: (day, pillar) =>
        set((s) => {
          const nextLedger = undoJamaratPebble(s.jamaratLedger, day, pillar);
          const total = totalJamaratPebbles(nextLedger, s.jamaratTarget);
          return { jamaratLedger: nextLedger, jamaratPebblesThrown: total };
        }),
      setJamaratTarget: (jamaratTarget) =>
        set((s) => {
          const nextLedger =
            jamaratTarget === 49
              ? { ...s.jamaratLedger, 13: { sughra: 0, wusta: 0, aqabah: 0 } }
              : s.jamaratLedger;
          return {
            jamaratTarget,
            jamaratLedger: nextLedger,
            jamaratPebblesThrown: totalJamaratPebbles(nextLedger, jamaratTarget),
          };
        }),
      resetJamarat: () =>
        set({
          jamaratLedger: createEmptyJamaratLedger(),
          jamaratPebblesThrown: 0,
        }),
      // ISL fix r1 (D6): the duplicate-tap guard is here, so every caller (Tawaf screen, elderly-mode overlay, any
      // future screen) is guarded.
      incrementTawafLap: (nowMs = Date.now()) => {
        if (isDuplicateTap(get().tawafLastTapAtMs, nowMs)) return false;
        set((s) => {
          const r = addRound(s.tawafLap);
          return r.completed
            ? { tawafLap: 7, phase: 'maqam_ibrahim', lapProgressPct: 100, tawafLastTapAtMs: nowMs, sensorEstimateLaps: 0 }
            : { tawafLap: r.value, lapProgressPct: 0, tawafLastTapAtMs: nowMs, sensorEstimateLaps: 0 };
        });
        return true;
      },
      // v10.2: "−1 / Undo last round" — never below 0 (also used by elderly mode).
      decrementTawafLap: () => set((s) => ({ tawafLap: undoRound(s.tawafLap), lapProgressPct: 0 })),
      incrementSaiLap: (nowMs = Date.now()) => {
        if (isDuplicateTap(get().saiLastTapAtMs, nowMs)) return false;
        set((s) => {
          const r = addRound(s.saiLap);
          return r.completed
            ? { saiLap: 7, phase: 'halq_taqsir', lapProgressPct: 100, saiLastTapAtMs: nowMs, sensorEstimateLaps: 0 }
            : { saiLap: r.value, lapProgressPct: 0, saiLastTapAtMs: nowMs, sensorEstimateLaps: 0 };
        });
        return true;
      },
      decrementSaiLap: () => set((s) => ({ saiLap: undoRound(s.saiLap), lapProgressPct: 0 })),
      resetTawafCount: () => set({ tawafLap: 0, lapProgressPct: 0, tawafLastTapAtMs: null, sensorEstimateLaps: 0 }),
      resetSaiCount: () => set({ saiLap: 0, lapProgressPct: 0, saiLastTapAtMs: null, sensorEstimateLaps: 0 }),
      togglePocketMode: () => set((s) => ({ pocketMode: !s.pocketMode })),
      toggleWhisperAudio: () => set((s) => ({ whisperAudio: !s.whisperAudio })),
      setSensorActive: (sensorActive) => set({ sensorActive }),
      updateSensorTelemetry: (data) => set(data),
      dismissHydrationNudge: () => set({ hydrationNudgeDue: false }),
      resetRitual: () =>
        set({ phase: 'ihram_miqat', tawafLap: 0, saiLap: 0, lapProgressPct: 0, stepCount: 0, hydrationNudgeDue: false, tawafLastTapAtMs: null, saiLastTapAtMs: null, sensorEstimateLaps: 0 }),
    }),
    {
      name: 'umrah-ritual-store-v8',
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({
        phase: s.phase,
        tawafLap: s.tawafLap,
        saiLap: s.saiLap,
        tawafLastTapAtMs: s.tawafLastTapAtMs,
        saiLastTapAtMs: s.saiLastTapAtMs,
        hajjDay: s.hajjDay,
        completedHajjTasks: s.completedHajjTasks,
        jamaratLedger: s.jamaratLedger,
        jamaratPebblesThrown: s.jamaratPebblesThrown,
        jamaratTarget: s.jamaratTarget,
        pocketMode: s.pocketMode,
        whisperAudio: s.whisperAudio,
      }),
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useRitualStore);
