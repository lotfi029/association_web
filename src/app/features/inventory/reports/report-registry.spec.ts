import { describe, expect, it } from 'vitest';
import { INVENTORY_REPORT_GROUPS, INVENTORY_REPORTS } from './report-registry';

/** UIA-R [W5]: `requires` is static (the catalog reads it with no screen loaded) and equals the old per-filter `required`. */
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
  it('every report has a group from the list and every group is used', () => {
    for (const r of INVENTORY_REPORTS) expect(INVENTORY_REPORT_GROUPS, r.key).toContain(r.group);
    for (const g of INVENTORY_REPORT_GROUPS) expect(INVENTORY_REPORTS.some((r) => r.group === g), g).toBe(true);
  });

  it('puts each report under its heading', () => {
    const listed = INVENTORY_REPORT_GROUPS.map((g) => [g, INVENTORY_REPORTS.filter((r) => r.group === g).map((r) => r.key)]);
    expect(listed).toEqual([
      ['الأرصدة والحركة', ['stock-balance', 'stock-ledger', 'low-stock']],
      ['الوارد والمصروف', ['issues-by-family', 'receipts-by-supplier']],
      ['الإعارة والأجهزة', ['lendings', 'lending-utilisation', 'lending-by-donor', 'retirements']],
    ]);
  });
});
