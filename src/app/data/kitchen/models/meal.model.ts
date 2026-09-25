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
}

export interface RecipeIngredientItem {
  readonly id: string;
  readonly productId: string;
  readonly quantityPerYield: number;
}

export interface MealDetail extends MealSummary {
  readonly ingredients: readonly RecipeIngredientItem[];
}

export interface CreateMealCommand {
  readonly nameAr: string;
  readonly nameEn?: string | null;
  readonly yieldServings: number;
  readonly shelfLifeHours: number;
}

export type UpdateMealRequest = CreateMealCommand;

export interface AddIngredientRequest {
  readonly productId: string;
  readonly quantityPerYield: number;
}
