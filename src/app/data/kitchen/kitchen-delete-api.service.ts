import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { query } from './kitchen-http';
import type { DeletePreview, DeleteRequest, DeletionLogEntry, DeletionLogItem, DeletionResult } from './models/kv2.model';

/** KW8 (BRD §19): the 19 deletable kitchen resources, as `DeleteEndpoints.Resources` names them, with the permission each
 * delete needs (the dialog shows «حذف» only with it). */
export const KITCHEN_DELETABLE = {
  run: { route: '/api/kitchen/production-runs', permission: 'Kitchen.Production.Delete' },
  line: { route: '/api/kitchen/production-lines', permission: 'Kitchen.Production.Delete' },
  request: { route: '/api/kitchen/production-requests', permission: 'Kitchen.Requests.Delete' },
  materialRequest: { route: '/api/kitchen/material-requests', permission: 'Kitchen.MaterialRequests.Delete' },
  return: { route: '/api/kitchen/returns', permission: 'Kitchen.MaterialReturns.Delete' },
  writeOff: { route: '/api/kitchen/write-offs', permission: 'Kitchen.MaterialWriteOffs.Delete' },
  extra: { route: '/api/kitchen/extras', permission: 'Kitchen.Extras.Delete' },
  batch: { route: '/api/kitchen/meal-batches', permission: 'Kitchen.MealWaste.Delete' },
  distribution: { route: '/api/kitchen/meal-distributions', permission: 'Kitchen.MealDistributions.Delete' },
  waste: { route: '/api/kitchen/meal-waste', permission: 'Kitchen.MealWaste.Delete' },
  operationalPlan: { route: '/api/kitchen/operational-plans', permission: 'Kitchen.Plans.Delete' },
  mealPlan: { route: '/api/kitchen/meal-plans', permission: 'Kitchen.Plans.Delete' },
  destination: { route: '/api/kitchen/destinations', permission: 'Kitchen.Masters.Delete' },
  category: { route: '/api/kitchen/meal-categories', permission: 'Kitchen.Meals.Delete' },
  recipeVersion: { route: '/api/kitchen/recipe-versions', permission: 'Kitchen.Meals.Delete' },
  meal: { route: '/api/kitchen/meals', permission: 'Kitchen.Meals.Delete' },
  sponsor: { route: '/api/kitchen/season-sponsors', permission: 'Kitchen.Masters.Delete' },
  season: { route: '/api/kitchen/seasons', permission: 'Kitchen.Delete.Season' },
  kitchen: { route: '/api/kitchens', permission: 'Kitchen.Delete.Kitchen' },
} as const;

export type KitchenDeletable = keyof typeof KITCHEN_DELETABLE;

@Injectable({ providedIn: 'root' })
export class KitchenDeleteApiService {
  private readonly http = inject(HttpClient);

  preview(kind: KitchenDeletable, id: string) {
    return this.http.get<DeletePreview>(`${KITCHEN_DELETABLE[kind].route}/${id}/delete-preview`);
  }
  /** 409 `Delete.PlanChanged` when the cascade moved since the preview (send its token); `Delete.CascadeRequired` without
   * `cascade: true`. */
  delete(kind: KitchenDeletable, id: string, request: DeleteRequest) {
    return this.http.request<DeletionResult>('DELETE', `${KITCHEN_DELETABLE[kind].route}/${id}`, { body: request });
  }
  log(filters: { readonly kitchenId?: string | null; readonly entity?: string | null; readonly entityId?: string | null } = {}) {
    return this.http.get<readonly DeletionLogItem[]>('/api/kitchen/deletion-log', { params: query(filters) });
  }
  logEntry(id: string) {
    return this.http.get<DeletionLogEntry>(`/api/kitchen/deletion-log/${id}`);
  }
}
