/**
 * W7 (meal cost, API FIX-5/FIX-6). `GET /api/production-orders/{id}/meal-cost` (`Kitchen.Costing.View`) and
 * `PUT …/batch-money` (`Kitchen.Costing.Manage`) — `Kitchen.Contracts/Costing/MealCostContracts.cs`. The same shapes R1
 * carries as `mealCost` (`kitchen-season-report.model.ts`), re-exported here under their contract names.
 */
export type {
  ProductionReportMealCost as MealCost,
  ProductionReportMealCostLine as MealCostLine,
  ProductionReportMealCostOverride as MealCostOverride,
} from './kitchen-season-report.model';

/** `amount` null clears the override; a note is required with an amount (400 on `note`/`amount` otherwise). */
export interface SetBatchMoneyRequest {
  readonly amount: number | null;
  readonly note: string | null;
}
