/**
 * P0-A / A3 follow-up (independent review D-1 and D-4, 2026-12-07).
 * D-1: a store outside the gate's own list whose record could not be read at start-up (protected store locked) must be
 *      loaded again before the gate reports 'safe' after Retry; until then its writes stay refused.
 * D-4: the gate check is bounded; a probe that never settles ends in 'blocked' (Retry and degraded SOS shown).
 */
import * as fs from 'fs';
import * as path from 'path';

const HEALTH = 'umrah-health-store-v1';
const saved = {
  state: {
    waterReminderEnabled: true, waterIntervalMin: 30, lastWaterDrinkAt: null,
    medicines: [{ id: 'm1', name: 'Insulin', dose: '10u', times: ['08:00'], enabled: true, createdAt: 1 }],
    logs: [], cardPrivacy: { showMedicalNotes: true, showHotelRoom: false, showGpsOnCard: false },
  },
  version: 0,
};
const tick = (ms = 50) => new Promise((r) => setTimeout(r, ms));

beforeEach(() => {
  jest.resetModules();
});

test('D-1 after a transient lock and Retry, a store outside the gate list is loaded again and keeps saving', async () => {
  const kv = require('@/store/secureKv');
  const realOpen = jest.requireMock('expo-sqlite').openDatabaseAsync;
  let fail = false;
  kv.__setSecureDbOpener(async (name: string) => { if (fail) throw new Error('database is locked'); return realOpen(name); });
  await kv.secureSetItem(HEALTH, JSON.stringify(saved));
  fail = true; // cold start: Keystore / SQLite busy at module load
  kv.retrySecureStorage();
  const { useHealthStore } = require('@/store/useHealthStore');
  await tick();
  const boot = require('@/features/secureBoot/secureBoot');
  const { useAppStore } = require('@/store/useAppStore');
  expect(await boot.checkSecureBoot([useAppStore])).toBe('blocked');
  fail = false; // the phone unlocks; the user taps Retry
  boot.retrySecureBoot();
  expect(await boot.checkSecureBoot([useAppStore])).toBe('safe');
  expect(useHealthStore.persist.hasHydrated()).toBe(true);
  expect(useHealthStore.getState().medicines.map((m: { name: string }) => m.name)).toEqual(['Insulin']);
  useHealthStore.getState().addMedicine({ name: 'Aspirin', dose: '1', times: ['09:00'], enabled: true });
  await tick();
  const onDisk = JSON.parse(await kv.secureGetItem(HEALTH));
  expect(onDisk.state.medicines.map((m: { name: string }) => m.name).sort()).toEqual(['Aspirin', 'Insulin']);
});

test('D-1 while the protected store stays locked the gate stays blocked and the unread store is never overwritten', async () => {
  const kv = require('@/store/secureKv');
  const realOpen = jest.requireMock('expo-sqlite').openDatabaseAsync;
  let fail = false;
  kv.__setSecureDbOpener(async (name: string) => { if (fail) throw new Error('database is locked'); return realOpen(name); });
  await kv.secureSetItem(HEALTH, JSON.stringify(saved));
  fail = true;
  kv.retrySecureStorage();
  const { useHealthStore } = require('@/store/useHealthStore');
  await tick();
  const boot = require('@/features/secureBoot/secureBoot');
  boot.retrySecureBoot();
  expect(await boot.checkSecureBoot([])).toBe('blocked');
  expect(useHealthStore.persist.hasHydrated()).toBe(false);
  useHealthStore.getState().addMedicine({ name: 'Aspirin', dose: '1', times: ['09:00'], enabled: true });
  await tick();
  fail = false;
  kv.retrySecureStorage();
  const onDisk = JSON.parse(await kv.secureGetItem(HEALTH));
  expect(onDisk.state.medicines.map((m: { name: string }) => m.name)).toEqual(['Insulin']);
});

test('D-1 every store that persists through persistStateStorage registers with the gate', () => {
  const root = path.join(__dirname, '..', 'src');
  const missing: string[] = [];
  const walk = (dir: string) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) walk(p);
      else if (/\.tsx?$/.test(e.name)) {
        const src = fs.readFileSync(p, 'utf8');
        if (/persist(<[^>]*>)?\(/.test(src) && /persistStateStorage/.test(src) && !/registerPersistedStore\(\w+\)/.test(src)) missing.push(p);
      }
    }
  };
  walk(root);
  expect(missing).toEqual([]);
});

test('D-4 a probe that never settles ends in blocked within the time limit', async () => {
  const boot = require('@/features/secureBoot/secureBoot');
  const result = await boot.checkSecureBoot([], () => new Promise(() => undefined), 200);
  expect(result).toBe('blocked');
  expect(boot.SECURE_BOOT_TIMEOUT_MS).toBeGreaterThan(0);
});
