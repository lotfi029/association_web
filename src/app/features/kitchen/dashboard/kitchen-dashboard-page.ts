import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { number } from '@core/format/format';
import type { KitchenDashboard } from '@data/kitchen/models/kitchen-report.model';
import type { MealBatchPage } from '@data/kitchen/models/meal-batch.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsMetric } from '@ui/metric/metric';
import { AmsUseBy } from '@ui/use-by/use-by';

/** M8 — `/kitchen/dashboard` (K10/R7). 5 metrics read verbatim from `KitchenDashboard`'s own
 * contract (`Kitchen.Dashboard.View`, kitchen-scoped) — unlike Inventory's own dashboard, every
 * count here is kitchen-scoped, with no org-wide exemption. "Meals on hand" is not part of the
 * dashboard's own DTO — it reuses M7's `GET /api/meal-batches?onlyAvailable=true`, the same source
 * the meal-batches list already reads, filtered to the scoped kitchen when one is selected. */
@Component({
  selector: 'app-kitchen-dashboard-page',
  imports: [AmsCard, AmsEmpty, AmsMetric, AmsUseBy],
  templateUrl: './kitchen-dashboard-page.html',
  styleUrl: './kitchen-dashboard-page.scss',
})
export class KitchenDashboardPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly number = number;

  /** M9 C5: gated on `kitchenScopeLoaded()` so this never fires (and double-loads once the real
   * selection lands) before `ScopeStore.ensureKitchenScopeLoaded()`'s own request — started by
   * the shell on navigation — has actually resolved. */
  protected readonly dashboard = httpResource<KitchenDashboard>(() => {
    if (!this.scopeStore.kitchenScopeLoaded()) return undefined;
    const kitchenId = this.scopeStore.selectedKitchenId();
    return kitchenId ? `/api/kitchen-dashboard?kitchenId=${kitchenId}` : '/api/kitchen-dashboard';
  });

  /** M9 F10/R11: `.value()` throws in the error state. */
  protected readonly dashboardError = computed(() => {
    const error = this.dashboard.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء تحميل اللوحة.';
  });

  constructor() {
    useResolvedNames(
      computed(() => (this.dashboard.hasValue() ? [...new Set(this.dashboard.value().expiredRawMaterials.map((r) => r.productId))] : [])),
      'product',
    );
  }

  /** M9 F8/R13: the route's own `canMatch` only requires `Dashboard.View` — a caller without the
   * separate `Kitchen.Stock.View` this endpoint itself requires (`GetMealBatchesQuery`) would
   * otherwise 403 here and see a permanently-empty "meals on hand" panel. */
  protected readonly hasStockView = computed(() => this.permissions.has(KitchenPermissions.Stock.View));

  protected readonly mealsOnHand = httpResource<MealBatchPage>(() => {
    if (!this.scopeStore.kitchenScopeLoaded() || !this.hasStockView()) return undefined;
    const kitchenId = this.scopeStore.selectedKitchenId();
    const params = new URLSearchParams({ onlyAvailable: 'true', page: '0', pageSize: '10' });
    if (kitchenId) params.set('kitchenId', kitchenId);
    return `/api/meal-batches?${params.toString()}`;
  });

  protected readonly mealsOnHandItems = computed(() => (this.mealsOnHand.hasValue() ? this.mealsOnHand.value().items : []));

  protected mealName(mealId: string): string {
    return this.referenceStore.meals().get(mealId)?.nameAr ?? mealId;
  }
  protected productName(productId: string): string {
    return this.referenceStore.products().get(productId)?.nameAr ?? productId;
  }
}
