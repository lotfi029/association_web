import { Routes } from '@angular/router';
import { HrPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const DEPARTMENTS_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(HrPermissions.Departments.View)],
    loadComponent: () => import('./page/departments-page').then((m) => m.DepartmentsPage),
  },
];
