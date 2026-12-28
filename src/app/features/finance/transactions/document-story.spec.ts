import { describe, expect, it } from 'vitest';
import type { TransactionDetail, TransactionHistoryItem } from '@data/finance/models/transaction.model';
import { amountText, documentSteps, missingFields, moneyPath, pocketMissing, type PostingFields, reverseState } from './document-story';

const doc = (patch: Partial<TransactionDetail> = {}): TransactionDetail =>
  ({
    id: 'd1', number: 'EXP_0001', type: 'Expense', status: 'Approved', date: '2026-12-20', amount: 250, fundNameAr: 'صندوق الخير العام', toFundNameAr: null,
    isInterFund: false, accountId: 'a', accountNameAr: 'الخزينة الرئيسية', fromAccountId: null, fromAccountNameAr: null, toAccountId: null, toAccountNameAr: null,
    categoryId: 'c', categoryNameAr: 'كهرباء', adjustmentSign: null, sourceSupplierNameAr: null, sourceText: null, payeeSupplierNameAr: null, payeeFamilyNameAr: null,
    payeeText: 'شركة الكهرباء', reference: null, reversesTransactionId: null, reversesNumber: null, reversedByTransactionId: null, reversedByNumber: null,
    reversalReason: null, isSystemGenerated: false, needsReview: false, hasAttachment: false, createdBy: 'e1', createdByNameAr: 'منى', createdAtUtc: '2026-12-20T08:00:00Z',
    submittedAtUtc: '2026-12-20T09:00:00Z', approvedByNameAr: 'سعيد', approvedAtUtc: '2026-12-20T09:00:00Z', rejectedAtUtc: null, rejectReason: null,
    cancelledAtUtc: null, cancelReason: null, source: 'Manual', ...patch,
  }) as unknown as TransactionDetail;

const status = (atUtc: string, toStatus: string, patch: Partial<TransactionHistoryItem> = {}): TransactionHistoryItem => ({
  atUtc, kind: 'Status', fromStatus: null, toStatus, employeeId: 'e2', employeeNameAr: 'سعيد', reason: null, auditAction: null, changedColumns: null, ...patch,
});
const audit = (atUtc: string, columns: readonly string[]): TransactionHistoryItem => ({
  atUtc, kind: 'Audit', fromStatus: null, toStatus: null, employeeId: 'e1', employeeNameAr: 'منى', reason: null, auditAction: 'Update', changedColumns: JSON.stringify(columns),
});
const words = (p: ReturnType<typeof moneyPath>) => [p.from, p.via, p.to].map((s) => [s.what, s.name, s.detail].filter(Boolean).join(' '));

describe('moneyPath: from which fund, through which account, to whom', () => {
  it('a payment goes from the fund to the payee, a receipt from the payer to the fund', () => {
    expect(words(moneyPath(doc()))).toEqual(['الصندوق صندوق الخير العام', 'الحساب الخزينة الرئيسية', 'الطرف شركة الكهرباء']);
    expect(words(moneyPath(doc({ type: 'Income', sourceText: 'متبرع' })))).toEqual(['الطرف متبرع', 'الحساب الخزينة الرئيسية', 'الصندوق صندوق الخير العام']);
  });

  it('a transfer goes from account to account, and names both funds when they differ', () => {
    const t = { type: 'Transfer', accountNameAr: null, fromAccountNameAr: 'الخزينة', toAccountNameAr: 'البنك' } as const;
    expect(words(moneyPath(doc(t)))).toEqual(['الحساب الخزينة', 'الصندوق صندوق الخير العام', 'الحساب البنك']);
    expect(words(moneyPath(doc({ ...t, isInterFund: true, toFundNameAr: 'صندوق المطبخ' })))).toEqual(['الحساب الخزينة صندوق الخير العام', 'التحويل بين صندوقين', 'الحساب البنك صندوق المطبخ']);
    expect(moneyPath(doc({ ...t, isInterFund: true, toFundNameAr: null })).to.detail).toBe('—');
  });

  it('a difference follows its sign', () => {
    const d = { type: 'Adjustment', categoryNameAr: 'فروق الجرد' } as const;
    expect(moneyPath(doc({ ...d, adjustmentSign: 1 })).to.what).toBe('الصندوق');
    expect(moneyPath(doc({ ...d, adjustmentSign: -1 })).from.what).toBe('الصندوق');
    expect(moneyPath(doc({ ...d, adjustmentSign: -1 })).to.name).toBe('فروق الجرد');
  });

  it('a reversal is its original the other way round, and «—» until the original is known', () => {
    const r = doc({ type: 'Reversal', payeeText: null, reversesTransactionId: 'd0' });
    expect(words(moneyPath(r, doc()))).toEqual(['الطرف شركة الكهرباء', 'الحساب الخزينة الرئيسية', 'الصندوق صندوق الخير العام']);
    expect(moneyPath(r, null).from.name).toBe('—');
    expect(moneyPath(r, null).to.name).toBe('—');
  });

  it('a name the API did not send is «—»; a loan document without a party names its borrower', () => {
    const bare = doc({ fundNameAr: null as unknown as string, accountNameAr: null, payeeText: null });
    expect(words(moneyPath(bare))).toEqual(['الصندوق —', 'الحساب —', 'الطرف —']);
    expect(moneyPath(doc({ payeeText: null, loanId: 'l1', borrowerName: 'أحمد' })).to.name).toBe('أحمد');
  });
});

describe('amountText', () => {
  it('a hidden amount is «—», one not set yet says so', () => {
    expect(amountText(null)).toBe('—');
    expect(amountText(0)).toBe('لم يُحدَّد');
    expect(amountText(250)).toContain('250.00');
  });
});

describe('missingFields: what a post still asks for', () => {
  const full = { type: 'Expense', date: '2026-12-20', amount: 5, accountId: 'a', categoryId: 'c', fromAccountId: null, toAccountId: null } as const;
  it('gives the key of each field, with its label beside it', () => {
    const said = (f: PostingFields) => missingFields(f).map((m) => [m.field, m.label]);
    expect(missingFields(full)).toEqual([]);
    expect(said({ ...full, accountId: null, categoryId: null, amount: 0 })).toEqual([['accountId', 'الحساب'], ['categoryId', 'البند'], ['amount', 'المبلغ']]);
    expect(said({ ...full, type: 'Transfer', categoryId: null, date: '' })).toEqual([['fromAccountId', 'من حساب'], ['toAccountId', 'إلى حساب'], ['date', 'التاريخ']]);
    expect(missingFields({ ...full, type: 'Reversal', accountId: null, categoryId: null })).toEqual([]);
  });
});

describe('documentSteps: the timeline', () => {
  const titles = (d: TransactionDetail, h: readonly TransactionHistoryItem[] = []) => documentSteps(d, h, null).map((s) => s.title);

  it('created then posted; a send in the same moment is not a step of its own', () => {
    expect(documentSteps(doc(), [], null).map((s) => [s.title, s.by, s.atUtc])).toEqual([
      ['أُنشئ المستند', 'منى', '2026-12-20T08:00:00Z'],
      ['رُحّل', 'سعيد', '2026-12-20T09:00:00Z'],
    ]);
    expect(titles(doc({ submittedAtUtc: '2026-12-20T08:30:00Z' }), [status('2026-12-20T08:30:00Z', 'PendingApproval')])).toEqual(['أُنشئ المستند', 'أُرسل للترحيل', 'رُحّل']);
  });

  it('a module’s document came from it, made by «النظام» when nobody did', () => {
    const [first] = documentSteps(doc({ source: 'Kitchen', isSystemGenerated: true, createdBy: null, createdByNameAr: null }), [], null);
    expect([first.title, first.by]).toEqual(['وصل من المطبخ', 'النظام']);
  });

  it('a name that is not known is left out, never called «النظام»', () => {
    expect(documentSteps(doc({ createdByNameAr: null }), [], null)[0].by).toBeNull();
    expect(documentSteps(doc({ approvedByNameAr: null }), [status('2026-12-20T09:00:00Z', 'Approved', { employeeNameAr: null })], null)[1].by).toBeNull();
  });

  it('an edit names what changed; the audit row of a post is not an edit', () => {
    const h = [audit('2026-12-20T08:20:00Z', ['Amount', 'AccountId']), audit('2026-12-20T09:00:00Z', ['Status', 'ApprovedBy', 'AccountId'])];
    const steps = documentSteps(doc(), h, null);
    expect(steps.map((s) => s.title)).toEqual(['أُنشئ المستند', 'عُدّلت المسودة', 'رُحّل']);
    expect(steps[1].note).toBe('المبلغ، الحساب');
  });

  it('the file stands under the step that brought it, else under the creation', () => {
    const d = doc({ hasAttachment: true });
    expect(documentSteps(d, [], null).map((s) => s.file)).toEqual([true, false]);
    const h = [audit('2026-12-20T08:10:00Z', ['AttachmentPath']), audit('2026-12-20T08:20:00Z', ['AttachmentPath', 'AttachmentFileName'])];
    expect(documentSteps(d, h, null).map((s) => [s.title, s.file, s.atUtc])).toEqual([
      ['أُنشئ المستند', false, '2026-12-20T08:00:00Z'],
      ['أُرفق الملف', true, '2026-12-20T08:20:00Z'],
      ['رُحّل', false, '2026-12-20T09:00:00Z'],
    ]);
    expect(documentSteps(doc(), h, null).some((s) => s.file)).toBe(false);
  });

  it('a cancelled or rejected document ends with its reason', () => {
    const c = doc({ status: 'Cancelled', submittedAtUtc: null, approvedAtUtc: null, cancelledAtUtc: '2026-12-21T09:00:00Z', cancelReason: 'مكرر' });
    const last = documentSteps(c, [status('2026-12-21T09:00:00Z', 'Cancelled')], null).at(-1)!;
    expect([last.title, last.by, last.note]).toEqual(['أُلغي', 'سعيد', 'السبب: مكرر']);
    const r = doc({ status: 'Rejected', approvedAtUtc: null, rejectedAtUtc: '2026-12-21T09:00:00Z', rejectReason: 'ناقص' });
    expect(documentSteps(r, [], null).at(-1)!.note).toBe('السبب: ناقص');
  });

  it('reviewed is the last change of the flag after the post, and only once it is clear', () => {
    const h = [audit('2026-12-22T09:00:00Z', ['NeedsReview', 'NeedsReviewReason'])];
    expect(titles(doc(), h)).toEqual(['أُنشئ المستند', 'رُحّل', 'تمت المراجعة']);
    expect(titles(doc({ needsReview: true }), h)).toEqual(['أُنشئ المستند', 'رُحّل']);
  });

  it('a reversed document ends with its reversal: when, by whom and why come from the reversal itself', () => {
    const d = doc({ reversedByTransactionId: 'r1', reversedByNumber: 'REV_0001' });
    const reversal = doc({ id: 'r1', type: 'Reversal', approvedAtUtc: '2026-12-23T09:00:00Z', approvedByNameAr: 'هدى', reversalReason: 'سُجّل مرتين' });
    const last = documentSteps(d, [], reversal).at(-1)!;
    expect([last.title, last.other, last.by, last.atUtc, last.note]).toEqual(['عُكس بالمستند', { id: 'r1', number: 'REV_0001', link: 'reversed-by' }, 'هدى', '2026-12-23T09:00:00Z', 'السبب: سُجّل مرتين']);
    const unread = documentSteps(d, [], null).at(-1)!;
    expect([unread.by, unread.atUtc, unread.note]).toEqual([null, null, null]);
    expect(documentSteps(d, [], { ...reversal, status: 'Draft' }).at(-1)!.title).toBe('ينتظر الترحيل مستند عكسه');
  });

  it('a reversal starts from the document it reverses, with the reason', () => {
    const [first] = documentSteps(doc({ type: 'Reversal', source: 'Loans', reversesTransactionId: 'd0', reversesNumber: 'EXP_0000', reversalReason: 'خطأ' }), [], null);
    expect([first.title, first.other, first.note]).toEqual(['أُنشئ عكسًا للمستند', { id: 'd0', number: 'EXP_0000', link: 'reverses' }, 'السبب: خطأ']);
  });
});

describe('reverseState', () => {
  const REVERSE = 'Finance.Transactions.Reverse';
  const SUBMIT = 'Finance.Transactions.Submit';
  const has = (...held: string[]) => (p: string) => held.includes(p);

  it('offers it, blocks it with the reason, or says it needs the post permission', () => {
    expect(reverseState(doc({ reverseBlocked: null }), has(REVERSE, SUBMIT))).toEqual({ kind: 'ready', posts: true });
    expect(reverseState(doc({ reverseBlocked: { code: 'Loan.HasCollections', message: 'للقرض تحصيلات قائمة.' } }), has(REVERSE, SUBMIT))).toEqual({ kind: 'blocked', message: 'للقرض تحصيلات قائمة.' });
    expect(reverseState(doc({ reverseBlocked: null }), has(REVERSE))).toEqual({ kind: 'needs-submit' });
  });

  it('nothing for a document that is not posted, or without the permission', () => {
    expect(reverseState(doc({ status: 'Draft', reverseBlocked: null }), has(REVERSE, SUBMIT))).toBeNull();
    expect(reverseState(doc({ reverseBlocked: { code: 'x', message: 'y' } }), has(SUBMIT))).toBeNull();
  });

  it('an API that does not say falls back to the old rules and the old two steps', () => {
    expect(reverseState(doc(), has(REVERSE))).toEqual({ kind: 'ready', posts: false });
    expect(reverseState(doc({ type: 'Reversal' }), has(REVERSE, SUBMIT))).toBeNull();
    expect(reverseState(doc({ reversedByTransactionId: 'r1' }), has(REVERSE, SUBMIT))).toBeNull();
  });
});

describe('pocketMissing: money out of a program\u2019s pocket', () => {
  const funds = [
    { id: 'top', nameAr: 'صندوق الكفالات', isActive: true, parentFundId: null, balance: 0 },
    { id: 'pocket', nameAr: 'برنامج', isActive: true, parentFundId: 'top', balance: 100 },
  ];
  const out = { type: 'Expense' as const, fundId: 'pocket', toFundId: null, supplierId: null, notes: 'سبب' };
  it('needs the permission and a reason', () => {
    expect(pocketMissing(funds, out, true)).toEqual([]);
    expect(pocketMissing(funds, out, false).map((m) => m.label)).toEqual(['صلاحية إخراج المال من جيب برنامج']);
    expect(pocketMissing(funds, { ...out, notes: ' ' }, true).map((m) => m.field)).toEqual(['notes']);
    expect(pocketMissing(funds, { ...out, fundId: 'other' }, false)).toEqual([]);
  });
});
