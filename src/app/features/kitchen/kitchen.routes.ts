import { Routes } from '@angular/router';
import { KitchenPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

/**
 * `docs/WEB-MODULES-PLAN.md` §3.2's Kitchen route list, split across M6/M7/M8 per §4's session
 * table. Every route is now real.
 */
export const KITCHEN_ROUTES: Routes = [
  {
    path: 'dashboard',
    canMatch: [permissionGuard(KitchenPermissions.Dashboard.View)],
    loadComponent: () => import('./dashboard/kitchen-dashboard-page').then((m) => m.KitchenDashboardPage),
  },
  {
    path: 'requests',
    canMatch: [permissionGuard(KitchenPermissions.MaterialRequests.View)],
    loadComponent: () => import('./requests/list/requests-list').then((m) => m.RequestsListPage),
  },
  {
    path: 'deliveries',
    canMatch: [permissionGuard(KitchenPermissions.Deliveries.View)],
    loadComponent: () => import('./deliveries/list/deliveries-list').then((m) => m.DeliveriesListPage),
  },
  {
    path: 'stock',
    canMatch: [permissionGuard(KitchenPermissions.Stock.View)],
    loadComponent: () => import('./stock/kitchen-stock-list').then((m) => m.KitchenStockListPage),
  },
  {
    path: 'write-offs',
    canMatch: [permissionGuard(KitchenPermissions.MaterialWriteOffs.View)],
    loadComponent: () => import('./write-offs/list/write-offs-list').then((m) => m.WriteOffsListPage),
  },
  {
    path: 'returns',
    canMatch: [permissionGuard(KitchenPermissions.MaterialReturns.View)],
    loadComponent: () => import('./returns/list/returns-list').then((m) => m.MaterialReturnsListPage),
  },
  {
    path: 'meals',
    canMatch: [permissionGuard(KitchenPermissions.Meals.View)],
    loadComponent: () => import('./meals/list/meals-list').then((m) => m.MealsListPage),
  },
  {
    path: 'production',
    canMatch: [permissionGuard(KitchenPermissions.Production.View)],
    loadComponent: () => import('./production/list/production-list').then((m) => m.ProductionListPage),
  },
  {
    path: 'meal-batches',
    canMatch: [permissionGuard(KitchenPermissions.Stock.View)],
    loadComponent: () => import('./meal-batches/list/meal-batches-list').then((m) => m.MealBatchesListPage),
  },
  {
    path: 'distributions',
    canMatch: [permissionGuard(KitchenPermissions.MealDistributions.View)],
    loadComponent: () => import('./distributions/list/distributions-list').then((m) => m.DistributionsListPage),
  },
  {
    path: 'waste',
    canMatch: [permissionGuard(KitchenPermissions.MealWaste.View)],
    loadComponent: () => import('./waste/list/waste-list').then((m) => m.WasteListPage),
  },
  {
    path: 'plans',
    canMatch: [permissionGuard(KitchenPermissions.Plans.View)],
    loadComponent: () => import('./plans/list/plans-list').then((m) => m.PlansListPage),
  },
  {
    path: 'reports/:key',
    canMatch: [permissionGuard(KitchenPermissions.Reports.View)],
    loadComponent: () => import('./reports/reports-page').then((m) => m.KitchenReportsPage),
  },
  {
    path: 'kitchens',
    canMatch: [permissionGuard(KitchenPermissions.Kitchens.View)],
    loadComponent: () => import('./kitchens/list/kitchens-list').then((m) => m.KitchensListPage),
  },
  // W0 (web chain): prototype v3.5 items, placeholders until their session — W4 staff dashboard + kitchen store
  // (KS-W1), W5 purchase orders (KS-W2), W6 seasons (SE-W).
  {
    path: 'staff',
    canMatch: [permissionGuard(KitchenPermissions.Kitchens.View)],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: { title: 'لوحة طاقم المطبخ' },
  },
  {
    path: 'seasons',
    canMatch: [permissionGuard(KitchenPermissions.Seasons.View)],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: { title: 'مواسم المطبخ' },
  },
  {
    path: 'store',
    canMatch: [permissionGuard(KitchenPermissions.Store.View)],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: { title: 'مخزن المطبخ' },
  },
  {
    path: 'purchase-orders',
    canMatch: [permissionGuard(KitchenPermissions.Store.View)],
    loadComponent: () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage),
    data: { title: 'أوامر الشراء' },
  },
];
