import { describe, expect, it } from 'vitest';
import { INVENTORY_REPORT_GROUPS, INVENTORY_REPORTS } from './report-registry';

/** UIA-R [W5]: `requires` is static (the report screen reads it to know when the report may run) and equals the old per-filter `required`. */
describe('INVENTORY_REPORTS requires', () => {
  it('names only real filter params, and equals the filters marked required', () => {
    for (const r of INVENTORY_REPORTS) {
      const required = r.filters.filter((f) => f.required).map((f) => f.param);
      expect([...r.requires].sort(), r.key).toEqual(required.sort());
    }
  });
});

/** The catalog lists the reports under these headings, in this order. */
describe('INVENTORY_REPORT_GROUPS', () => {
  it('puts each report under its heading', () => {
    const listed = INVENTORY_REPORT_GROUPS.map((g) => [g, INVENTORY_REPORTS.filter((r) => r.group === g).map((r) => r.key)]);
    expect(listed).toEqual([
      ['الأرصدة والحركة', ['stock-balance', 'stock-ledger', 'low-stock']],
      ['الوارد والمصروف', ['issues-by-family', 'receipts-by-supplier']],
      ['الإعارة والأجهزة', ['lendings', 'lending-utilisation', 'lending-by-donor', 'retirements']],
    ]);
  });
});
