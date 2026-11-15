import { inject } from '@angular/core';
import { map } from 'rxjs';
import { KitchenPermissions } from '@core/permissions/permissions';
import type { NavBadgeSource } from '@core/nav/nav-badge-source';
import { KitchenMealsOutApiService } from './kitchen-meals-out-api.service';
import { KitchenProductionApiService } from './kitchen-production-api.service';

/** KW0 (KITCHEN-V2-WEB-PLAN §2): the kitchen bell badges, each the same read and permission as its tab. Unscoped (every
 * kitchen the caller can see). Invalidated by URL in `core/nav/badge-invalidation.interceptor.ts`. */
export function kitchenBadgeSources(): readonly NavBadgeSource[] {
  const production = inject(KitchenProductionApiService);
  const mealsOut = inject(KitchenMealsOutApiService);

  return [
    // Transfers dispatched into a kitchen store and not yet received.
    {
      key: 'pendTrf',
      permission: KitchenPermissions.Deliveries.View,
      load: () => production.transfers().pipe(map((rows) => rows.filter((t) => t.status === 'InTransit').length)),
    },
    // Lines whose materials are in and that can be produced.
    {
      key: 'readyLn',
      permission: KitchenPermissions.Production.View,
      load: () => production.lines({ status: 'Ready' }).pipe(map((rows) => rows.length)),
    },
    // Distributions still to dispatch (Draft and Approved).
    {
      key: 'draftKmd',
      permission: KitchenPermissions.MealDistributions.View,
      load: () =>
        mealsOut.distributions().pipe(map((rows) => rows.filter((d) => d.status === 'Draft' || d.status === 'Approved').length)),
    },
    // Batches past their use-by with servings left (the expiry job wastes them on its next run).
    {
      key: 'expMeals',
      permission: KitchenPermissions.Stock.View,
      load: () => mealsOut.batches({ status: 'Expired' }).pipe(map((rows) => rows.length)),
    },
    // AF-K4: pending extras the caller may approve (never their own).
    {
      key: 'xtrPend',
      permission: KitchenPermissions.Extras.View,
      load: () => production.extrasBadge().pipe(map((b) => b.pendingApproval)),
    },
  ];
}
