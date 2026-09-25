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
    path: 'catalogue',
    canMatch: [permissionGuard(SuppliersPermissions.SupplierProducts.View)],
    loadComponent: () => import('./catalogue/supplier-catalogue-page').then((m) => m.SupplierCataloguePage),
  },
];
