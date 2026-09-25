import { Routes } from '@angular/router';
import { InventoryPermissions, SettingsPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

const shellPage = () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage);

/**
 * M0. Placeholder leaves only — `docs/WEB-MODULES-PLAN.md` §3.2's Inventory route list, each
 * `canMatch`-guarded on the view permission `layout/nav.config.ts` uses for the matching sidebar
 * item, each rendering the shared `ams-route-shell-page` with a label naming the session that
 * builds its real screen (§4's session table). No screen content — `loadComponent` on every leaf
 * so nothing here pulls in a real feature module before that session exists.
 */
export const INVENTORY_ROUTES: Routes = [
  {
    path: 'dashboard',
    canMatch: [permissionGuard(InventoryPermissions.Dashboard.View)],
    loadComponent: () => import('./dashboard/inventory-dashboard-page').then((m) => m.InventoryDashboardPage),
  },
  {
    path: 'receipts',
    canMatch: [permissionGuard(InventoryPermissions.Receipts.View)],
    loadComponent: () => import('./receipts/list/receipts-list').then((m) => m.ReceiptsListPage),
  },
  {
    path: 'distributions',
    canMatch: [permissionGuard(InventoryPermissions.Distributions.View)],
    loadComponent: () => import('./distributions/list/distributions-list').then((m) => m.DistributionsListPage),
  },
  {
    path: 'transfers',
    canMatch: [permissionGuard(InventoryPermissions.Transfers.View)],
    loadComponent: () => import('./transfers/list/transfers-list').then((m) => m.TransfersListPage),
  },
  {
    path: 'adjustments',
    canMatch: [permissionGuard(InventoryPermissions.Adjustments.View)],
    loadComponent: () => import('./adjustments/list/adjustments-list').then((m) => m.AdjustmentsListPage),
  },
  {
    path: 'returns',
    canMatch: [permissionGuard(InventoryPermissions.Returns.View)],
    loadComponent: () => import('./returns/list/returns-list').then((m) => m.ReturnsListPage),
  },
  {
    path: 'kitchen-requests',
    canMatch: [permissionGuard(InventoryPermissions.KitchenIssues.View)],
    loadComponent: () => import('./kitchen-requests/kitchen-requests-list').then((m) => m.KitchenRequestsListPage),
  },
  {
    path: 'kitchen-issues',
    canMatch: [permissionGuard(InventoryPermissions.KitchenIssues.View)],
    loadComponent: () => import('./kitchen-issues/list/kitchen-issues-list').then((m) => m.KitchenIssuesListPage),
  },
  {
    path: 'kitchen-returns',
    canMatch: [permissionGuard(InventoryPermissions.KitchenReturns.View)],
    loadComponent: () => import('./kitchen-returns/list/kitchen-returns-list').then((m) => m.KitchenReturnsListPage),
  },
  {
    path: 'stock',
    canMatch: [permissionGuard(InventoryPermissions.Stock.View)],
    loadComponent: () => import('./stock/stock-list').then((m) => m.StockPage),
  },
  {
    path: 'batches',
    canMatch: [permissionGuard(InventoryPermissions.Batches.View)],
    loadComponent: () => import('./batches/batches-list').then((m) => m.BatchesListPage),
  },
  {
    path: 'transactions',
    canMatch: [permissionGuard(InventoryPermissions.Transactions.View)],
    loadComponent: () => import('./transactions/transactions-list').then((m) => m.TransactionsListPage),
  },
  {
    path: 'reports/:key',
    canMatch: [permissionGuard(InventoryPermissions.Reports.View)],
    loadComponent: shellPage,
    data: { title: 'التقارير', message: 'قيد التنفيذ في M8.' },
  },
  {
    path: 'products',
    canMatch: [permissionGuard(InventoryPermissions.Products.View)],
    loadComponent: () => import('./products/list/products-list').then((m) => m.ProductsListPage),
  },
  {
    path: 'categories-units',
    canMatch: [permissionGuard(InventoryPermissions.Categories.View)],
    loadComponent: () => import('./categories-units/categories-units-page').then((m) => m.CategoriesUnitsPage),
  },
  {
    path: 'warehouses',
    canMatch: [permissionGuard(InventoryPermissions.Warehouses.View)],
    loadComponent: () => import('./warehouses/list/warehouses-list').then((m) => m.WarehousesListPage),
  },
  {
    path: 'contribution-kinds',
    canMatch: [permissionGuard(SettingsPermissions.View)],
    loadComponent: () => import('./contribution-kinds/contribution-kinds-page').then((m) => m.ContributionKindsPage),
  },
  {
    path: 'settings',
    canMatch: [permissionGuard(SettingsPermissions.View)],
    loadComponent: () => import('./settings/inventory-settings-page').then((m) => m.InventorySettingsPage),
  },
];
