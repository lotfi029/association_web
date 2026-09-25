import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  ConsumptionReportRow,
  KitchenDashboard,
  KitchenReportPage,
  KitchenStockReportRow,
  MaterialReturnReportRow,
  MaterialWasteReportRow,
  MealDistributionReportRow,
  MealWasteReportRow,
  PlannedVsProducedReportRow,
  ProductionCostReportRow,
  RequestFulfilmentReportRow,
} from './models/kitchen-report.model';

/** Same runtime boundary as `InventoryReportsApiService`'s own `cleanParams` — see its doc comment
 * for why this takes `Record<string, unknown>` rather than a narrower static type. */
function cleanParams(params: Record<string, unknown>): Record<string, string | number | boolean> {
  const out: Record<string, string | number | boolean> = {};
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== '' && (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean')) {
      out[key] = value;
    }
  }
  return out;
}

/** M8. `/api/kitchen-reports/*` and `/api/kitchen-dashboard` — read verbatim from
 * `Kitchen.Contracts/Reports/ReportContracts.cs` and
 * `Kitchen.Infrastructure/Endpoints/ReportEndpoints.cs`. K10. */
@Injectable({ providedIn: 'root' })
export class KitchenReportsApiService {
  private readonly http = inject(HttpClient);

  stock(params: Record<string, unknown>) {
    return this.http.get<KitchenReportPage<KitchenStockReportRow>>('/api/kitchen-reports/stock', { params: cleanParams(params) });
  }

  consumption(params: Record<string, unknown>) {
    return this.http.get<KitchenReportPage<ConsumptionReportRow>>('/api/kitchen-reports/consumption', { params: cleanParams(params) });
  }

  productionCost(params: Record<string, unknown>) {
    return this.http.get<KitchenReportPage<ProductionCostReportRow>>('/api/kitchen-reports/production-cost', { params: cleanParams(params) });
  }

  mealDistributions(params: Record<string, unknown>) {
    return this.http.get<KitchenReportPage<MealDistributionReportRow>>('/api/kitchen-reports/meal-distributions', { params: cleanParams(params) });
  }

  materialWaste(params: Record<string, unknown>) {
    return this.http.get<KitchenReportPage<MaterialWasteReportRow>>('/api/kitchen-reports/material-waste', { params: cleanParams(params) });
  }

  mealWaste(params: Record<string, unknown>) {
    return this.http.get<KitchenReportPage<MealWasteReportRow>>('/api/kitchen-reports/meal-waste', { params: cleanParams(params) });
  }

  requestFulfilment(params: Record<string, unknown>) {
    return this.http.get<KitchenReportPage<RequestFulfilmentReportRow>>('/api/kitchen-reports/request-fulfilment', { params: cleanParams(params) });
  }

  plannedVsProduced(params: Record<string, unknown>) {
    return this.http.get<KitchenReportPage<PlannedVsProducedReportRow>>('/api/kitchen-reports/planned-vs-produced', { params: cleanParams(params) });
  }

  materialReturns(params: Record<string, unknown>) {
    return this.http.get<KitchenReportPage<MaterialReturnReportRow>>('/api/kitchen-reports/material-returns', { params: cleanParams(params) });
  }

  /** `Kitchen.Dashboard.View`. FR-DSH equivalent for Kitchen — K10/R7. */
  dashboard(kitchenId?: string) {
    const params: Record<string, string> = {};
    if (kitchenId) params['kitchenId'] = kitchenId;
    return this.http.get<KitchenDashboard>('/api/kitchen-dashboard', { params });
  }
}
