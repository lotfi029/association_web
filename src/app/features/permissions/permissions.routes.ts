import { Routes } from '@angular/router';
import { IdentityPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const PERMISSIONS_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(IdentityPermissions.Roles.AssignPermissions)],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: { title: 'مصفوفة الصلاحيات', message: 'مصفوفة الصلاحيات وشرح الصلاحيات خارج نطاق هذه الجلسة.' },
  },
];
