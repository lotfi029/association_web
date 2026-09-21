import { Routes } from '@angular/router';
import { SettingsPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const LOOKUPS_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(SettingsPermissions.View)],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: { title: 'البيانات الأساسية', message: 'إدارة المسميات الوظيفية وأنواع التعاقد خارج نطاق هذه الجلسة.' },
  },
];
