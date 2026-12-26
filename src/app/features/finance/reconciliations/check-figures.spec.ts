import { describe, expect, it } from 'vitest';
import type { ReconciliationCandidate } from '@data/finance/models/reconciliation.model';
import { amountLines, differenceText, expectedOnStatement, firstOpenDay, isAmountOnly, lockSentence, outstanding, savedUnticked } from './check-figures';

const DENOMINATIONS = [200, 100, 50, 20, 10, 5, 1, 0.5, 0.25];
const total = (lines: readonly { denomination: number; count: number }[] | null) => lines?.reduce((sum, l) => sum + l.denomination * l.count, 0);
const move = (ledgerEntryId: string, amount: number, cleared = false) => ({ ledgerEntryId, amount, cleared }) as ReconciliationCandidate;

describe('a typed amount as the lines the API keeps', () => {
  it('is never written as notes nobody counted', () => {
    const lines = amountLines(8350.75, DENOMINATIONS)!;
    expect(lines).toEqual([
      { denomination: 1, count: 8350 },
      { denomination: 0.5, count: 1 },
      { denomination: 0.25, count: 1 },
    ]);
    expect(isAmountOnly(lines)).toBe(true);
    expect(isAmountOnly([{ denomination: 200 }, { denomination: 1 }])).toBe(false);
  });

  it('is exact to the piastre, zero included', () => {
    for (const amount of [0, 0.25, 19.75, 1234.5, 999999.75]) expect(total(amountLines(amount, DENOMINATIONS))).toBe(amount);
    expect(amountLines(0, DENOMINATIONS)).toEqual([]);
  });

  it('is refused, not rounded, when the denominations cannot make it', () => {
    expect(amountLines(10.1, DENOMINATIONS)).toBeNull();
    expect(amountLines(10, [200, 100, 50])).toBeNull();
    expect(amountLines(1_000_001, DENOMINATIONS)).toBeNull();
  });
});

describe('a bank check', () => {
  const rows = [move('a', 700), move('b', -120.5), move('c', 0.1), move('d', 0.2)];

  it('leaves the unticked movements out of what the statement should say', () => {
    expect(expectedOnStatement(1000, rows, new Set())).toBe(1000);
    expect(outstanding(rows, new Set(['a', 'b']))).toEqual({ in: 700, out: 120.5 });
    expect(expectedOnStatement(1000, rows, new Set(['a', 'b']))).toBe(420.5);
    expect(expectedOnStatement(0.3, rows, new Set(['c', 'd']))).toBe(0);
  });

  it('starts with every box ticked, and opens again as it was left', () => {
    expect(savedUnticked(rows, null).size).toBe(0);
    const left = [move('a', 1, true), move('b', 2)];
    expect([...savedUnticked(left, 50)]).toEqual(['b']);
    expect([...savedUnticked(left, null)]).toEqual(['b']);
    // Everything unticked on purpose: the statement's balance says the ticks were saved.
    expect(savedUnticked([move('a', 1), move('b', 2)], 0).size).toBe(2);
  });
});

describe('the words of a check', () => {
  it('says over or short', () => {
    expect(differenceText(50)).toBe('زيادة 50.00 ج.م.');
    expect(differenceText(-50)).toBe('عجز 50.00 ج.م.');
    expect(differenceText(0)).toBeNull();
  });

  it('says what is locked, up to which day, for every module', () => {
    const said = lockSentence('2026-12-20');
    for (const word of ['20/12/2026', 'المخزون', 'المطبخ', 'الاحتياجات', 'الكفالات', 'القروض']) expect(said).toContain(word);
  });

  it('the next check is after the last one', () => {
    expect(firstOpenDay('2026-12-31')).toBe('2027-01-01');
    expect(firstOpenDay(null)).toBeNull();
  });
});
