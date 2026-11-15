/**
 * A page of report rows as every inventory report screen reads it (`report-registry.ts`). INV3-W5: the INV2 report rows
 * (current stock, movements, expiring, batches, distributions, …) are gone with their routes; the V3 rows live in
 * `stock-report.model.ts`, the lending rows in `lending.model.ts`.
 */
export interface ReportPage<TRow> {
  readonly items: readonly TRow[];
  readonly totalCount: number;
  /** INV3-W5: the API's own totals (the ledger's opening line, the balance's total value) for the metric tiles. */
  readonly meta?: Readonly<Record<string, number | null>>;
}
