import type { PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';

/** R2W2 (C6): the loan screens' own pills — labels from `enum-labels.ts` (the API wording), variants here;
 * the shared `STATUS_MAP` is untouched. */
export interface Pill {
  readonly variant: PillVariant;
  readonly label: string;
}

const LIFECYCLE: Readonly<Record<string, PillVariant>> = {
  Draft: 'neutral',
  AwaitingApproval: 'warning',
  PayoutPending: 'warning',
  Active: 'info',
  Paid: 'success',
  WrittenOff: 'archived',
  Cancelled: 'archived',
};
const DISPLAY: Readonly<Record<string, PillVariant>> = {
  NotStarted: 'neutral',
  Regular: 'success',
  Late: 'danger',
  Paid: 'info',
  WrittenOff: 'archived',
  Cancelled: 'archived',
  NoFunding: 'neutral',
};
const INSTALLMENT: Readonly<Record<string, PillVariant>> = {
  Paid: 'success',
  Partial: 'warning',
  Late: 'danger',
  Due: 'info',
  Upcoming: 'neutral',
};

export const loanStatusPill = (status: string): Pill => ({ variant: LIFECYCLE[status] ?? 'neutral', label: enumLabel('loanStatus', status) });
export const displayStatusPill = (status: string): Pill => ({ variant: DISPLAY[status] ?? 'neutral', label: enumLabel('borrowerStatus', status) });
export const installmentPill = (state: string): Pill => ({ variant: INSTALLMENT[state] ?? 'neutral', label: enumLabel('loanInstallmentState', state) });
export const checkPill = (check: string): Pill =>
  check === 'Ok' ? { variant: 'success', label: enumLabel('loanPaymentCheck', 'Ok') } : { variant: 'warning', label: enumLabel('loanPaymentCheck', 'AmountDiffers') };

/** A fraction as a percent: 0.375 → «37.5٪». */
export function percent(fraction: number | null | undefined): string {
  if (fraction === null || fraction === undefined || Number.isNaN(fraction)) return '—';
  return `${new Intl.NumberFormat('en-US', { maximumFractionDigits: 1 }).format(fraction * 100)}٪`;
}

/** The loan fund access message (R3, the loan tabs are `scope: null`). */
export const NO_LOAN_FUND_ACCESS = 'ليس لديك وصول إلى صندوق القرض الحسن — اطلب من المدير المالي إضافتك';

/** C-3/C-5: the loan fund is missing or inactive (`loanFundId` null) — never the access message. */
export const LOAN_FUND_INACTIVE = 'صندوق القرض الحسن غير مفعّل';

/** C-5: the readiness read failed — the page still shows; never the access message. */
export const LOAN_READINESS_ERROR = 'تعذّر التحقق من إعداد القروض';
