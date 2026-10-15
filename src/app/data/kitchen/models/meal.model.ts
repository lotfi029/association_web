/**
 * M6. Wire shapes for `/api/meals`, read verbatim from `Kitchen.Contracts/Meals/MealContracts.cs`
 * and `Kitchen.Infrastructure/Endpoints/MealEndpoints.cs`. K3 — meal CRUD plus recipe-ingredient
 * add/update/remove, unscoped like the kitchen catalogue itself.
 */
export interface MealSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly yieldServings: number;
  readonly shelfLifeHours: number;
  readonly isActive: boolean;
  /** KS-A2 (P1): a supplier or donor record (any type); the name is resolved server-side. */
  readonly sponsorSupplierId?: string | null;
  readonly sponsorNameAr?: string | null;
}

export interface RecipeIngredientItem {
  readonly id: string;
  readonly productId: string;
  readonly quantityPerYield: number;
}

export interface MealDetail extends MealSummary {
  readonly ingredients: readonly RecipeIngredientItem[];
  /** KXW-0 (X-D11): materials asked for as an approved extra on this meal 3+ times in 30 days («تُطلب كثيرًا»). */
  readonly frequentExtras?: readonly FrequentExtraItem[] | null;
}

/** `Kitchen.Contracts/Reports/ExtrasReportContracts.cs` `FrequentExtraItem`. */
export interface FrequentExtraItem {
  readonly productId: string;
  readonly productNameAr: string;
  readonly count: number;
}

export interface CreateMealCommand {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly yieldServings: number;
  readonly shelfLifeHours: number;
  /** KS-A2 (P1): an existing, active supplier or donor; 400 `Meal.SponsorNotFound` otherwise. */
  readonly sponsorSupplierId?: string | null;
}

export type UpdateMealRequest = CreateMealCommand;

export interface AddIngredientRequest {
  readonly productId: string;
  readonly quantityPerYield: number;
}
