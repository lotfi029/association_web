import { Routes } from '@angular/router';
import { HrPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const LEAVES_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard([HrPermissions.Leaves.View, HrPermissions.Leaves.ViewOwn])],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: {
      title: 'الإجازات والأذونات',
      message: 'شاشة الإجازات الكاملة (طلب، مراجعة، سياسة، ملخص) قيد البناء في هذه الجلسة.',
    },
  },
];
