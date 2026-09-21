import { Routes } from '@angular/router';
import { HrPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

/**
 * All 9 `/api/permissions*` and `/api/employees/{id}/permissions*` routes are gated on
 * `HR.Employees.AssignPermissions` (`PermissionEndpoints.cs`, verified against source) — not
 * `Identity.Roles.AssignPermissions`, which gates nothing directly. The stub route guarded on the
 * latter; fixed here before building the screen itself.
 */
export const PERMISSIONS_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(HrPermissions.Employees.AssignPermissions)],
    loadComponent: () => import('./page/permissions-page').then((m) => m.PermissionsPage),
  },
];
