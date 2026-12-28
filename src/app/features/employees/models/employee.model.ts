/** `EmployeeListItem` (`Hr.Contracts/Employees/EmployeeContracts.cs`), wire shape. */
export interface EmployeeListItem {
  readonly id: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly departmentNameAr: string;
  readonly employmentStatus: string;
  readonly hasSystemAccess: boolean;
  /** Holds at least one role; every reader is told. */
  readonly hasRole: boolean;
  /** Only for display: null for who may not read a person's roles, and empty for a person who holds none. */
  readonly roleNamesAr: readonly string[] | null;
  /** The account is locked while this is still to come. */
  readonly lockoutEnd: string | null;
  /** The temporary password was not changed yet. */
  readonly mustChangePassword: boolean;
  /** The nearest end of an exception within the notice period; always null for who may not manage exceptions. */
  readonly exceptionEndsAt: string | null;
  /** As on `EmployeeDetail`. */
  readonly mayManage: boolean;
}

export interface EmployeeListPage {
  readonly items: readonly EmployeeListItem[];
  readonly totalCount: number;
  /** How many days before its end an exception is announced; null for who may not manage exceptions. */
  readonly exceptionNoticeDays: number | null;
}

/** `DepartmentLookupItem` (`Hr.Contracts/Departments/DepartmentContracts.cs`), wire shape — `GET /api/departments/lookup`
 * returns a bare array of these. `employeeCount` is null for a department outside the caller's scope. */
export interface DepartmentSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly managerId: string | null;
  readonly managerName: string | null;
  readonly isActive: boolean;
  readonly employeeCount: number | null;
}

/** `CreateEmployeeCommand` (`EmployeeContracts.cs:94-108`) — no `employeeNumber`, the server
 * generates it (`EMP_0001`-style). Validator bounds (`CreateEmployee.cs:17-29`) mirrored in the
 * form: names <=150 chars, `nationalId` <=14 (structurally validated server-side too), notes
 * <=1000, phone <=50, address <=500. */
export interface CreateEmployeeRequest {
  readonly firstNameAr: string;
  readonly lastNameAr: string;
  readonly nationalId: string;
  readonly departmentId: string;
  readonly hireDate: string;
  readonly notes: string | null;
  readonly email: string | null;
  readonly phoneNumber: string | null;
  readonly dateOfBirth: string | null;
  readonly address: string | null;
}

/** `EmploymentStatus` — exact PascalCase, case-sensitive on the wire (`Enum.TryParse` without
 * `ignoreCase` in `GetEmployees.cs`). */
export const EMPLOYMENT_STATUSES = ['Active', 'Inactive', 'Suspended', 'Terminated'] as const;
export type EmploymentStatus = (typeof EMPLOYMENT_STATUSES)[number];

export const EMPLOYMENT_STATUS_LABELS_AR: Record<EmploymentStatus, string> = {
  Active: 'نشط',
  Inactive: 'غير نشط',
  Suspended: 'موقوف',
  Terminated: 'منتهي الخدمة',
};

/** The statuses that can follow each one: the same moves as `Employee.ChangeStatus` in the API, which refuses any other. */
export const NEXT_STATUSES: Record<EmploymentStatus, readonly EmploymentStatus[]> = {
  Active: ['Inactive', 'Suspended', 'Terminated'],
  Inactive: ['Active', 'Terminated'],
  Suspended: ['Active', 'Terminated'],
  Terminated: [],
};

export const EMPLOYEES_DEFAULT_PAGE_SIZE = 20;

/** `EmployeeDetail` (`Hr.Contracts/Employees/EmployeeContracts.cs`), wire shape, read verbatim (HR-REDESIGN: no job title, contract type or profile image). */
export interface EmployeeDetail {
  readonly id: string;
  readonly employeeNumber: string;
  readonly firstNameAr: string;
  readonly lastNameAr: string;
  readonly nationalId: string;
  readonly email: string | null;
  readonly phoneNumber: string | null;
  readonly departmentId: string;
  readonly departmentNameAr: string;
  readonly hireDate: string;
  readonly dateOfBirth: string | null;
  readonly terminationDate: string | null;
  readonly employmentStatus: string;
  readonly hasSystemAccess: boolean;
  /** Both as on `EmployeeListItem`. */
  readonly hasRole: boolean;
  readonly roleNamesAr: readonly string[] | null;
  readonly mustChangePassword: boolean;
  readonly notes: string | null;
  readonly lockoutEnd: string | null;
  readonly address: string | null;
  /** False when the person holds a permission the reader lacks: the API then refuses changes to their sign-in and roles. */
  readonly mayManage: boolean;
  /** False until sign-in is granted for the first time: the API then refuses every role. It stays true once sign-in is off. */
  readonly canHoldRoles: boolean;
}

/** `UpdateEmployeeRequest` body (`EmployeeEndpoints.cs:79-82`) — no id, no nationalId, no
 * employeeNumber; those go through `UpdateEmployeeIdentityCommand` separately. */
export interface UpdateEmployeeRequest {
  readonly firstNameAr: string;
  readonly lastNameAr: string;
  readonly departmentId: string;
  readonly hireDate: string;
  readonly notes: string | null;
  readonly email: string | null;
  readonly phoneNumber: string | null;
  readonly dateOfBirth: string | null;
  readonly address: string | null;
}

/** `UpdateEmployeeIdentityRequest` (`EmployeeEndpoints.cs:84`) — separate sub-form, separate
 * permission (`HR.Employees.UpdateIdentity`, stacked with `.Update` — both required). */
export interface UpdateEmployeeIdentityRequest {
  readonly employeeNumber: string;
  readonly nationalId: string;
}

/** `RoleSummary` (`Hr.Contracts/Roles/RoleContracts.cs:5`) — declared locally rather than
 * imported from `features/roles` (G1's boundary: a feature may not import another feature). One
 * small, justified duplication of a single shape. `GET /api/employees/{id}/roles` returns a
 * bare array of these — the roles this employee currently holds. */
export interface EmployeeRoleAssignment {
  readonly id: string;
  readonly name: string;
  readonly nameAr: string | null;
  readonly description: string | null;
  readonly isSystemRole: boolean;
  /** Whether the reader may give this role, or remove it: about the role only, not about the person. */
  readonly mayGive: boolean;
}

/** `GET /api/employees/{id}/roles/{roleId}/effect`: what giving the role adds (`isHeld` false) or removing it takes away
 * (`isHeld` true), by what the person can really do. An empty list changes nothing. */
export interface RoleEffect {
  readonly isHeld: boolean;
  readonly permissions: readonly { readonly permission: string; readonly module: string; readonly labelAr: string }[];
}
