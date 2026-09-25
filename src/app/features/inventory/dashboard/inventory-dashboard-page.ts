import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject } from '@angular/core';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import type { InventoryDashboard } from '@data/inventory/models/dashboard.model';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsMetric } from '@ui/metric/metric';

/** M5 — `/inventory/dashboard` (prototype `dInvDash`). 6 metrics, read verbatim from
 * `InventoryDashboard`'s own contract. `needsDueThisPeriod` is deliberately org-wide (a
 * `BeneficiaryNeed` carries no `WarehouseId`); every other metric is scoped to the caller's own
 * kept warehouses, server-side. */
@Component({
  selector: 'app-inventory-dashboard-page',
  imports: [AmsCard, AmsEmpty, AmsMetric],
  templateUrl: './inventory-dashboard-page.html',
  styleUrl: './inventory-dashboard-page.scss',
})
export class InventoryDashboardPage {
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly dashboard = httpResource<InventoryDashboard>(() => '/api/inventory/dashboard');
  /** M9 F10/R11: `.value()` throws in the error state — guarded by `hasValue()` first. */
  protected readonly formattedValue = computed(() => (this.dashboard.hasValue() ? money(this.dashboard.value().totalStockValue) : ''));
  protected readonly dashboardError = computed(() => {
    const error = this.dashboard.error();
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ أثناء تحميل اللوحة.';
  });
}
