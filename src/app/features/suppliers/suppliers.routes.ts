import { Routes } from '@angular/router';
import { SuppliersPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

const shellPage = () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage);

/** M0. Placeholder leaves only — `docs/WEB-MODULES-PLAN.md` §3.2's Suppliers route list, both
 * built in M2 per §4's session table. */
export const SUPPLIERS_ROUTES: Routes = [
  {
    path: 'list',
    canMatch: [permissionGuard(SuppliersPermissions.Suppliers.View)],
    loadComponent: shellPage,
    data: { title: 'الموردون والمتبرعون', message: 'قيد التنفيذ في M2.' },
  },
  {
    path: 'catalogue',
    canMatch: [permissionGuard(SuppliersPermissions.SupplierProducts.View)],
    loadComponent: shellPage,
    data: { title: 'الكتالوج حسب الصنف', message: 'قيد التنفيذ في M2.' },
  },
];
