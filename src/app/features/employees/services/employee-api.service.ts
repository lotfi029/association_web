import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateEmployeeRequest,
  EmployeeDetail,
  EmployeeFileItem,
  EmployeeRoleAssignment,
  UpdateEmployeeIdentityRequest,
  UpdateEmployeeRequest,
} from '../models/employee.model';

/**
 * Every employee-scoped write in G6, centralized so the list and the drawer share one place that
 * knows the exact routes/verbs/bodies — read verbatim from `EmployeeEndpoints.cs`,
 * `EmployeeAccessEndpoints.cs`, `EmployeeFileEndpoints.cs`.
 */
@Injectable({ providedIn: 'root' })
export class EmployeeApiService {
  private readonly http = inject(HttpClient);

  getDetail(id: string) {
    return this.http.get<EmployeeDetail>(`/api/employees/${id}`);
  }

  /** 201 `{ id }`, `Location: /api/employees/{id}` (unlike the 200 `{id}` the file-upload
   * routes return — inconsistent across the API, not a typo here). */
  create(body: CreateEmployeeRequest) {
    return this.http.post<{ id: string }>('/api/employees', body);
  }

  update(id: string, body: UpdateEmployeeRequest) {
    return this.http.put<void>(`/api/employees/${id}`, body);
  }

  updateIdentity(id: string, body: UpdateEmployeeIdentityRequest) {
    return this.http.put<void>(`/api/employees/${id}/identity`, body);
  }

  changeStatus(id: string, newStatus: string, terminationDate: string | null) {
    return this.http.put<void>(`/api/employees/${id}/status`, { newStatus, terminationDate });
  }

  grantAccess(id: string, initialPassword: string) {
    return this.http.post<void>(`/api/employees/${id}/access/grant`, { initialPassword });
  }

  /** Returns `{ password }` once, on success only — show it once, copyable, never persist it
   * (G6's rule). */
  grantAccessWithGeneratedPassword(id: string) {
    return this.http.post<{ password: string }>(`/api/employees/${id}/access/grant-with-generated-password`, {});
  }

  revokeAccess(id: string) {
    return this.http.post<void>(`/api/employees/${id}/access/revoke`, {});
  }

  resetPassword(id: string, newPassword: string) {
    return this.http.post<void>(`/api/employees/${id}/password-reset`, { newPassword });
  }

  unlock(id: string) {
    return this.http.post<void>(`/api/employees/${id}/unlock`, {});
  }

  setLeaveEntitlement(id: string, year: number, days: number, reason: string) {
    return this.http.put<void>(`/api/employees/${id}/leave-entitlement`, { year, days, reason });
  }

  listFiles(id: string) {
    return this.http.get<readonly EmployeeFileItem[]>(`/api/employees/${id}/files`);
  }

  /** Field name is `file` — `EmployeeFileEndpoints.cs` binds `IFormFile file`. Returns 200
   * `{ id }`, not 201 (inconsistent with the create-employee route, which is 201 — not a typo). */
  uploadProfileImage(id: string, file: File) {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<{ id: string }>(`/api/employees/${id}/profile-image`, form);
  }

  uploadContract(id: string, file: File) {
    const form = new FormData();
    form.append('file', file, file.name);
    return this.http.post<{ id: string }>(`/api/employees/${id}/contracts`, form);
  }

  removeProfileImage(id: string) {
    return this.http.post<void>(`/api/employees/${id}/profile-image/remove`, {});
  }

  removeContract(id: string) {
    return this.http.post<void>(`/api/employees/${id}/contracts/remove`, {});
  }

  /** The download route needs the bearer header and returns `Content-Disposition: attachment`
   * deliberately, so `<a href>`/`<img src>` both fail — fetch as a blob through the interceptor
   * (G6's rule), `URL.createObjectURL`, click, revoke. */
  downloadFile(employeeId: string, fileId: string) {
    return this.http.get(`/api/employees/${employeeId}/files/${fileId}/download`, { responseType: 'blob' });
  }

  // ─── H4: roles held by this employee — `HR.Employees.AssignRoles`, read from
  // `RoleEndpoints.cs`'s `/api/employees/{employeeId}/roles*` group. Lives here, not on
  // `RoleApiService` in `features/roles/` — this is the employee drawer's own access-tab surface,
  // and `features/employees` may not import `features/roles` (G1's boundary). ────────────────

  listRoles(employeeId: string) {
    return this.http.get<readonly EmployeeRoleAssignment[]>(`/api/employees/${employeeId}/roles`);
  }

  /** `GET /api/roles` — `Identity.Roles.View`, a genuinely different gate than
   * `HR.Employees.AssignRoles` above. Duplicated from `RoleApiService.list()` rather than
   * imported (same boundary, same trade) — needed here to populate the add-role picker. An HR
   * user holding `AssignRoles` but not `Roles.View` sees the assigned-roles list but not this
   * picker; the drawer degrades that gap away rather than 403-ing the whole tab (decision 1's
   * family — see PROGRESS.md). */
  listAllRoles() {
    return this.http.get<readonly EmployeeRoleAssignment[]>('/api/roles');
  }

  assignRole(employeeId: string, roleId: string) {
    return this.http.post<void>(`/api/employees/${employeeId}/roles/${roleId}`, {});
  }

  removeRole(employeeId: string, roleId: string) {
    return this.http.delete<void>(`/api/employees/${employeeId}/roles/${roleId}`);
  }
}
