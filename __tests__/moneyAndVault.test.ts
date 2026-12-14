import {
  BAKED_RATES_AS_OF,
  convertCurrency,
  getEffectiveSarRate,
  calculateBalances,
  calculateSettlements,
  type ExpenseEntry,
  type ExpensePerson,
} from '../src/engines/moneyEngine';
import {
  sanitizeFileName,
  filterPermitsByCategory,
  PERMIT_CATEGORIES,
} from '../src/engines/vaultStorage';
import { LOST_AND_FOUND_OFFICES } from '../src/data/lostAndFound';
import { ATM_EXCHANGE_POINTS } from '../src/data/atmLocations';
import type { PermitDocument } from '../src/types';

describe('moneyEngine — offline currency converter', () => {
  it('exposes a baked-in asOf date string', () => {
    expect(BAKED_RATES_AS_OF).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('converts SAR to PKR and back with 2-decimal rounding', () => {
    const pkr = convertCurrency(100, 'SAR', 'PKR');
    expect(pkr).toBe(7420);
    const backToSar = convertCurrency(7420, 'PKR', 'SAR');
    expect(backToSar).toBe(100);
  });

  it('converts between two non-SAR currencies via SAR pivot', () => {
    // 100 USD -> SAR (100 / 0.2667 = 374.9531...) -> AED (* 0.9793 = 367.19)
    const aed = convertCurrency(100, 'USD', 'AED');
    expect(aed).toBe(367.19);
  });

  it('applies persistent custom rate overrides', () => {
    const custom = { PKR: 80.0 };
    expect(getEffectiveSarRate('PKR', custom)).toBe(80.0);
    expect(convertCurrency(10, 'SAR', 'PKR', custom)).toBe(800);
  });

  it('throws on unknown currency codes', () => {
    expect(() => convertCurrency(10, 'SAR', 'XYZ')).toThrow('Unsupported currency code');
    expect(() => convertCurrency(10, 'FAKE', 'SAR')).toThrow('Unsupported currency code');
  });
});

describe('moneyEngine — group expense splitter', () => {
  const people: ExpensePerson[] = [
    { id: 'p1', name: 'Ahmad' },
    { id: 'p2', name: 'Bilal' },
    { id: 'p3', name: 'Yusuf' },
  ];

  it('calculates equal splits and minimal settle-up transfers whose net balances sum to 0', () => {
    const expenses: ExpenseEntry[] = [
      {
        id: 'e1',
        title: 'Haramain Train Tickets',
        amount: 300,
        currency: 'SAR',
        amountInSar: 300,
        paidById: 'p1',
        splitMode: 'equal',
        participantIds: ['p1', 'p2', 'p3'],
        createdAtMs: 1000,
      },
      {
        id: 'e2',
        title: 'Dinner',
        amount: 90,
        currency: 'SAR',
        amountInSar: 90,
        paidById: 'p2',
        splitMode: 'equal',
        participantIds: ['p1', 'p2', 'p3'],
        createdAtMs: 2000,
      },
    ];

    const balances = calculateBalances(people, expenses);
    const totalNet = balances.reduce((sum, b) => sum + b.netSar, 0);
    expect(Math.abs(totalNet)).toBeLessThanOrEqual(0.02);

    // Total = 390 SAR -> 130 SAR each
    // p1 paid 300 -> +170; p2 paid 90 -> -40; p3 paid 0 -> -130
    expect(balances.find((b) => b.personId === 'p1')?.netSar).toBe(170);
    expect(balances.find((b) => b.personId === 'p2')?.netSar).toBe(-40);
    expect(balances.find((b) => b.personId === 'p3')?.netSar).toBe(-130);

    const settlements = calculateSettlements(balances);
    expect(settlements).toEqual([
      { fromId: 'p3', fromName: 'Yusuf', toId: 'p1', toName: 'Ahmad', amountSar: 130 },
      { fromId: 'p2', fromName: 'Bilal', toId: 'p1', toName: 'Ahmad', amountSar: 40 },
    ]);
  });

  it('calculates custom split shares accurately', () => {
    const expenses: ExpenseEntry[] = [
      {
        id: 'e_custom',
        title: 'SIM cards',
        amount: 100,
        currency: 'SAR',
        amountInSar: 100,
        paidById: 'p1',
        splitMode: 'custom',
        participantIds: ['p1', 'p2', 'p3'],
        customShares: { p1: 50, p2: 30, p3: 20 },
        createdAtMs: 3000,
      },
    ];

    const balances = calculateBalances(people, expenses);
    expect(balances.find((b) => b.personId === 'p1')?.netSar).toBe(50);
    expect(balances.find((b) => b.personId === 'p2')?.netSar).toBe(-30);
    expect(balances.find((b) => b.personId === 'p3')?.netSar).toBe(-20);
  });
});

describe('vaultStorage & offline location datasets', () => {
  it('supports all required document categories and filters properly', () => {
    expect(PERMIT_CATEGORIES).toEqual([
      'passport',
      'visa',
      'nusuk_umrah',
      'nusuk_rawdah',
      'hotel',
      'train',
      'flight',
      'other',
    ]);

    const docs: PermitDocument[] = [
      {
        id: '1',
        title: 'My Passport',
        category: 'passport',
        referenceCode: 'P123',
        dateLabel: '2026-03-01',
        notes: '',
        addedAtMs: 1,
      },
      {
        id: '2',
        title: 'Rawdah Permit',
        category: 'nusuk_rawdah',
        referenceCode: 'R456',
        dateLabel: '2026-03-01',
        notes: '',
        addedAtMs: 2,
      },
    ];

    expect(filterPermitsByCategory(docs, 'all')).toHaveLength(2);
    expect(filterPermitsByCategory(docs, 'passport')).toHaveLength(1);
  });

  it('sanitizes unsafe filenames for local sandbox storage', () => {
    expect(sanitizeFileName('../my passport (scan) #1.pdf')).toBe('.._my_passport_scan_1.pdf');
  });

  it('flags approximate pins on all lost-and-found and ATM entries', () => {
    expect(LOST_AND_FOUND_OFFICES.every((o) => o.approx === true)).toBe(true);
    expect(ATM_EXCHANGE_POINTS.every((p) => p.approx === true)).toBe(true);
  });
});
