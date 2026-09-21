import { Routes } from '@angular/router';
import { HrPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const DEPARTMENTS_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(HrPermissions.Departments.View)],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: { title: 'الأقسام', message: 'إدارة الأقسام خارج نطاق هذه الجلسة — قائمة قراءة فقط عبر واجهة أخرى.' },
  },
];
