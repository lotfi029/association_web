import { HttpClient } from '@angular/common/http';
import { Injectable, inject, signal } from '@angular/core';
import { tap } from 'rxjs';
import type {
  EmployeePickerEntry,
  ExpiringOverride,
  OverrideBatchItem,
  PermissionCatalogEntry,
  PermissionExplanation,
  PermissionMap,
} from '../models/permission.model';

/**
 * H5 — all 9 `/api/permissions*`/`/api/employees/{id}/permissions*` routes, every one gated on
 * `HR.Employees.AssignPermissions` (`PermissionEndpoints.cs`, read verbatim). `catalog()` duplicates
 * `RoleApiService.catalog()` — same endpoint, two features, per the boundary rule (a feature may
 * not import another feature's service).
 */
@Injectable({ providedIn: 'root' })
export class PermissionApiService {
  private readonly http = inject(HttpClient);

  private readonly writes = signal(0);
  /** Goes up with every exception saved or cancelled here, so that a list of exceptions elsewhere on the page reads again. */
  readonly exceptionWrites = this.writes.asReadonly();
  private readonly wrote = tap<void>(() => this.writes.update((n) => n + 1));

  catalog() {
    return this.http.get<readonly PermissionCatalogEntry[]>('/api/permissions/catalog');
  }

  /** Org-wide, unscoped by design (R2) — `map`/`explain`/`grant`/`deny`/`batch` below are all
   * scope-checked, so a department-scoped manager can pick an out-of-scope employee here and get
   * `Employee.NotFound` back from one of those, which the caller must re-label (R2's one
   * documented exception to "never re-label a 404 as a permission message"). */
  employeePicker() {
    return this.http.get<readonly EmployeePickerEntry[]>('/api/permissions/employee-picker');
  }

  expiring() {
    return this.http.get<readonly ExpiringOverride[]>('/api/permissions/expiring');
  }

  map(employeeId: string) {
    return this.http.get<PermissionMap>(`/api/employees/${employeeId}/permissions/map`);
  }

  explain(employeeId: string, permission: string) {
    return this.http.get<PermissionExplanation>(
      `/api/employees/${employeeId}/permissions/${encodeURIComponent(permission)}/explain`,
    );
  }

  grant(employeeId: string, permission: string, reason: string, expiresAt: string | null) {
    return this.http.post<void>(`/api/employees/${employeeId}/permissions/grant`, { permission, reason, expiresAt }).pipe(this.wrote);
  }

  deny(employeeId: string, permission: string, reason: string, expiresAt: string | null) {
    return this.http.post<void>(`/api/employees/${employeeId}/permissions/deny`, { permission, reason, expiresAt }).pipe(this.wrote);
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
