import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateMealWasteCommand, MealWasteSummary } from './models/meal-waste.model';

/** M7. `/api/meal-waste` — read verbatim from `Kitchen.Contracts/Waste/MealWasteContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/MealWasteEndpoints.cs`. */
@Injectable({ providedIn: 'root' })
export class MealWasteApiService {
  private readonly http = inject(HttpClient);

  /** `Kitchen.MealWaste.View`. */
  list(kitchenId?: string) {
    const params: Record<string, string> = {};
    if (kitchenId) params['kitchenId'] = kitchenId;
    return this.http.get<readonly MealWasteSummary[]>('/api/meal-waste', { params });
  }

  /** `Kitchen.MealWaste.Create`. Confirmed immediately — no Draft state. */
  create(command: CreateMealWasteCommand) {
    return this.http.post<{ id: string }>('/api/meal-waste', command);
  }
}
