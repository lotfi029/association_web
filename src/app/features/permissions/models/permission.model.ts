export interface PermissionCatalogEntry {
  readonly permission: string;
  readonly module: string;
  readonly entity: string;
  readonly action: string;
  readonly labelAr: string;
  readonly isDangerous: boolean;
  /** The prerequisite this permission requires (e.g. `Settings.Update`.impliedBy = `Settings.View`),
   * or `null`. A single link, not a list — the transitive chain is built by following it. */
  readonly impliedBy: string | null;
}

/** What a read says; what a write takes is `PermissionWriteState`. */
export type PermissionOverrideState = 'Inherited' | 'Granted' | 'Denied';

export interface PermissionSource {
  readonly permission: string;
  readonly isGranted: boolean;
  readonly overrideState: PermissionOverrideState;
  readonly grantingRoles: readonly string[];
  /** The same roles in Arabic, in the same order. */
  readonly grantingRoleNamesAr: readonly string[];
  readonly expiresAt: string | null;
  /** The exception has ended: it no longer counts, and keeps its state, reason and author. */
  readonly isLapsed: boolean;
  /** Why the exception was made, and who made it or last changed it; null exactly when there is none (`Inherited`). */
  readonly reason: string | null;
  readonly madeByNameAr: string | null;
}

export interface PermissionMap {
  readonly employeeId: string;
  /** Arrives in the permission registry's own declaration order, NOT alphabetical (the catalog
   * is alphabetical) — always key lookups by `permission`, never by array index. */
  readonly permissions: readonly PermissionSource[];
}

export interface ExpiringOverride {
  readonly employeeId: string;
  readonly permission: string;
  readonly isGranted: boolean;
  readonly expiresAt: string;
  readonly employeeNameAr: string;
  readonly reason: string | null;
}

/** What the batch call takes: it refuses `Inherited` (`ApplyOverrideBatchValidator`). */
export type PermissionWriteState = 'Granted' | 'Denied' | 'Reset';

export interface OverrideBatchItem {
  readonly permission: string;
  readonly state: PermissionWriteState;
  readonly expiresAt: string | null;
}
