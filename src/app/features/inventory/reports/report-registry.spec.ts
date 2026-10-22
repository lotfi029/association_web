import { describe, expect, it } from 'vitest';
import { INVENTORY_REPORTS } from './report-registry';

/** UIA-R [W5]: `requires` is static (the catalog reads it with no screen loaded) and equals the old per-filter `required`. */
describe('INVENTORY_REPORTS requires', () => {
  it('names only real filter params, and equals the filters marked required', () => {
    for (const r of INVENTORY_REPORTS) {
      const required = r.filters.filter((f) => f.required).map((f) => f.param);
      expect([...r.requires].sort(), r.key).toEqual(required.sort());
    }
  });
});
