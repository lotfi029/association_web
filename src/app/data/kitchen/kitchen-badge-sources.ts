import { inject } from '@angular/core';
import { map } from 'rxjs';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { KitchenDeliveriesApiService } from './kitchen-deliveries-api.service';
import { KitchenReportsApiService } from './kitchen-reports-api.service';
import { MealDistributionsApiService } from './meal-distributions-api.service';
import { ProductionExtrasApiService } from './production-extras-api.service';
import { ProductionOrdersApiService } from './production-orders-api.service';

/** M9 F12/C2 — see `inventoryBadgeSources`'s identical comment (Inventory side). `pendDel` and
 * `draftKmd` hit unpaged, status-filterable list endpoints (count = filtered array length).
 * `expMeals` has no list endpoint at all — it's one field off the kitchen dashboard's own DTO
 * (`Kitchen.Dashboard.View`), called unscoped so it counts across every kitchen the caller can see,
 * matching the dashboard page's own "no kitchen selected" branch. */
export function kitchenBadgeSources(): readonly NavBadgeSource[] {
  const deliveriesApi = inject(KitchenDeliveriesApiService);
  const mealDistributionsApi = inject(MealDistributionsApiService);
  const kitchenReportsApi = inject(KitchenReportsApiService);
  const productionOrdersApi = inject(ProductionOrdersApiService);
  const extrasApi = inject(ProductionExtrasApiService);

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
    // W1 (M9.5 G13): the prototype's `expMeals` counts batches with meals left whose use-by has passed
    // (`rem > 0 && mbExpired`). That is the dashboard's `expiredMealsNotWrittenOff` (the MealExpiryWriteOffJob's own
    // candidate query: RemainingQty > 0 && UseByUtc <= now), not `mealsExpiringSoon` (use-by within the next 2 hours)
    // that M9 used. One dashboard read, no whole meal-batch list.
    // W3 (KW-W W6): Ready orders in scope, on «أوامر الإنتاج» — the same read and permission as its list page. Invalidated
    // after a delivery receive, request close/reject, produce and release (core/nav/badge-invalidation.interceptor.ts).
    {
      key: 'readyPo',
      permission: KitchenPermissions.Production.View,
      load: () => productionOrdersApi.list(undefined, 'Ready').pipe(map((rows) => rows.length)),
    },
    {
      key: 'expMeals',
      permission: KitchenPermissions.Dashboard.View,
      load: () => kitchenReportsApi.dashboard().pipe(map((d) => d.expiredMealsNotWrittenOff)),
    },
    // KXW-0 (FR-017, W-D7/W5): both from ONE `/badge` read — `ProductionExtrasApiService.badge()` shares the request
    // while it is in flight, and the interceptor always invalidates the two keys together. `xtrPend` = what the caller
    // may approve (own requests left out); `xtrAct` = approved extras whose purchase was cancelled and not yet reduced.
    {
      key: 'xtrPend',
      permission: KitchenPermissions.Extras.View,
      load: () => extrasApi.badge().pipe(map((b) => b.pendingApproval)),
    },
    {
      key: 'xtrAct',
      permission: KitchenPermissions.Extras.View,
      load: () => extrasApi.badge().pipe(map((b) => b.needsAction)),
    },
  ];
}
