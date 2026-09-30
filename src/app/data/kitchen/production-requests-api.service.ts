import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateProductionRequestCommand, MealAvailability, ProductionRequestResult } from './models/meal-availability.model';

/** W5 (KS-W2 W7): `Kitchen.Infrastructure/Endpoints/ProductionRequestEndpoints.cs`. */
@Injectable({ providedIn: 'root' })
export class ProductionRequestsApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.Meals.View`; `servings` whole, `date` the production date. */
  availability(mealId: string, kitchenId: string, servings: number, date: string) {
    return this.http.get<MealAvailability>(`/api/kitchen/meals/${mealId}/availability`, {
      params: { kitchenId, servings, date },
    });
  }

  /** `Kitchen.Production.Create` — a one-line QuickRequest plan released at once (request, PO, or both; FIX split). */
  create(command: CreateProductionRequestCommand) {
    return this.http.post<ProductionRequestResult>('/api/kitchen/production-requests', command);
  }
}
