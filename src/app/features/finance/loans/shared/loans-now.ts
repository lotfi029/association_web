import type { LoanListItem } from '@data/finance/models/loan.model';
import { addDays, countAr, formatDateOnly, inclusiveDayCount } from '@util/date';

/** «قريبًا» of an API released before it said so itself (`LoanFigures.dueSoon`). */
const DUE_WITHIN_DAYS = 7;

/** The loans whose money is not out yet: not paid out, waiting for «تفعيل القرض», or a payout left unposted. */
export const WAITING_STATUSES: readonly string[] = ['Draft', 'AwaitingApproval', 'PayoutPending'];

/** What a row needs of a `LoanListItem`. */
export type NowLoan = Pick<LoanListItem, 'number' | 'status' | 'amount' | 'installmentCount' | 'installmentAmount' | 'lastInstallmentAmount' | 'figures'>;

export type NowGroup = 'late' | 'soon' | 'wait';

export interface NowRow<T extends NowLoan> {
  readonly loan: T;
  readonly group: NowGroup;
}

const ORDER: Readonly<Record<NowGroup, number>> = { late: 0, soon: 1, wait: 2 };

/** Why a loan is on «المطلوب الآن», or null when it is not. Late and near are the API's (it knows the grace days
 * and the days of the notification of installments, which holds the same ones). */
export function nowGroup(loan: NowLoan, today: string): NowGroup | null {
  if (WAITING_STATUSES.includes(loan.status)) return 'wait';
  if (loan.status !== 'Active') return null;
  if (loan.figures.late > 0) return 'late';
  const due = loan.figures.firstUnpaid;
  return (loan.figures.dueSoon ?? (due !== null && due <= addDays(today, DUE_WITHIN_DAYS))) ? 'soon' : null;
}

/** The rows of «المطلوب الآن»: the most late first (the oldest unpaid installment), then what is due, then what waits. */
export function loansNow<T extends NowLoan>(loans: readonly T[], today: string): readonly NowRow<T>[] {
  return loans
    .flatMap((loan): NowRow<T>[] => {
      const group = nowGroup(loan, today);
      return group ? [{ loan, group }] : [];
    })
    .sort((a, b) => ORDER[a.group] - ORDER[b.group] || (a.group === 'wait' ? 0 : byDue(a.loan, b.loan)) || a.loan.number.localeCompare(b.loan.number));
}

/** The oldest unpaid installment first; on the same day, the larger balance. */
function byDue(a: NowLoan, b: NowLoan): number {
  return (a.figures.firstUnpaid ?? '').localeCompare(b.figures.firstUnpaid ?? '') || b.figures.remaining - a.figures.remaining;
}

/**
 * «المطلوب»: the API's figure up to the end of the month. An installment that falls in the next month is not in it, so the
 * installment itself is shown. `note` says which. A loan that waits shows its own amount.
 */
export function requiredNow(loan: NowLoan): { readonly amount: number; readonly note: string } {
  const f = loan.figures;
  if (WAITING_STATUSES.includes(loan.status)) return { amount: loan.amount, note: 'قيمة القرض' };
  if (f.requiredThisMonth > 0) {
    const count = countAr(f.requiredThisMonth, 'قسط واحد', 'قسطان', 'أقساط', 'قسطًا');
    return { amount: f.amountThisMonth, note: `${count} حتى آخر الشهر${f.late > 0 ? `، المتأخر ${f.late}` : ''}` };
  }
  const next = f.paidCount === loan.installmentCount - 1 ? loan.lastInstallmentAmount : loan.installmentAmount;
  return { amount: Math.min(f.remaining, next), note: 'القسط القادم' };
}

/** How long a loan is late: from its oldest unpaid installment. */
export const lateSince = (firstUnpaid: string, today: string): string => `متأخر منذ ${countAr(inclusiveDayCount(firstUnpaid, today) - 1, 'يوم', 'يومين', 'أيام', 'يومًا')}`;

/** «الموعد»: how long it is late, when it is due, or what a waiting loan waits for. */
export function dueText(loan: NowLoan, today: string): string {
  if (loan.status === 'Draft') return 'لم يُصرف بعد';
  if (loan.status === 'AwaitingApproval') return 'ينتظر التفعيل';
  if (loan.status === 'PayoutPending') return 'الصرف لم يُرحَّل';
  const due = loan.figures.firstUnpaid;
  if (!due) return '—';
  if (loan.figures.late > 0) return lateSince(due, today);
  if (due === today) return 'يستحق اليوم';
  return `${due < today ? 'استحق' : 'يستحق'} ${formatDateOnly(due)}`;
}
