/** `RoleSummary` (`Hr.Contracts/Roles/RoleContracts.cs:5`). */
export interface RoleSummary {
  readonly id: string;
  readonly name: string;
  readonly nameAr: string | null;
  readonly description: string | null;
  readonly isSystemRole: boolean;
}

/** `RoleDetail` (`RoleContracts.cs:7-13`) — `Permissions` is the role's complete, current set;
 * `SetRolePermissionsCommand` is a **full replace** (send the complete desired set every save,
 * never only the deltas). */
export interface RoleDetail {
  readonly id: string;
  readonly name: string;
  readonly nameAr: string | null;
  readonly description: string | null;
  readonly isSystemRole: boolean;
  readonly permissions: readonly string[];
}

/** `RoleMember` (`RoleContracts.cs:17-25`) — employment status spelled out as a string (the
 * domain enum is internal, this contract is public). */
export interface RoleMember {
  readonly employeeId: string;
  readonly employeeNumber: string;
  readonly firstNameAr: string;
  readonly lastNameAr: string;
  readonly firstNameEn: string | null;
  readonly lastNameEn: string | null;
  readonly employmentStatus: string;
  readonly hasSystemAccess: boolean;
}

/** `PermissionCatalogEntry` (`Hr.Contracts/Permissions/PermissionContracts.cs:5-13`) — the
 * matrix's 38 rows, `GET /api/permissions/catalog`. Declared here (not only as the `ui/`
 * component's structural mirror) because the role drawer's permission tab needs the full shape,
 * including `impliedBy`, to build `PermissionMatrixRow`s from it. */
export interface PermissionCatalogEntry {
  readonly permission: string;
  readonly module: string;
  readonly entity: string;
  readonly action: string;
  readonly labelAr: string;
  readonly labelEn: string | null;
  readonly isDangerous: boolean;
  readonly impliedBy: string | null;
}

export interface CreateRoleBody {
  readonly name: string;
  readonly nameAr: string | null;
  readonly description: string | null;
}

export interface UpdateRoleBody {
  readonly name: string;
  readonly nameAr: string | null;
  readonly description: string | null;
}
