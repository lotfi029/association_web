import { httpResource } from '@angular/common/http';
import { Component, computed } from '@angular/core';
import { money } from '@core/format/format';
import type { InventoryDashboard } from '@data/inventory/models/dashboard.model';
import { AmsCard } from '@ui/card/card';
import { AmsMetric } from '@ui/metric/metric';

/** M5 — `/inventory/dashboard` (prototype `dInvDash`). 6 metrics, read verbatim from
 * `InventoryDashboard`'s own contract. `needsDueThisPeriod` is deliberately org-wide (a
 * `BeneficiaryNeed` carries no `WarehouseId`); every other metric is scoped to the caller's own
 * kept warehouses, server-side. */
@Component({
  selector: 'app-inventory-dashboard-page',
  imports: [AmsCard, AmsMetric],
  templateUrl: './inventory-dashboard-page.html',
  styleUrl: './inventory-dashboard-page.scss',
})
export class InventoryDashboardPage {
  protected readonly dashboard = httpResource<InventoryDashboard>(() => '/api/inventory/dashboard');
  protected readonly formattedValue = computed(() => money(this.dashboard.value()?.totalStockValue));
}
