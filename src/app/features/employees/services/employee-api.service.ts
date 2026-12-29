import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateEmployeeRequest,
  RoleEffect,
  UpdateEmployeeIdentityRequest,
  UpdateEmployeeRequest,
} from '../models/employee.model';

/**
 * Every employee-scoped write in G6, centralized so the list and the drawer share one place that
 * knows the exact routes/verbs/bodies — read verbatim from `EmployeeEndpoints.cs`,
 * `EmployeeAccessEndpoints.cs`.
 */
@Injectable({ providedIn: 'root' })
export class EmployeeApiService {
  private readonly http = inject(HttpClient);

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

  /** Returns `{ password }` once, as the grant does (association_docs#178). */
  resetPasswordWithGenerated(id: string) {
    return this.http.post<{ password: string }>(`/api/employees/${id}/password-reset-with-generated-password`, {});
  }

  unlock(id: string) {
    return this.http.post<void>(`/api/employees/${id}/unlock`, {});
  }

  // The roles of this person (`HR.Employees.AssignRoles`): here and not in `features/roles`, which this feature may not
  // import.

  assignRole(employeeId: string, roleId: string) {
    return this.http.post<void>(`/api/employees/${employeeId}/roles/${roleId}`, {});
  }

  /** What giving this role would add, or removing it take away (`HR.Employees.AssignRoles`). */
  roleEffect(employeeId: string, roleId: string) {
    return this.http.get<RoleEffect>(`/api/employees/${employeeId}/roles/${roleId}/effect`);
  }

  removeRole(employeeId: string, roleId: string) {
    return this.http.delete<void>(`/api/employees/${employeeId}/roles/${roleId}`);
  }
}
