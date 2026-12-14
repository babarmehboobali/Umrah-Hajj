/**
 * ISL fix r1, owner policy (c): deleting a checklist item and "remove completed items" can both be undone. The undo
 * restores the items in their original places. The undo bar is a labelled button announced to screen readers and is
 * not timed out (a timed undo would be missed by slower users).
 */
import * as fs from 'fs';
import * as path from 'path';
import { addChecklistItem, toggleChecklistItem, removeItemsWithUndo, restoreRemoved, checklistUndoMessage } from '@/features/worship/checklistModel';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import { pilgrimToolsStrings, PILGRIM_TOOLS_TABLES } from '@/i18n/pilgrimToolsStrings';

function sample() {
  let l = addChecklistItem([], 'a', 1);
  l = addChecklistItem(l, 'b', 2);
  l = addChecklistItem(l, 'c', 3);
  l = addChecklistItem(l, 'd', 4);
  l = toggleChecklistItem(l, l[1]!.id, 5);
  l = toggleChecklistItem(l, l[3]!.id, 6);
  return l;
}

describe('(c) checklist removal can be undone', () => {
  it('model: remove one, undo restores it in place', () => {
    const l = sample();
    const r = removeItemsWithUndo(l, (i) => i.id === l[2]!.id, 'remove');
    expect(r.list.map((i) => i.text)).toEqual(['a', 'b', 'd']);
    expect(restoreRemoved(r.list, r.undo!)).toEqual(l);
  });

  it('model: clear completed, undo restores both in place', () => {
    const l = sample();
    const r = removeItemsWithUndo(l, (i) => i.done, 'clear');
    expect(r.list.map((i) => i.text)).toEqual(['a', 'c']);
    expect(restoreRemoved(r.list, r.undo!)).toEqual(l);
    expect(removeItemsWithUndo(l, () => false, 'clear').undo).toBeNull();
  });

  it('store: remove and clear keep an undo snapshot; undo restores; a new removal replaces the snapshot', () => {
    const l = sample();
    useWorshipToolsStore.setState({ checklist: l, checklistUndo: null });
    useWorshipToolsStore.getState().removeChecklist(l[0]!.id);
    expect(useWorshipToolsStore.getState().checklist).toHaveLength(3);
    useWorshipToolsStore.getState().undoChecklistRemoval();
    expect(useWorshipToolsStore.getState().checklist).toEqual(l);
    expect(useWorshipToolsStore.getState().checklistUndo).toBeNull();
    useWorshipToolsStore.getState().clearCompletedChecklist();
    expect(useWorshipToolsStore.getState().checklist.map((i) => i.text)).toEqual(['a', 'c']);
    useWorshipToolsStore.getState().undoChecklistRemoval();
    expect(useWorshipToolsStore.getState().checklist).toEqual(l);
  });

  it('the undo snapshot is not persisted', () => {
    const st = useWorshipToolsStore.getState();
    const p = (useWorshipToolsStore.persist.getOptions().partialize as (s: typeof st) => Record<string, unknown>)(st);
    expect(p).not.toHaveProperty('checklistUndo');
  });

  it('message and labels exist in en, ar and ur', () => {
    for (const lang of ['en', 'ar', 'ur'] as const) {
      for (const k of ['checklistRemovedOne', 'checklistRemovedMany', 'checklistUndo', 'checklistUndoA11y'] as const) {
        expect(PILGRIM_TOOLS_TABLES[lang][k]).toBeTruthy();
      }
    }
    const l = sample();
    expect(checklistUndoMessage(removeItemsWithUndo(l, (i) => i.id === l[0]!.id, 'remove').undo!, 'en')).toBe(
      pilgrimToolsStrings('en').checklistRemovedOne.replace('{item}', 'a'),
    );
    expect(checklistUndoMessage(removeItemsWithUndo(l, (i) => i.done, 'clear').undo!, 'en')).toBe(
      pilgrimToolsStrings('en').checklistRemovedMany.replace('{count}', '2'),
    );
  });

  it('the screen shows an accessible undo button and announces the removal, without a timeout', () => {
    const src = fs.readFileSync(path.join(__dirname, '..', 'app', '(modals)', 'checklist.tsx'), 'utf8');
    expect(src).toMatch(/undoChecklistRemoval/);
    expect(src).toMatch(/accessibilityLabel=\{s\.checklistUndoA11y\}/);
    expect(src).toMatch(/announceForAccessibility/);
    expect(src).not.toMatch(/setTimeout/);
  });
});
