import { money } from '@core/format/format';
import { FinancePermissions } from '@core/permissions/permissions';
import type { CoverageLineItem, LoanDetail, LoanInstallmentItem, LoanWriteOffItem } from '@data/finance/models/loan.model';
import type { MenuItem } from '@ui/menu-button/menu-button';
import { countAr, formatDateOnly } from '@util/date';
import { round2 } from '@util/loan-terms';
import { loanNextStep, type LoanStepRow } from '../../shared/next-step';
import { dueText } from './loans-now';

type Has = (permission: string) => boolean;

/** The API sends the schedule in no order. */
export const inOrder = (schedule: readonly LoanInstallmentItem[]): readonly LoanInstallmentItem[] => [...schedule].sort((a, b) => a.seqNo - b.seqNo);
const unpaid = (d: LoanDetail): readonly LoanInstallmentItem[] => inOrder(d.schedule).filter((i) => i.paidAmount < i.amount);
const openSum = (items: readonly LoanInstallmentItem[]): number => round2(items.reduce((sum, i) => sum + i.amount - i.paidAmount, 0));

/** What is late now. The API counts the late installments (it knows the grace days) and sends no amount, so this is what is
 * left of that many, the oldest first. The only place it is worked out. */
export const lateAmount = (d: LoanDetail): number => openSum(unpaid(d).slice(0, d.loan.figures.late));

/** Choice 15: what a collection suggests - the late amount, else what is unpaid of the installments due up to `today`, else
 * what is left of the next one. Never the API's `amountThisMonth`: it counts whole installments, though part is paid. */
export function suggestedAmount(d: LoanDetail, today: string): number | null {
  const open = unpaid(d);
  if (open.length === 0) return null;
  return lateAmount(d) || openSum(open.filter((i) => i.dueDate <= today)) || openSum(open.slice(0, 1));
}

export interface LoanBox {
  readonly tone: 'danger' | 'info' | 'success' | 'neutral';
  readonly title: string;
  readonly text: string;
}

/** The write-off that stands, if any. */
export const liveWriteOff = (d: LoanDetail): LoanWriteOffItem | null => d.writeOffs.find((w) => w.reversal === null) ?? null;

/** The first thing the window says: what is late, else what comes next, else how the loan ended. */
export function loanBox(d: LoanDetail, today: string): LoanBox {
  const { loan } = d;
  switch (loan.status) {
    case 'Draft':
      return { tone: 'info', title: 'لم يُصرف القرض بعد', text: 'يخرج المال من صندوق القرض الحسن عند الصرف.' };
    case 'PayoutPending':
      return { tone: 'info', title: 'لم يُصرف القرض بعد', text: `مستند الصرف ينتظر ${d.payoutAccountId === null ? 'اختيار الحساب' : 'الترحيل'}. «صرف القرض» يرحّله ويخرج المال فورًا.` };
    case 'AwaitingApproval':
      return { tone: 'info', title: 'القرض ينتظر التفعيل', text: `فعّله، ${loan.isOpeningBalance ? 'ثم تُسجل تحصيلاته.' : 'ثم يمكن صرفه.'}` };
    case 'Paid':
      return { tone: 'success', title: 'سُدّد القرض كله', text: 'لا شيء باقٍ على المقترض.' };
    case 'WrittenOff': {
      const w = liveWriteOff(d);
      return { tone: 'neutral', title: `أُعفي من الباقي ${money(loan.writtenOffAmount)}`, text: w ? [w.reason, w.writtenOffByName, formatDateOnly(w.date)].filter(Boolean).join(' · ') : '' };
    }
    case 'Cancelled':
      return { tone: 'neutral', title: 'أُلغي القرض', text: d.cancelReason ?? '' };
    default: {
      const { late } = loan.figures;
      const due = dueText(loan, today);
      if (late > 0) return { tone: 'danger', title: `متأخر ${money(lateAmount(d))}`, text: `${countAr(late, 'قسط واحد', 'قسطان', 'أقساط', 'قسطًا')}، ${due}` };
      return { tone: 'info', title: `القسط التالي ${money(openSum(unpaid(d).slice(0, 1)))}`, text: due };
    }
  }
}

export interface LoanMain {
  readonly label: string;
  readonly action: 'payout' | 'post' | 'activate' | 'collect';
}

/** The window's one main button: the loan's next step, for who may do it (`loanNextStep`). A waiting payout is posted here;
 * one with no account yet asks for it first, as a new payout does. */
export function loanMain(loan: LoanStepRow, has: Has, hasAccount = true): LoanMain | null {
  const step = loanNextStep(loan, has);
  if (!step) return null;
  return loan.status === 'PayoutPending' ? { label: 'صرف القرض', action: hasAccount ? 'post' : 'payout' } : { label: step.label, action: step.action as LoanMain['action'] };
}

export type LoanMenuId = 'edit' | 'opening' | 'borrower' | 'contact' | 'print' | 'cancel' | 'writeoff';

/** Everything but the main button, each with its call's permission and the states the API takes it in. The API alone knows
 * when the opening figures are locked (409 `Loan.OpeningLocked`); the plain edit of an opening loan is a 409 too. */
export function loanMenu(d: LoanDetail, has: Has): readonly (MenuItem & { readonly id: LoanMenuId })[] {
  const L = FinancePermissions.Loans;
  const { status, isOpeningBalance: opening } = d.loan;
  const manage = has(L.Manage);
  const rows: readonly (readonly [LoanMenuId, string, boolean])[] = [
    ['edit', 'تعديل', manage && !opening && ['Draft', 'AwaitingApproval'].includes(status)],
    ['opening', 'تعديل البيانات الافتتاحية', has(L.Setup) && opening && ['Active', 'AwaitingApproval'].includes(status)],
    ['borrower', 'تعديل المستفيد', manage],
    ['contact', 'تسجيل تواصل', has(L.Collect)],
    ['print', 'طباعة الكشف', true],
    ['cancel', 'إلغاء القرض', manage && ['Draft', 'AwaitingApproval', 'PayoutPending'].includes(status)],
    ['writeoff', 'إعفاء من الباقي', manage && has(L.WriteOff) && status === 'Active'],
  ];
  return rows.filter(([, , shown]) => shown).map(([id, label]) => ({ id, label, path: null, query: null }));
}

export function mayReverseWriteOff(d: LoanDetail, has: Has): boolean {
  const { Loans, Entries } = FinancePermissions;
  return d.loan.status === 'WrittenOff' && has(Loans.Manage) && (has(Entries.Create) || has(Entries.Free));
}

export interface CoverageRow {
  readonly seqNo: number;
  readonly label: string;
  readonly text: string;
}

/** What a collection covers, one row for each installment of the API's preview. */
export function coverageRows(lines: readonly CoverageLineItem[], schedule: readonly LoanInstallmentItem[]): readonly CoverageRow[] {
  return lines.map((l) => {
    const installment = schedule.find((s) => s.seqNo === l.seqNo);
    const rest = l.completes && l.paidBefore > 0 ? 'باقي ' : '';
    return {
      seqNo: l.seqNo,
      label: `${rest}القسط ${l.seqNo}${installment ? ` · ${formatDateOnly(installment.dueDate)}` : ''}`,
      text: l.completes || !installment ? money(l.applied) : `${money(l.applied)} من ${money(round2(installment.amount - l.paidBefore))}`,
    };
  });
}
