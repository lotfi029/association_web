import { Routes } from '@angular/router';
import { SettingsPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const SETTINGS_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(SettingsPermissions.View)],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: { title: 'الإعدادات', message: 'سياسة كلمة المرور وإعدادات النظام العامة خارج نطاق هذه الجلسة.' },
  },
];
