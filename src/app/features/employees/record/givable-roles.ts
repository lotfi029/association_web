import type { EmployeeRoleAssignment } from '../models/employee.model';

/** The roles to offer for a person: those the reader may give (the API says which) and the person does not hold yet. */
export function givableRoles(all: readonly EmployeeRoleAssignment[], held: readonly EmployeeRoleAssignment[]): readonly EmployeeRoleAssignment[] {
  const has = new Set(held.map((r) => r.id));
  return all.filter((r) => r.mayGive && !has.has(r.id));
}
