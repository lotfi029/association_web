import type { EmployeeRoleAssignment } from '../models/employee.model';

/** The roles to offer for a person: what they do not hold yet. The API does not say yet which roles the reader may give; once
 * it does (association_docs#179), the list is narrowed here only. */
export function givableRoles(all: readonly EmployeeRoleAssignment[], held: readonly EmployeeRoleAssignment[]): readonly EmployeeRoleAssignment[] {
  const has = new Set(held.map((r) => r.id));
  return all.filter((r) => !has.has(r.id));
}
