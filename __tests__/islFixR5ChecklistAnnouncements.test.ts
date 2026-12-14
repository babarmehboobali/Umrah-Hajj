/**
 * ISL fix r5 (function F-R5-F1), promoted from review-r5/function/probes/probeR5UndoAttack.test.ts.txt.
 *
 * The probe's Announcer mirrored the r4 screen: two effects keyed on the message TEXT, so a second removal with the same
 * text (a second "Water", two clears of 2) and a removal made while Undo was blocked were not announced, nor was Undo
 * becoming available again. The screen now announces checklistAnnouncement(prev, next, lastRemoved), keyed on the
 * store's removal counter and the Undo state; the Announcer below mirrors the NEW screen exactly (same functions, same
 * inputs). C1, C2, C5 and C6 are kept unchanged except C2's observation of the old plural wording: one removed item is
 * now named with the existing singular message ("Removed: {item}"), in en, ar and ur.
 */
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import {
  MAX_CHECKLIST_ITEMS,
  undoFitsLimit,
  checklistUndoMessage,
  checklistUndoBlockedMessage,
  itemsToRemoveForUndo,
  checklistA11yState,
  checklistAnnouncement,
  type ChecklistA11yState,
} from '@/features/worship/checklistModel';
import { fill, pilgrimToolsStrings } from '@/i18n/pilgrimToolsStrings';
import * as fs from 'fs';
import * as path from 'path';

const W = () => useWorshipToolsStore.getState();
const LANGS = ['en', 'ar', 'ur'];
const fillList = (n: number, p = 'i', t0 = 10_000) => {
  for (let i = 0; i < n; i++) W().addChecklist(`${p}${i}`, t0 + i);
};
function screen(lang: string) {
  const u = W().checklistUndo;
  const undoMessage = u ? checklistUndoMessage(u, lang) : null;
  const blocked = u ? !undoFitsLimit(W().checklist, u) : false;
  const blockedMessage = u && blocked ? checklistUndoBlockedMessage(W().checklist, u, lang) : null;
  return { undoMessage, blockedMessage, blocked, bar: undoMessage ? undoMessage + (blockedMessage ? `\n${blockedMessage}` : '') : null };
}
/** Mirrors app/(modals)/checklist.tsx (ISL fix r5): one effect, checklistAnnouncement on the store state. */
class Announcer {
  prev: ChecklistA11yState | null = null;
  out: string[] = [];
  constructor(private lang: string) {
    this.step('init');
    this.out = [];
  }
  step(label: string): string[] {
    const next = checklistA11yState(W().checklist, W().checklistUndo, W().checklistRemovalSeq, this.lang);
    const msg = checklistAnnouncement(this.prev, next, W().checklistLastRemoved, this.lang);
    this.prev = next;
    const said = msg ? [msg] : [];
    this.out.push(`${label} => ${JSON.stringify(said)} | bar=${JSON.stringify(screen(this.lang).bar)}`);
    return said;
  }
}
const reset = () => useWorshipToolsStore.setState({ checklist: [], checklistUndo: null, checklistUndoEarlier: [], checklistRemovalSeq: 0, checklistLastRemoved: null });
const log = (k: string, v: unknown) => console.log(`R5 ${k}`, JSON.stringify(v)); // eslint-disable-line no-console

describe('review r5 probeR5UndoAttack, promoted', () => {
  beforeEach(reset);

  it('C1 repeated bulk clears while blocked + adds in between: every removal comes back in order, bar truthful at each step', () => {
    fillList(MAX_CHECKLIST_ITEMS);
    const first = W().checklist[0]!;
    W().removeChecklist(first.id);
    W().addChecklist('x', 40_000);
    for (const it of W().checklist.slice(5, 15)) W().toggleChecklist(it.id, 50_000);
    W().clearCompletedChecklist();
    fillList(10, 'y', 60_000);
    expect(undoFitsLimit(W().checklist, W().checklistUndo!)).toBe(false);
    for (const it of W().checklist.slice(20, 23)) W().toggleChecklist(it.id, 70_000);
    W().clearCompletedChecklist();
    expect(screen('en').bar).toBe(fill(pilgrimToolsStrings('en').checklistRemovedMany, { count: 3 }));
    W().undoChecklistRemoval();
    for (const l of LANGS) expect(screen(l).bar).toBe(`${fill(pilgrimToolsStrings(l).checklistRemovedMany, { count: 10 })}\n${fill(pilgrimToolsStrings(l).checklistUndoFull, { max: 100, count: 10 })}`);
    expect(W().checklistUndoEarlier.length).toBe(1);
  });

  it('C2 one item removed by "Remove completed items": named with the singular message (no "1 completed items")', () => {
    fillList(MAX_CHECKLIST_ITEMS);
    const first = W().checklist[0]!;
    W().removeChecklist(first.id);
    W().addChecklist('x', 40_000);
    expect(itemsToRemoveForUndo(W().checklist, W().checklistUndo!)).toBe(1);
    const target = W().checklist[50]!;
    W().toggleChecklist(target.id, 50_000);
    W().clearCompletedChecklist();
    for (const l of LANGS) {
      expect(screen(l).bar).toBe(fill(pilgrimToolsStrings(l).checklistRemovedOne, { item: target.text }));
      expect(screen(l).bar).not.toBe(fill(pilgrimToolsStrings(l).checklistRemovedMany, { count: 1 }));
    }
    expect(screen('en').bar).toBe(`Removed: ${target.text}`);
    W().undoChecklistRemoval();
    expect(W().checklist.some((i) => i.id === target.id)).toBe(true);
  });

  it('C3 announcements: every new removal is announced (duplicate text / same count), in en, ar and ur', () => {
    for (const l of LANGS) {
      reset();
      const a = new Announcer(l);
      const s = pilgrimToolsStrings(l);
      W().addChecklist('Water', 1);
      W().addChecklist('Water', 2);
      W().addChecklist('Dates', 3);
      a.step('add3');
      const s1 = a.step((W().removeChecklist(W().checklist[0]!.id), 'remove Water#1'));
      const s2 = a.step((W().removeChecklist(W().checklist[0]!.id), 'remove Water#2'));
      fillList(4, 'c', 100);
      W().toggleChecklist(W().checklist[1]!.id, 200);
      W().toggleChecklist(W().checklist[2]!.id, 200);
      const s3 = a.step((W().clearCompletedChecklist(), 'clear 2'));
      W().toggleChecklist(W().checklist[1]!.id, 300);
      W().toggleChecklist(W().checklist[2]!.id, 300);
      const s4 = a.step((W().clearCompletedChecklist(), 'clear 2 again'));
      log(`C3 ${l}`, a.out);
      const water = `${fill(s.checklistRemovedOne, { item: 'Water' })}. ${s.checklistUndo}`;
      const two = `${fill(s.checklistRemovedMany, { count: 2 })}. ${s.checklistUndo}`;
      expect(s1).toEqual([water]);
      expect(s2).toEqual([water]);
      expect(s3).toEqual([two]);
      expect(s4).toEqual([two]);
      // Nothing is announced when nothing changed.
      expect(a.step('no change')).toEqual([]);
    }
  });

  it('C4 announcements in the blocked flow (en, ar, ur): every removal, Undo blocked, and Undo available again', () => {
    for (const l of LANGS) {
      reset();
      const s = pilgrimToolsStrings(l);
      const a = new Announcer(l);
      fillList(MAX_CHECKLIST_ITEMS);
      a.step('fill');
      const first = W().checklist[0]!;
      const offerFirst = `${fill(s.checklistRemovedOne, { item: first.text })}. ${s.checklistUndo}`;
      expect(a.step((W().removeChecklist(first.id), 'remove i0'))).toEqual([offerFirst]);
      expect(a.step((W().addChecklist('x', 40_000), 'add x (blocked)'))).toEqual([fill(s.checklistUndoFull, { max: MAX_CHECKLIST_ITEMS, count: 1 })]);
      for (const it of W().checklist.slice(5, 8)) W().toggleChecklist(it.id, 50_000);
      expect(a.step((W().clearCompletedChecklist(), 'clear 3 while blocked'))).toEqual([`${fill(s.checklistRemovedMany, { count: 3 })}. ${s.checklistUndo}`]);
      // Undo restores the 3; the earlier removal (i0) is offered again, still blocked: its explanation is announced.
      expect(a.step((W().undoChecklistRemoval(), 'Undo (restores 3)'))).toEqual([fill(s.checklistUndoFull, { max: MAX_CHECKLIST_ITEMS, count: 1 })]);
      // A single removal while Undo is blocked: announced with what it removed, then "Undo is available again".
      const last = W().checklist[99]!;
      expect(a.step((W().removeChecklist(last.id), 'remove last to make room'))).toEqual([`${fill(s.checklistRemovedOne, { item: last.text })}. ${offerFirst}`]);
      a.step((W().undoChecklistRemoval(), 'Undo (restores i0)'));
      log(`C4 ${l}`, a.out);
      expect(W().checklist.some((i) => i.id === first.id)).toBe(true);
      expect(W().checklist.length).toBe(MAX_CHECKLIST_ITEMS);
    }
  });

  it('C4b a removal while Undo STAYS blocked is announced with the new count (two items to remove, one removed)', () => {
    const s = pilgrimToolsStrings('en');
    fillList(MAX_CHECKLIST_ITEMS);
    for (const it of W().checklist.slice(0, 2)) W().toggleChecklist(it.id, 1);
    W().clearCompletedChecklist();
    W().addChecklist('x', 40_000);
    W().addChecklist('y', 40_001);
    const a = new Announcer('en');
    const gone = W().checklist[10]!;
    expect(a.step((W().removeChecklist(gone.id), 'remove one of two'))).toEqual([
      `${fill(s.checklistRemovedOne, { item: gone.text })}. ${fill(s.checklistUndoFull, { max: MAX_CHECKLIST_ITEMS, count: 1 })}`,
    ]);
    const gone2 = W().checklist[10]!;
    expect(a.step((W().removeChecklist(gone2.id), 'remove the second'))).toEqual([
      `${fill(s.checklistRemovedOne, { item: gone2.text })}. ${fill(s.checklistRemovedMany, { count: 2 })}. ${s.checklistUndo}`,
    ]);
  });

  it('C5 cap: list never exceeds MAX through any undo sequence; restored items keep identity; no duplicates', () => {
    fillList(MAX_CHECKLIST_ITEMS);
    W().removeChecklist(W().checklist[0]!.id);
    W().addChecklist('x', 40_000);
    for (let r = 0; r < 4; r++) {
      for (const it of W().checklist.slice(r, r + 5)) W().toggleChecklist(it.id, 50_000 + r);
      W().clearCompletedChecklist();
      fillList(5, `r${r}_`, 60_000 + r * 10);
    }
    let guard = 0;
    while (W().checklistUndo && guard++ < 50) {
      const before = W().checklist.length;
      W().undoChecklistRemoval();
      if (W().checklist.length === before && W().checklistUndo) W().removeChecklist(W().checklist[W().checklist.length - 1]!.id);
      expect(W().checklist.length).toBeLessThanOrEqual(MAX_CHECKLIST_ITEMS);
      expect(new Set(W().checklist.map((i) => i.id)).size).toBe(W().checklist.length);
    }
    expect(W().checklistUndo).toBeNull();
  });

  it('C6 restart: undo state and the announcement counter are not persisted', () => {
    fillList(MAX_CHECKLIST_ITEMS);
    W().removeChecklist(W().checklist[0]!.id);
    W().addChecklist('x', 40_000);
    W().toggleChecklist(W().checklist[3]!.id, 1);
    W().clearCompletedChecklist();
    const opts = (useWorshipToolsStore as any).persist.getOptions();
    const saved = opts.partialize(W());
    expect(Object.keys(saved).sort()).toEqual(['asrSchool', 'checklist', 'hijriAdjustDays', 'ramadanIsha']);
  });
});

describe('the screen uses the keyed announcement (no text-keyed effects, no text-change live region on the Undo bar)', () => {
  const src = fs.readFileSync(path.join(__dirname, '..', 'app/(modals)/checklist.tsx'), 'utf8');
  it('one effect calls checklistAnnouncement with the removal counter and the last removal', () => {
    expect(src).toMatch(/checklistA11yState\(checklist, checklistUndo, checklistRemovalSeq \?\? 0, language\)/);
    expect(src).toMatch(/checklistAnnouncement\(a11y\.current, next, checklistLastRemoved \?\? null, language\)/);
    expect(src).not.toMatch(/\}, \[undoMessage, s\.checklistUndo\]\)/);
    expect(src).not.toMatch(/\}, \[blockedMessage\]\)/);
    expect(src).not.toMatch(/styles\.undoBar, row\]\} accessibilityLiveRegion/);
  });
});
