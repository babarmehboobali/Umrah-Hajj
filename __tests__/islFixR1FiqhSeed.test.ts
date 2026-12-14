/**
 * ISL fix r1, D1: FiqhEngine.initialize() writes only the rulings this build may show into the on-device database.
 * In a release build no ruling is approved, so the tables are emptied and nothing is inserted (also clearing rulings
 * that an older build had already written). The internal review build seeds every ruling.
 */
const calls: { sql: string; params?: unknown[] }[] = [];
let storedCount = 15;
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => ({
    execAsync: async (sql: string) => { calls.push({ sql }); },
    getFirstAsync: async () => ({ cnt: storedCount }),
    getAllAsync: async () => [],
    runAsync: async (sql: string, params: unknown[]) => { calls.push({ sql, params }); },
  })),
}));

import { FIQH_RULINGS } from '@/data/fiqhDatabase';

function freshEngine() {
  let mod: typeof import('@/engines/FiqhEngine') | undefined;
  jest.isolateModules(() => { mod = require('@/engines/FiqhEngine'); });
  return mod!.fiqhEngine;
}

const inserts = () => calls.filter((c) => /INSERT INTO fiqh_rulings/.test(c.sql)).map((c) => String(c.params?.[0]));
const clears = () => calls.filter((c) => /DELETE FROM fiqh_rulings/.test(c.sql) && /DELETE FROM fiqh_fts/.test(c.sql));

describe('D1 fiqh database seeding follows the content channel', () => {
  beforeEach(() => { calls.length = 0; });

  it('release: writes no ruling and clears rulings left by an older build', async () => {
    storedCount = 15; // an older build had already written all rulings
    const engine = freshEngine();
    await engine.initialize('release');
    expect(inserts()).toEqual([]);
    expect(clears().length).toBeGreaterThan(0);
  });

  it('release on a fresh install: still writes nothing', async () => {
    storedCount = 0;
    const engine = freshEngine();
    await engine.initialize('release');
    expect(inserts()).toEqual([]);
  });

  it('internal review: seeds every ruling, each once', async () => {
    storedCount = 0;
    const engine = freshEngine();
    await engine.initialize('internal-review');
    expect(inserts().sort()).toEqual(FIQH_RULINGS.map((r) => r.id).sort());
  });
});
