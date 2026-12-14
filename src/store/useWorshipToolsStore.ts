/**
 * ISL isolated stage (2026-12-08): persisted settings for the pilgrim worship tools — the personal worship checklist,
 * prayer calculation options (Asr school, Ramadan Isha) and the Hijri day adjustment.
 *
 * Persists through the existing persistStateStorage and registers with the secure boot gate exactly like the other
 * stores (registerPersistedStore); the storage layer itself is not changed. Nothing here is identity, backup,
 * messaging or mesh data. The pure rules live in src/features/worship/*.ts and are unit-tested.
 */
import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';
import type { AsrSchool } from '@/engines/prayerTimesCalc';
import { clampHijriAdjust, type HijriAdjust } from '@/features/worship/worshipPrefs';
import {
  addChecklistItem,
  removeItemsWithUndo,
  restoreRemoved,
  undoFitsLimit,
  toggleChecklistItem,
  type ChecklistItem,
  type ChecklistUndo,
} from '@/features/worship/checklistModel';

export type RamadanIshaMode = 'auto' | 'on' | 'off';

interface WorshipToolsState {
  asrSchool: AsrSchool;
  ramadanIsha: RamadanIshaMode;
  hijriAdjustDays: HijriAdjust;
  checklist: ChecklistItem[];
  /** The last removal, for Undo (fix r1, owner policy (c)). Not persisted. */
  checklistUndo: ChecklistUndo | null;
  /**
   * ISL fix r4 (function D1): earlier removals whose Undo was blocked when "Clear completed" ran, oldest first. Undo
   * restores checklistUndo (the latest removal, the one the bar describes) and then offers the one below. Not persisted.
   */
  checklistUndoEarlier: ChecklistUndo[];
  /** ISL fix r5 (function F-R5-F1): one step per removal, for the screen-reader announcement. Not persisted. */
  checklistRemovalSeq: number;
  /** ISL fix r5: what the latest removal removed (it is not the Undo snapshot while Undo is blocked). Not persisted. */
  checklistLastRemoved: ChecklistUndo | null;
  setAsrSchool: (a: AsrSchool) => void;
  setRamadanIsha: (m: RamadanIshaMode) => void;
  setHijriAdjustDays: (d: number) => void;
  addChecklist: (text: string, nowMs?: number) => void;
  toggleChecklist: (id: string, nowMs?: number) => void;
  removeChecklist: (id: string) => void;
  clearCompletedChecklist: () => void;
  undoChecklistRemoval: () => void;
  dismissChecklistUndo: () => void;
}

/** ISL fix r3 (F-R3-F2): the Undo snapshot after a removal (see removeChecklist). */
function nextUndo(before: readonly ChecklistItem[], current: ChecklistUndo | null, made: ChecklistUndo): ChecklistUndo {
  return current && !undoFitsLimit(before, current) ? current : made;
}

/**
 * ISL fix r4 (function D1): "Clear completed" while Undo is blocked. The cleared batch becomes the Undo the bar shows
 * (it is the latest removal) and the blocked earlier removal is kept below it, so neither is lost silently.
 */
function clearUndo(
  before: readonly ChecklistItem[],
  current: ChecklistUndo | null,
  earlier: readonly ChecklistUndo[],
  made: ChecklistUndo,
): { checklistUndo: ChecklistUndo; checklistUndoEarlier: ChecklistUndo[] } {
  return current && !undoFitsLimit(before, current)
    ? { checklistUndo: made, checklistUndoEarlier: [...earlier, current] }
    : { checklistUndo: made, checklistUndoEarlier: [...earlier] };
}

export const useWorshipToolsStore = create<WorshipToolsState>()(
  persist(
    (set) => ({
      asrSchool: 'standard',
      ramadanIsha: 'auto',
      hijriAdjustDays: 0,
      checklist: [],
      checklistUndo: null,
      checklistUndoEarlier: [],
      checklistRemovalSeq: 0,
      checklistLastRemoved: null,
      setAsrSchool: (asrSchool) => set({ asrSchool }),
      setRamadanIsha: (ramadanIsha) => set({ ramadanIsha }),
      setHijriAdjustDays: (d) => set({ hijriAdjustDays: clampHijriAdjust(d) }),
      addChecklist: (text, nowMs = Date.now()) => set((s) => ({ checklist: addChecklistItem(s.checklist, text, nowMs) })),
      toggleChecklist: (id, nowMs = Date.now()) => set((s) => ({ checklist: toggleChecklistItem(s.checklist, id, nowMs) })),
      // ISL fix r3 (F-R3-F2): while Undo is blocked (the earlier removal no longer fits), a removal is the user making
      // room as the screen advises ("Remove an item first"): it keeps the earlier snapshot, so Undo then restores
      // the ORIGINAL removal. Otherwise the new removal becomes the Undo snapshot, as before.
      removeChecklist: (id) =>
        set((s) => {
          const r = removeItemsWithUndo(s.checklist, (i) => i.id === id, 'remove');
          if (!r.undo) return {};
          const checklistUndo = nextUndo(s.checklist, s.checklistUndo, r.undo);
          return { checklist: r.list, checklistUndo, checklistRemovalSeq: (s.checklistRemovalSeq ?? 0) + 1, checklistLastRemoved: r.undo };
        }),
      clearCompletedChecklist: () =>
        set((s) => {
          const r = removeItemsWithUndo(s.checklist, (i) => i.done, 'clear');
          return r.undo
            ? {
                checklist: r.list,
                ...clearUndo(s.checklist, s.checklistUndo, s.checklistUndoEarlier ?? [], r.undo),
                checklistRemovalSeq: (s.checklistRemovalSeq ?? 0) + 1,
                checklistLastRemoved: r.undo,
              }
            : {};
        }),
      // ISL fix r2 (R2-7): a restore that would exceed MAX_CHECKLIST_ITEMS is refused; the snapshot is kept so the
      // user can make room and still undo (the screen disables Undo and says why).
      // ISL fix r4 (function D1): after a restore, an earlier removal kept below it (see clearUndo) is offered next.
      undoChecklistRemoval: () =>
        set((s) => {
          if (!s.checklistUndo || !undoFitsLimit(s.checklist, s.checklistUndo)) return {};
          const earlier = [...(s.checklistUndoEarlier ?? [])];
          const next = earlier.pop() ?? null;
          return { checklist: restoreRemoved(s.checklist, s.checklistUndo), checklistUndo: next, checklistUndoEarlier: earlier };
        }),
      dismissChecklistUndo: () => set({ checklistUndo: null, checklistUndoEarlier: [] }),
    }),
    {
      name: 'hajj-worship-tools-v1',
      version: 1,
      storage: createJSONStorage(() => persistStateStorage),
      partialize: (s) => ({
        asrSchool: s.asrSchool,
        ramadanIsha: s.ramadanIsha,
        hijriAdjustDays: s.hijriAdjustDays,
        checklist: s.checklist,
      }),
    },
  ),
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useWorshipToolsStore);
