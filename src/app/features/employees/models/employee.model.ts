/** `EmployeeListItem` (`Hr.Contracts/Employees/EmployeeContracts.cs:5-11`), wire shape. */
export interface EmployeeListItem {
  readonly id: string;
  readonly employeeNumber: string;
  readonly fullNameAr: string;
  readonly fullNameEn: string | null;
  readonly departmentNameAr: string;
  readonly jobTitleNameAr: string;
  readonly employmentStatus: string;
  readonly hasSystemAccess: boolean;
}

export interface EmployeeListPage {
  readonly items: readonly EmployeeListItem[];
  readonly totalCount: number;
}

/** `DepartmentSummary` (`Hr.Contracts/Departments/DepartmentContracts.cs:5-6`), wire shape —
 * `GET /api/departments/lookup` returns a bare array of these. */
export interface DepartmentSummary {
  readonly id: string;
  readonly code: string;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly managerId: string | null;
  readonly managerName: string | null;
  readonly isActive: boolean;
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

/** `GetEmployeesValidator` bounds — page is zero-based, pageSize 1..200 (default 50). Mirrored
 * here so the UI offers a sane limit instead of a 400 (G6's rule). */
export const EMPLOYEES_MAX_PAGE_SIZE = 200;
export const EMPLOYEES_DEFAULT_PAGE_SIZE = 50;
