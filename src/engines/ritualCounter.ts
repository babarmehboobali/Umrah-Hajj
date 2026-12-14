import type { TranslationStrings } from '@/i18n/translations';

/** v10.2 round & Jamarat counter rules — PURE, unit-tested (__tests__/reduceConfirm.test.ts, __tests__/hajjGuides.test.ts). */
export const ROUNDS = 7;
export const PEBBLES_PER_PILLAR = 7;

export type JamaratPillar = 'sughra' | 'wusta' | 'aqabah';
export type JamaratStoningDay = 10 | 11 | 12 | 13;
export type JamaratTarget = 49 | 70;

export interface DayPillarCounts {
  sughra: number;
  wusta: number;
  aqabah: number;
}

export type JamaratLedger = Record<JamaratStoningDay, DayPillarCounts>;

export const EMPTY_DAY_PILLARS: DayPillarCounts = {
  sughra: 0,
  wusta: 0,
  aqabah: 0,
};

export function createEmptyJamaratLedger(): JamaratLedger {
  return {
    10: { sughra: 0, wusta: 0, aqabah: 0 },
    11: { sughra: 0, wusta: 0, aqabah: 0 },
    12: { sughra: 0, wusta: 0, aqabah: 0 },
    13: { sughra: 0, wusta: 0, aqabah: 0 },
  };
}

/** Which pillars are stoned on a given Hajj day. Days 8 & 9 have no stoning. */
export function getActivePillarsForDay(day: 8 | 9 | 10 | 11 | 12 | 13): JamaratPillar[] {
  if (day === 10) return ['aqabah'];
  if (day === 11 || day === 12 || day === 13) return ['sughra', 'wusta', 'aqabah'];
  return [];
}

/** Normalize a non-stoning day (8 or 9) to Day 10 for the Jamarat counter view. */
export function resolveJamaratDay(day: 8 | 9 | 10 | 11 | 12 | 13): JamaratStoningDay {
  if (day === 11 || day === 12 || day === 13) return day;
  return 10;
}

/** Sum pebbles thrown across all days in the ledger, clamped to [0, target]. */
export function totalJamaratPebbles(ledger: JamaratLedger, target: JamaratTarget = 70): number {
  const days: JamaratStoningDay[] = [10, 11, 12, 13];
  let sum = 0;
  for (const d of days) {
    const row = ledger[d] ?? EMPTY_DAY_PILLARS;
    sum += Math.max(0, Math.min(PEBBLES_PER_PILLAR, Math.floor(row.sughra || 0)));
    sum += Math.max(0, Math.min(PEBBLES_PER_PILLAR, Math.floor(row.wusta || 0)));
    sum += Math.max(0, Math.min(PEBBLES_PER_PILLAR, Math.floor(row.aqabah || 0)));
  }
  return Math.max(0, Math.min(target, sum));
}

/** Increment a single pillar on a stoning day: enforces active pillar rules, per-pillar cap 7, and overall 49/70 cap. */
export function addJamaratPebble(
  ledger: JamaratLedger,
  day: JamaratStoningDay,
  pillar: JamaratPillar,
  target: JamaratTarget
): JamaratLedger {
  const active = getActivePillarsForDay(day);
  if (!active.includes(pillar)) return ledger;
  if (day === 13 && target === 49) return ledger;

  const currentTotal = totalJamaratPebbles(ledger, 70);
  if (currentTotal >= target) return ledger;

  const dayRow = ledger[day] ?? EMPTY_DAY_PILLARS;
  const currentPillar = Math.max(0, Math.min(PEBBLES_PER_PILLAR, Math.floor(dayRow[pillar] || 0)));
  if (currentPillar >= PEBBLES_PER_PILLAR) return ledger;

  return {
    ...ledger,
    [day]: {
      ...dayRow,
      [pillar]: currentPillar + 1,
    },
  };
}

/** Undo 1 pebble on a specific pillar (never below 0). */
export function undoJamaratPebble(
  ledger: JamaratLedger,
  day: JamaratStoningDay,
  pillar: JamaratPillar
): JamaratLedger {
  const dayRow = ledger[day] ?? EMPTY_DAY_PILLARS;
  const currentPillar = Math.max(0, Math.min(PEBBLES_PER_PILLAR, Math.floor(dayRow[pillar] || 0)));
  if (currentPillar <= 0) return ledger;

  return {
    ...ledger,
    [day]: {
      ...dayRow,
      [pillar]: currentPillar - 1,
    },
  };
}

/** "−1 / Undo last round": never below 0. */
export function undoRound(current: number): number {
  return Math.max(0, Math.min(ROUNDS, Math.floor(current)) - 1);
}

/** "+ Round done": 0..7; returns `completed` when the 7th round was already counted (move to next step). */
export function addRound(current: number): { value: number; completed: boolean } {
  const c = Math.max(0, Math.min(ROUNDS, Math.floor(current)));
  if (c >= ROUNDS) return { value: ROUNDS, completed: true };
  return { value: c + 1, completed: false };
}

export function counterLabel(value: number): string {
  return `${Math.max(0, Math.min(ROUNDS, value))} / ${ROUNDS}`;
}

/** Returns directional guidance for the next Sa'i lap (odd laps: Safa -> Marwah; even laps: Marwah -> Safa). */
export function getSaiDirectionHint(completedLaps: number): {
  nextLap: number;
  isComplete: boolean;
  directionKey: 'saiDirSafaToMarwah' | 'saiDirMarwahToSafa' | 'saiDirComplete';
} {
  const c = Math.max(0, Math.min(ROUNDS, Math.floor(completedLaps)));
  if (c >= ROUNDS) {
    return { nextLap: ROUNDS, isComplete: true, directionKey: 'saiDirComplete' };
  }
  const nextLap = c + 1;
  return {
    nextLap,
    isComplete: false,
    directionKey: nextLap % 2 === 1 ? 'saiDirSafaToMarwah' : 'saiDirMarwahToSafa',
  };
}

export interface ReduceConfirmCopy {
  title: string;
  body: string;
  cancelLabel: string;
  reduceLabel: string;
  nextCount: number;
}

function interpolateFromTo(template: string, from: number, to: number): string {
  return template
    .replace(/\{\{from\}\}|\{from\}/g, String(from))
    .replace(/\{\{to\}\}|\{to\}/g, String(to));
}

/**
 * Pure helper building confirmation dialog copy before reducing a Tawaf / Sa'i count.
 * Returns `null` when `currentCount <= 0` (nothing to reduce).
 */
export function buildReduceConfirmCopy(
  currentCount: number,
  strings: TranslationStrings
): ReduceConfirmCopy | null {
  if (!Number.isFinite(currentCount) || currentCount <= 0) {
    return null;
  }
  const normalizedCurrent = Math.max(1, Math.min(ROUNDS, Math.floor(currentCount)));
  const nextCount = undoRound(normalizedCurrent);
  const dict = strings as unknown as Record<string, string | undefined>;

  const rawTitle =
    dict.reduceRoundConfirmTitle ??
    dict.reduceCountConfirmTitle ??
    'Reduce the count from {{from}} to {{to}}?';
  const rawBody =
    dict.reduceRoundConfirmBody ??
    dict.reduceCountConfirmBody ??
    'Tap Reduce to change your current round count, or Cancel to keep it.';

  const title = interpolateFromTo(rawTitle, normalizedCurrent, nextCount);
  const body = interpolateFromTo(rawBody, normalizedCurrent, nextCount);
  const cancelLabel = dict.cancel ?? 'Cancel';
  const reduceLabel = dict.reduceRoundBtn ?? dict.reduceCountAction ?? 'Reduce';

  return {
    title,
    body,
    cancelLabel,
    reduceLabel,
    nextCount,
  };
}
