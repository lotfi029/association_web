import { describe, expect, it } from 'vitest';
import { FinancePermissions as P } from '@core/permissions/permissions';
import type { LoanDetail } from '@data/finance/models/loan.model';
import { plainText } from '@util/date';
import { coverageRows,lateAmount, loanBox, loanMain, loanMenu, mayReverseWriteOff, suggestedAmount } from './loan-window';

const TODAY = '2026-12-26';
const L = P.Loans;
const DUE = ['2026-10-10', '2026-11-10', '2026-12-10', '2027-01-10'];

interface Shape {
  readonly status?: string;
  /** What each of the installments of 900 has already. */
  readonly paid?: readonly number[];
  readonly late?: number;
  readonly month?: number;
  readonly opening?: boolean;
  readonly writtenOff?: number;
  readonly writeOffs?: LoanDetail['writeOffs'];
}

/** Four installments of 900, due on the 10th from October; only what the window reads. */
function loan({ status = 'Active', paid = [0, 0, 0, 0], late = 0, month = 0, opening = false, writtenOff = 0, writeOffs = [] }: Shape = {}): LoanDetail {
  const schedule = paid.map((paidAmount, i) => ({ seqNo: i + 1, dueDate: DUE[i], amount: 900, paidAmount, state: 'Due' }));
  const collected = paid.reduce((a, b) => a + b, 0);
  return {
    loan: {
      status, amount: 4000, netDue: 3600, installmentAmount: 900, isOpeningBalance: opening, writtenOffAmount: writtenOff,
      figures: { late, amountThisMonth: month, collected, remaining: 3600 - collected - writtenOff, firstUnpaid: schedule.find((i) => i.paidAmount < i.amount)?.dueDate ?? null },
    },
    // The API's schedule is not in installment order.
    schedule: [...schedule].reverse(), writeOffs, cancelReason: null, payoutNumber: null,
  } as unknown as LoanDetail;
}
const holder = (...held: string[]) => (p: string) => held.includes(p);
const all = (): boolean => true;
const writeOff = (id: string, reversed: boolean): LoanDetail['writeOffs'][number] => ({
  id, date: '2026-12-20', amount: 1800, reason: 'وفاة', hasAttachment: false, attachmentFileName: null, writtenOffBy: 'e', writtenOffByName: 'منى', writtenOffAtUtc: '2026-12-20T09:00:00Z',
  reversal: reversed ? { date: '2026-12-21', reason: 'خطأ', reversedBy: 'e', reversedByName: 'منى', reversedAtUtc: '2026-12-21T09:00:00Z' } : null,
});

describe('what «تحصيل قسط» suggests', () => {
  it('the late amount: what is left of the late installments, oldest first', () => {
    const d = loan({ paid: [900, 300, 0, 0], late: 2, month: 1800 });
    expect(lateAmount(d)).toBe(1500);
    expect(suggestedAmount(d, TODAY)).toBe(1500);
  });
  it('nothing late (the grace days): what is unpaid of the installments due up to today', () => {
    expect(suggestedAmount(loan({ paid: [900, 300, 0, 0], month: 1800 }), TODAY)).toBe(1500);
    expect(suggestedAmount(loan({ paid: [900, 900, 300, 0], month: 900 }), DUE[2])).toBe(600);
  });
  it('nothing due yet: what is left of the next installment, not the whole one the API counts for the month', () => {
    const d = loan({ paid: [900, 900, 900, 250], month: 900 });
    expect(suggestedAmount(d, TODAY)).toBe(650);
    expect(plainText(loanBox(d, TODAY).title)).toBe('القسط التالي 650.00 ج.م.');
  });
  it('nothing left: no suggestion', () => expect(suggestedAmount(loan({ paid: [900, 900, 900, 900] }), TODAY)).toBeNull());
  it('piastres add up', () => {
    const d = loan({ late: 2 });
    expect(lateAmount({ ...d, schedule: d.schedule.map((i) => ({ ...i, amount: 100.1 })) })).toBe(200.2);
  });
});

describe('the box on top of the window', () => {
  const said = (d: LoanDetail): string => {
    const b = loanBox(d, TODAY);
    return plainText(`${b.tone}: ${b.title} | ${b.text}`);
  };
  it('late: how much and for how long', () => expect(said(loan({ late: 2, month: 2700 }))).toBe('danger: متأخر 1,800.00 ج.م. | قسطان، متأخر منذ 77 يومًا'));
  it('not late: the next installment and its day', () => expect(said(loan({ paid: [900, 900, 900, 200] }))).toBe('info: القسط التالي 700.00 ج.م. | يستحق 10/01/2027'));
  it('each waiting state says what it waits for', () => {
    expect(said(loan({ status: 'Draft' }))).toContain('لم يُصرف القرض بعد');
    expect(said(loan({ status: 'PayoutPending' }))).toContain('مستند الصرف ينتظر الترحيل');
    expect(said({ ...loan({ status: 'PayoutPending' }), payoutAccountId: null })).toContain('مستند الصرف ينتظر اختيار الحساب');
    expect(said(loan({ status: 'AwaitingApproval' }))).toContain('ثم يمكن صرفه');
    expect(said(loan({ status: 'AwaitingApproval', opening: true }))).toContain('ثم تُسجل تحصيلاته');
  });
  it('paid, written off and cancelled', () => {
    expect(said(loan({ status: 'Paid', paid: [900, 900, 900, 900] }))).toContain('سُدّد القرض كله');
    expect(said(loan({ status: 'WrittenOff', writtenOff: 1800, writeOffs: [writeOff('b', false), writeOff('a', true)] }))).toBe('neutral: أُعفي من الباقي 1,800.00 ج.م. | وفاة · منى · 20/12/2026');
    expect(said({ ...loan({ status: 'Cancelled' }), cancelReason: 'تراجع' })).toBe('neutral: أُلغي القرض | تراجع');
  });
});

describe('the one main button', () => {
  const main = (status: string, has: (p: string) => boolean = all) => loanMain({ status }, has);
  it('by state', () => {
    expect(['Draft', 'PayoutPending', 'AwaitingApproval', 'Active', 'Paid', 'WrittenOff', 'Cancelled'].map((s) => main(s)?.label ?? null))
      .toEqual(['صرف القرض', 'صرف القرض', 'تفعيل القرض', 'تحصيل قسط', null, null, null]);
    expect([main('Draft')?.action, main('PayoutPending')?.action]).toEqual(['payout', 'post']);
    expect(loanMain({ status: 'PayoutPending' }, all, false)).toEqual({ label: 'صرف القرض', action: 'payout' });
  });
  it('only for who may do it', () => {
    for (const s of ['Draft', 'PayoutPending', 'AwaitingApproval', 'Active']) expect(main(s, holder(L.View))).toBeNull();
    expect(main('AwaitingApproval', holder(L.Setup))?.action).toBe('activate');
    expect(main('Active', holder(L.Manage))).toBeNull();
  });
});

describe('the «…» menu', () => {
  const ids = (d: LoanDetail, has: (p: string) => boolean = all) => loanMenu(d, has).map((m) => m.id);
  it('by state', () => {
    expect(ids(loan({ status: 'Draft' }))).toEqual(['edit', 'borrower', 'contact', 'print', 'cancel']);
    expect(ids(loan({ status: 'PayoutPending' }))).toEqual(['borrower', 'contact', 'print', 'cancel']);
    expect(ids(loan({ status: 'AwaitingApproval', opening: true }))).toEqual(['opening', 'borrower', 'contact', 'print', 'cancel']);
    expect(ids(loan())).toEqual(['borrower', 'contact', 'print', 'writeoff']);
    expect(ids(loan({ status: 'Paid' }))).toEqual(['borrower', 'contact', 'print']);
  });
  it('a reader only prints; the write-off needs both permissions', () => {
    expect(ids(loan(), holder(L.View))).toEqual(['print']);
    expect(ids(loan(), holder(L.WriteOff))).toEqual(['print']);
    expect(ids(loan(), holder(L.WriteOff, L.Manage))).toContain('writeoff');
  });
  it('the write-off is reversed by a manager of loans who also writes entries', () => {
    const off = loan({ status: 'WrittenOff' });
    expect(mayReverseWriteOff(off, holder(L.Manage))).toBe(false);
    expect(mayReverseWriteOff(off, holder(L.Manage, P.Entries.Free))).toBe(true);
    expect(mayReverseWriteOff(off, holder(P.Entries.Create))).toBe(false);
    expect(mayReverseWriteOff(loan(), all)).toBe(false);
  });
});

describe('what an amount covers', () => {
  it('one row for each installment; a part says of how much', () => {
    const d = loan({ paid: [900, 300, 0, 0], late: 2 });
    const lines = [
      { seqNo: 2, applied: 600, completes: true, paidBefore: 300 },
      { seqNo: 3, applied: 150, completes: false, paidBefore: 0 },
    ];
    expect(coverageRows(lines, d.schedule).map((r) => ({ ...r, label: plainText(r.label) }))).toEqual([
      { seqNo: 2, label: 'باقي القسط 2 · 10/11/2026', text: '600.00 ج.م.' },
      { seqNo: 3, label: 'القسط 3 · 10/12/2026', text: '150.00 ج.م. من 900.00 ج.م.' },
    ]);
  });
});
