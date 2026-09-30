import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { AddIngredientRequest, CreateMealCommand, MealDetail, MealSummary, UpdateMealRequest } from './models/meal.model';

/** M6. `/api/meals` — read verbatim from `Kitchen.Contracts/Meals/MealContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/MealEndpoints.cs`. */
@Injectable({ providedIn: 'root' })
export class MealsApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.Meals.View`. KS-W2 W6: `sponsorId` narrows to one sponsor's meals. */
  list(includeInactive = false, sponsorId?: string | null) {
    const params: Record<string, string | boolean> = { includeInactive };
    if (sponsorId) params['sponsorId'] = sponsorId;
    return this.http.get<readonly MealSummary[]>('/api/meals', { params });
  }

  /** `Kitchen.Meals.View`. */
  get(id: string) {
    return this.http.get<MealDetail>(`/api/meals/${id}`);
  }

  /** `Kitchen.Meals.Create`. */
  create(command: CreateMealCommand) {
    return this.http.post<{ id: string }>('/api/meals', command);
  }

  /** `Kitchen.Meals.Update`. */
  update(id: string, request: UpdateMealRequest) {
    return this.http.put<void>(`/api/meals/${id}`, request);
  }

  /** `Kitchen.Meals.ChangeStatus`. */
  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/meals/${id}/active`, { isActive });
  }

  /** `Kitchen.Meals.Update`. */
  addIngredient(mealId: string, request: AddIngredientRequest) {
    return this.http.post<{ id: string }>(`/api/meals/${mealId}/ingredients`, request);
  }

  /** `Kitchen.Meals.Update`. */
  updateIngredient(ingredientId: string, quantityPerYield: number) {
    return this.http.put<void>(`/api/meals/ingredients/${ingredientId}`, { quantityPerYield });
  }

  /** `Kitchen.Meals.Update`. */
  removeIngredient(ingredientId: string) {
    return this.http.delete<void>(`/api/meals/ingredients/${ingredientId}`);
  }
}
