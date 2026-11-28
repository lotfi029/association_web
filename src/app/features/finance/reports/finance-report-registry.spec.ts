import { FINANCE_REPORTS, SPONSOR_REPORT_PAGING, findFinanceReport, pageParams } from './finance-report-registry';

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
            assets: 5,
            owedToUs: 1,
            weOwe: 2,
            net: 14,
            openingLoans: 0,
          },
          {
            fundId: 'b',
            fundNameAr: 'صندوق ب',
            fundKind: 'Kitchen',
            cash: 1,
            loans: 0,
            assets: 0,
            owedToUs: 0,
            weOwe: 0,
            net: 1,
            openingLoans: 0,
          },
        ],
        cash: 11,
        loans: 0,
        assets: 5,
        owedToUs: 1,
        weOwe: 2,
        net: 15,
        openingLoans: 0,
      },
      { headerFundId: 'b' },
    );
    expect(view.tables[0].rows[1]['fund']).toContain('صندوق رأس الصفحة');
    expect(view.tables[0].rows[0]['fund']).toBe('صندوق أ');
    expect(view.tables[0].footer?.['net']).toContain('15');
    expect(view.tables[0].columns.map((c) => c.label)).toContain('منها قروض قائمة عند البدء');
  });
});

/** BS-W5b (W-R5): the hub's paging per report and the BS-A9 sponsorship reports' views. */
describe('the sponsorship reports (BS-W5b)', () => {
  it('pageParams: register 1-based `size`; R-S2 / R-S3 / R-S4 0-based `pageSize` (K2)', () => {
    expect(pageParams(findFinanceReport('register'), 3, 50)).toEqual({ page: 3, size: 50 });
    for (const key of ['rs2', 'rs3', 'aging']) {
      const def = findFinanceReport(key);
      expect(def.pageParam).toEqual(SPONSOR_REPORT_PAGING);
      expect(pageParams(def, 1, 50)).toEqual({ page: 0, pageSize: 50 });
      expect(pageParams(def, 3, 50)).toEqual({ page: 2, pageSize: 50 });
    }
    // R-S1 is not paged (≤ 120 months).
    expect(findFinanceReport('rs1').paged).toBeFalsy();
  });

  it('the total comes from X-Total-Count when sent', () => {
    const rs2 = findFinanceReport('rs2');
    expect(rs2.totalCount?.({ rows: [{}, {}] }, 57)).toBe(57);
    expect(rs2.totalCount?.({ rows: [{}, {}] }, null)).toBe(2);
  });

  it('R-S1: one row per month by Arabic name, the API total as the footer, its note shown', () => {
    const row = (monthStart: string | null, required: number) => ({
      monthStart,
      monthEnd: null,
      required,
      collectedForMonth: 1,
      remaining: 2,
      unpaidNow: 3,
      paidOut: 4,
      cashReceived: 5,
    });
    const view = findFinanceReport('rs1').view({
      range: { from: '2026-01-01', to: '2026-02-28' },
      rows: [row('2026-01-01', 100), row('2026-02-01', 200)],
      total: row(null, 300),
      note: 'الأرقام محسوبة حتى اليوم',
    });
    expect(view.tables[0].rows.map((r) => r['month'])).toEqual(['يناير 2026', 'فبراير 2026']);
    expect(view.tables[0].footer?.['month']).toBe('الإجمالي');
    expect(view.tables[0].footer?.['required']).toContain('300');
    expect(view.notes).toEqual(['الأرقام محسوبة حتى اليوم']);
  });

  it('R-S2: the dashboard columns + e-mail, the server total as the footer, «—» for no phone / payment', () => {
    const due = {
      sponsorSupplierId: 's',
      sponsorNameAr: 'كافل',
      phone: null,
      sponsorships: 2,
      requiredThisMonth: 900,
      paidThisMonth: 300,
      remainingThisMonth: 600,
      lateEarlierMonths: 900,
      totalDue: 1500,
      advance: 600,
      lastPaymentDate: null,
      email: null,
    };
    const view = findFinanceReport('rs2').view({ monthStart: '2026-10-01', monthEnd: '2026-10-31', rows: [due], total: { ...due, sponsorNameAr: '' } });
    const t = view.tables[0];
    expect(t.columns.map((c) => c.label)).toEqual(['الكفيل', 'الهاتف', 'البريد', 'الكفالات', 'المطلوب هذا الشهر', 'المدفوع', 'المتبقي', 'متأخر سابق', 'إجمالي المستحق', 'مدفوع مقدمًا', 'آخر دفعة', 'النظام']);
    expect(t.rows[0]['model']).toBe('سجل قديم'); // FIX-S1: no model = a legacy row
    expect(t.rows[0]['phone']).toBe('—');
    expect(t.rows[0]['last']).toBe('—');
    expect(t.footer?.['name']).toBe('الإجمالي');
    expect(t.footer?.['total']).toContain('1,500');
  });

  it('R-S4 adds the fund filter and «هاتف الكافل»; the sponsorships report drops «رصيد دائن»', () => {
    const aging = findFinanceReport('aging');
    expect(aging.filters.map((f) => f.param)).toEqual(['sponsorId', 'fundId']);
    const spn = findFinanceReport('spn').view({
      groupBy: 'sponsorship',
      total: { id: 't', nameAr: 'الإجمالي', sponsorships: 1, expected: 1, dueToDate: 1, received: 1, remaining: 0, overdue: 0, overdueCount: 0, credit: 0, collectionRate: 100 },
      rows: [{ id: 'a', nameAr: 'SPN_1', sponsorships: 1, expected: 1, dueToDate: 1, received: 1, remaining: 0, overdue: 0, overdueCount: 0, credit: 0, collectionRate: 100, startDate: '2026-01-01', endDate: null, isOpenEnded: true }],
    });
    const labels = spn.tables[0].columns.map((c) => c.label);
    expect(labels).not.toContain('رصيد دائن');
    expect(labels).toEqual(expect.arrayContaining(['تاريخ البدء', 'تاريخ الانتهاء', 'مفتوحة']));
    expect(spn.tables[0].rows[0]['open']).toBe('نعم');
    expect(spn.tables[0].rows[0]['end']).toBe('—');
  });
});

/** UIA-R [W5]: `requires` is static (the catalog reads it with no screen loaded) and must match the filters. */
describe('FINANCE_REPORTS requires', () => {
  it('names only real filter params, and equals the filters marked required', () => {
    for (const r of FINANCE_REPORTS) {
      const required = r.filters.filter((f) => f.required).map((f) => f.param);
      expect([...r.requires].sort(), r.key).toEqual(required.sort());
    }
  });
});
