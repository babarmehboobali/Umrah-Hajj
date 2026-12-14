/**
 * P8 engine memory line of the QA self-test (C ABI 4 addendum, wrapper engineMemory()): total before the first session,
 * peak during the test, total once every self-test session and group runtime is closed. The test FAILS when the total
 * after closing is above the starting total; with a library or bridge that predates the accounting it says
 * "memory accounting unavailable" and does not fail. The native engine is the stand-in of helpers/ieStandIn.ts; the
 * real library runs the same code on device. Also the read-only memory line of the Network screen's engine card.
 */
jest.mock('@/config/featureFlags', () => ({
  SMARTPATH_ENGINE_ENABLED: true,
  SMARTPATH_ENGINE_BUILD_MARK: 'smartpath-engine-build:on',
  SMARTPATH_ENGINE_SEND_MODE: 'off',
  SMARTPATH_ENGINE_SEND_BUILD_MARK: 'smartpath-engine-send:off',
}));

import * as fs from 'fs';
import * as path from 'path';
import { createInfoEngine } from '@modules/smartpath-infoengine/src/engine';
import { engineMemoryCheck, runEngineSelfTest } from '@/features/smartpath/engineSelfTest';
import { engineMemoryStatusLine } from '@/features/smartpath/engineStatus';
import { STAND_IN_LEAK_BYTES, STAND_IN_SESSION_BYTES, STAND_IN_WORKSPACE_BYTES, standInNative } from './helpers/ieStandIn';

const read = (p: string) => fs.readFileSync(path.join(__dirname, '..', p), 'utf8');
const memLine = (lines: string[]) => lines.filter((l) => l.startsWith('Engine memory: '));

describe('self-test engine memory line (stand-in engine)', () => {
  it('PASS: memory rises during the test and returns to its starting total once every session is closed', async () => {
    const native = standInNative({ memory: 'tracked' });
    const r = await runEngineSelfTest(createInfoEngine(native));
    expect(r.error).toBeUndefined();
    expect(r.status).toBe('PASS');
    const [line, ...more] = memLine(r.lines);
    expect(more).toEqual([]);
    const m = /^Engine memory: start (\d+) B · peak (\d+) B during the test · after closing (\d+) B \(back to start\)$/.exec(line ?? '');
    expect(m).not.toBeNull();
    expect(m![1]).toBe('0');
    expect(m![3]).toBe('0');
    // Two sessions of the main test with their codec workspace, at the least, were open together.
    expect(BigInt(m![2]!)).toBeGreaterThanOrEqual(2n * (STAND_IN_SESSION_BYTES + STAND_IN_WORKSPACE_BYTES));
    expect(native.memoryTotal()).toBe(0n);
    expect(native.count('resetMemoryPeak')).toBe(1);
    // Every created session was closed, the group runtimes' (closed asynchronously) included.
    expect(native.count('sessionClose')).toBe(native.count('sessionCreate'));
    // Order: the sidecar lines, then memory, then the timing / build-mark line last.
    const i = r.lines.indexOf(line!);
    expect(r.lines[i - 1]).toMatch(/^PASS Group sidecar: rotation/);
    expect(r.lines[i + 1]).toMatch(/ ms · local only, nothing transmitted · smartpath-engine-build:on · smartpath-engine-send:off$/);
    expect(r.lines).toHaveLength(i + 2);
  });

  it('PASS from a non-zero start: memory a live runtime already holds is the baseline', async () => {
    const native = standInNative({ memory: 'tracked' });
    const engine = createInfoEngine(native);
    const live = engine.createSession();
    live.configurePractical();
    const baseline = STAND_IN_SESSION_BYTES + STAND_IN_WORKSPACE_BYTES;
    expect(live.memoryBytes?.()).toBe(baseline);
    const r = await runEngineSelfTest(engine);
    expect(r.status).toBe('PASS');
    expect(memLine(r.lines)[0]).toMatch(new RegExp(`^Engine memory: start ${baseline} B · peak \\d+ B during the test · after closing ${baseline} B \\(back to start\\)$`));
    live.close();
    expect(live.memoryBytes?.()).toBeNull();
    expect(native.memoryTotal()).toBe(0n);
  });

  it('FAIL when the total after closing is above the starting total', async () => {
    const native = standInNative({ memory: 'leak' });
    const r = await runEngineSelfTest(createInfoEngine(native));
    expect(r.status).toBe('FAIL');
    const leaked = BigInt(native.count('sessionClose')) * STAND_IN_LEAK_BYTES;
    expect(leaked).toBeGreaterThan(0n);
    expect(r.error).toBe(`engine memory after closing ${leaked} B is above the starting total 0 B`);
    expect(memLine(r.lines)[0]).toMatch(new RegExp(`after closing ${leaked} B \\(${leaked} B not returned\\)$`));
    // Everything else passed; only the timing line is missing.
    expect(r.lines.some((l) => l.includes('nothing transmitted'))).toBe(false);
    expect(r.lines.filter((l) => l.startsWith('PASS Group sidecar: '))).toHaveLength(7);
  });

  it.each([
    ['the library predates the accounting (bridge answers null)', 'predates' as const],
    ['the bridge predates the accounting (method unknown)', undefined],
  ])('PASS with "memory accounting unavailable" when %s', async (_what, memory) => {
    const native = standInNative({ memory });
    const r = await runEngineSelfTest(createInfoEngine(native));
    expect(r.status).toBe('PASS');
    expect(memLine(r.lines)).toEqual(['Engine memory: memory accounting unavailable (library or bridge predates it)']);
    expect(native.count('engineMemory')).toBe(2);
  });

  it('a test failure still closes everything and reports the memory line', async () => {
    const native = standInNative({ memory: 'tracked', tamperAd: true });
    const r = await runEngineSelfTest(createInfoEngine(native));
    expect(r.status).toBe('FAIL');
    expect(r.error).toMatch(/associated data differs/);
    expect(memLine(r.lines)[0]).toMatch(/after closing 0 B \(back to start\)$/);
    expect(native.memoryTotal()).toBe(0n);
  });

  it('UNAVAILABLE engines are not asked for memory', async () => {
    const native = standInNative({ memory: 'tracked', available: false });
    const r = await runEngineSelfTest(createInfoEngine(native));
    expect(r.status).toBe('UNAVAILABLE');
    expect(native.count('engineMemory')).toBe(0);
  });
});

describe('engineMemoryCheck', () => {
  const m = (total: bigint, peak = total) => ({ total, peak });
  it('passes when the total is back to (or below) the start and fails above it', () => {
    expect(engineMemoryCheck(m(100n), m(100n, 9000n))).toEqual({ line: 'Engine memory: start 100 B · peak 9000 B during the test · after closing 100 B (back to start)' });
    expect(engineMemoryCheck(m(100n), m(40n, 9000n)).error).toBeUndefined();
    expect(engineMemoryCheck(m(100n), m(101n, 9000n))).toEqual({
      line: 'Engine memory: start 100 B · peak 9000 B during the test · after closing 101 B (1 B not returned)',
      error: 'engine memory after closing 101 B is above the starting total 100 B',
    });
    expect(engineMemoryCheck(m(5n), m(5n, 7n), false).line).toContain('peak 7 B since start-up');
  });
  it('reports unavailable without failing when either reading is null', () => {
    for (const [a, b] of [[null, m(1n)], [m(1n), null], [null, null]] as const) {
      expect(engineMemoryCheck(a, b)).toEqual({ line: 'Engine memory: memory accounting unavailable (library or bridge predates it)' });
    }
  });
});

describe('engine card memory line (read-only, QA builds)', () => {
  it('formats the totals, translated in ar and ur, and says when accounting is unavailable', () => {
    const t = { totalBytes: 1234567n, peakTotalBytes: 2000000n };
    expect(engineMemoryStatusLine(t, 'en')).toBe('Engine memory (QA): 1,234,567 B held now · peak 2,000,000 B');
    expect(engineMemoryStatusLine({ totalBytes: 0n, peakTotalBytes: 999n }, 'en')).toBe('Engine memory (QA): 0 B held now · peak 999 B');
    expect(engineMemoryStatusLine(null, 'en')).toBe('Engine memory (QA): memory accounting unavailable');
    expect(engineMemoryStatusLine(undefined, 'fr')).toBe(engineMemoryStatusLine(null, 'en'));
    for (const lang of ['ar', 'ur']) {
      const line = engineMemoryStatusLine(t, lang);
      expect(line).toMatch(/[؀-ۿ]/);
      expect(line).toContain('1,234,567 B');
      expect(line).toContain('2,000,000 B');
      expect(engineMemoryStatusLine(null, lang)).not.toBe(engineMemoryStatusLine(null, 'en'));
    }
  });

  it('the Network screen shows it only behind SMARTPATH_ENGINE_ENABLED and reads the engine lazily', () => {
    const scr = read('app/(modals)/connection-status.tsx');
    expect(scr).toMatch(/\{SMARTPATH_ENGINE_ENABLED \? \(\s*<Text testID="engine-memory-status"[\s\S]{0,200}engineMemoryStatusLine\(liveEngineMemory\(\), language\)/);
    expect(scr).not.toMatch(/^import [^;]*from '@modules\/smartpath-infoengine/m);
    expect(scr).toMatch(/function liveEngineMemory\(\)[\s\S]{0,400}require\('@modules\/smartpath-infoengine'\)[\s\S]{0,200}engine\.engineMemory\?\.\(\) \?\? null/);
  });

  it('the self-test screen awaits the self-test (the memory line needs every runtime closed)', () => {
    const scr = read('app/(modals)/smartpath-selftest.tsx');
    expect(scr).toContain('const r = await runEngineSelfTest(getInfoEngine());');
    expect(scr).toContain('disabled={running}');
  });
});
