import { inject } from '@angular/core';
import { map } from 'rxjs';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { KitchenDeliveriesApiService } from './kitchen-deliveries-api.service';
import { KitchenReportsApiService } from './kitchen-reports-api.service';
import { MealDistributionsApiService } from './meal-distributions-api.service';

/** M9 F12/C2 — see `inventoryBadgeSources`'s identical comment (Inventory side). `pendDel` and
 * `draftKmd` hit unpaged, status-filterable list endpoints (count = filtered array length).
 * `expMeals` has no list endpoint at all — it's one field off the kitchen dashboard's own DTO
 * (`Kitchen.Dashboard.View`), called unscoped so it counts across every kitchen the caller can see,
 * matching the dashboard page's own "no kitchen selected" branch. */
export function kitchenBadgeSources(): readonly NavBadgeSource[] {
  const deliveriesApi = inject(KitchenDeliveriesApiService);
  const mealDistributionsApi = inject(MealDistributionsApiService);
  const kitchenReportsApi = inject(KitchenReportsApiService);

  return [
    {
      key: 'pendDel',
      permission: KitchenPermissions.Deliveries.View,
      load: () => deliveriesApi.list({ status: 'Pending' }).pipe(map((rows) => rows.length)),
    },
    {
      key: 'draftKmd',
      permission: KitchenPermissions.MealDistributions.View,
      load: () => mealDistributionsApi.list(undefined, 'Draft').pipe(map((rows) => rows.length)),
    },
    {
      key: 'expMeals',
      permission: KitchenPermissions.Dashboard.View,
      load: () => kitchenReportsApi.dashboard().pipe(map((d) => d.mealsExpiringSoon)),
    },
  ];
}
