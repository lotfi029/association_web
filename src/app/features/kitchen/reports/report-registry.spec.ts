import { describe, expect, it } from 'vitest';
import { KITCHEN_REPORT_GROUPS, KITCHEN_REPORTS } from './report-registry';

/** UIA-R [W5]: `requires` is static and equals the filters marked required; every report is a row report or a table set. */
describe('KITCHEN_REPORTS', () => {
  it('requires equals the filters marked required', () => {
    for (const r of KITCHEN_REPORTS) {
      const required = r.filters.filter((f) => f.required).map((f) => f.param);
      expect([...r.requires].sort(), r.key).toEqual(required.sort());
    }
  });
  it('has the eight KV2 reports and the five FIX-K3 reports, each with columns or tables', () => {
    expect(KITCHEN_REPORTS.map((r) => r.route).sort()).toEqual(
      [
        'cost-per-serving', 'distribution', 'expiry', 'materials', 'production-cost',
        'production-time', 'transfers', 'meal-waste', 'write-offs', 'returns', 'store-stock', 'extras',
      ].sort(),
    );
    for (const r of KITCHEN_REPORTS) expect(!!r.columns !== !!r.tables, r.key).toBe(true);
  });
  it('the stock of the kitchen store leads with the item, its store after it', () => {
    const report = KITCHEN_REPORTS.find((r) => r.key === 'store-stock')!;
    expect(report.columns!.map((c) => c.label).slice(0, 3)).toEqual(['الصنف', 'المخزن', 'الرصيد']);
  });
});

/** The catalog lists the reports under these headings, in this order. */
describe('KITCHEN_REPORT_GROUPS', () => {
  it('puts each report under its heading', () => {
    const listed = KITCHEN_REPORT_GROUPS.map((g) => [g, KITCHEN_REPORTS.filter((r) => r.group === g).map((r) => r.key)]);
    expect(listed).toEqual([
      ['الإنتاج', ['production-cost', 'materials', 'production-time', 'cost-per-serving', 'extras']],
      ['الوجبات', ['distribution', 'expiry', 'meal-waste']],
      ['المواد والمخزن', ['transfers', 'write-offs', 'returns', 'store-stock']],
    ]);
  });
});
