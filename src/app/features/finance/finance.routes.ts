import { Routes } from '@angular/router';
import { FinancePermissions, SettingsPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

const placeholder = () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage);

/**
 * W0 (web chain): the Finance route tree, one route per prototype v3.5 `fin` nav item. W8 built dashboard, funds,
 * accounts, categories and settings; the rest stay placeholder pages until their session (docs/WEB-CHAIN-PLAN.md): W9
 * transactions, approvals; W10 sponsorships; W11 reconciliations, reports.
 */
export const FINANCE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    canMatch: [permissionGuard(FinancePermissions.Dashboard.View)],
    loadComponent: () => import('./dashboard/finance-dashboard-page').then((m) => m.FinanceDashboardPage),
    data: { title: 'لوحة الحسابات' },
  },
  {
    path: 'transactions',
    canMatch: [permissionGuard(FinancePermissions.Transactions.View)],
    loadComponent: placeholder,
    data: { title: 'الحركات المالية' },
  },
  {
    path: 'approvals',
    canMatch: [permissionGuard(FinancePermissions.Transactions.Approve)],
    loadComponent: placeholder,
    data: { title: 'الاعتمادات' },
  },
  {
    path: 'sponsorships',
    canMatch: [permissionGuard(FinancePermissions.Sponsorships.View)],
    loadComponent: placeholder,
    data: { title: 'الكفالات' },
  },
  {
    path: 'accounts',
    canMatch: [permissionGuard(FinancePermissions.Accounts.View)],
    loadComponent: () => import('./accounts/accounts-list').then((m) => m.AccountsListPage),
    data: { title: 'الخزائن والحسابات' },
  },
  {
    path: 'reconciliations',
    canMatch: [permissionGuard(FinancePermissions.Reconciliation.View)],
    loadComponent: placeholder,
    data: { title: 'التسويات والجرد' },
  },
  {
    path: 'reports',
    canMatch: [permissionGuard(FinancePermissions.Reports.View)],
    loadComponent: placeholder,
    data: { title: 'التقارير المالية' },
  },
  {
    path: 'funds',
    canMatch: [permissionGuard(FinancePermissions.Funds.View)],
    loadComponent: () => import('./funds/funds-list').then((m) => m.FundsListPage),
    data: { title: 'الصناديق' },
  },
  {
    path: 'categories',
    canMatch: [permissionGuard(FinancePermissions.Categories.View)],
    loadComponent: () => import('./categories/categories-list').then((m) => m.CategoriesListPage),
    data: { title: 'بنود الإيرادات والمصروفات' },
  },
  {
    path: 'settings',
    canMatch: [permissionGuard(SettingsPermissions.View)],
    loadComponent: () => import('./settings/finance-settings-page').then((m) => m.FinanceSettingsPage),
    data: { title: 'إعدادات الحسابات' },
  },
];
