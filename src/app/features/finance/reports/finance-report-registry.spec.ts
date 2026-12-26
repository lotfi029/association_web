import { FINANCE_REPORTS, findFinanceReport } from './finance-report-registry';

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
