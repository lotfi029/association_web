import { Routes } from '@angular/router';
import { SuppliersPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

/** M2. `docs/WEB-MODULES-PLAN.md` §3.2's Suppliers route list, built per §4's session table. */
export const SUPPLIERS_ROUTES: Routes = [
  {
    path: 'list',
    canMatch: [permissionGuard(SuppliersPermissions.Suppliers.View)],
    loadComponent: () => import('./list/suppliers-list').then((m) => m.SuppliersListPage),
  },
  {
    // M9 F8/R13: this page also calls `GET /api/suppliers` (`Suppliers.View`) to build its
    // supplier picker — a caller with only `SupplierProducts.View` would otherwise reach the page
    // and 403 on that fetch. Angular ANDs every entry in a `canMatch` array, so both are required.
    path: 'catalogue',
    canMatch: [permissionGuard(SuppliersPermissions.Suppliers.View), permissionGuard(SuppliersPermissions.SupplierProducts.View)],
    loadComponent: () => import('./catalogue/supplier-catalogue-page').then((m) => m.SupplierCataloguePage),
  },
];
