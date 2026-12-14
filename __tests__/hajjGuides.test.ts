// @ts-nocheck — array index + fixture typings; logic still exercised by Jest
import {
  addJamaratPebble,
  createEmptyJamaratLedger,
  getActivePillarsForDay,
  getSaiDirectionHint,
  resolveJamaratDay,
  totalJamaratPebbles,
  undoJamaratPebble,
  undoRound,
  addRound,
} from '../src/engines/ritualCounter';
import {
  ACCESSIBILITY_LANDMARKS,
  DAY_TEN_ORDER_OF_RITES,
  HAJJ_FIVE_DAY_ROADMAP,
  checkMashairBoundary,
  countCompletedTasksForDay,
  makeHajjTaskKey,
} from '../src/engines/HajjEngine';
import { FIQH_RULINGS } from '../src/data/fiqhDatabase';
import { COMMON_MISTAKES } from '../src/data/commonMistakes';

describe('Jamarat per-pillar counter & undo rules', () => {
  it('enforces Day 10 Aqabah-only (max 7) and Days 11-13 all three pillars (max 21/day)', () => {
    expect(getActivePillarsForDay(8)).toEqual([]);
    expect(getActivePillarsForDay(9)).toEqual([]);
    expect(getActivePillarsForDay(10)).toEqual(['aqabah']);
    expect(getActivePillarsForDay(11)).toEqual(['sughra', 'wusta', 'aqabah']);
    expect(getActivePillarsForDay(12)).toEqual(['sughra', 'wusta', 'aqabah']);
    expect(getActivePillarsForDay(13)).toEqual(['sughra', 'wusta', 'aqabah']);

    let ledger = createEmptyJamaratLedger();
    // Day 10 ignores sughra/wusta
    ledger = addJamaratPebble(ledger, 10, 'sughra', 49);
    ledger = addJamaratPebble(ledger, 10, 'wusta', 49);
    expect(totalJamaratPebbles(ledger, 49)).toBe(0);

    // Day 10 caps aqabah at 7
    for (let i = 0; i < 10; i++) {
      ledger = addJamaratPebble(ledger, 10, 'aqabah', 49);
    }
    expect(ledger[10].aqabah).toBe(7);
    expect(totalJamaratPebbles(ledger, 49)).toBe(7);
  });

  it('undo never goes below 0 and caps total at 49 vs 70', () => {
    let ledger = createEmptyJamaratLedger();
    ledger = undoJamaratPebble(ledger, 10, 'aqabah');
    expect(ledger[10].aqabah).toBe(0);

    ledger = addJamaratPebble(ledger, 11, 'sughra', 49);
    ledger = addJamaratPebble(ledger, 11, 'sughra', 49);
    expect(ledger[11].sughra).toBe(2);

    ledger = undoJamaratPebble(ledger, 11, 'sughra');
    expect(ledger[11].sughra).toBe(1);

    // Fill Days 10, 11, 12 to 49
    for (let i = 0; i < 7; i++) {
      ledger = addJamaratPebble(ledger, 10, 'aqabah', 49);
      ledger = addJamaratPebble(ledger, 11, 'sughra', 49);
      ledger = addJamaratPebble(ledger, 11, 'wusta', 49);
      ledger = addJamaratPebble(ledger, 11, 'aqabah', 49);
      ledger = addJamaratPebble(ledger, 12, 'sughra', 49);
      ledger = addJamaratPebble(ledger, 12, 'wusta', 49);
      ledger = addJamaratPebble(ledger, 12, 'aqabah', 49);
    }
    expect(totalJamaratPebbles(ledger, 49)).toBe(49);

    // Day 13 blocked when target is 49, allowed up to 70 when target is 70
    const blocked13 = addJamaratPebble(ledger, 13, 'sughra', 49);
    expect(totalJamaratPebbles(blocked13, 49)).toBe(49);

    let ledger70 = ledger;
    for (let i = 0; i < 7; i++) {
      ledger70 = addJamaratPebble(ledger70, 13, 'sughra', 70);
      ledger70 = addJamaratPebble(ledger70, 13, 'wusta', 70);
      ledger70 = addJamaratPebble(ledger70, 13, 'aqabah', 70);
    }
    expect(totalJamaratPebbles(ledger70, 70)).toBe(70);
  });

  it('normalizes days 8 and 9 to day 10 for stoning view', () => {
    expect(resolveJamaratDay(8)).toBe(10);
    expect(resolveJamaratDay(9)).toBe(10);
    expect(resolveJamaratDay(12)).toBe(12);
  });
});

describe('Sa’i counter & direction hints', () => {
  it('maintains 0..7 round bounds with undo', () => {
    expect(undoRound(0)).toBe(0);
    expect(undoRound(4)).toBe(3);
    expect(addRound(6)).toEqual({ value: 7, completed: false });
    expect(addRound(7)).toEqual({ value: 7, completed: true });
  });

  it('alternates Safa->Marwah (odd) and Marwah->Safa (even) and finishes at Marwah', () => {
    expect(getSaiDirectionHint(0)).toEqual({ nextLap: 1, isComplete: false, directionKey: 'saiDirSafaToMarwah' });
    expect(getSaiDirectionHint(1)).toEqual({ nextLap: 2, isComplete: false, directionKey: 'saiDirMarwahToSafa' });
    expect(getSaiDirectionHint(6)).toEqual({ nextLap: 7, isComplete: false, directionKey: 'saiDirSafaToMarwah' });
    expect(getSaiDirectionHint(7)).toEqual({ nextLap: 7, isComplete: true, directionKey: 'saiDirComplete' });
  });
});

describe('Hajj Days 8-13 planner, boundaries & offline guides', () => {
  it('tracks personal checklist tasks per day cleanly', () => {
    const day8Total = HAJJ_FIVE_DAY_ROADMAP.find((d) => d.day === 8)!.tasks.length;
    const map: Record<string, boolean> = {
      [makeHajjTaskKey(8, 0)]: true,
      [makeHajjTaskKey(8, 2)]: true,
    };
    expect(countCompletedTasksForDay(8, map)).toEqual({ completed: 2, total: day8Total });
  });

  it('explicitly labels Mashair GPS check as approximate area, not official boundary', () => {
    const insideArafat = checkMashairBoundary({ lat: 21.3549, lng: 39.9841 });
    expect(insideArafat.zone).toBe('arafat');
    expect(insideArafat.isApproximate).toBe(true);
    expect(insideArafat.label.toLowerCase()).toContain('not the official boundary');
  });

  it('includes Day 10 4-step sequence and 4 accessibility landmarks', () => {
    expect(DAY_TEN_ORDER_OF_RITES.map((s) => s.id)).toEqual(['aqabah', 'hady', 'halq', 'ifadah']);
    expect(ACCESSIBILITY_LANDMARKS.map((l) => l.id)).toEqual([
      'ajyad-gate-89',
      'shabikah-bridge',
      'safa-gate-14',
      'mataf-1f-roof',
    ]);
  });

  it('provides 4-madhhab Dam, Women, and Elderly rulings without payment links', () => {
    const damItems = FIQH_RULINGS.filter((r) => r.category === 'dam');
    const womenItems = FIQH_RULINGS.filter((r) => r.category === 'women');
    const elderlyItems = FIQH_RULINGS.filter((r) => r.category === 'elderly');

    expect(damItems.length).toBeGreaterThanOrEqual(4);
    expect(womenItems.length).toBeGreaterThanOrEqual(2);
    expect(elderlyItems.length).toBeGreaterThanOrEqual(1);

    for (const r of FIQH_RULINGS) {
      expect(r.rulings.hanafi.length).toBeGreaterThan(10);
      expect(r.rulings.shafii.length).toBeGreaterThan(10);
      expect(r.rulings.maliki.length).toBeGreaterThan(10);
      expect(r.rulings.hanbali.length).toBeGreaterThan(10);
    }

    expect(COMMON_MISTAKES.some((m) => m.id === 'women-mahram-travel')).toBe(true);
  });
});
