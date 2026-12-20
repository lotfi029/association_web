import type { ReconciliationSummary } from '@data/finance/models/reconciliation.model';

/**
 * FRD review R3: the reconciliations API takes no `fundId`, so with a header fund picked the page loads that fund's rows
 * once and filters, counts and pages them here. A row matches a view's (or the list's) filters when its fund, account
 * and status equal the ones given; an empty filter matches every row.
 */
export function matchesReconciliation(row: ReconciliationSummary, f: { fundId?: string | null; accountId?: string | null; status?: string | null }): boolean {
  return (!f.fundId || row.fundId === f.fundId) && (!f.accountId || row.accountId === f.accountId) && (!f.status || row.status === f.status);
}

/** One 1-based page of `rows`, and their total. */
export function pageOf<T>(rows: readonly T[], page: number, size: number): { items: readonly T[]; total: number } {
  const start = (page - 1) * size;
  return { items: rows.slice(start, start + size), total: rows.length };
}
