import { describe, expect, it } from 'vitest';
import type { ReconciliationSummary } from '@data/finance/models/reconciliation.model';
import { matchesReconciliation, pageOf } from './reconciliation-filter';

const row = (fundId: string, accountId: string, status: string) => ({ fundId, accountId, status }) as unknown as ReconciliationSummary;

describe('reconciliation filter (FRD review R3)', () => {
  const rows = [row('f1', 'a1', 'Draft'), row('f1', 'a2', 'Approved'), row('f2', 'a3', 'Draft')];

  it('a picked fund keeps only its rows; the account and status narrow further; empty filters match all', () => {
    expect(rows.filter((r) => matchesReconciliation(r, { fundId: 'f1' })).length).toBe(2);
    expect(rows.filter((r) => matchesReconciliation(r, { fundId: 'f1', status: 'Draft' })).length).toBe(1);
    expect(rows.filter((r) => matchesReconciliation(r, { accountId: 'a3' })).length).toBe(1);
    expect(rows.filter((r) => matchesReconciliation(r, {})).length).toBe(3);
  });

  it('pages 1-based and reports the total of all rows', () => {
    const many = Array.from({ length: 45 }, (_, i) => i);
    expect(pageOf(many, 1, 20)).toEqual({ items: many.slice(0, 20), total: 45 });
    expect(pageOf(many, 3, 20).items).toEqual([40, 41, 42, 43, 44]);
  });
});
