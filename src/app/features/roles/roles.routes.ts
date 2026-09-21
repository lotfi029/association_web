import { Routes } from '@angular/router';
import { IdentityPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const ROLES_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(IdentityPermissions.Roles.View)],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: { title: 'الأدوار والصلاحيات', message: 'إدارة الأدوار والصلاحيات خارج نطاق هذه الجلسة.' },
  },
];
