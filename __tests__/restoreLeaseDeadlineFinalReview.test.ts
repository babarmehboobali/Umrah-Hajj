/**
 * Final-release S4 contract regressions. Real IdentityRestoreJournal; only storage and time are simulated.
 * These tests do not prove Android/Keystore timing or replace the existing end-to-end S4 integration test.
 * No KDF, production timeout, identity guard, or transaction implementation is changed.
 */
/* eslint-disable @typescript-eslint/no-explicit-any, @typescript-eslint/no-require-imports */
type Journal = typeof import('../src/engines/IdentityRestoreJournal');

function freshJournal() {
  const access = jest.fn();
  const storage = {
    secureGetEncryptedItem: jest.fn(async () => { access(); return null; }),
    secureGetItem: jest.fn(async () => { access(); return null; }),
    secureRemoveItem: jest.fn(async () => { access(); }),
    secureSetItem: jest.fn(async () => { access(); }),
    secureStorageStatus: jest.fn(() => 'ready'),
  };
  let journal!: Journal;
  jest.isolateModules(() => {
    jest.doMock('@/store/secureKv', () => storage);
    journal = require('../src/engines/IdentityRestoreJournal');
  });
  return { journal, access };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  try { expect(jest.getTimerCount()).toBe(0); }
  finally { jest.useRealTimers(); jest.restoreAllMocks(); }
});

describe('S4 final review: restore lease deadline and cleanup ownership', () => {
  it('refuses at the unchanged 8000ms default, leaves identity untouched, and cannot bypass a held writer', async () => {
    const { journal, access } = freshJournal();
    const generation = journal.identityRestoreGeneration();
    const writing = journal.beginIdentityWrite(generation)!;
    expect(typeof writing).toBe('function');
    let granted: (() => void) | undefined;
    let settled = false;
    const waiting = journal.reserveIdentityRestore().then(
      (release) => { settled = true; granted = release; return 'granted'; },
      (error) => { settled = true; return error.code; },
    );
    try {
      expect(journal.identityRestoreRunning()).toBe(true);
      expect(journal.beginIdentityWrite(generation)).toBeNull();
      await jest.advanceTimersByTimeAsync(7999);
      expect(settled).toBe(false);
      await jest.advanceTimersByTimeAsync(1);
      expect(await waiting).toBe('unavailable');
      expect(journal.identityRestoreRunning()).toBe(false);
      expect(journal.identityRestoreGeneration()).toBe(generation);
      const hooks = { beforeCommit: jest.fn(), applyPost: jest.fn(), revertPost: jest.fn() };
      await expect(journal.runRestoreTransaction([], {}, hooks)).rejects.toMatchObject({ code: 'unavailable' });
      expect(journal.identityRestoreGeneration()).toBe(generation);
      for (const hook of Object.values(hooks)) expect(hook).not.toHaveBeenCalled();
      expect(access).not.toHaveBeenCalled();
      writing();
      const retry = await journal.reserveIdentityRestore();
      expect(journal.identityRestoreRunning()).toBe(true);
      retry();
      expect(journal.identityRestoreRunning()).toBe(false);
    } finally { writing(); granted?.(); }
  });

  it('waits for both writer owners, ignores a duplicate release, and cancels the deadline on a timely drain', async () => {
    const { journal } = freshJournal();
    const generation = journal.identityRestoreGeneration();
    const first = journal.beginIdentityWrite(generation)!;
    const second = journal.beginIdentityWrite(generation)!;
    expect(typeof first).toBe('function');
    expect(typeof second).toBe('function');
    let settled = false;
    let granted: (() => void) | undefined;
    const waiting = journal.reserveIdentityRestore().then((release) => { settled = true; granted = release; return release; });
    try {
      first(); first();
      await jest.advanceTimersByTimeAsync(7999);
      expect(settled).toBe(false);
      second();
      const release = await waiting;
      expect(settled).toBe(true);
      expect(jest.getTimerCount()).toBe(0);
      await jest.advanceTimersByTimeAsync(1);
      expect(journal.identityRestoreRunning()).toBe(true);
      release(); release();
      expect(journal.identityRestoreRunning()).toBe(false);
      expect(journal.beginIdentityWrite(generation + 1)).toBeNull();
      const subsequent = journal.beginIdentityWrite(generation)!;
      expect(typeof subsequent).toBe('function');
      subsequent();
    } finally { first(); second(); granted?.(); }
  });

  it('drops expired waiters and clears exactly the currently owned deadline when the writer drains', async () => {
    const { journal } = freshJournal();
    const writing = journal.beginIdentityWrite(journal.identityRestoreGeneration())!;
    let granted: (() => void) | undefined;
    try {
      for (let i = 0; i < 12; i++) {
        const expired = journal.reserveIdentityRestore(5).then(() => 'granted', (error) => error.code);
        await jest.advanceTimersByTimeAsync(5);
        expect(await expired).toBe('unavailable');
        expect(jest.getTimerCount()).toBe(0);
      }
      const live = journal.reserveIdentityRestore(5000).then((release) => { granted = release; return release; });
      const clear = jest.spyOn(globalThis, 'clearTimeout');
      writing();
      const release = await live;
      expect(clear).toHaveBeenCalledTimes(1);
      expect(jest.getTimerCount()).toBe(0);
      release();
    } finally { writing(); granted?.(); }
  });

  it('rejects a competing reservation without releasing or replacing the current owner', async () => {
    const { journal } = freshJournal();
    const generation = journal.identityRestoreGeneration();
    const writing = journal.beginIdentityWrite(generation)!;
    let granted: (() => void) | undefined;
    const original = journal.reserveIdentityRestore(8000).then((release) => { granted = release; return release; });
    try {
      await expect(journal.reserveIdentityRestore(1)).rejects.toMatchObject({ code: 'unavailable' });
      expect(jest.getTimerCount()).toBe(1);
      expect(journal.identityRestoreRunning()).toBe(true);
      expect(journal.beginIdentityWrite(generation)).toBeNull();
      writing();
      const release = await original;
      expect(journal.identityRestoreRunning()).toBe(true);
      release();
      expect(journal.identityRestoreRunning()).toBe(false);
    } finally { writing(); granted?.(); }
  });

  it('keeps storage unchanged and releases the reservation if cache invalidation refuses', async () => {
    const { journal, access } = freshJournal();
    const generation = journal.identityRestoreGeneration();
    const writing = journal.beginIdentityWrite(generation)!;
    const remove = journal.registerIdentityRestoreInvalidator(() => { throw new Error('test invalidation refused'); });
    try {
      await expect(journal.reserveIdentityRestore()).rejects.toMatchObject({ code: 'unavailable' });
      expect(journal.identityRestoreRunning()).toBe(false);
      expect(journal.identityRestoreGeneration()).toBe(generation);
      expect(jest.getTimerCount()).toBe(0);
      expect(access).not.toHaveBeenCalled();
    } finally { remove(); writing(); }
    const release = await journal.reserveIdentityRestore();
    release();
  });
});
