import { HttpClient, type HttpResponse } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { map } from 'rxjs';
import type {
  CreateRoleBody,
  RoleDetail,
  RoleSummary,
  UpdateRoleBody,
} from '../models/role.model';

/** A role in the state that a change of it is made on; on any other the API refuses the change (`Role.Stale`). */
export type RoleState = Pick<RoleDetail, 'id' | 'version'>;

const madeOn = ({ version }: RoleState) => ({ headers: { 'If-Match': `"${version}"` }, observe: 'response' as const });
/** The version a write left the role in, opaque; null when the answer does not say. */
const versionIn = (r: HttpResponse<unknown>): string | null => r.headers.get('ETag')?.replace(/^W\//, '').replace(/^"|"$/g, '') || null;
const newVersion = map(versionIn);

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

  create(body: CreateRoleBody) {
    return this.http.post<{ id: string }>('/api/roles', body, { observe: 'response' }).pipe(map((r) => ({ id: r.body!.id, version: versionIn(r) })));
  }

  update(role: RoleState, body: UpdateRoleBody) {
    return this.http.put<void>(`/api/roles/${role.id}`, body, madeOn(role)).pipe(newVersion);
  }

  remove(roleId: string) {
    return this.http.delete<void>(`/api/roles/${roleId}`);
  }

  /** Full replace — send the role's complete desired permission set, not a delta. */
  setPermissions(role: RoleState, permissions: readonly string[]) {
    return this.http.put<void>(`/api/roles/${role.id}/permissions`, { permissions }, madeOn(role)).pipe(newVersion);
  }

  /** Gives a default role the permissions of its definition again; `Identity.Roles.AssignPermissions`. */
  restoreDefaults(role: RoleState) {
    return this.http.post<void>(`/api/roles/${role.id}/restore-defaults`, null, madeOn(role)).pipe(newVersion);
  }
}
