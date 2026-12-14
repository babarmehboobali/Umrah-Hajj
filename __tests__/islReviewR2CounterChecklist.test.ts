// ISL fix r2: the round-2 reviewer's probe (review-r2/probes/probeR2CounterChecklist.test.ts), kept as a regression test.
/**
 * ISL review r2 probe: (1) the duplicate-tap guard on every path that adds a Tawaf / Sa'i round; (2) checklist undo
 * (store behaviour, persistence and accessibility of the Undo bar).
 */
import * as fs from 'fs';
import * as path from 'path';
import { useRitualStore } from '@/store/useRitualStore';
import { useWorshipToolsStore } from '@/store/useWorshipToolsStore';
import { MAX_CHECKLIST_ITEMS } from '@/features/worship/checklistModel';

const ROOT = path.resolve(__dirname, '..');
const reset = () => {
  useRitualStore.getState().resetTawafCount();
  useRitualStore.getState().resetSaiCount();
  useRitualStore.setState({ sensorEstimateLaps: 0, phase: 'tawaf' });
};

describe('counter guard, every path', () => {
  beforeEach(reset);
  it('Tawaf screen / elderly overlay: two taps 100 ms apart count once (store-level)', () => {
    const r = useRitualStore.getState();
    expect(r.incrementTawafLap(10_000)).toBe(true);
    expect(useRitualStore.getState().incrementTawafLap(10_100)).toBe(false);
    expect(useRitualStore.getState().tawafLap).toBe(1);
    useRitualStore.getState().setPhase('sai');
    expect(useRitualStore.getState().incrementSaiLap(20_000)).toBe(true);
    expect(useRitualStore.getState().incrementSaiLap(20_050)).toBe(false);
    expect(useRitualStore.getState().saiLap).toBe(1);
  });
  it('elderly overlay calls the store without a timestamp: two real taps in the same tick count once', () => {
    expect(useRitualStore.getState().incrementTawafLap()).toBe(true);
    expect(useRitualStore.getState().incrementTawafLap()).toBe(false);
    expect(useRitualStore.getState().tawafLap).toBe(1);
  });
  it('"Use estimate" (sensor proposal) double-tapped 100 ms apart adds one round, not two', () => {
    useRitualStore.setState({ sensorEstimateLaps: 3 });
    useRitualStore.getState().applySensorEstimate('tawaf', 30_000);
    useRitualStore.getState().applySensorEstimate('tawaf', 30_100);
    expect(useRitualStore.getState().tawafLap).toBe(1);
  });
  it('manual +1 then "Use estimate" 100 ms later adds one round, not two', () => {
    useRitualStore.setState({ sensorEstimateLaps: 2 });
    useRitualStore.getState().incrementTawafLap(40_000);
    useRitualStore.getState().applySensorEstimate('tawaf', 40_100);
    expect(useRitualStore.getState().tawafLap).toBe(1);
  });
  it('a reset clears the guard; taps 1.5 s apart both count', () => {
    useRitualStore.getState().incrementTawafLap(50_000);
    useRitualStore.getState().resetTawafCount();
    expect(useRitualStore.getState().incrementTawafLap(50_100)).toBe(true);
    expect(useRitualStore.getState().incrementTawafLap(51_600)).toBe(true);
    expect(useRitualStore.getState().tawafLap).toBe(2);
  });
  it('no other module writes tawafLap / saiLap directly', () => {
    const offenders: string[] = [];
    const walk = (d: string) => {
      for (const e of fs.readdirSync(d, { withFileTypes: true })) {
        const p = path.join(d, e.name);
        if (e.isDirectory()) walk(p);
        else if (/\.(ts|tsx)$/.test(e.name) && !p.endsWith(path.join('store', 'useRitualStore.ts'))) {
          const s = fs.readFileSync(p, 'utf8');
          if (/useRitualStore\.setState\([^)]*\b(tawafLap|saiLap)\b/.test(s)) offenders.push(path.relative(ROOT, p));
        }
      }
    };
    walk(path.join(ROOT, 'src'));
    walk(path.join(ROOT, 'app'));
    expect(offenders).toEqual([]);
  });
});

describe('checklist undo', () => {
  beforeEach(() => useWorshipToolsStore.setState({ checklist: [], checklistUndo: null }));
  const texts = () => useWorshipToolsStore.getState().checklist.map((i) => i.text);
  it('remove then undo puts the item back in place', () => {
    const st = useWorshipToolsStore.getState();
    ['a', 'b', 'c'].forEach((x, i) => st.addChecklist(x, 1000 + i));
    const b = useWorshipToolsStore.getState().checklist[1]!;
    useWorshipToolsStore.getState().removeChecklist(b.id);
    expect(texts()).toEqual(['a', 'c']);
    useWorshipToolsStore.getState().undoChecklistRemoval();
    expect(texts()).toEqual(['a', 'b', 'c']);
    expect(useWorshipToolsStore.getState().checklistUndo).toBeNull();
  });
  it('clear completed then undo restores every completed item in place, with its done state', () => {
    const st = useWorshipToolsStore.getState();
    ['a', 'b', 'c', 'd'].forEach((x, i) => st.addChecklist(x, 2000 + i));
    const l = useWorshipToolsStore.getState().checklist;
    useWorshipToolsStore.getState().toggleChecklist(l[0]!.id, 3000);
    useWorshipToolsStore.getState().toggleChecklist(l[2]!.id, 3001);
    useWorshipToolsStore.getState().clearCompletedChecklist();
    expect(texts()).toEqual(['b', 'd']);
    useWorshipToolsStore.getState().undoChecklistRemoval();
    expect(texts()).toEqual(['a', 'b', 'c', 'd']);
    expect(useWorshipToolsStore.getState().checklist.filter((i) => i.done).map((i) => i.text)).toEqual(['a', 'c']);
  });
  it('items added after a removal survive the undo', () => {
    const st = useWorshipToolsStore.getState();
    ['a', 'b'].forEach((x, i) => st.addChecklist(x, 4000 + i));
    useWorshipToolsStore.getState().removeChecklist(useWorshipToolsStore.getState().checklist[0]!.id);
    useWorshipToolsStore.getState().addChecklist('z', 5000);
    useWorshipToolsStore.getState().undoChecklistRemoval();
    expect(texts().sort()).toEqual(['a', 'b', 'z']);
  });
  it('the undo snapshot is not persisted', () => {
    const opts = (useWorshipToolsStore as unknown as { persist: { getOptions: () => { partialize: (s: unknown) => object } } }).persist.getOptions();
    const p = opts.partialize({ ...useWorshipToolsStore.getState(), checklistUndo: { kind: 'remove', removed: [] } });
    expect(Object.keys(p)).not.toContain('checklistUndo');
  });
  it('undo never pushes the list above the item limit', () => {
    const st = useWorshipToolsStore.getState();
    for (let i = 0; i < MAX_CHECKLIST_ITEMS; i++) st.addChecklist(`i${i}`, 10_000 + i);
    useWorshipToolsStore.getState().removeChecklist(useWorshipToolsStore.getState().checklist[0]!.id);
    useWorshipToolsStore.getState().addChecklist('new', 20_000);
    useWorshipToolsStore.getState().undoChecklistRemoval();
    expect(useWorshipToolsStore.getState().checklist.length).toBeLessThanOrEqual(MAX_CHECKLIST_ITEMS);
  });
  it('Undo bar is accessible: live region, announcement, button role + label, 48 dp target, font scaling', () => {
    const src = fs.readFileSync(path.join(ROOT, 'app/(modals)/checklist.tsx'), 'utf8');
    expect(src).toMatch(/accessibilityLiveRegion="polite"/);
    expect(src).toMatch(/announceForAccessibility\(/);
    expect(src).toMatch(/onPress=\{undoChecklistRemoval\}\s*accessibilityRole="button"\s*accessibilityLabel=\{s\.checklistUndoA11y\}/);
    expect(src).toMatch(/undoBtn:\s*\{\s*minHeight:\s*48/);
    expect(src).toMatch(/\{s\.checklistUndo\}/);
  });
});
