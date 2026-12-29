import { describe, expect, it } from 'vitest';
import { sortKeysOf } from '@ui/report-shell/report-column';
import { INVENTORY_REPORT_GROUPS, INVENTORY_REPORTS } from './report-registry';

/** The keys the server takes (it refuses any other with 400), written out here and not read from the columns. */
describe('INVENTORY_REPORTS the server sorts', () => {
  const keys = (has: (permission: string) => boolean) =>
    Object.fromEntries(INVENTORY_REPORTS.map((r) => [r.key, sortKeysOf(r, has)] as const).filter(([, k]) => k));

  it('every paged report, by each of its columns; the ledger by its date only', () => {
    expect(keys(() => true)).toEqual({
      'stock-balance': ['name', 'qty', 'unit', 'rate', 'value', 'min', 'below'],
      'stock-ledger': ['date'],
      'low-stock': ['item', 'warehouse', 'qty', 'min', 'shortfall', 'state'],
      'issues-by-family': ['family', 'documents', 'qty', 'value'],
      'receipts-by-supplier': ['supplier', 'kind', 'documents', 'qty', 'value'],
      lendings: ['family', 'lentOn', 'period', 'expected', 'end', 'days', 'units', 'status'],
      retirements: ['warehouse', 'reason', 'disposal', 'lines', 'value', 'requested', 'status'],
    });
    expect(INVENTORY_REPORTS.filter((r) => !r.notPaged).map((r) => r.key)).toEqual(Object.keys(keys(() => true)));
  });

  it('the family of a lending only for who may read the families', () => {
    const without = keys((p) => p !== 'Inventory.Beneficiaries.View');
    expect(without['lendings']).toEqual(['lentOn', 'period', 'expected', 'end', 'days', 'units', 'status']);
    expect({ ...without, lendings: null }).toEqual({ ...keys(() => true), lendings: null });
  });
});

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

  it('the lending reports count devices: «وحدة» is only a unit of measure', () => {
    for (const id of ['lending-utilisation', 'lending-by-donor']) {
      const def = INVENTORY_REPORTS.find((r) => r.key === id)!;
      expect(JSON.stringify([def.description, def.columns.map((c) => c.label)])).not.toMatch(/وحدة|وحدات/);
      expect(def.columns.map((c) => c.label)).toContain('الأجهزة');
    }
  });
});
