import {
  advance, elapsedMs, finish, formatClock, isPaused, lapDurations, pause, phaseDurations, recordLap, restoreSession, resume,
  startSession, summaryText, undoLap, UMRAH_MAX_SESSION_MS, type UmrahSession,
} from '../src/features/umrahTimer/umrahTimerMachine';
import { afterDecision, initialReviewState, shouldAskForReview, type ReviewState } from '../src/features/review/reviewGate';

const T0 = 1_800_000_000_000;
const MIN = 60_000;

describe('Umrah timer state machine', () => {
  it('runs ihram -> tawaf (7 laps, auto) -> sai (7, auto) -> halq -> finish with per-lap times', () => {
    let s = startSession(T0, 'u1');
    s = advance(s, T0 + 10 * MIN); // manual: Ihram done
    expect(s.phase).toBe('tawaf');
    for (let i = 1; i <= 7; i++) s = recordLap(s, 'tawaf', T0 + 10 * MIN + i * 5 * MIN);
    expect(s.phase).toBe('sai'); // auto split at lap 7
    for (let i = 1; i <= 7; i++) s = recordLap(s, 'sai', T0 + 45 * MIN + i * 4 * MIN);
    expect(s.phase).toBe('halq');
    s = finish(s, T0 + 90 * MIN);
    expect(s.phase).toBe('done');
    expect(elapsedMs(s, T0 + 999 * MIN)).toBe(90 * MIN); // frozen after finish
    const d = phaseDurations(s, T0 + 90 * MIN);
    expect(d).toEqual({ ihram: 10 * MIN, tawaf: 35 * MIN, sai: 28 * MIN, halq: 17 * MIN });
    expect(lapDurations(s, 'tawaf')).toEqual(Array(7).fill(5 * MIN));
    expect(lapDurations(s, 'sai')).toEqual(Array(7).fill(4 * MIN));
  });

  it('pause/resume excludes paused time from total, phase and lap', () => {
    let s = startSession(T0, 'u2');
    s = recordLap(s, 'tawaf', T0 + 5 * MIN); // lap counter during Ihram -> enters Tawaf (lap 1 = 0)
    expect(s.phase).toBe('tawaf');
    s = pause(s, T0 + 6 * MIN);
    expect(isPaused(s)).toBe(true);
    expect(recordLap(s, 'tawaf', T0 + 7 * MIN)).toBe(s); // laps while paused are ignored
    expect(elapsedMs(s, T0 + 20 * MIN)).toBe(6 * MIN); // frozen while paused
    s = resume(s, T0 + 16 * MIN);
    s = recordLap(s, 'tawaf', T0 + 20 * MIN);
    expect(elapsedMs(s, T0 + 20 * MIN)).toBe(10 * MIN);
    expect(lapDurations(s, 'tawaf')).toEqual([0, 5 * MIN]);
    expect(pause(pause(s, T0 + 21 * MIN), T0 + 22 * MIN).pauses.length).toBe(s.pauses.length + 1); // idempotent
  });

  it('survives an app kill: JSON round-trip restores the exact elapsed time', () => {
    let s = startSession(T0, 'u3');
    s = advance(s, T0 + 3 * MIN);
    s = recordLap(s, 'tawaf', T0 + 8 * MIN);
    s = pause(s, T0 + 9 * MIN);
    const json = JSON.parse(JSON.stringify(s));
    const r = restoreSession(json, T0 + 60 * MIN)!; // "app killed" for 51 minutes while paused
    expect(r).toEqual(s);
    expect(elapsedMs(r, T0 + 60 * MIN)).toBe(9 * MIN);
    const running = restoreSession(JSON.parse(JSON.stringify(resume(r, T0 + 60 * MIN))), T0 + 70 * MIN)!;
    expect(elapsedMs(running, T0 + 70 * MIN)).toBe(19 * MIN);
  });

  it('rejects corrupt data and auto-finishes a session forgotten for > 24 h', () => {
    expect(restoreSession(null, T0)).toBeNull();
    expect(restoreSession({ id: 1 }, T0)).toBeNull();
    expect(restoreSession({ id: 'x', startedAtMs: T0, phase: 'zzz' }, T0)).toBeNull();
    let s = startSession(T0, 'u4');
    s = recordLap(s, 'tawaf', T0 + 30 * MIN);
    const r = restoreSession(s, T0 + UMRAH_MAX_SESSION_MS + 1)!;
    expect(r.phase).toBe('done');
    expect(r.finishedAtMs).toBe(T0 + 30 * MIN);
  });

  it('undo removes the last lap; laps cap at 7; summary text lists phases and laps', () => {
    let s = startSession(T0, 'u5');
    s = recordLap(s, 'tawaf', T0 + MIN);
    s = recordLap(s, 'tawaf', T0 + 2 * MIN);
    s = undoLap(s, 'tawaf');
    expect(s.tawafLapMs.length).toBe(1);
    const txt = summaryText(
      s,
      { header: 'My Umrah · {date}', total: 'Total', phases: { ihram: 'Ihram', tawaf: 'Tawaf', sai: "Sa'i", halq: 'Halq' }, lap: 'Lap {n}' },
      '1 Jan',
      T0 + 3 * MIN,
    );
    expect(txt).toContain('My Umrah · 1 Jan');
    expect(txt).toContain('Total: 3:00');
    expect(txt).toContain('  Lap 1: 0:00');
    expect(txt).not.toContain("Sa'i");
  });

  it('formats clocks', () => {
    expect(formatClock(0)).toBe('0:00');
    expect(formatClock(65_000)).toBe('1:05');
    expect(formatClock(3_725_000)).toBe('1:02:05');
  });
});

describe('in-app review gate', () => {
  const DAY = 24 * 3600_000;
  const ok = (over: Partial<ReviewState> = {}): ReviewState => ({ ...initialReviewState(T0 - 10 * DAY), launches: 9, ...over });
  it('asks after a positive moment when all gates pass', () => {
    expect(shouldAskForReview(ok(), 'umrah_finished', T0, false)).toEqual({ ask: true });
  });
  it('blocks: too new, few launches, cooldown, recent error, sensitive screen', () => {
    expect(shouldAskForReview(ok({ installedAtMs: T0 - 2 * DAY }), 'umrah_finished', T0, false)).toEqual({ ask: false, reason: 'too_new' });
    expect(shouldAskForReview(ok({ launches: 4 }), 'umrah_finished', T0, false)).toEqual({ ask: false, reason: 'few_launches' });
    expect(shouldAskForReview(ok({ lastAskedMs: T0 - 89 * DAY }), 'umrah_finished', T0, false)).toEqual({ ask: false, reason: 'cooldown' });
    expect(shouldAskForReview(ok({ lastAskedMs: T0 - 91 * DAY }), 'umrah_finished', T0, false)).toEqual({ ask: true });
    expect(shouldAskForReview(ok({ lastErrorMs: T0 - 60_000 }), 'group_reunited', T0, false)).toEqual({ ask: false, reason: 'recent_error' });
    expect(shouldAskForReview(ok(), 'umrah_finished', T0, true)).toEqual({ ask: false, reason: 'sensitive_screen' });
  });
  it('3rd successful session only; pending retry only when pending', () => {
    expect(shouldAskForReview(ok({ successfulSessions: 2 }), 'session_success', T0, false).ask).toBe(false);
    expect(shouldAskForReview(ok({ successfulSessions: 3 }), 'session_success', T0, false).ask).toBe(true);
    expect(shouldAskForReview(ok(), 'pending', T0, false).ask).toBe(false);
    expect(shouldAskForReview(ok({ pending: true }), 'pending', T0, false).ask).toBe(true);
  });
  it('remembers a moment blocked by a sacred/SOS screen and records the ask time', () => {
    const st = ok();
    const blocked = afterDecision(st, shouldAskForReview(st, 'umrah_finished', T0, true), T0);
    expect(blocked.pending).toBe(true);
    const asked = afterDecision(blocked, { ask: true }, T0 + 1);
    expect(asked).toMatchObject({ pending: false, lastAskedMs: T0 + 1 });
    expect(afterDecision(st, { ask: false, reason: 'cooldown' }, T0)).toBe(st);
  });
});
