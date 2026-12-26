import { money } from '@core/format/format';
import { addDays, formatDateOnly } from '@util/date';
import type { CashCountLineInput, ReconciliationCandidate, ReconciliationKind } from '@data/finance/models/reconciliation.model';

/** The figures of a cash count or a bank check while it is typed, and its words. Pure: the server computes them again. */

export const round2 = (value: number): number => Math.round(value * 100) / 100;

/** What the server allows of one denomination. */
const MAX_COUNT = 1_000_000;

/**
 * An amount typed as one figure, in the lines the API keeps (it stores a count by denomination only): pounds as «1», the
 * rest in the smaller ones - never as 200s and 100s nobody counted. Null when the denominations can't make it.
 */
export function amountLines(amount: number, denominations: readonly number[]): readonly CashCountLineInput[] | null {
  let left = Math.round(amount * 100);
  const lines: CashCountLineInput[] = [];
  for (const denomination of denominations.filter((d) => d <= 1).sort((a, b) => b - a)) {
    const piastres = Math.round(denomination * 100);
    const count = Math.floor(left / piastres);
    if (count > MAX_COUNT) return null;
    if (count > 0) lines.push({ denomination, count });
    left -= count * piastres;
  }
  return left === 0 ? lines : null;
}

/** The lines hold one typed amount (`amountLines`), not a count by denomination. */
export function isAmountOnly(lines: readonly { readonly denomination: number }[]): boolean {
  return lines.every((l) => l.denomination <= 1);
}

/** The movements not on the statement yet: money in and money out, both positive. */
export function outstanding(rows: readonly ReconciliationCandidate[], unticked: ReadonlySet<string>): { readonly in: number; readonly out: number } {
  let inSum = 0;
  let outSum = 0;
  for (const row of rows) {
    if (!unticked.has(row.ledgerEntryId)) continue;
    if (row.amount > 0) inSum += row.amount;
    else outSum -= row.amount;
  }
  return { in: round2(inSum), out: round2(outSum) };
}

/** What the bank's statement should say: the books without what is not on it yet. */
export function expectedOnStatement(system: number, rows: readonly ReconciliationCandidate[], unticked: ReadonlySet<string>): number {
  const o = outstanding(rows, unticked);
  return round2(system - o.in + o.out);
}

/**
 * The boxes to leave empty when a check opens. The ticks are saved before the statement's balance, so a check with neither
 * was left before its movements were ever shown: every box starts ticked, like a new one.
 */
export function savedUnticked(rows: readonly ReconciliationCandidate[], statementBalance: number | null): ReadonlySet<string> {
  if (statementBalance === null && !rows.some((r) => r.cleared)) return new Set();
  return new Set(rows.filter((r) => !r.cleared).map((r) => r.ledgerEntryId));
}

/** «زيادة …» or «عجز …»; null when there is none. */
export function differenceText(difference: number): string | null {
  if (difference === 0) return null;
  return `${difference > 0 ? 'زيادة' : 'عجز'} ${money(Math.abs(difference))}`;
}

/** What saving locks: an approved check refuses any document on the account dated up to its day, from every module. */
export function lockSentence(date: string): string {
  if (!date) return 'اكتب التاريخ لنعرف ما سيُقفل.';
  return `بعد الحفظ تُقفل كل التواريخ حتى ${formatDateOnly(date)} على هذا الحساب لكل الوحدات: المخزون والمطبخ والاحتياجات والكفالات والقروض أيضًا، لا الحسابات وحدها.`;
}

export interface CheckWords {
  readonly name: string;
  readonly account: string;
  readonly date: string;
  readonly typed: string;
  readonly book: string;
  readonly wait: string;
  readonly save: string;
  readonly cancel: string;
}

const WORDS: Readonly<Record<ReconciliationKind, CheckWords>> = {
  CashCount: {
    name: 'جرد',
    account: 'الخزينة',
    date: 'حتى تاريخ',
    typed: 'المعدود فعلًا (ج.م)',
    book: 'المسجَّل في الخزينة',
    wait: 'عُدّ المال واكتب المبلغ، ونحسب الفرق.',
    save: 'حفظ الجرد',
    cancel: 'إلغاء الجرد',
  },
  BankStatement: {
    name: 'مطابقة',
    account: 'الحساب البنكي',
    date: 'تاريخ الكشف',
    typed: 'الرصيد في كشف البنك (ج.م)',
    book: 'المتوقع في الكشف',
    wait: 'اكتب رصيد الكشف، ونحسب الفرق.',
    save: 'حفظ المطابقة',
    cancel: 'إلغاء المطابقة',
  },
};

export function checkWords(kind: ReconciliationKind): CheckWords {
  return WORDS[kind];
}

/** The first day a new check of the account may take (it comes after the last one); null when it was never checked. */
export function firstOpenDay(lastReconciledOn: string | null | undefined): string | null {
  return lastReconciledOn ? addDays(lastReconciledOn, 1) : null;
}
