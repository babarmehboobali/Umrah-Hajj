import { create } from 'zustand';
import { createJSONStorage, persist } from 'zustand/middleware';
import { persistStateStorage, registerPersistedStore } from './persistStorage';
import type { CustomRatesMap, ExpenseEntry, ExpensePerson } from '@/engines/moneyEngine';

export const MAX_EXPENSE_ENTRIES = 200;
export const MAX_EXPENSE_PEOPLE = 30;

interface MoneyState {
  fromCurrency: string;
  toCurrency: string;
  customRates: CustomRatesMap;
  people: ExpensePerson[];
  expenses: ExpenseEntry[];
  setPair: (fromCurrency: string, toCurrency: string) => void;
  setCustomRate: (currencyCode: string, sarToUnit: number) => void;
  resetCustomRate: (currencyCode: string) => void;
  resetAllCustomRates: () => void;
  addPerson: (name: string) => ExpensePerson | null;
  removePerson: (id: string) => void;
  addExpense: (entry: ExpenseEntry) => void;
  removeExpense: (id: string) => void;
  clearExpenses: () => void;
}

export const useMoneyStore = create<MoneyState>()(
  persist(
    (set, get) => ({
      fromCurrency: 'SAR',
      toCurrency: 'USD',
      customRates: {},
      people: [
        { id: 'person_me', name: 'Me' },
      ],
      expenses: [],
      setPair: (fromCurrency, toCurrency) => set({ fromCurrency, toCurrency }),
      setCustomRate: (currencyCode, sarToUnit) => {
        const code = currencyCode.trim().toUpperCase();
        if (!Number.isFinite(sarToUnit) || sarToUnit <= 0 || code === 'SAR') return;
        set((s) => ({
          customRates: { ...s.customRates, [code]: sarToUnit },
        }));
      },
      resetCustomRate: (currencyCode) => {
        const code = currencyCode.trim().toUpperCase();
        set((s) => {
          const next = { ...s.customRates };
          delete next[code];
          return { customRates: next };
        });
      },
      resetAllCustomRates: () => set({ customRates: {} }),
      addPerson: (rawName) => {
        const name = rawName.trim();
        if (!name) return null;
        const current = get().people;
        if (current.length >= MAX_EXPENSE_PEOPLE) return null;
        const exists = current.some((p) => p.name.toLowerCase() === name.toLowerCase());
        if (exists) return null;
        const person: ExpensePerson = {
          id: `person_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name,
        };
        set({ people: [...current, person] });
        return person;
      },
      removePerson: (id) =>
        set((s) => {
          if (s.people.length <= 1) return s;
          return {
            people: s.people.filter((p) => p.id !== id),
            expenses: s.expenses.filter((e) => e.paidById !== id),
          };
        }),
      addExpense: (entry) =>
        set((s) => ({
          expenses: [entry, ...s.expenses].slice(0, MAX_EXPENSE_ENTRIES),
        })),
      removeExpense: (id) =>
        set((s) => ({
          expenses: s.expenses.filter((e) => e.id !== id),
        })),
      clearExpenses: () => set({ expenses: [] }),
    }),
    {
      name: 'umrah-money-store-v1',
      storage: createJSONStorage(() => persistStateStorage),
    }
  )
);

/** Secure boot gate: this store is loaded again when its record could not be read at start-up (review D-1). */
registerPersistedStore(useMoneyStore);
