import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { ItemAttributeSummary } from './models/item.model';

/** INV3-W1. `/api/inventory/item-attributes` «السمات» and their values (a variant picks one value per attribute).
 * Read: `ItemAttributes.View` or `Products.View`; write: `ItemAttributes.Create` / `Update`. */
@Injectable({ providedIn: 'root' })
export class ItemAttributesApiService {
  private readonly http = inject(HttpClient);
  private readonly base = '/api/inventory/item-attributes';

  list() {
    return this.http.get<readonly ItemAttributeSummary[]>(this.base);
  }

  create(nameAr: string) {
    return this.http.post<{ id: string }>(this.base, { nameAr });
  }

  update(id: string, nameAr: string, isActive: boolean) {
    return this.http.put<void>(`${this.base}/${id}`, { nameAr, isActive });
  }

  addValue(id: string, value: string, code: string, sortOrder: number) {
    return this.http.post<{ id: string }>(`${this.base}/${id}/values`, { value, code, sortOrder });
  }

  updateValue(id: string, valueId: string, value: string, code: string, sortOrder: number, isActive: boolean) {
    return this.http.put<void>(`${this.base}/${id}/values/${valueId}`, { value, code, sortOrder, isActive });
  }
}
