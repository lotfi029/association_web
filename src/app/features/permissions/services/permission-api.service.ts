import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { tap } from 'rxjs';
import { ExceptionWrites } from '@data/hr/exception-writes';
import type { OverrideBatchItem, PermissionMap } from '../models/permission.model';

/**
 * The calls of «الصلاحيات الخاصة» (`PermissionEndpoints.cs`), each gated on `HR.Employees.AssignPermissions` and
 * scope-checked by the API.
 */
@Injectable({ providedIn: 'root' })
export class PermissionApiService {
  private readonly http = inject(HttpClient);

  private readonly writes = inject(ExceptionWrites);
  private readonly wrote = tap<void>(() => this.writes.made());

  map(employeeId: string) {
    return this.http.get<PermissionMap>(`/api/employees/${employeeId}/permissions/map`);
  }

  /** Resets to inherited — `Permission.NoOverride` if there was nothing to reset. */
  reset(employeeId: string, permission: string) {
    return this.http.delete<void>(`/api/employees/${employeeId}/permissions/${encodeURIComponent(permission)}`).pipe(this.wrote);
  }

  /** One reason for the whole change set (FR-ROL-008) — never a reason per item. */
  batch(employeeId: string, reason: string, items: readonly OverrideBatchItem[]) {
    return this.http.post<void>(`/api/employees/${employeeId}/permissions/batch`, { reason, items }).pipe(this.wrote);
  }
}
