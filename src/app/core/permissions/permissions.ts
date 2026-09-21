/**
 * The 38 permission strings the API checks, mirrored symbol-for-symbol from the backend's
 * `HrPermissions` / `IdentityPermissions` / `SettingsPermissions` (Hr.Contracts, read verbatim,
 * not retyped from memory — see PROGRESS.md's G3 entry for the source read).
 *
 * Two things worth writing where the next reader finds them:
 *
 * 1. This is UI convenience, not a security boundary. All 70 routes are enforced server-side
 *    (`RequirePermission` on every endpoint) — a user who edits this file, or forges a token
 *    claim, gains nothing; the API checks its own copy of these strings independently.
 * 2. Permission changes take up to 15 minutes to reach a live token. Role and permission-override
 *    changes do not bump the employee's security stamp, so a currently-issued access token keeps
 *    its old permission set until it naturally expires (open question 1 in the backend's
 *    PROGRESS.md — not something this client can work around).
 */

export const HrPermissions = {
  Employees: {
    View: 'HR.Employees.View',
    Create: 'HR.Employees.Create',
    Update: 'HR.Employees.Update',
    UpdateIdentity: 'HR.Employees.UpdateIdentity',
    ChangeStatus: 'HR.Employees.ChangeStatus',
    UploadProfileImage: 'HR.Employees.UploadProfileImage',
    RemoveProfileImage: 'HR.Employees.RemoveProfileImage',
    UploadContract: 'HR.Employees.UploadContract',
    RemoveContract: 'HR.Employees.RemoveContract',
    GrantAccess: 'HR.Employees.GrantAccess',
    RevokeAccess: 'HR.Employees.RevokeAccess',
    ResetPassword: 'HR.Employees.ResetPassword',
    Unlock: 'HR.Employees.Unlock',
    AssignRoles: 'HR.Employees.AssignRoles',
    AssignPermissions: 'HR.Employees.AssignPermissions',
  },
  Departments: {
    View: 'HR.Departments.View',
    Create: 'HR.Departments.Create',
    Update: 'HR.Departments.Update',
    AssignManager: 'HR.Departments.AssignManager',
  },
  Leaves: {
    View: 'HR.Leaves.View',
    ViewOwn: 'HR.Leaves.ViewOwn',
    Create: 'HR.Leaves.Create',
    Request: 'HR.Leaves.Request',
    Approve: 'HR.Leaves.Approve',
    Reject: 'HR.Leaves.Reject',
    Cancel: 'HR.Leaves.Cancel',
    /** Gates exactly one route: `PUT /api/employees/{id}/leave-entitlement`. */
    SetEntitlement: 'HR.Leaves.SetEntitlement',
  },
} as const;

export const IdentityPermissions = {
  Roles: {
    View: 'Identity.Roles.View',
    Create: 'Identity.Roles.Create',
    Update: 'Identity.Roles.Update',
    Delete: 'Identity.Roles.Delete',
    AssignPermissions: 'Identity.Roles.AssignPermissions',
  },
  PasswordPolicy: {
    View: 'Identity.PasswordPolicy.View',
    Update: 'Identity.PasswordPolicy.Update',
  },
  AccessPolicy: {
    View: 'Identity.AccessPolicy.View',
    Update: 'Identity.AccessPolicy.Update',
  },
} as const;

/**
 * H1's resolution of an FR gap: job-title/contract-type admin CRUD is gated on these two bare
 * strings rather than a dedicated lookup permission — "gate under Settings.View/Settings.Update
 * rather than invent a permission string mid-phase." This is also what currently blocks HR from
 * the employee-form dropdowns and the leave-policy tiles (see PROGRESS.md, decision 1).
 */
export const SettingsPermissions = {
  View: 'Settings.View',
  Update: 'Settings.Update',
} as const;

/** Flattened union of every permission string, for the decoded-token type. */
export type Permission =
  | (typeof HrPermissions.Employees)[keyof typeof HrPermissions.Employees]
  | (typeof HrPermissions.Departments)[keyof typeof HrPermissions.Departments]
  | (typeof HrPermissions.Leaves)[keyof typeof HrPermissions.Leaves]
  | (typeof IdentityPermissions.Roles)[keyof typeof IdentityPermissions.Roles]
  | (typeof IdentityPermissions.PasswordPolicy)[keyof typeof IdentityPermissions.PasswordPolicy]
  | (typeof IdentityPermissions.AccessPolicy)[keyof typeof IdentityPermissions.AccessPolicy]
  | (typeof SettingsPermissions)[keyof typeof SettingsPermissions];
