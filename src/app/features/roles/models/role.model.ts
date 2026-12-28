/** What the list, the window and the page say of a role alike. `area` and `matchesDefault` are null for a role the
 * association added; `matchesDefault` is false once a default role's permissions were changed. */
interface RoleIdentity {
  readonly id: string;
  readonly name: string;
  readonly nameAr: string | null;
  readonly description: string | null;
  readonly isSystemRole: boolean;
  readonly area: string | null;
  readonly isDefault: boolean;
  readonly matchesDefault: boolean | null;
}

/** `RoleSummary` (`Hr.Contracts/Roles/RoleContracts.cs`). `permissionCount` counts the implied permissions too. */
export interface RoleSummary extends RoleIdentity {
  readonly memberCount: number;
  readonly permissionCount: number;
}

/** `RoleDetail` (`RoleContracts.cs`) — `permissions` is what the role was given; `SetRolePermissionsCommand` is a **full
 * replace** (send the complete desired set every save, never only the deltas). `effectivePermissions` adds the ones those
 * imply: what the role can do. `defaultPermissions` is what a default role's definition gives, without the implied ones; null
 * for a role the association added. */
export interface RoleDetail extends RoleIdentity {
  readonly defaultPermissions: readonly string[] | null;
  readonly permissions: readonly string[];
  readonly effectivePermissions: readonly string[];
}

/** `RoleMember` (`RoleContracts.cs`) — employment status spelled out as a string (the domain enum is internal, this
 * contract is public). `mayOpen`: the reader may open the person's file. */
export interface RoleMember {
  readonly employeeId: string;
  readonly employeeNumber: string;
  readonly firstNameAr: string;
  readonly lastNameAr: string;
  readonly employmentStatus: string;
  readonly hasSystemAccess: boolean;
  readonly departmentNameAr: string;
  readonly mayOpen: boolean;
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
