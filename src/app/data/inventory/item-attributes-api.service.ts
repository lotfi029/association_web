import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ItemAttributeSummary, ReorderItem } from './models/item.model';

/** INV3-W1. `/api/inventory/item-attributes` «السمات» and their values (a variant picks one value per attribute).
 * Read: `ItemAttributes.View` or `Products.View`; write: `ItemAttributes.Create` / `Update`. */
@Injectable({ providedIn: 'root' })
export class ItemAttributesApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/inventory/item-attributes';

  /** `includeInactive` for the «السمات» admin tab; pickers (template attributes, variant values) read active ones. */
  list(includeInactive = false) {
    return this.http.get<readonly ItemAttributeSummary[]>(this.base, {
      params: { includeInactive },
    });
  }

  create(nameAr: string) {
    return this.http.post<{ id: string }>(this.base, { nameAr });
  }

  update(id: string, nameAr: string, isActive: boolean) {
    return this.http.put<void>(`${this.base}/${id}`, { nameAr, isActive });
  }

  /** J (D-7): reorder attributes (`ItemAttributes.Update`). */
  reorder(items: readonly ReorderItem[]) {
    return this.http.put<void>(`${this.base}/reorder`, items);
  }

  /** J (D-7): reorder one attribute's values. */
  reorderValues(id: string, items: readonly ReorderItem[]) {
    return this.http.put<void>(`${this.base}/${id}/values/reorder`, items);
  }

  addValue(id: string, value: string, code: string, sortOrder: number) {
    return this.http.post<{ id: string }>(`${this.base}/${id}/values`, { value, code, sortOrder });
  }

  updateValue(
    id: string,
    valueId: string,
    value: string,
    code: string,
    sortOrder: number,
    isActive: boolean,
  ) {
    return this.http.put<void>(`${this.base}/${id}/values/${valueId}`, {
      value,
      code,
      sortOrder,
      isActive,
    });
  }
}
