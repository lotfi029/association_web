import { Routes } from '@angular/router';
import { IdentityPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const ROLES_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(IdentityPermissions.Roles.View)],
    loadComponent: () => import('./list/roles-list').then((m) => m.RolesListPage),
  },
];
