export interface PermissionCatalogEntry {
  readonly permission: string;
  readonly module: string;
  readonly entity: string;
  readonly action: string;
  readonly labelAr: string;
  readonly labelEn: string | null;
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
  readonly expiresAt: string | null;
  readonly isLapsed: boolean;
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
  readonly firstNameEn: string | null;
  readonly lastNameEn: string | null;
}

export interface ExpiringOverride {
  readonly employeeId: string;
  readonly permission: string;
  readonly isGranted: boolean;
  readonly expiresAt: string;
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
