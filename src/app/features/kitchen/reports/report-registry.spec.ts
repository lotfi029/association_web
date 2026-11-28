import { describe, expect, it } from 'vitest';
import { KITCHEN_REPORTS } from './report-registry';

/** UIA-R [W5]: `requires` is static and equals the filters marked required; every report is a row report or a table set. */
describe('KITCHEN_REPORTS', () => {
  it('requires equals the filters marked required', () => {
    for (const r of KITCHEN_REPORTS) {
      const required = r.filters.filter((f) => f.required).map((f) => f.param);
      expect([...r.requires].sort(), r.key).toEqual(required.sort());
    }
  });
  it('has the ten KV2 reports and the five FIX-K3 reports, each with columns or tables', () => {
    expect(KITCHEN_REPORTS.map((r) => r.route).sort()).toEqual(
      [
        'cost-per-serving', 'distribution', 'expiry', 'materials', 'missed', 'planning-history', 'production-cost', 'production-requests',
        'production-time', 'transfers', 'meal-waste', 'write-offs', 'returns', 'store-stock', 'extras',
      ].sort(),
    );
    for (const r of KITCHEN_REPORTS) expect(!!r.columns !== !!r.tables, r.key).toBe(true);
  });
});
