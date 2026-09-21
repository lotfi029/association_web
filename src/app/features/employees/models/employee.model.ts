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

/** `JobTitleSummary`/`ContractTypeSummary` (`Hr.Contracts/Lookups/LookupContracts.cs:5,7`) —
 * `GET /api/job-titles`/`GET /api/contract-types` return bare arrays of these, both gated on
 * `Settings.View` (decision 1's HR gap — an HR user 403s on both; only Admin has this today). */
export interface JobTitleSummary {
  readonly id: number;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly isActive: boolean;
}

export interface ContractTypeSummary {
  readonly id: number;
  readonly nameAr: string;
  readonly nameEn: string | null;
  readonly isActive: boolean;
}

/** `CreateEmployeeCommand` (`EmployeeContracts.cs:94-108`) — no `employeeNumber`, the server
 * generates it (`EMP_0001`-style). Validator bounds (`CreateEmployee.cs:17-29`) mirrored in the
 * form: names <=150 chars, `nationalId` <=14 (structurally validated server-side too), notes
 * <=1000, phone <=50, address <=500. */
export interface CreateEmployeeRequest {
  readonly firstNameAr: string;
  readonly lastNameAr: string;
  readonly firstNameEn: string | null;
  readonly lastNameEn: string | null;
  readonly nationalId: string;
  readonly jobTitleId: number;
  readonly departmentId: string;
  readonly contractTypeId: number;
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

/** `GetEmployeesValidator` bounds — page is zero-based, pageSize 1..200 (default 50). Mirrored
 * here so the UI offers a sane limit instead of a 400 (G6's rule). */
export const EMPLOYEES_MAX_PAGE_SIZE = 200;
export const EMPLOYEES_DEFAULT_PAGE_SIZE = 50;

/** `EmployeeDetail` (`Hr.Contracts/Employees/EmployeeContracts.cs:23-48`), wire shape — all 24
 * properties, read verbatim. `profileImageFileId` is the authoritative pointer to the live
 * profile image among possibly several active rows (superseded ones are kept deliberately). */
export interface EmployeeDetail {
  readonly id: string;
  readonly employeeNumber: string;
  readonly firstNameAr: string;
  readonly lastNameAr: string;
  readonly firstNameEn: string | null;
  readonly lastNameEn: string | null;
  readonly nationalId: string;
  readonly email: string | null;
  readonly phoneNumber: string | null;
  readonly jobTitleId: number;
  readonly jobTitleNameAr: string;
  readonly departmentId: string;
  readonly departmentNameAr: string;
  readonly contractTypeId: number;
  readonly contractTypeNameAr: string;
  readonly hireDate: string;
  readonly dateOfBirth: string | null;
  readonly terminationDate: string | null;
  readonly employmentStatus: string;
  readonly hasSystemAccess: boolean;
  readonly mustChangePassword: boolean;
  readonly notes: string | null;
  readonly lockoutEnd: string | null;
  readonly address: string | null;
  readonly profileImageFileId: string | null;
}

/** `UpdateEmployeeRequest` body (`EmployeeEndpoints.cs:79-82`) — no id, no nationalId, no
 * employeeNumber; those go through `UpdateEmployeeIdentityCommand` separately. */
export interface UpdateEmployeeRequest {
  readonly firstNameAr: string;
  readonly lastNameAr: string;
  readonly firstNameEn: string | null;
  readonly lastNameEn: string | null;
  readonly jobTitleId: number;
  readonly departmentId: string;
  readonly contractTypeId: number;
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

/** `EmployeeFileItem` (`EmployeeContracts.cs:180-181`). `purpose` is `"ProfileImage" |
 * "Contract"`. `uploadedAtUtc` is a plain `DateTime` with no offset (unlike `requestedAt`
 * elsewhere, which is a `DateTimeOffset`) — treat as UTC explicitly, never construct a bare
 * `Date` from a `DateOnly`/`TimeOnly` string but this one is a real instant, so `Date` is fine. */
export interface EmployeeFileItem {
  readonly id: string;
  readonly purpose: 'ProfileImage' | 'Contract';
  readonly originalName: string;
  readonly contentType: string;
  readonly sizeBytes: number;
  readonly version: number;
  readonly uploadedAtUtc: string;
  readonly uploadedBy: string;
}

/** Profile image: hardcoded allow-list (`FileValidation.cs:30`), not settings-driven. */
export const PROFILE_IMAGE_ALLOWED_EXTENSIONS = ['.jpg', '.jpeg', '.png'] as const;
export const PROFILE_IMAGE_MAX_MB_DEFAULT = 2;

/** Contract: settings-driven default (`Files.AllowedExtensions`), 10 MB default. */
export const CONTRACT_ALLOWED_EXTENSIONS_DEFAULT = ['.pdf', '.jpg', '.jpeg', '.png'] as const;
export const CONTRACT_MAX_MB_DEFAULT = 10;

/** `EmployeeLeaveSummaryDetail` (`Hr.Contracts/Leaves/LeaveContracts.cs:68-72`) — the shape
 * `GET /api/leaves/summary/{employeeId}` returns. */
export interface LeaveRequestSummary {
  readonly id: string;
  readonly employeeId: string;
  readonly employeeName: string;
  readonly kind: string;
  readonly startDate: string;
  readonly endDate: string;
  readonly startTime: string | null;
  readonly endTime: string | null;
  readonly days: number;
  readonly hours: number;
  readonly reason: string | null;
  readonly status: string;
  readonly requestedBy: string;
  readonly requestedAt: string;
  readonly decisionReason: string | null;
}

export interface EmployeeLeaveSummaryDetail {
  readonly employeeId: string;
  readonly employeeName: string;
  readonly annualUsed: number;
  readonly annualEntitlement: number;
  readonly annualRemaining: number;
  readonly unpaidDays: number;
  readonly permissionHoursThisMonth: number;
  readonly permissionHoursCap: number;
  readonly pendingCount: number;
  readonly history: readonly LeaveRequestSummary[];
}

/** `RoleSummary` (`Hr.Contracts/Roles/RoleContracts.cs:5`) — declared locally rather than
 * imported from `features/roles` (G1's boundary: a feature may not import another feature). One
 * small, justified duplication of a single shape, the same trade `features/leaves`' own
 * `EmployeeLeaveSummaryDetail` above already makes. `GET /api/employees/{id}/roles` returns a
 * bare array of these — the roles this employee currently holds. */
export interface EmployeeRoleAssignment {
  readonly id: string;
  readonly name: string;
  readonly nameAr: string | null;
  readonly description: string | null;
  readonly isSystemRole: boolean;
}
