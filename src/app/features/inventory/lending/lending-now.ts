import type { LendingSummary } from '@data/inventory/models/lending.model';
import { countAr, inclusiveDayCount } from '@util/date';

export type LendingStep = 'return' | 'period';

/** A row's button: today's form it opens. */
export interface RowStep {
  readonly step: LendingStep;
  readonly label: string;
}

const isOut = (status: LendingSummary['status']): boolean => status === 'Active' || status === 'PartiallyReturned';
const days = (n: number, one: string, two: string): string => (n === 1 ? one : countAr(n, 'يوم', two, 'أيام', 'يومًا'));

/** «متأخرة 5 أيام», «باقٍ يومان», «مفتوحة منذ 200 يوم»; null for a loan that is not with a family. */
export function dueText(loan: Pick<LendingSummary, 'status' | 'periodType' | 'lentOn' | 'expectedReturnDate'>, today: string): string | null {
  if (!isOut(loan.status)) return null;
  const between = (from: string, to: string): number => inclusiveDayCount(from, to) - 1;
  if (loan.periodType === 'Open' || !loan.expectedReturnDate) {
    const out = between(loan.lentOn, today);
    return out > 0 ? `مفتوحة منذ ${days(out, 'يوم واحد', 'يومين')}` : 'مفتوحة منذ اليوم';
  }
  const left = between(today, loan.expectedReturnDate);
  if (left === 0) return 'موعدها اليوم';
  return left < 0 ? `متأخرة ${days(-left, 'يومًا واحدًا', 'يومين')}` : `باقٍ ${days(left, 'يوم واحد', 'يومان')}`;
}

/** What is still with the family, or waits in the draft: «سرير طبي، كرسي متحرك ×2». */
export function devicesText(loan: Pick<LendingSummary, 'status' | 'devices'>): string {
  if (loan.devices.length) return loan.devices.map((d) => (d.count > 1 ? `${d.nameAr} ×${d.count}` : d.nameAr)).join('، ');
  return loan.status === 'Returned' ? 'أُعيدت كلها' : '—';
}

/** The same in two lines, for a column that may be narrow: the names, which may end in «…», and how many devices they are, which may not. */
export function deviceLines(loan: Pick<LendingSummary, 'status' | 'devices'>): { readonly names: string; readonly count: string | null } {
  const devices = loan.devices.reduce((n, d) => n + d.count, 0);
  return devices > 1
    ? { names: loan.devices.map((d) => d.nameAr).join('، '), count: countAr(devices, 'جهاز', 'جهازان', 'أجهزة', 'جهازًا') }
    : { names: devicesText(loan), count: null };
}

/** The buttons of a loan that is with a family, for who may change loans. */
export function rowSteps(loan: Pick<LendingSummary, 'status' | 'periodType'>, canManage: boolean): readonly RowStep[] {
  if (!canManage || !isOut(loan.status)) return [];
  return [
    { step: 'return', label: 'إرجاع' },
    { step: 'period', label: loan.periodType === 'Open' ? 'تحديد موعد' : 'تمديد' },
  ];
}
