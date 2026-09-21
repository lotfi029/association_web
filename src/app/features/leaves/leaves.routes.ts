import { Routes } from '@angular/router';
import { HrPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const LEAVES_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard([HrPermissions.Leaves.View, HrPermissions.Leaves.ViewOwn])],
    loadComponent: () => import('./page/leaves-page').then((m) => m.LeavesPage),
  },
];
