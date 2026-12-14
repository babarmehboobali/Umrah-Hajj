/**
 * ISL fix r2 (reviewer observation): the device database clean-up runs even when the fts5 table cannot be created,
 * deleted rows are overwritten (secure_delete), and after stale rows are removed in release the file is compacted
 * (VACUUM) and the WAL truncated.
 */
const calls: string[] = [];
let failFts = false;
let staleCount = 15;
jest.mock('expo-sqlite', () => ({
  openDatabaseAsync: jest.fn(async () => ({
    execAsync: async (sql: string) => {
      calls.push(sql);
      if (failFts && /fts5/.test(sql)) throw new Error('no such module: fts5');
    },
    getFirstAsync: async () => ({ cnt: staleCount }),
    getAllAsync: async () => [],
    runAsync: async (sql: string) => { calls.push(sql); },
  })),
}));

function freshEngine() {
  let eng: typeof import('@/engines/FiqhEngine') | undefined;
  jest.isolateModules(() => { eng = require('@/engines/FiqhEngine'); });
  return eng!.fiqhEngine;
}

beforeEach(() => { calls.length = 0; failFts = false; staleCount = 15; });

it('fts5 creation failing still empties fiqh_rulings (and inserts nothing in release)', async () => {
  failFts = true;
  await freshEngine().initialize('release');
  expect(calls.some((c) => /DELETE FROM fiqh_rulings/.test(c))).toBe(true);
  expect(calls.some((c) => /INSERT INTO/.test(c))).toBe(false);
});
it('secure_delete is on before the delete; VACUUM and WAL truncate follow when stale rows were removed', async () => {
  await freshEngine().initialize('release');
  const i = (re: RegExp) => calls.findIndex((c) => re.test(c));
  expect(i(/PRAGMA secure_delete = ON/)).toBeGreaterThanOrEqual(0);
  expect(i(/PRAGMA secure_delete = ON/)).toBeLessThan(i(/DELETE FROM fiqh_rulings/));
  expect(i(/^VACUUM;$/)).toBeGreaterThan(i(/DELETE FROM fiqh_rulings/));
  expect(i(/wal_checkpoint\(TRUNCATE\)/)).toBeGreaterThan(i(/^VACUUM;$/));
});
it('no VACUUM when nothing stale was removed, nor in the internal review build that writes rows back', async () => {
  staleCount = 0;
  await freshEngine().initialize('release');
  expect(calls.some((c) => /^VACUUM;$/.test(c))).toBe(false);
  staleCount = 15;
  calls.length = 0;
  await freshEngine().initialize('internal-review');
  expect(calls.some((c) => /^VACUUM;$/.test(c))).toBe(false);
  expect(calls.filter((c) => /INSERT INTO fiqh_fts/.test(c)).length).toBe(15);
});
