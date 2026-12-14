/**
 * ISL fix r4 (function D1, D2): promoted from review-r4/function/probes/probeR4UndoMessage.test.ts.txt.
 *
 * D2: the blocked-Undo message must be true: it may not claim the list is full when it is not, and it states how many
 * items to remove (en/ar/ur; the same text is shown, used as the button hint and announced).
 * D1: "Clear completed" while Undo is blocked must not lose the cleared items silently; the bar describes the latest
 * removal and Undo restores it.
 *
 * Probe A asserted that removing ONE item unblocks Undo, because the old text said "Remove an item first". The new text
 * states the real number (2 here); the promoted check is the same claim against the new advice: following the advice
 * exactly makes Undo available, and doing less does not (and the text then says how many are still needed).
 */
import fs from 'fs';
import path from 'path';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import {
  MAX_CHECKLIST_ITEMS,
  undoFitsLimit,
  checklistUndoMessage,
  checklistUndoBlockedMessage,
  itemsToRemoveForUndo,
} from '@/features/worship/checklistModel';
import { fill, pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';

const ROOT = path.resolve(__dirname, '..');
const W = () => useWorshipToolsStore.getState();
const fillList = (n: number) => {
  for (let i = 0; i < n; i++) W().addChecklist(`i${i}`, 10_000 + i);
};
/** What app/(modals)/checklist.tsx renders in the Undo bar (the source check below pins the screen to this). */
function bar(lang: string): string | null {
  const u = W().checklistUndo;
  if (!u) return null;
  const blocked = !undoFitsLimit(W().checklist, u);
  return checklistUndoMessage(u, lang) + (blocked ? `\n${checklistUndoBlockedMessage(W().checklist, u, lang)}` : '');
}

describe('ISL fix r4 function D2: the blocked message is true', () => {
  beforeEach(() => useWorshipToolsStore.setState({ checklist: [], checklistUndo: null, checklistUndoEarlier: [] }));

  it('A: blocked with 97 items: the bar does not claim the list is full and states the items to remove; following it unblocks Undo', () => {
    fillList(MAX_CHECKLIST_ITEMS);
    for (const it of W().checklist.slice(0, 5)) W().toggleChecklist(it.id, 20_000);
    W().clearCompletedChecklist();
    W().addChecklist('n0', 30_000);
    W().addChecklist('n1', 30_001);
    const len = W().checklist.length;
    const texts = Object.fromEntries(['en', 'ar', 'ur'].map((l) => [l, bar(l)]));
    const needed = itemsToRemoveForUndo(W().checklist, W().checklistUndo!);
    expect(len).toBe(97);
    expect(needed).toBe(2);
    expect(texts.en).not.toMatch(/already has the most items/);
    for (const l of ['en', 'ar', 'ur']) {
      expect(texts[l]).toContain(fill(pilgrimToolsStrings(l).checklistUndoFull, { max: MAX_CHECKLIST_ITEMS, count: 2 }));
      expect(texts[l]).toMatch(/2/);
      expect(texts[l]).not.toMatch(/\{\w+\}/);
    }
    // the old (untrue) wording is gone in all three languages
    expect(pilgrimToolsStrings('ar').checklistUndoFull).not.toContain('احذف عنصراً أولاً');
    expect(pilgrimToolsStrings('ur').checklistUndoFull).not.toContain('پہلے کوئی آئٹم ہٹائیں');

    // doing less than the advice: still blocked, and the text now says 1
    W().removeChecklist(W().checklist[W().checklist.length - 1]!.id);
    expect(!undoFitsLimit(W().checklist, W().checklistUndo!)).toBe(true);
    expect(bar('en')).toContain(fill(pilgrimToolsStrings('en').checklistUndoFull, { max: MAX_CHECKLIST_ITEMS, count: 1 }));
    // following the advice (the stated number of removals): Undo is available
    W().removeChecklist(W().checklist[W().checklist.length - 1]!.id);
    const stillBlocked = !undoFitsLimit(W().checklist, W().checklistUndo!);
    expect(stillBlocked).toBe(false);
    expect(itemsToRemoveForUndo(W().checklist, W().checklistUndo!)).toBe(0);
  });

  it('the count is exact for every gap from 1 to 5', () => {
    for (let extra = 1; extra <= 5; extra++) {
      useWorshipToolsStore.setState({ checklist: [], checklistUndo: null, checklistUndoEarlier: [] });
      fillList(MAX_CHECKLIST_ITEMS);
      for (const it of W().checklist.slice(0, 5)) W().toggleChecklist(it.id, 20_000);
      W().clearCompletedChecklist();
      for (let i = 0; i < extra; i++) W().addChecklist(`n${i}`, 30_000 + i);
      const n = itemsToRemoveForUndo(W().checklist, W().checklistUndo!);
      expect(n).toBe(extra);
      for (let k = 0; k < n; k++) {
        expect(undoFitsLimit(W().checklist, W().checklistUndo!)).toBe(false);
        W().removeChecklist(W().checklist[W().checklist.length - 1]!.id);
      }
      expect(undoFitsLimit(W().checklist, W().checklistUndo!)).toBe(true);
    }
  });

  it('screen: the same counted message is shown, used as the button hint and announced', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/(modals)/checklist.tsx'), 'utf8');
    expect(src).toMatch(/checklistUndoBlockedMessage\(checklist, checklistUndo, language\)/);
    expect(src).toMatch(/\{blockedMessage \? `\\n\$\{blockedMessage\}` : ''\}/);
    expect(src).toMatch(/accessibilityHint=\{blockedMessage \?\? undefined\}/);
    // ISL fix r5 (F-R5-F1): announced through checklistAnnouncement (keyed on the removal counter and Undo state), which
    // includes the blocked message (behaviour: __tests__/islFixR5ChecklistAnnouncements.test.ts C4).
    expect(src).toMatch(/checklistAnnouncement\(a11y\.current, next, checklistLastRemoved \?\? null, language\)/);
    expect(src).toMatch(/announceForAccessibility\(message\)/);
    expect(src).not.toMatch(/fill\(s\.checklistUndoFull/);
  });
});

describe('ISL fix r4 function D1: Clear completed while Undo is blocked', () => {
  beforeEach(() => useWorshipToolsStore.setState({ checklist: [], checklistUndo: null, checklistUndoEarlier: [] }));

  it('B: the bar describes the clear and Undo restores all cleared items', () => {
    fillList(MAX_CHECKLIST_ITEMS);
    const first = W().checklist[0]!;
    W().removeChecklist(first.id);
    W().addChecklist('new', 40_000); // Undo now blocked
    for (const it of W().checklist.slice(10, 40)) W().toggleChecklist(it.id, 50_000);
    const cleared = W().checklist.filter((i) => i.done).map((i) => i.text);
    W().clearCompletedChecklist();
    const barAfterClear = { en: bar('en'), ar: bar('ar'), ur: bar('ur') };
    W().undoChecklistRemoval();
    const back = cleared.filter((t) => W().checklist.some((i) => i.text === t)).length;
    expect(barAfterClear.en).toBe(fill(pilgrimToolsStrings('en').checklistRemovedMany, { count: 30 }));
    expect(barAfterClear.ar).toBe(fill(pilgrimToolsStrings('ar').checklistRemovedMany, { count: 30 }));
    expect(barAfterClear.ur).toBe(fill(pilgrimToolsStrings('ur').checklistRemovedMany, { count: 30 }));
    expect(back).toBe(30);
  });

  it('the earlier blocked removal is not lost: after undoing the clear it is offered next, truthfully', () => {
    fillList(MAX_CHECKLIST_ITEMS);
    const first = W().checklist[0]!;
    W().removeChecklist(first.id);
    W().addChecklist('new', 40_000);
    for (const it of W().checklist.slice(10, 40)) W().toggleChecklist(it.id, 50_000);
    W().clearCompletedChecklist();
    W().undoChecklistRemoval();
    expect(W().checklist.length).toBe(MAX_CHECKLIST_ITEMS);
    expect(W().checklistUndo!.removed.map((r) => r.item.id)).toEqual([first.id]);
    expect(bar('en')).toBe(
      `${fill(pilgrimToolsStrings('en').checklistRemovedOne, { item: first.text })}\n` +
        fill(pilgrimToolsStrings('en').checklistUndoFull, { max: MAX_CHECKLIST_ITEMS, count: 1 }),
    );
    W().removeChecklist(W().checklist[W().checklist.length - 1]!.id); // make room (r3 semantics keep the snapshot)
    W().undoChecklistRemoval();
    expect(W().checklist.some((i) => i.id === first.id)).toBe(true);
    expect(W().checklistUndo).toBeNull();
  });

  it('closing the bar drops every kept removal, and nothing about Undo is persisted', () => {
    fillList(MAX_CHECKLIST_ITEMS);
    W().removeChecklist(W().checklist[0]!.id);
    W().addChecklist('new', 40_000);
    W().toggleChecklist(W().checklist[3]!.id, 50_000);
    W().clearCompletedChecklist();
    expect(W().checklistUndoEarlier).toHaveLength(1);
    W().dismissChecklistUndo();
    expect(W().checklistUndo).toBeNull();
    expect(W().checklistUndoEarlier).toEqual([]);
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const opts = (useWorshipToolsStore as any).persist.getOptions();
    const p = opts.partialize(W());
    expect(Object.keys(p)).not.toContain('checklistUndoEarlier');
    expect(Object.keys(p)).not.toContain('checklistUndo');
  });

  it('when Undo is not blocked, Clear completed replaces the snapshot as before (nothing kept below)', () => {
    fillList(10);
    W().removeChecklist(W().checklist[0]!.id);
    W().toggleChecklist(W().checklist[2]!.id, 50_000);
    W().clearCompletedChecklist();
    expect(W().checklistUndo!.kind).toBe('clear');
    expect(W().checklistUndoEarlier).toEqual([]);
  });
});
