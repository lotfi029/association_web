/**
 * M7. Wire shapes for `/api/meal-waste`, read verbatim from
 * `Kitchen.Contracts/Waste/MealWasteContracts.cs`, `Kitchen.Infrastructure/Endpoints/MealWasteEndpoints.cs`,
 * and `Kitchen.Domain/Enums/MealWasteReason.cs`. K8 — confirmed as soon as it is created, no Draft
 * state. `employeeId` is null only for the automatic `MealExpiryWriteOffJob` (D-KIT-16); every
 * manual waste this screen creates always carries a real employee. `reason` is a fixed enum on the
 * wire, mirroring `MaterialWriteOffReason` (M6) — no free-text companion even for `Other`.
 */
export type MealWasteReason = 'Expired' | 'Spoiled' | 'Leftover' | 'Other';

export interface MealWasteSummary {
  readonly id: string;
  readonly number: string;
  readonly kitchenId: string;
  readonly mealBatchId: string;
  readonly quantity: number;
  readonly reason: MealWasteReason;
  readonly employeeId: string | null;
}

/** Quantity must be a whole number (KFIX-1/F5 — meals are whole servings). */
export interface CreateMealWasteCommand {
  readonly mealBatchId: string;
  readonly quantity: number;
  readonly reason: MealWasteReason;
  readonly notes?: string | null;
}
