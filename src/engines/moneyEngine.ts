export const BAKED_RATES_AS_OF = '2026-03-01';

export interface CurrencyMeta {
  code: string;
  symbol: string;
  /** Units of this currency per 1 SAR */
  sarToUnit: number;
}

export const SUPPORTED_CURRENCIES: CurrencyMeta[] = [
  { code: 'SAR', symbol: '﷼', sarToUnit: 1.0 },
  { code: 'USD', symbol: '$', sarToUnit: 0.2667 },
  { code: 'EUR', symbol: '€', sarToUnit: 0.246 },
  { code: 'GBP', symbol: '£', sarToUnit: 0.211 },
  { code: 'AED', symbol: 'د.إ', sarToUnit: 0.9793 },
  { code: 'PKR', symbol: '₨', sarToUnit: 74.2 },
  { code: 'INR', symbol: '₹', sarToUnit: 22.35 },
  { code: 'BDT', symbol: '৳', sarToUnit: 31.8 },
  { code: 'IDR', symbol: 'Rp', sarToUnit: 4210.0 },
  { code: 'MYR', symbol: 'RM', sarToUnit: 1.18 },
  { code: 'TRY', symbol: '₺', sarToUnit: 9.65 },
  { code: 'EGP', symbol: 'E£', sarToUnit: 13.45 },
  { code: 'KWD', symbol: 'د.ك', sarToUnit: 0.082 },
  { code: 'QAR', symbol: 'ر.ق', sarToUnit: 0.9707 },
  { code: 'BHD', symbol: '.د.ب', sarToUnit: 0.1005 },
  { code: 'OMR', symbol: 'ر.ع.', sarToUnit: 0.1026 },
  { code: 'JOD', symbol: 'د.ا', sarToUnit: 0.1891 },
  { code: 'NGN', symbol: '₦', sarToUnit: 412.0 },
  { code: 'ZAR', symbol: 'R', sarToUnit: 4.88 },
  { code: 'SGD', symbol: 'S$', sarToUnit: 0.358 },
];

export type CustomRatesMap = Record<string, number>;

export function roundMoney(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

/**
 * Returns effective units per 1 SAR for a currency code.
 * Throws an Error for unknown or invalid currency codes.
 */
export function getEffectiveSarRate(
  currencyCode: string,
  customRates: CustomRatesMap = {}
): number {
  const code = currencyCode.trim().toUpperCase();
  if (code === 'SAR') return 1;

  const meta = SUPPORTED_CURRENCIES.find((c) => c.code === code);
  if (!meta) {
    throw new Error(`Unsupported currency code: ${currencyCode}`);
  }

  const override = customRates[code];
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) {
    return override;
  }

  return meta.sarToUnit;
}

/**
 * Converts an amount from `fromCode` to `toCode` using SAR as the pivot currency.
 * Returns a value rounded to 2 decimal places.
 */
export function convertCurrency(
  amount: number,
  fromCode: string,
  toCode: string,
  customRates: CustomRatesMap = {}
): number {
  if (!Number.isFinite(amount)) {
    throw new Error('Amount must be a finite number');
  }
  const fromRate = getEffectiveSarRate(fromCode, customRates);
  const toRate = getEffectiveSarRate(toCode, customRates);

  if (fromCode.trim().toUpperCase() === toCode.trim().toUpperCase()) {
    return roundMoney(amount);
  }

  const amountInSar = amount / fromRate;
  const converted = amountInSar * toRate;
  return roundMoney(converted);
}

export interface ExpensePerson {
  id: string;
  name: string;
}

export type SplitMode = 'equal' | 'custom';

export interface ExpenseEntry {
  id: string;
  title: string;
  amount: number;
  currency: string;
  /** Equivalent value in SAR at time of entry (or computed via current rates) */
  amountInSar: number;
  paidById: string;
  splitMode: SplitMode;
  /** Participant IDs included in equal split */
  participantIds: string[];
  /** Custom shares in the expense's currency (or SAR-normalized shares) keyed by personId */
  customShares?: Record<string, number>;
  createdAtMs: number;
}

export interface PersonBalance {
  personId: string;
  name: string;
  paidSar: number;
  owedSar: number;
  /** Positive means this person should receive money; negative means they owe money */
  netSar: number;
}

export interface SettlementTransfer {
  fromId: string;
  fromName: string;
  toId: string;
  toName: string;
  amountSar: number;
}

/**
 * Computes net SAR balances for each group member across all expenses.
 * The sum of all `netSar` values across all people equals ~0 (within 0.01 rounding).
 */
export function calculateBalances(
  people: ExpensePerson[],
  expenses: ExpenseEntry[],
  customRates: CustomRatesMap = {}
): PersonBalance[] {
  const paidMap: Record<string, number> = {};
  const owedMap: Record<string, number> = {};

  for (const person of people) {
    paidMap[person.id] = 0;
    owedMap[person.id] = 0;
  }

  for (const exp of expenses) {
    if (!(exp.paidById in paidMap)) continue;
    const totalSar =
      Number.isFinite(exp.amountInSar) && exp.amountInSar > 0
        ? exp.amountInSar
        : convertCurrency(exp.amount, exp.currency, 'SAR', customRates);

    paidMap[exp.paidById] = (paidMap[exp.paidById] ?? 0) + totalSar;

    if (exp.splitMode === 'custom' && exp.customShares) {
      const validIds = people
        .map((p) => p.id)
        .filter((id) => typeof exp.customShares?.[id] === 'number' && (exp.customShares?.[id] ?? 0) > 0);
      const rawCustomSum = validIds.reduce((acc, id) => acc + (exp.customShares?.[id] ?? 0), 0);

      if (rawCustomSum > 0) {
        for (const id of validIds) {
          const ratio = (exp.customShares?.[id] ?? 0) / rawCustomSum;
          owedMap[id] = (owedMap[id] ?? 0) + totalSar * ratio;
        }
      } else {
        owedMap[exp.paidById] = (owedMap[exp.paidById] ?? 0) + totalSar;
      }
    } else {
      const activeIds =
        exp.participantIds.filter((id) => id in owedMap).length > 0
          ? exp.participantIds.filter((id) => id in owedMap)
          : people.map((p) => p.id);

      if (activeIds.length > 0) {
        const share = totalSar / activeIds.length;
        for (const id of activeIds) {
          owedMap[id] = (owedMap[id] ?? 0) + share;
        }
      }
    }
  }

  return people.map((p) => {
    const paidSar = roundMoney(paidMap[p.id] ?? 0);
    const owedSar = roundMoney(owedMap[p.id] ?? 0);
    const netSar = roundMoney(paidSar - owedSar);
    return {
      personId: p.id,
      name: p.name,
      paidSar,
      owedSar,
      netSar,
    };
  });
}

/**
 * Generates minimal pairwise settlement transfers in SAR from net balances.
 */
export function calculateSettlements(balances: PersonBalance[]): SettlementTransfer[] {
  const debtors = balances
    .filter((b) => b.netSar < -0.009)
    .map((b) => ({ id: b.personId, name: b.name, amount: Math.abs(b.netSar) }))
    .sort((a, b) => b.amount - a.amount);

  const creditors = balances
    .filter((b) => b.netSar > 0.009)
    .map((b) => ({ id: b.personId, name: b.name, amount: b.netSar }))
    .sort((a, b) => b.amount - a.amount);

  const transfers: SettlementTransfer[] = [];
  let i = 0;
  let j = 0;

  while (i < debtors.length && j < creditors.length) {
    const debtor = debtors[i];
    const creditor = creditors[j];
    if (!debtor || !creditor) break;
    const settleAmount = roundMoney(Math.min(debtor.amount, creditor.amount));

    if (settleAmount >= 0.01) {
      transfers.push({
        fromId: debtor.id,
        fromName: debtor.name,
        toId: creditor.id,
        toName: creditor.name,
        amountSar: settleAmount,
      });
    }

    debtor.amount = roundMoney(debtor.amount - settleAmount);
    creditor.amount = roundMoney(creditor.amount - settleAmount);

    if (debtor.amount < 0.01) i += 1;
    if (creditor.amount < 0.01) j += 1;
  }

  return transfers;
}
