import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateRoleBody,
  PermissionCatalogEntry,
  RoleDetail,
  RoleMember,
  RoleSummary,
  UpdateRoleBody,
} from '../models/role.model';

/**
 * H4 — `/api/roles/*` (`Identity.Roles.*`) and `/api/employees/{id}/roles*`
 * (`HR.Employees.AssignRoles`), read verbatim from `RoleEndpoints.cs`. Every write route here is
 * `Identity.Roles.*`; the employee-roles routes are deliberately excluded — they belong to the
 * employee drawer, gated on `HR.Employees.AssignRoles`, and `EmployeeApiService` already owns
 * that surface (H4's own employee-roles methods live there, not here).
 */
@Injectable({ providedIn: 'root' })
export class RoleApiService {
  private readonly http = inject(HttpClient);

  list() {
    return this.http.get<readonly RoleSummary[]>('/api/roles');
  }

  get(roleId: string) {
    return this.http.get<RoleDetail>(`/api/roles/${roleId}`);
  }

  members(roleId: string) {
    return this.http.get<readonly RoleMember[]>(`/api/roles/${roleId}/members`);
  }

  create(body: CreateRoleBody) {
    return this.http.post<{ id: string }>('/api/roles', body);
  }

  update(roleId: string, body: UpdateRoleBody) {
    return this.http.put<void>(`/api/roles/${roleId}`, body);
  }

  remove(roleId: string) {
    return this.http.delete<void>(`/api/roles/${roleId}`);
  }

  /** Full replace — send the role's complete desired permission set, not a delta. */
  setPermissions(roleId: string, permissions: readonly string[]) {
    return this.http.put<void>(`/api/roles/${roleId}/permissions`, { permissions });
  }

  /** Gives a default role the permissions of its definition again; `Identity.Roles.AssignPermissions`. */
  restoreDefaults(roleId: string) {
    return this.http.post<void>(`/api/roles/${roleId}/restore-defaults`, null);
  }

  /** `HR.Employees.AssignPermissions`, not `Identity.Roles.*` — a different gate than everything
   * else in this service. `RoleDetailView` fetches this directly via `httpResource` (not through
   * this method) so it can read `.error()` and fall back to a synthetic catalog for a caller who
   * holds `Identity.Roles.Update` but not this — kept here anyway as the documented route. */
  catalog() {
    return this.http.get<readonly PermissionCatalogEntry[]>('/api/permissions/catalog');
  }
}
