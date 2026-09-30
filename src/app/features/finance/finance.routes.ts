import { Routes } from '@angular/router';
import { FinancePermissions, SettingsPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

/**
 * W0 (web chain): the Finance route tree, one route per prototype v3.5 `fin` nav item. W8 built dashboard, funds,
 * accounts, categories and settings; W9 transactions and approvals; W10 sponsorships; W11 reconciliations and reports
 * (docs/WEB-CHAIN-PLAN.md).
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
    loadComponent: () => import('./transactions/transactions-page').then((m) => m.TransactionsPage),
    data: { title: 'الحركات المالية' },
  },
  {
    path: 'approvals',
    canMatch: [permissionGuard(FinancePermissions.Transactions.Approve)],
    loadComponent: () => import('./approvals/approvals-page').then((m) => m.ApprovalsPage),
    data: { title: 'الاعتمادات' },
  },
  {
    path: 'sponsorships',
    canMatch: [permissionGuard(FinancePermissions.Sponsorships.View)],
    loadComponent: () => import('./sponsorships/sponsorships-page').then((m) => m.SponsorshipsPage),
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
    loadComponent: () => import('./reconciliations/reconciliations-page').then((m) => m.ReconciliationsPage),
    data: { title: 'التسويات والجرد' },
  },
  {
    path: 'reports',
    canMatch: [permissionGuard(FinancePermissions.Reports.View)],
    loadComponent: () => import('./reports/finance-reports-page').then((m) => m.FinanceReportsPage),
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
