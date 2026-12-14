/**
 * ISL fix r2: R2-7, checklist undo never exceeds MAX_CHECKLIST_ITEMS; Undo is disabled with an
 * explanation instead.
 */
import * as fs from 'fs';
import * as path from 'path';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import { MAX_CHECKLIST_ITEMS, removeItemsWithUndo, restoreRemoved, undoFitsLimit, type ChecklistItem } from '@/features/worship/checklistModel';

const ROOT = path.resolve(__dirname, '..');

describe('R2-7: undo respects MAX_CHECKLIST_ITEMS', () => {
  const items = (n: number): ChecklistItem[] =>
    Array.from({ length: n }, (_, i) => ({ id: `i${i}`, text: `i${i}`, done: false, createdAtMs: i, doneAtMs: null }));
  it('model: a restore that would exceed the limit is refused and reported', () => {
    const full = items(MAX_CHECKLIST_ITEMS);
    const r = removeItemsWithUndo(full, (i) => i.id === 'i0', 'remove');
    const refilled = [...r.list, { id: 'new', text: 'new', done: false, createdAtMs: 1, doneAtMs: null }];
    expect(undoFitsLimit(refilled, r.undo!)).toBe(false);
    expect(restoreRemoved(refilled, r.undo!)).toHaveLength(MAX_CHECKLIST_ITEMS);
    expect(undoFitsLimit(r.list, r.undo!)).toBe(true);
    expect(restoreRemoved(r.list, r.undo!)).toHaveLength(MAX_CHECKLIST_ITEMS);
  });
  it('store: the snapshot is kept when refused, so the user can make room and then undo', () => {
    useWorshipToolsStore.setState({ checklist: items(MAX_CHECKLIST_ITEMS - 2), checklistUndo: null });
    const st = useWorshipToolsStore.getState();
    st.toggleChecklist('i0', 1);
    st.toggleChecklist('i1', 2);
    useWorshipToolsStore.getState().clearCompletedChecklist();
    useWorshipToolsStore.getState().addChecklist('x', 10);
    useWorshipToolsStore.getState().addChecklist('y', 11);
    useWorshipToolsStore.getState().addChecklist('z', 12);
    expect(useWorshipToolsStore.getState().checklist).toHaveLength(MAX_CHECKLIST_ITEMS - 1);
    useWorshipToolsStore.getState().undoChecklistRemoval();
    expect(useWorshipToolsStore.getState().checklist).toHaveLength(MAX_CHECKLIST_ITEMS - 1);
    expect(useWorshipToolsStore.getState().checklistUndo).not.toBeNull();
  });
  it('screen: Undo is disabled with a visible and announced reason', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/(modals)/checklist.tsx'), 'utf8');
    expect(src).toMatch(/disabled=\{undoBlocked\}/);
    expect(src).toMatch(/accessibilityState=\{\{ disabled: undoBlocked \}\}/);
    // ISL fix r4 (function D2): the reason is checklistUndoBlockedMessage (checklistUndoFull filled with the count),
    // shown in the bar, used as the hint and announced.
    expect(src).toMatch(/checklistUndoBlockedMessage\(checklist, checklistUndo, language\)/);
    // ISL fix r5 (F-R5-F1): announced through checklistAnnouncement (keyed on the removal counter and Undo state), which
    // includes the blocked message (behaviour: __tests__/islFixR5ChecklistAnnouncements.test.ts C4).
    expect(src).toMatch(/checklistAnnouncement\(a11y\.current, next, checklistLastRemoved \?\? null, language\)/);
    expect(src).toMatch(/announceForAccessibility\(message\)/);
    expect(src).toMatch(/accessibilityHint=\{blockedMessage \?\? undefined\}/);
  });
});
