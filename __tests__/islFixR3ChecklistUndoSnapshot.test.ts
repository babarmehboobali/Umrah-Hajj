/**
 * ISL fix r3 (F-R3-F2): review r3 function probe probeCounterChecklistEdges.test.ts.txt, promoted unchanged below this
 * header (R2-6 and R2-7 edge cases, including the refused-undo case that failed at 3ec4307), followed by extra
 * checks of the kept snapshot.
 */
/** Review r3 (function lens): edge cases of R2-6 (Use estimate guard) and R2-7 (undo cap). */
import { useRitualStore } from '@/store/useRitualStore';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import { MAX_CHECKLIST_ITEMS, undoFitsLimit } from '@/features/worship/checklistModel';

const reset = () => {
  useRitualStore.getState().resetTawafCount();
  useRitualStore.getState().resetSaiCount();
  useRitualStore.setState({ sensorEstimateLaps: 0, phase: 'tawaf' });
};
const R = () => useRitualStore.getState();

describe('R2-6', () => {
  beforeEach(reset);
  it('triple tap 0/100/200 ms with 3 pending adds exactly one round and keeps 2 pending', () => {
    useRitualStore.setState({ sensorEstimateLaps: 3 });
    expect([R().applySensorEstimate('tawaf', 50_000), R().applySensorEstimate('tawaf', 50_100), R().applySensorEstimate('tawaf', 50_200)]).toEqual([true, false, false]);
    expect(R().tawafLap).toBe(1);
    expect(R().sensorEstimateLaps).toBe(2);
  });
  it('two deliberate uses 1.5 s apart both count', () => {
    useRitualStore.setState({ sensorEstimateLaps: 2 });
    expect(R().applySensorEstimate('tawaf', 60_000)).toBe(true);
    expect(R().applySensorEstimate('tawaf', 61_500)).toBe(true);
    expect(R().tawafLap).toBe(2);
  });
  it('the guard is per ritual: a Tawaf tap does not block a Sa\'i estimate', () => {
    expect(R().incrementTawafLap(70_000)).toBe(true);
    R().setPhase('sai');
    useRitualStore.setState({ sensorEstimateLaps: 1 });
    expect(R().applySensorEstimate('sai', 70_100)).toBe(true);
    expect(R().saiLap).toBe(1);
  });
  it('no pending estimate: returns false and leaves the last-tap time unchanged', () => {
    const before = R().tawafLastTapAtMs;
    expect(R().applySensorEstimate('tawaf', 80_000)).toBe(false);
    expect(R().tawafLastTapAtMs).toBe(before);
  });
  it('Use estimate then manual +1 100 ms later counts once', () => {
    useRitualStore.setState({ sensorEstimateLaps: 1 });
    expect(R().applySensorEstimate('tawaf', 90_000)).toBe(true);
    expect(R().incrementTawafLap(90_100)).toBe(false);
    expect(R().tawafLap).toBe(1);
  });
  it('at 7 rounds an estimate does not go past 7', () => {
    for (let i = 0; i < 7; i++) expect(R().incrementTawafLap(100_000 + i * 2000)).toBe(true);
    useRitualStore.setState({ sensorEstimateLaps: 3 });
    R().applySensorEstimate('tawaf', 200_000);
    expect(R().tawafLap).toBe(7);
  });
});

describe('R2-7', () => {
  beforeEach(() => useWorshipToolsStore.setState({ checklist: [], checklistUndo: null }));
  const W = () => useWorshipToolsStore.getState();
  it('clear completed of 5 at a full list, then add 5, then undo: refused, list stays at 100, snapshot kept', () => {
    for (let i = 0; i < MAX_CHECKLIST_ITEMS; i++) W().addChecklist(`i${i}`, 10_000 + i);
    for (const it of W().checklist.slice(0, 5)) W().toggleChecklist(it.id, 20_000);
    W().clearCompletedChecklist();
    for (let i = 0; i < 5; i++) W().addChecklist(`n${i}`, 30_000 + i);
    expect(W().checklist.length).toBe(MAX_CHECKLIST_ITEMS);
    W().undoChecklistRemoval();
    expect(W().checklist.length).toBe(MAX_CHECKLIST_ITEMS);
    expect(W().checklistUndo).not.toBeNull();
    expect(undoFitsLimit(W().checklist, W().checklistUndo!)).toBe(false);
  });
  it('partial room: 3 of the 5 removed would fit, but undo is all-or-nothing and refused', () => {
    for (let i = 0; i < MAX_CHECKLIST_ITEMS; i++) W().addChecklist(`i${i}`, 10_000 + i);
    for (const it of W().checklist.slice(0, 5)) W().toggleChecklist(it.id, 20_000);
    W().clearCompletedChecklist();
    for (let i = 0; i < 2; i++) W().addChecklist(`n${i}`, 30_000 + i);
    W().undoChecklistRemoval();
    expect(W().checklist.length).toBe(97);
  });
  it('after a refused undo, following the on-screen advice ("Remove an item first") restores the ORIGINAL removal', () => {
    for (let i = 0; i < MAX_CHECKLIST_ITEMS; i++) W().addChecklist(`i${i}`, 10_000 + i);
    const first = W().checklist[0]!;
    W().removeChecklist(first.id);
    W().addChecklist('new', 40_000);
    W().undoChecklistRemoval(); // refused
    const other = W().checklist[5]!;
    W().removeChecklist(other.id); // "Remove an item first"
    W().undoChecklistRemoval();
    const texts = W().checklist.map((i) => i.text);
    // eslint-disable-next-line no-console
    console.log('R3 PROBE undo-after-make-room', JSON.stringify({ len: texts.length, firstBack: texts.includes(first.text), otherBack: texts.includes(other.text) }));
    expect(texts.includes(first.text)).toBe(true);
  });
});

describe('F-R3-F2: the snapshot kept while Undo is blocked', () => {
  beforeEach(() => useWorshipToolsStore.setState({ checklist: [], checklistUndo: null }));
  const W = () => useWorshipToolsStore.getState();
  const fill = (n: number) => {
    for (let i = 0; i < n; i++) W().addChecklist(`i${i}`, 10_000 + i);
  };
  it('the original item goes back to its original place', () => {
    fill(MAX_CHECKLIST_ITEMS);
    const first = W().checklist[0]!;
    W().removeChecklist(first.id);
    W().addChecklist('new', 40_000);
    W().removeChecklist(W().checklist[5]!.id);
    W().undoChecklistRemoval();
    expect(W().checklist[0]!.id).toBe(first.id);
    expect(W().checklist.length).toBe(MAX_CHECKLIST_ITEMS);
    expect(W().checklistUndo).toBeNull();
  });
  it('a cleared batch of 5 stays undoable while the user removes items one by one to make room', () => {
    fill(MAX_CHECKLIST_ITEMS);
    const done = W().checklist.slice(0, 5).map((i) => i.id);
    for (const id of done) W().toggleChecklist(id, 20_000);
    W().clearCompletedChecklist();
    for (let i = 0; i < 5; i++) W().addChecklist(`n${i}`, 30_000 + i);
    for (let k = 0; k < 5; k++) {
      W().undoChecklistRemoval(); // refused while there is no room
      expect(W().checklist.length).toBe(MAX_CHECKLIST_ITEMS - k);
      W().removeChecklist(W().checklist[W().checklist.length - 1]!.id);
      expect(W().checklistUndo!.removed.map((r) => r.item.id)).toEqual(done);
    }
    W().undoChecklistRemoval();
    expect(W().checklist.length).toBe(MAX_CHECKLIST_ITEMS);
    for (const id of done) expect(W().checklist.some((i) => i.id === id)).toBe(true);
  });
  it('when Undo is not blocked, a new removal replaces the snapshot as before', () => {
    fill(10);
    const a = W().checklist[0]!;
    const b = W().checklist[1]!;
    W().removeChecklist(a.id);
    W().removeChecklist(b.id);
    expect(W().checklistUndo!.removed.map((r) => r.item.id)).toEqual([b.id]);
    W().undoChecklistRemoval();
    expect(W().checklist.some((i) => i.id === b.id)).toBe(true);
    expect(W().checklist.some((i) => i.id === a.id)).toBe(false);
  });
});
