/** v11.2.0 Umrah timer store — persisted (timestamps only), wired to the existing Tawaf / Sa'i lap counter. */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from '@/store/persistStorage';
import { useRitualStore } from '@/store/useRitualStore';
import {
  UMRAH_HISTORY_MAX,
  advance,
  finish,
  pause,
  recordLap,
  restoreSession,
  resume,
  startSession,
  undoLap,
  type UmrahSession,
} from './umrahTimerMachine';

interface UmrahTimerState {
  active: UmrahSession | null;
  history: UmrahSession[];
  /** opt-in: post "Name: Tawaf · 42:10" to the group when the phase changes */
  shareWithGroup: boolean;
  /** the last finished session (summary card) until dismissed */
  lastFinishedId: string | null;
  start: () => void;
  pause: () => void;
  resume: () => void;
  next: () => void;
  finish: () => void;
  cancel: () => void;
  dismissSummary: () => void;
  setShareWithGroup: (v: boolean) => void;
  lap: (kind: 'tawaf' | 'sai', delta: 1 | -1) => void;
}

function archive(history: UmrahSession[], s: UmrahSession): UmrahSession[] {
  return [s, ...history.filter((h) => h.id !== s.id)].slice(0, UMRAH_HISTORY_MAX);
}

export const useUmrahTimerStore = create<UmrahTimerState>()(
  persist(
    (set, get) => ({
      active: null,
      history: [],
      shareWithGroup: false,
      lastFinishedId: null,
      start: () => {
        if (get().active) return;
        set({ active: startSession(Date.now()), lastFinishedId: null });
      },
      pause: () => set((s) => (s.active ? { active: pause(s.active, Date.now()) } : s)),
      resume: () => set((s) => (s.active ? { active: resume(s.active, Date.now()) } : s)),
      next: () =>
        set((s) => {
          if (!s.active) return s;
          const n = advance(s.active, Date.now());
          return n.phase === 'done' ? { active: null, history: archive(s.history, n), lastFinishedId: n.id } : { active: n };
        }),
      finish: () =>
        set((s) => {
          if (!s.active) return s;
          const n = finish(s.active, Date.now());
          return { active: null, history: archive(s.history, n), lastFinishedId: n.id };
        }),
      // Cancel keeps the time so far in history (nothing the user recorded is silently thrown away).
      cancel: () =>
        set((s) => {
          if (!s.active) return s;
          const n = finish(s.active, Date.now());
          return { active: null, history: archive(s.history, n), lastFinishedId: null };
        }),
      dismissSummary: () => set({ lastFinishedId: null }),
      setShareWithGroup: (shareWithGroup) => set({ shareWithGroup }),
      lap: (kind, delta) =>
        set((s) => {
          if (!s.active) return s;
          const n = delta > 0 ? recordLap(s.active, kind, Date.now()) : undoLap(s.active, kind);
          return n === s.active ? s : { active: n };
        }),
    }),
    {
      name: 'umrah-timer-v11-2',
      storage: createJSONStorage(() => persistStateStorage),
      version: 1,
      partialize: (s) => ({ active: s.active, history: s.history, shareWithGroup: s.shareWithGroup, lastFinishedId: s.lastFinishedId }),
      merge: (persisted, current) => {
        const p = (persisted ?? {}) as Partial<UmrahTimerState>;
        const now = Date.now();
        const restored = restoreSession(p.active, now);
        const history = (Array.isArray(p.history) ? p.history : []).map((h) => restoreSession(h, now)).filter((h): h is UmrahSession => !!h);
        if (restored && restored.phase === 'done') {
          return { ...current, active: null, history: archive(history, restored), shareWithGroup: p.shareWithGroup === true, lastFinishedId: null };
        }
        return { ...current, active: restored, history, shareWithGroup: p.shareWithGroup === true, lastFinishedId: p.lastFinishedId ?? null };
      },
    },
  ),
);

/** Auto splits from the existing lap counter (Tawaf tab, elderly mode, volume keys all go through useRitualStore). */
let wired = false;
export function wireUmrahTimerToLapCounter(): void {
  if (wired) return;
  wired = true;
  let prev = { t: useRitualStore.getState().tawafLap, s: useRitualStore.getState().saiLap };
  useRitualStore.subscribe((st) => {
    const t = st.tawafLap;
    const s = st.saiLap;
    if (t !== prev.t) {
      const delta = t > prev.t ? 1 : -1;
      if (!(delta < 0 && t === 0 && prev.t > 1)) useUmrahTimerStore.getState().lap('tawaf', delta); // a reset is not an undo
    }
    if (s !== prev.s) {
      const delta = s > prev.s ? 1 : -1;
      if (!(delta < 0 && s === 0 && prev.s > 1)) useUmrahTimerStore.getState().lap('sai', delta);
    }
    prev = { t, s };
  });
}
wireUmrahTimerToLapCounter();

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useUmrahTimerStore);
