import { describe, expect, it } from 'vitest';
import type { ExtrasReportPage } from '@data/kitchen/models/production-extra.model';
import { KITCHEN_REPORTS, extrasReportSummary, findKitchenReport } from './report-registry';

describe('the extras report (KXW-4, W13)', () => {
  it('is in the registry with its filters, the server CSV and a totals line', () => {
    const def = findKitchenReport('extras')!;
    expect(def.label).toBe('المواد الإضافية');
    expect(def.filters.map((f) => f.param)).toEqual(['kitchenId', 'mealId', 'reason', 'charge', 'fromDate', 'toDate']);
    expect(typeof def.serverCsv).toBe('function');
    expect(typeof def.summary).toBe('function');
  });

  it('totals the whole filter; the value only when the API sends it', () => {
    const page = (totalValue: number | null) => ({ items: [], totalCount: 0, totalExtras: 3, totalQuantity: 4.5, totalValue }) as ExtrasReportPage;
    expect(extrasReportSummary(page(null))).toBe('3 مادة إضافية · الكمية 4.5');
    expect(extrasReportSummary(page(120))).toContain('القيمة');
  });
});

/** UIA-R [W5]: kitchen reports require nothing; `requires` stays static and empty. */
describe('KITCHEN_REPORTS requires', () => {
  it('is empty for every report', () => {
    for (const r of KITCHEN_REPORTS) expect(r.requires, r.key).toEqual([]);
  });
});
