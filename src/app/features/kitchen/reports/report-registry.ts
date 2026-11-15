/** KW0 placeholder: the Kitchen V2 report registry (KW7 fills it from `/api/kitchen/reports/*`). */
export interface KitchenReportDef {
  readonly key: string;
  readonly label: string;
  readonly description: string;
  readonly requires: readonly string[];
  readonly permission?: string;
}

export const KITCHEN_REPORTS: readonly KitchenReportDef[] = [];
