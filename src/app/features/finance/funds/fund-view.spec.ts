import { describe, expect, it } from 'vitest';
import type { FundChange, FundDocument, FundSummary } from '@data/finance/models/fund.model';
import { changeText, documentAccounts, documentEffect, documentTitle, fundFigures, fundPills, fundRows, fundStop, fundsTotal, otherFund, partNote, waitingText } from './fund-view';

const fund = (patch: Partial<FundSummary> = {}): FundSummary => ({
  id: 'F1', code: 'SCH', nameAr: 'صندوق التعليم', kind: 'Other', isSystem: false, isActive: true, notes: null, balance: 100, cashBalance: 40, bankBalance: 60, accountCount: 2, allowNegative: false, servesModule: null, ...patch,
});
const doc = (patch: Partial<FundDocument> = {}): FundDocument => ({
  id: 'd1', number: 'EXP_0001', type: 'Expense', status: 'Approved', date: '2026-12-20', amount: 50, effect: -50, accountNameAr: 'الخزينة', toAccountNameAr: null,
  categoryNameAr: 'كهرباء', counterpartyAr: 'شركة الكهرباء', notes: 'فاتورة ديسمبر', source: 'Manual', needsReview: false, otherFundNameAr: null, ...patch,
});
/** Without the mark that keeps the minus in front of the digits. */
const plain = (text: string) => text.replace(/\u200e/g, '');

describe('a fund below zero', () => {
  it('is marked in words, beside its state', () => {
    expect(fundPills(fund({ balance: -0.01 }))).toEqual([{ variant: 'danger', label: 'تحت الصفر' }]);
    expect(fundPills(fund({ balance: 0 }))).toEqual([{ variant: 'success', label: 'نشط' }]);
    expect(fundPills(fund({ isActive: false, balance: 0 }))).toEqual([{ variant: 'archived', label: 'موقوف' }]);
    expect(fundPills(fund({ isActive: false, balance: -5 })).map((p) => p.label)).toEqual(['موقوف', 'تحت الصفر']);
  });

  it('a part alone below zero is no alarm, and says the other part covers it', () => {
    const f = fund({ balance: 100, cashBalance: -20, bankBalance: 120 });
    expect(fundPills(f).map((p) => p.label)).toEqual(['نشط']);
    expect(partNote(f.cashBalance, f.balance)).toBe('بالسالب، ويغطيه الجزء الآخر');
    expect(partNote(f.bankBalance, f.balance)).toBeNull();
    expect(partNote(-20, -5)).toBe('بالسالب');
    expect(fundFigures(f).map((k) => [k.key, plain(k.value), k.tone ?? null, k.detail ?? null])).toEqual([
      ['balance', '100.00 ج.م.', null, null],
      ['bank', '120.00 ج.م.', null, null],
      ['cash', '-20.00 ج.م.', null, 'بالسالب، ويغطيه الجزء الآخر'],
    ]);
    expect(fundFigures(fund({ balance: -5 }))[0]).toMatchObject({ tone: 'danger', detail: 'تحت الصفر' });
  });
});

describe('a line of the changes', () => {
  const line = (field: FundChange['field'], from: string | null, to: string | null) => changeText({ atUtc: '2026-12-27T10:00:00Z', field, from, to, byEmployeeId: null, byNameAr: null });
  it('says what changed, from what to what', () => {
    expect(line('Created', null, null)).toBe('أُنشئ الصندوق');
    expect(line('NameAr', 'أ', 'ب')).toBe('تغيّر الاسم من «أ» إلى «ب»');
    expect([line('IsActive', 'true', 'false'), line('IsActive', 'false', 'true')]).toEqual(['أُوقف الصندوق', 'شُغّل الصندوق']);
    expect([line('AllowNegative', 'false', 'true'), line('AllowNegative', 'true', 'false')]).toEqual(['سُمح برصيد تحت الصفر', 'مُنع الرصيد تحت الصفر']);
    expect(line('ServesModule', null, 'Inventory')).toBe('تغيّرت الوحدة التي يخدمها من لا وحدة إلى «المخزن»');
  });
});

describe('a fund with pockets', () => {
  const parent = fund({ id: 'SPO', balance: 10, bankBalance: 0, cashBalance: 10, waitingCount: 0, pockets: { count: 1, balance: 90.1, cashBalance: 40.05, bankBalance: 50.05, waitingIn: 0, waitingOut: 30, waitingCount: 1 } });
  const open = fund({ id: 'P1', nameAr: 'برنامج أ', balance: 90.1, parentFundId: 'SPO' });
  const closed = fund({ id: 'P2', nameAr: 'برنامج ب', balance: 0, isActive: false, parentFundId: 'SPO' });
  const all = [fund({ id: 'GEN' }), parent, open, closed];

  it('has one total, and its pockets only when they are opened', () => {
    const rows = fundRows(all, new Set());
    expect(rows.map((r) => [r.id, r.balance])).toEqual([['GEN', 100], ['SPO', 100.1]]);
    expect([rows[1].cashBalance, rows[1].bankBalance, rows[1].waitingOut, rows[1].waitingCount]).toEqual([50.05, 50.05, 30, 1]);
    expect(fundRows(all, new Set(['SPO'])).map((r) => r.id)).toEqual(['GEN', 'SPO', 'P1', 'P2']);
  });
  it('a pocket that stopped is «مغلق», a fund that stopped is «موقوف»', () => {
    expect(fundPills(closed).map((p) => p.label)).toContain('مغلق');
    expect(fundPills(fund({ isActive: false })).map((p) => p.label)).toContain('موقوف');
  });
  it('does not stop while a program is open', () => {
    expect(fundStop({ ...parent, balance: 0 })).toMatchObject({ kind: 'blocked', message: 'فيه برامج مفتوحة، وعددها 1. يتوقف بعد إغلاقها.' });
  });
});

describe('what waits to post on a fund', () => {
  it.each([
    [undefined, undefined, undefined, null],
    [0, 0, 0, null],
    [100, 0, 1, 'داخل 100.00 ج.م.'],
    [0, 30, 1, 'خارج 30.00 ج.م.'],
    [100, 30, 2, 'داخل 100.00 ج.م. / خارج 30.00 ج.م.'],
    // A transfer inside the fund, or a draft with no amount yet, still waits.
    [0, 0, 2, 'مستندات لا تغيّر رصيده: 2'],
  ])('in %s, out %s, %s documents: %s', (waitingIn, waitingOut, waitingCount, text) => expect(waitingText(fund({ waitingIn, waitingOut, waitingCount }))).toBe(text));
});

describe('stopping a fund', () => {
  it('never the general fund, and it alone', () => {
    expect(fundStop(fund({ kind: 'General', isSystem: true, balance: 0 }))).toEqual({ kind: 'never', message: 'صندوق الخير العام لا يُوقف أبدًا.' });
    expect(fundStop(fund({ kind: 'Kitchen', isSystem: true, balance: 0 }))).toEqual({ kind: 'ready' });
  });

  it('another only at zero, and says why until then; it asks first with documents waiting, and always for the loans', () => {
    expect(fundStop(fund({ balance: 0 }))).toEqual({ kind: 'ready' });
    expect(fundStop(fund({ balance: 0, waitingCount: 3 }))).toEqual({ kind: 'ask', waiting: 3, loans: false });
    expect(fundStop(fund({ kind: 'Loan', isSystem: true, balance: 0 }))).toEqual({ kind: 'ask', waiting: 0, loans: true });
    expect(fundStop(fund({ balance: 5, waitingCount: 3 })).kind).toBe('blocked');
    for (const balance of [0.01, -0.01]) {
      expect(fundStop(fund({ balance }))).toMatchObject({ kind: 'blocked', message: expect.stringContaining('يتوقف الصندوق حين يصبح رصيده صفرًا') });
    }
  });
});

it('the total adds the funds to the piaster', () => {
  const funds = [fund({ balance: 0.1, bankBalance: 0.1, cashBalance: 0 }), fund({ balance: 0.2, bankBalance: 0.5, cashBalance: -0.3 })];
  expect(fundsTotal(funds)).toEqual({ balance: 0.3, bank: 0.6, cash: -0.3 });
});

describe('a document of a fund', () => {
  it('says its effect in words and in sign', () => {
    expect(documentEffect(doc())).toEqual({ words: 'خرج من الصندوق', figure: '−50.00', tone: 'out' });
    expect(documentEffect(doc({ effect: 50 }))).toEqual({ words: 'دخل الصندوق', figure: '+50.00', tone: 'in' });
    expect(documentEffect(doc({ type: 'Transfer', effect: 0 }))).toEqual({ words: 'لا يغيّر الرصيد', figure: null, tone: 'move' });
  });

  it('has no effect while it is not posted: it waits, or it never will', () => {
    for (const status of ['Draft', 'PendingApproval'] as const) {
      expect(documentEffect(doc({ status, effect: null }))).toEqual({ words: 'ينتظر الترحيل', figure: null, tone: 'waiting' });
    }
    expect(documentEffect(doc({ status: 'Cancelled', effect: null }))).toEqual({ words: '—', figure: null, tone: 'move' });
  });

  it('names the other fund of a transfer, by the way the money went', () => {
    const transfer = { type: 'Transfer', otherFundNameAr: 'صندوق المطبخ' } as const;
    expect(otherFund(doc({ ...transfer, effect: -60 }))).toBe('إلى صندوق المطبخ');
    expect(otherFund(doc({ ...transfer, effect: 60 }))).toBe('من صندوق المطبخ');
    expect(otherFund(doc({ ...transfer, status: 'Draft', effect: null }))).toBe('الصندوق الآخر: صندوق المطبخ');
    expect(otherFund(doc())).toBeNull();
  });

  it('is titled by who, else its statement, else its category, else its type', () => {
    expect(documentTitle(doc())).toBe('شركة الكهرباء');
    expect(documentTitle(doc({ counterpartyAr: ' ' }))).toBe('فاتورة ديسمبر');
    expect(documentTitle(doc({ counterpartyAr: null, notes: null }))).toBe('كهرباء');
    expect(documentTitle(doc({ counterpartyAr: null, notes: null, categoryNameAr: null }))).toBe('صرف');
  });

  it('names the account it used, or both of a transfer', () => {
    expect(documentAccounts(doc())).toBe('الخزينة');
    expect(documentAccounts(doc({ toAccountNameAr: 'البنك' }))).toBe('الخزينة ← البنك');
    expect(documentAccounts(doc({ accountNameAr: null }))).toBe('لم يُحدَّد');
  });
});
