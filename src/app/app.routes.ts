import { Routes } from '@angular/router';
import { authGuard } from '@core/permissions/permission.guard';
import { Shell } from '@layout/shell/shell';

// auth.routes.ts owns /login, /change-password, /not-authorized directly (mounted at '', not
// wrapped in a path segment). Everything else sits under one Shell-wrapped parent, guarded once
// by authGuard rather than repeated per feature; each feature still lazy-loads its own chunk via
// loadChildren (G1's rule), just nested under the shell instead of standalone.
export const routes: Routes = [
  // Exact-root redirect, `pathMatch: 'full'`, listed first and separately from the routes below.
  // Without this, the exact empty URL ('/') never resolves: route below (path:'', loadChildren
  // AUTH_ROUTES) synchronously claims the '' prefix, lazy-loads AUTH_ROUTES, then finds none of
  // its children (login/change-password/not-authorized) match the empty remainder — and having
  // already committed to that branch, the router does not fall through to the wildcard route
  // for this specific case. Observed live: http://localhost:4201/xyz correctly cascades through
  // the wildcard -> Shell's authGuard -> /login, but http://localhost:4201/ alone rendered a
  // permanently blank <router-outlet> with no console error. Caught by loading the app in a
  // browser, not assumed from reading the config.
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'employees',
  },
  {
    path: '',
    loadChildren: () => import('@features/auth/auth.routes').then((m) => m.AUTH_ROUTES),
  },
  {
    path: 'design-system',
    loadChildren: () => import('@features/design-system/design-system.routes').then((m) => m.DESIGN_SYSTEM_ROUTES),
  },
  {
    path: '',
    component: Shell,
    canMatch: [authGuard],
    children: [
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
    ],
  },
  {
    path: '**',
    redirectTo: 'employees',
  },
];
