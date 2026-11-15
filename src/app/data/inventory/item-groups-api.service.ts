import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import { toCategory } from '@data/reference/services/master-data-api.service';
import type { ItemGroupSummary, ReorderItem } from './models/item.model';

/** INV3-W1. `/api/inventory/item-groups` «الأقسام» - a tree of ≤ 5 levels (WC5). Gated `Inventory.Categories.*` (the INV2
 * strings, D8). Read as the CAT tree shape (`CategorySummary`) so `util/category-tree.ts` keeps working. */
@Injectable({ providedIn: 'root' })
export class ItemGroupsApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/inventory/item-groups';

  list(includeInactive = false) {
    return this.http
      .get<readonly ItemGroupSummary[]>(this.base, { params: { includeInactive } })
      .pipe(map((rows) => rows.map(toCategory)));
  }

  create(nameAr: string, parentId: string | null) {
    return this.http.post<{ id: string }>(this.base, { nameAr, parentId });
  }

  update(id: string, nameAr: string, parentId: string | null) {
    return this.http.put<void>(`${this.base}/${id}`, { nameAr, parentId });
  }

  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`${this.base}/${id}/active`, { isActive });
  }

  /** J (D-7): reorder siblings (every row shares one parent; `Categories.Update`). */
  reorder(items: readonly ReorderItem[]) {
    return this.http.put<void>(`${this.base}/reorder`, items);
  }
}
