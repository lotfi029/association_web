import { inject } from '@angular/core';
import { Routes } from '@angular/router';
import { TokenStore } from '@core/auth/token-store';
import { authGuard, permissionGuard } from '@core/permissions/permission.guard';
import { HrPermissions, InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { PermissionService } from '@core/permissions/permission.service';
import { NAV_MODULES } from '@layout/nav.config';
import { Shell } from '@layout/shell/shell';

// auth.routes.ts owns /login, /change-password, /not-authorized directly (mounted at '', not
// wrapped in a path segment). Everything else sits under one Shell-wrapped parent, guarded once
// by authGuard rather than repeated per feature; each feature still lazy-loads its own chunk via
// loadChildren (G1's rule), just nested under the shell instead of standalone.

/**
 * M0. The root redirect target — "the first module the user can see" (plan §3.3), mirroring the
 * prototype's own `firstView(m)`: walk `NAV_MODULES` in order, return the first item whose
 * permission the caller holds. No longer hardcoded to `'employees'` — a Cook or Storekeeper who
 * holds no HR permission at all now lands on their own first Kitchen/Inventory screen instead of
 * bouncing through a 403 on `/employees`.
 *
 * An unauthenticated visitor holds no permissions at all, so the loop below falls through to
 * `/not-authorized`'s sibling fallback of `'/employees'` — any real path under the Shell's own
 * `canMatch: [authGuard]` works equally here, since `authGuard` immediately redirects an
 * unauthenticated request on to `/login` regardless of which guarded path triggered it.
 */
function rootRedirectTarget(): string {
  const tokenStore = inject(TokenStore);
  if (!tokenStore.isAuthenticated()) return '/employees';

  const permissionService = inject(PermissionService);
  for (const module of NAV_MODULES) {
    for (const section of module.sections) {
      for (const item of section.items) {
        if (permissionService.has(item.permission)) return item.path;
      }
    }
  }
  return '/not-authorized';
}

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
    redirectTo: () => rootRedirectTarget(),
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
      // M0 — the four new module route trees, placeholder leaves only (see each *.routes.ts for
      // which future session builds its real screen). Same Shell, same authGuard as HR above.
      // W4 (KS-W1 W3/W5): the two shared features, each mounted twice by route `data.context`. Listed before their
      // module's `loadChildren` so the two-segment paths match first.
      {
        path: 'inventory/kitchen-stores',
        canMatch: [permissionGuard([InventoryPermissions.Stock.View, KitchenPermissions.Store.View])],
        loadComponent: () => import('@features/kitchen-store/kitchen-store-page').then((m) => m.KitchenStorePage),
        data: { context: 'inventory' },
      },
      {
        path: 'kitchen/store',
        canMatch: [permissionGuard(KitchenPermissions.Store.View)],
        loadComponent: () => import('@features/kitchen-store/kitchen-store-page').then((m) => m.KitchenStorePage),
        data: { context: 'kitchen' },
      },
      // W5 (KS-W2 W8): purchase orders, the same page in both modules.
      {
        path: 'inventory/purchase-orders',
        canMatch: [permissionGuard([InventoryPermissions.PurchaseOrders.View, KitchenPermissions.Store.View])],
        loadComponent: () => import('@features/kitchen-store/purchase-orders-page').then((m) => m.PurchaseOrdersPage),
        data: { context: 'inventory' },
      },
      {
        path: 'kitchen/purchase-orders',
        canMatch: [permissionGuard(KitchenPermissions.Store.View)],
        loadComponent: () => import('@features/kitchen-store/purchase-orders-page').then((m) => m.PurchaseOrdersPage),
        data: { context: 'kitchen' },
      },
      {
        path: 'kitchen/staff',
        canMatch: [permissionGuard(KitchenPermissions.Kitchens.View)],
        loadComponent: () => import('@features/kitchen-staff-dashboard/kitchen-staff-dashboard-page').then((m) => m.KitchenStaffDashboardPage),
        data: { context: 'kitchen' },
      },
      {
        path: 'inventory',
        loadChildren: () => import('@features/inventory/inventory.routes').then((m) => m.INVENTORY_ROUTES),
      },
      {
        path: 'suppliers',
        loadChildren: () => import('@features/suppliers/suppliers.routes').then((m) => m.SUPPLIERS_ROUTES),
      },
      {
        path: 'beneficiaries',
        loadChildren: () => import('@features/beneficiaries/beneficiaries.routes').then((m) => m.BENEFICIARIES_ROUTES),
      },
      {
        path: 'kitchen',
        loadChildren: () => import('@features/kitchen/kitchen.routes').then((m) => m.KITCHEN_ROUTES),
      },
      // W4 (KS-W1 W5): HR «موظفو المطبخ» (prototype v3.5 `hrkstaff`) — the same dashboard as Kitchen «لوحة طاقم المطبخ».
      {
        path: 'kitchen-staff',
        canMatch: [permissionGuard(HrPermissions.Employees.View)],
        loadComponent: () => import('@features/kitchen-staff-dashboard/kitchen-staff-dashboard-page').then((m) => m.KitchenStaffDashboardPage),
        data: { context: 'hr' },
      },
      // W0 (web chain): the Finance module (prototype v3.5 `fin`), W8 → W11.
      {
        path: 'finance',
        loadChildren: () => import('@features/finance/finance.routes').then((m) => m.FINANCE_ROUTES),
      },
    ],
  },
  {
    path: '**',
    redirectTo: () => rootRedirectTarget(),
  },
];
