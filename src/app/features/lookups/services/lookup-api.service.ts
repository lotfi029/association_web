import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { CreateLookupBody, LookupItem, LookupResource, UpdateLookupBody } from '../models/lookup.model';

/**
 * H3 — `/api/job-titles` and `/api/contract-types`, read verbatim from `LookupEndpoints.cs`. Both
 * gated on the borrowed `Settings.*` constants (H1/decision 1's ruling — no dedicated lookup
 * permission exists in the API), not a permission of their own.
 */
@Injectable({ providedIn: 'root' })
export class LookupApiService {
  private readonly http = inject(HttpClient);

  list(resource: LookupResource) {
    return this.http.get<readonly LookupItem[]>(`/api/${resource}`);
  }

  create(resource: LookupResource, body: CreateLookupBody) {
    return this.http.post<{ id: number }>(`/api/${resource}`, body);
  }

  update(resource: LookupResource, id: number, body: UpdateLookupBody) {
    return this.http.put<void>(`/api/${resource}/${id}`, body);
  }
}
