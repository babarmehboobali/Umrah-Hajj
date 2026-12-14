/**
 * v11.2.0 "Start Umrah" timer — PURE state machine (no React Native). Unit-tested in __tests__/umrahTimer.test.ts.
 *
 * Everything is stored as wall-clock TIMESTAMPS (never running intervals), so the timer is exact after the app is
 * killed / the phone restarts: elapsed = now - start - paused time. Pauses are intervals [startMs, endMs?].
 */
export type UmrahPhaseKey = 'ihram' | 'tawaf' | 'sai' | 'halq';
export const UMRAH_PHASES: readonly UmrahPhaseKey[] = ['ihram', 'tawaf', 'sai', 'halq'];
export const UMRAH_LAPS = 7;
export const UMRAH_HISTORY_MAX = 30;
/** Safety cap: a session left running for more than 24 h is treated as finished at the last activity. */
export const UMRAH_MAX_SESSION_MS = 24 * 3600_000;

export interface UmrahPause {
  startMs: number;
  endMs?: number;
}

export interface UmrahSession {
  id: string;
  startedAtMs: number;
  phase: UmrahPhaseKey | 'done';
  /** wall time each phase began */
  phaseStartMs: Partial<Record<UmrahPhaseKey, number>>;
  /** wall time each phase ended */
  phaseEndMs: Partial<Record<UmrahPhaseKey, number>>;
  /** wall time each Tawaf lap / Sa'i round was completed */
  tawafLapMs: number[];
  saiLapMs: number[];
  pauses: UmrahPause[];
  finishedAtMs?: number;
}

export function newSessionId(now: number, rand: () => number = Math.random): string {
  return `u${now.toString(36)}${Math.floor(rand() * 0xfffff).toString(36)}`;
}

export function startSession(now: number, id = newSessionId(now)): UmrahSession {
  return { id, startedAtMs: now, phase: 'ihram', phaseStartMs: { ihram: now }, phaseEndMs: {}, tawafLapMs: [], saiLapMs: [], pauses: [] };
}

export function isPaused(s: UmrahSession): boolean {
  const last = s.pauses[s.pauses.length - 1];
  return !!last && last.endMs === undefined;
}

export function pause(s: UmrahSession, now: number): UmrahSession {
  if (s.phase === 'done' || isPaused(s)) return s;
  return { ...s, pauses: [...s.pauses, { startMs: Math.max(now, s.startedAtMs) }] };
}

export function resume(s: UmrahSession, now: number): UmrahSession {
  if (!isPaused(s)) return s;
  const pauses = s.pauses.slice();
  const last = pauses[pauses.length - 1]!;
  pauses[pauses.length - 1] = { startMs: last.startMs, endMs: Math.max(now, last.startMs) };
  return { ...s, pauses };
}

/** Paused milliseconds that overlap [from, to]. */
export function pausedWithin(s: UmrahSession, from: number, to: number): number {
  if (to <= from) return 0;
  let total = 0;
  for (const p of s.pauses) {
    const a = Math.max(p.startMs, from);
    const b = Math.min(p.endMs ?? to, to);
    if (b > a) total += b - a;
  }
  return total;
}

/** Active (not paused) milliseconds between two wall times. */
export function activeBetween(s: UmrahSession, from: number, to: number): number {
  return Math.max(0, to - from - pausedWithin(s, from, to));
}

function endOf(s: UmrahSession, now: number): number {
  return s.finishedAtMs ?? now;
}

export function elapsedMs(s: UmrahSession, now: number): number {
  return activeBetween(s, s.startedAtMs, Math.max(endOf(s, now), s.startedAtMs));
}

export function phaseDurations(s: UmrahSession, now: number): Record<UmrahPhaseKey, number> {
  const out = { ihram: 0, tawaf: 0, sai: 0, halq: 0 } as Record<UmrahPhaseKey, number>;
  for (const k of UMRAH_PHASES) {
    const a = s.phaseStartMs[k];
    if (a === undefined) continue;
    const b = s.phaseEndMs[k] ?? (s.phase === k ? endOf(s, now) : a);
    out[k] = activeBetween(s, a, b);
  }
  return out;
}

/** Per-lap active durations; the first lap starts when the phase started. */
export function lapDurations(s: UmrahSession, kind: 'tawaf' | 'sai'): number[] {
  const laps = kind === 'tawaf' ? s.tawafLapMs : s.saiLapMs;
  let prev = s.phaseStartMs[kind];
  if (prev === undefined) return [];
  return laps.map((t) => {
    const d = activeBetween(s, prev!, t);
    prev = t;
    return d;
  });
}

function enterPhase(s: UmrahSession, next: UmrahPhaseKey, now: number): UmrahSession {
  const cur = s.phase;
  const phaseEndMs = { ...s.phaseEndMs };
  if (cur !== 'done' && phaseEndMs[cur] === undefined) phaseEndMs[cur] = now;
  return { ...s, phase: next, phaseEndMs, phaseStartMs: { ...s.phaseStartMs, [next]: s.phaseStartMs[next] ?? now } };
}

/** Manual "Next step" (Halq -> finish). A paused session is resumed first. */
export function advance(s: UmrahSession, now: number): UmrahSession {
  if (s.phase === 'done') return s;
  const r = resume(s, now);
  const i = UMRAH_PHASES.indexOf(r.phase as UmrahPhaseKey);
  if (i >= UMRAH_PHASES.length - 1) return finish(r, now);
  return enterPhase(r, UMRAH_PHASES[i + 1]!, now);
}

export function finish(s: UmrahSession, now: number): UmrahSession {
  if (s.phase === 'done') return s;
  const r = resume(s, now);
  const phaseEndMs = { ...r.phaseEndMs };
  phaseEndMs[r.phase as UmrahPhaseKey] = phaseEndMs[r.phase as UmrahPhaseKey] ?? now;
  return { ...r, phase: 'done', phaseEndMs, finishedAtMs: now };
}

/**
 * Lap counter hook-up (auto split): a Tawaf lap tapped during Ihram moves to Tawaf first; lap 7 of Tawaf
 * moves on to Sa'i, round 7 of Sa'i moves on to Halq. Laps while paused are ignored.
 */
export function recordLap(s: UmrahSession, kind: 'tawaf' | 'sai', now: number): UmrahSession {
  if (s.phase === 'done' || isPaused(s)) return s;
  let r = s;
  if (kind === 'tawaf' && r.phase === 'ihram') r = enterPhase(r, 'tawaf', now);
  if (kind === 'sai' && (r.phase === 'ihram' || r.phase === 'tawaf')) r = enterPhase(r, 'sai', now);
  if (r.phase !== kind) return r;
  const laps = (kind === 'tawaf' ? r.tawafLapMs : r.saiLapMs).slice();
  if (laps.length >= UMRAH_LAPS) return r;
  laps.push(Math.max(now, laps[laps.length - 1] ?? 0));
  r = kind === 'tawaf' ? { ...r, tawafLapMs: laps } : { ...r, saiLapMs: laps };
  if (laps.length === UMRAH_LAPS) r = enterPhase(r, kind === 'tawaf' ? 'sai' : 'halq', now);
  return r;
}

/** Undo on the lap counter removes the last recorded lap of that kind (does not move phases back). */
export function undoLap(s: UmrahSession, kind: 'tawaf' | 'sai'): UmrahSession {
  if (s.phase === 'done') return s;
  const laps = kind === 'tawaf' ? s.tawafLapMs : s.saiLapMs;
  if (laps.length === 0) return s;
  return kind === 'tawaf' ? { ...s, tawafLapMs: laps.slice(0, -1) } : { ...s, saiLapMs: laps.slice(0, -1) };
}

/** Restores a persisted session safely (bad data -> null; stale > 24 h -> finished at last activity). */
export function restoreSession(raw: unknown, now: number): UmrahSession | null {
  if (!raw || typeof raw !== 'object') return null;
  const s = raw as UmrahSession;
  if (typeof s.id !== 'string' || typeof s.startedAtMs !== 'number' || !Number.isFinite(s.startedAtMs)) return null;
  if (s.phase !== 'done' && !UMRAH_PHASES.includes(s.phase)) return null;
  const clean: UmrahSession = {
    id: s.id,
    startedAtMs: s.startedAtMs,
    phase: s.phase,
    phaseStartMs: { ...(s.phaseStartMs ?? {}) },
    phaseEndMs: { ...(s.phaseEndMs ?? {}) },
    tawafLapMs: Array.isArray(s.tawafLapMs) ? s.tawafLapMs.filter(Number.isFinite).slice(0, UMRAH_LAPS) : [],
    saiLapMs: Array.isArray(s.saiLapMs) ? s.saiLapMs.filter(Number.isFinite).slice(0, UMRAH_LAPS) : [],
    pauses: Array.isArray(s.pauses) ? s.pauses.filter((p) => p && Number.isFinite(p.startMs)) : [],
    finishedAtMs: typeof s.finishedAtMs === 'number' ? s.finishedAtMs : undefined,
  };
  if (clean.phase !== 'done' && now - clean.startedAtMs > UMRAH_MAX_SESSION_MS) {
    const last = Math.max(clean.startedAtMs, ...clean.tawafLapMs, ...clean.saiLapMs, ...Object.values(clean.phaseStartMs).map(Number));
    return finish(clean, last);
  }
  return clean;
}

export function formatClock(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const sec = total % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, '0');
  const ss = String(sec).padStart(2, '0');
  return h > 0 ? `${h}:${mm}:${ss}` : `${mm}:${ss}`;
}

export interface UmrahSummaryLabels {
  header: string; // "My Umrah · {date}"
  total: string;
  phases: Record<UmrahPhaseKey, string>;
  lap: string; // "Lap {n}"
}

/** Plain-text summary for Share. */
export function summaryText(s: UmrahSession, labels: UmrahSummaryLabels, dateLabel: string, now: number): string {
  const d = phaseDurations(s, now);
  const lines = [labels.header.replace('{date}', dateLabel), `${labels.total}: ${formatClock(elapsedMs(s, now))}`, ''];
  for (const k of UMRAH_PHASES) {
    if (s.phaseStartMs[k] === undefined) continue;
    lines.push(`${labels.phases[k]}: ${formatClock(d[k])}`);
    if (k === 'tawaf' || k === 'sai') {
      lapDurations(s, k).forEach((ms, i) => lines.push(`  ${labels.lap.replace('{n}', String(i + 1))}: ${formatClock(ms)}`));
    }
  }
  return lines.join('\n');
}
