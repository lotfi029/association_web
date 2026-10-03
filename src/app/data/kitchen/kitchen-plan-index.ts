import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import type { ProductionPlanDetail } from './models/production-plan.model';
import { ProductionPlansApiService } from './production-plans-api.service';

/**
 * W3 (KW-W W2/W3): the kitchen's plans with their lines — the production-order list's «الخطة» column (an order
 * summary carries no plan; a plan line carries its live `orderId`/`orderNumber`) and the «من خطة إنتاج» drawer's
 * releasable plans. `GET /api/production-plans?kitchenId` then one `GET /{id}` per plan (the API has no plans-with-lines
 * read), newest first, at most `MAX_PLANS` — the same accepted N+1 as the plan drawer's outputs tab.
 * `Kitchen.Plans.View`; the caller checks it.
 */
const MAX_PLANS = 60;

@Injectable({ providedIn: 'root' })
export class KitchenPlanIndex {
  private readonly api = inject(ProductionPlansApiService);

  async load(kitchenId: string | null): Promise<readonly ProductionPlanDetail[]> {
    const plans = await firstValueFrom(this.api.list(kitchenId ?? undefined));
    const recent = [...plans].sort((a, b) => b.planDate.localeCompare(a.planDate) || b.number.localeCompare(a.number)).slice(0, MAX_PLANS);
    return Promise.all(recent.map((p) => firstValueFrom(this.api.get(p.id))));
  }

  /** order id → the plan it came from, over `plans`. */
  static planOfOrder(plans: readonly ProductionPlanDetail[]): ReadonlyMap<string, ProductionPlanDetail> {
    const map = new Map<string, ProductionPlanDetail>();
    for (const plan of plans) for (const line of plan.lines) if (line.orderId) map.set(line.orderId, plan);
    return map;
  }

  /** Plans a release can still act on: Approved, or Draft with lines, that have a line without a live order — or whose
   * live order is still a Draft (left by the old generate-orders; the release adopts it, API KW R3, and it cannot be
   * produced before, API RV4 KIT-L7). */
  static releasable(plans: readonly ProductionPlanDetail[]): readonly ProductionPlanDetail[] {
    return plans.filter(
      (p) =>
        (p.status === 'Approved' || (p.status === 'Draft' && p.lines.length > 0)) &&
        p.lines.some((l) => !l.orderId || l.orderStatus === 'Draft'),
    );
  }
}
