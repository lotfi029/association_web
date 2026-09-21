import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type {
  CreateDepartmentBody,
  DepartmentSummary,
  EmployeeRef,
  UpdateDepartmentBody,
} from '../models/department.model';

/**
 * H2 — every departments route this session builds, read verbatim from `DepartmentEndpoints.cs`.
 * `GET /api/departments/lookup` (`HR.Employees.View`) is deliberately NOT here — G6 already wired
 * it into `features/employees` for the employee filter/picker, a different operation on a
 * different permission than this screen's own list.
 */
@Injectable({ providedIn: 'root' })
export class DepartmentApiService {
  private readonly http = inject(HttpClient);

  list(includeInactive: boolean) {
    return this.http.get<readonly DepartmentSummary[]>('/api/departments', {
      params: { includeInactive },
    });
  }

  /** `HR.Departments.AssignManager` — a read-only name list for the assign-manager picker. */
  managerCandidates() {
    return this.http.get<readonly EmployeeRef[]>('/api/departments/manager-candidates');
  }

  create(body: CreateDepartmentBody) {
    return this.http.post<{ id: string }>('/api/departments', body);
  }

  update(id: string, body: UpdateDepartmentBody) {
    return this.http.put<void>(`/api/departments/${id}`, body);
  }

  /** `managerId: null` clears the manager — a real, meaningful value, not "no change". */
  assignManager(id: string, managerId: string | null) {
    return this.http.put<void>(`/api/departments/${id}/manager`, { managerId });
  }

  setActive(id: string, isActive: boolean) {
    return this.http.put<void>(`/api/departments/${id}/active`, { isActive });
  }
}
