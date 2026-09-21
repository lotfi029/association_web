/** `DepartmentSummary` (`Hr.Contracts/Departments/DepartmentContracts.cs:5-6`) — declared locally
 * rather than imported from `features/employees` (which has its own copy for the employee list's
 * department filter): `features/departments` may not import `features/employees` (G1's
 * boundary). Department is flat (no parent/tree in the API — H10's own doc comment confirms it),
 * so the prototype's "tree" is decorative depth over a flat list, not a real hierarchy. */
export interface DepartmentSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly managerId: string | null;
  readonly managerName: string | null;
  readonly isActive: boolean;
}

/** `EmployeeRef` (`DepartmentContracts.cs:8`) — the manager-candidates picker's row shape. */
export interface EmployeeRef {
  readonly id: string;
  readonly name: string;
  readonly employeeNumber: string;
}

export interface CreateDepartmentBody {
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
}

export interface UpdateDepartmentBody {
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
}
