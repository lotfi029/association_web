import { Routes } from '@angular/router';

// Every feature lazy-loads with loadChildren, per G1. Guards (auth + permission canMatch) are
// added in G3/G4 once core/permissions and core/auth exist; this wiring is deliberately minimal
// until then so the route table itself can be verified working first.
export const routes: Routes = [
  {
    path: 'design-system',
    loadChildren: () => import('@features/design-system/design-system.routes').then((m) => m.DESIGN_SYSTEM_ROUTES),
  },
  {
    path: 'login',
    loadChildren: () => import('@features/auth/auth.routes').then((m) => m.AUTH_ROUTES),
  },
  {
    path: 'employees',
    loadChildren: () => import('@features/employees/employees.routes').then((m) => m.EMPLOYEES_ROUTES),
  },
  {
    path: 'leaves',
    loadChildren: () => import('@features/leaves/leaves.routes').then((m) => m.LEAVES_ROUTES),
  },
  {
    path: 'departments',
    loadChildren: () => import('@features/departments/departments.routes').then((m) => m.DEPARTMENTS_ROUTES),
  },
  {
    path: 'roles',
    loadChildren: () => import('@features/roles/roles.routes').then((m) => m.ROLES_ROUTES),
  },
  {
    path: 'permissions',
    loadChildren: () => import('@features/permissions/permissions.routes').then((m) => m.PERMISSIONS_ROUTES),
  },
  {
    path: 'lookups',
    loadChildren: () => import('@features/lookups/lookups.routes').then((m) => m.LOOKUPS_ROUTES),
  },
  {
    path: 'settings',
    loadChildren: () => import('@features/settings/settings.routes').then((m) => m.SETTINGS_ROUTES),
  },
];
