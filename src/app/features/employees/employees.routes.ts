import { Routes } from '@angular/router';
import { HrPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const EMPLOYEES_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(HrPermissions.Employees.View)],
    loadComponent: () => import('./list/employees-list').then((m) => m.EmployeesListPage),
  },
];
