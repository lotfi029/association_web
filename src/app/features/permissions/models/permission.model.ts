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

/** The three values `PermissionSource.overrideState`/`PermissionExplanation.overrideState` come
 * back as. Read-only vocabulary — see `PermissionWriteState` for the batch/grant/deny vocabulary,
 * which is deliberately a disjoint type (C1). */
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

export type PermissionExplanationKey =
  | 'PermissionExplanation_ExplicitlyGranted'
  | 'PermissionExplanation_ExplicitlyDenied'
  | 'PermissionExplanation_Lapsed'
  | 'PermissionExplanation_RoleGranted'
  | 'PermissionExplanation_NotGranted';

export interface PermissionExplanation {
  readonly permission: string;
  readonly isGranted: boolean;
  readonly overrideState: PermissionOverrideState;
  readonly isLapsed: boolean;
  readonly grantingRoles: readonly string[];
  readonly explanationKey: PermissionExplanationKey;
}

export interface EmployeePickerEntry {
  readonly employeeId: string;
  readonly employeeNumber: string;
  readonly firstNameAr: string;
  readonly lastNameAr: string;
}

export interface ExpiringOverride {
  readonly employeeId: string;
  readonly permission: string;
  readonly isGranted: boolean;
  readonly expiresAt: string;
  readonly employeeNameAr: string;
  readonly reason: string | null;
}

/** The three values `grant`/`deny`/`batch` accept for a batch item's `state` — deliberately a
 * type disjoint from `PermissionOverrideState` on the one member that differs ("Reset" vs
 * "Inherited") so a raw read-to-write pass-through is a compile error, not a 400 discovered live
 * (C1: `ApplyOverrideBatchValidator` accepts exactly `"Granted" | "Denied" | "Reset"`; sending
 * `"Inherited"` is rejected). */
export type PermissionWriteState = 'Granted' | 'Denied' | 'Reset';

export function toWriteState(state: PermissionOverrideState): PermissionWriteState {
  return state === 'Inherited' ? 'Reset' : state;
}

export interface OverrideBatchItem {
  readonly permission: string;
  readonly state: PermissionWriteState;
  readonly expiresAt: string | null;
}
