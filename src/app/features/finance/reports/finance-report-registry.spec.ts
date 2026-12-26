import { formatDateOnly } from '@core/date/date';
import { money } from '@core/format/format';
import { FINANCE_REPORTS, FINANCE_REPORT_GROUPS, findFinanceReport } from './finance-report-registry';

describe('Finance rev. 2 reports in the registry (R2W8)', () => {
  it('«ما نملكه وما علينا» runs under /reports with Reports.View', () => {
    const r = findFinanceReport('position');
    expect(r.key).toBe('position');
    expect(r.path).toBe('position');
    expect(r.permission).toBeUndefined();
  });

  it('«صندوق القرض الحسن» is the loan fund summary, gated on Loans.View, with no CSV', () => {
    const r = FINANCE_REPORTS.find((x) => x.key === 'loan-fund')!;
    expect(r.path).toBe('/api/finance/loans/fund-summary');
    expect(r.permission).toBe('Finance.Loans.View');
    expect(r.noCsv).toBe(true);
  });

  it('the position view marks the header fund and keeps the API totals', () => {
    const view = findFinanceReport('position').view(
      {
        asOf: '2026-10-05',
        funds: [
          {
            fundId: 'a',
            fundNameAr: 'صندوق أ',
            fundKind: 'General',
            cash: 10,
            loans: 0,
            owedToUs: 1,
            weOwe: 2,
            net: 9,
            openingLoans: 0,
          },
          {
            fundId: 'b',
            fundNameAr: 'صندوق ب',
            fundKind: 'Kitchen',
            cash: 1,
            loans: 0,
            owedToUs: 0,
            weOwe: 0,
            net: 1,
            openingLoans: 0,
          },
        ],
        cash: 11,
        loans: 0,
        owedToUs: 1,
        weOwe: 2,
        net: 10,
        openingLoans: 0,
      },
      { headerFundId: 'b' },
    );
    expect(view.tables[0].rows[1]['fund']).toMatchObject({ text: expect.stringContaining('صندوق رأس الصفحة') });
    expect(view.tables[0].rows[0]['fund']).toEqual({ text: 'صندوق أ', record: { kind: 'fund', id: 'a' } });
    expect(view.tables[0].footer?.['net']).toContain('10');
    // RAP (2026-12): no assets tile, column or cell.
    expect(view.tables[0].columns.some((c) => c.key === 'assets')).toBe(false);
    expect(view.metrics.some((m) => m.label.includes('الأصول'))).toBe(false);
    expect(view.tables[0].columns.map((c) => c.label)).toContain('منها قروض قائمة عند البدء');
  });
});

/** BS-W5b (W-R5): the hub's paging per report and the BS-A9 sponsorship reports' views. */
/** UIA-R [W5]: `requires` is static (the report screen reads it to know which filters are missing) and must match the filters. */
describe('FINANCE_REPORTS requires', () => {
  it('names only real filter params, and equals the filters marked required', () => {
    for (const r of FINANCE_REPORTS) {
      const required = r.filters.filter((f) => f.required).map((f) => f.param);
      expect([...r.requires].sort(), r.key).toEqual(required.sort());
    }
  });
});

/** The keys the server takes (it refuses any other with 400), written out here and not read from the columns. */
describe('FINANCE_REPORTS the server sorts', () => {
  it('the register by each of its columns but «المصدر», the account statement by its date only', () => {
    const sorted = FINANCE_REPORTS.filter((r) => r.sortKeys);
    expect(Object.fromEntries(sorted.map((r) => [r.key, r.sortKeys]))).toEqual({
      account: ['date'],
      register: ['name', 'status', 'date', 'amount', 'fund', 'account', 'category', 'system', 'review', 'created', 'submitted', 'approved', 'rejected', 'cancelled'],
    });
    expect(FINANCE_REPORTS.filter((r) => r.paged)).toEqual(sorted);
  });
});

/** FRD review R6: «من الحركات المُرحّلة فقط» is left off exactly the reports that list drafts or every state. */
describe('FINANCE_REPORTS allStates', () => {
  it('marks the documents register and the kitchen report, and only them', () => {
    expect(FINANCE_REPORTS.filter((r) => r.allStates).map((r) => r.key).sort()).toEqual(['kitchen', 'register']);
  });
});

/** «ملخص الحسابات» (association_docs#141). */
describe('the accounts summary', () => {
  const summary = {
    from: '2026-11-01',
    to: '2026-11-30',
    funds: [
      { fundId: 'g', fundNameAr: 'الصندوق العام', opening: 100, income: 50, expense: 20, net: 30, other: -40, closing: 90 },
      { fundId: 'k', fundNameAr: 'صندوق المطبخ', opening: 0, income: 5, expense: 15, net: -10, other: 40, closing: 30 },
    ],
    // Not the sums of the rows: a total added up here, and not read from the API, would show.
    total: { opening: 1001, income: 1002, expense: 1003, net: 1004, other: 1005, closing: 1006 },
    accounts: [
      { accountId: 'c1', number: 'ACC_000001', nameAr: 'خزينة', type: 'Cash', opening: 60, closing: 20 },
      { accountId: 'b1', number: 'ACC_000002', nameAr: 'بنك', type: 'Bank', opening: 40, closing: 100 },
    ],
    cashOpening: 2001,
    cashClosing: 2002,
    bankOpening: 2003,
    bankClosing: 2004,
    loans: { required: 300, collected: 200, difference: 100 },
  };
  const report = FINANCE_REPORTS[0];
  const view = (over: object = {}) => report.view({ ...summary, ...over });
  const figure = (value: number) => ({ text: money(value), sort: value });

  it('is the first finance report, for whoever may see the reports, for this month up to today', () => {
    expect(report.key).toBe('summary');
    expect(report.group).toBe(FINANCE_REPORT_GROUPS[0]);
    expect(report.label).toBe('ملخص الحسابات');
    expect(report.permission).toBeUndefined();
    expect(report.noCsv).toBeUndefined();
    expect(report.filters.map((f) => [f.param, f.defaultValue])).toEqual([
      ['from', 'monthStart'],
      ['to', 'today'],
      ['fundId', 'headerFund'],
    ]);
    expect(report.periods).toEqual(['thisMonth', 'lastMonth', 'yearStart']);
  });

  it('a fund is a row that opens it, with the figures and the total of the API', () => {
    const [funds] = view().tables;
    expect(funds.columns.map((c) => c.label)).toEqual(['الصندوق', 'أول الفترة', 'دخل', 'مصروف', 'الصافي', 'تحويلات وقروض وفروق', 'آخر الفترة']);
    expect(funds.rows.length).toBe(2);
    expect(funds.rows[1]).toEqual({
      fund: { text: 'صندوق المطبخ', record: { kind: 'fund', id: 'k' } },
      opening: figure(0),
      income: figure(5),
      expense: figure(15),
      net: figure(-10),
      other: figure(40),
      closing: figure(30),
    });
    expect(funds.footer).toEqual({
      fund: 'الإجمالي',
      opening: money(1001),
      income: money(1002),
      expense: money(1003),
      net: money(1004),
      other: money(1005),
      closing: money(1006),
    });
  });

  it('the bank and the boxes are apart, each with its own total', () => {
    const [, bank, cash] = view().tables;
    expect(bank.columns.map((c) => c.label)).toEqual(['الحساب', 'النوع', 'أول الفترة', 'آخر الفترة']);
    expect(bank.rows).toEqual([
      { name: { text: 'بنك', code: 'ACC_000002', record: { kind: 'account', id: 'b1' } }, type: 'حساب بنكي', opening: figure(40), closing: figure(100) },
    ]);
    expect(bank.footer).toEqual({ name: 'إجمالي البنك', opening: money(2003), closing: money(2004) });
    expect(cash.rows.map((r) => r['type'])).toEqual(['خزينة نقدية']);
    expect(cash.footer).toEqual({ name: 'إجمالي الخزائن', opening: money(2001), closing: money(2002) });
  });

  it('the loans say in words which way the difference goes', () => {
    const lines = (loans: object) => view({ loans }).tables[3].rows.map((r) => [r['item'], r['amount']]);
    expect(lines(summary.loans)).toEqual([
      ['المطلوب في الفترة', money(300)],
      ['المحصَّل', money(200)],
      ['الفرق (المحصَّل أقل من المطلوب)', money(100)],
    ]);
    expect(lines({ required: 100, collected: 150, difference: -50 })[2]).toEqual(['الفرق (المحصَّل أكثر من المطلوب)', money(-50)]);
    expect(lines({ required: 0, collected: 0, difference: 0 })[2]).toEqual(['الفرق', money(0)]);
  });

  it('null loans leave no table and no word of them', () => {
    const all = view();
    const none = view({ loans: null });
    expect(all.tables.length).toBe(4);
    expect(none.tables.map((t) => t.title)).toEqual(all.tables.slice(0, 3).map((t) => t.title));
    expect(none.notes).toEqual(all.notes!.slice(0, -1));
  });

  it('says which day the balances are of, and what is neither income nor expense', () => {
    const notes = view().notes!.join(' ');
    expect(notes).toContain(`الأرصدة في نهاية يوم ${formatDateOnly('2026-11-30')}`);
    expect(notes).toContain('ليست دخلًا ولا مصروفًا');
    expect(notes).toContain('المستند المعكوس');
  });
});
