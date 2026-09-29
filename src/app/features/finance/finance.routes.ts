import { Routes } from '@angular/router';
import { FinancePermissions, SettingsPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

const placeholder = () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage);

/**
 * W0 (web chain): the Finance route tree, one route per prototype v3.5 `fin` nav item. Every leaf is a
 * placeholder page until the session that builds it (docs/WEB-CHAIN-PLAN.md): W8 dashboard, funds, accounts,
 * categories, settings; W9 transactions, approvals; W10 sponsorships; W11 reconciliations, reports.
 */
export const FINANCE_ROUTES: Routes = [
  { path: '', pathMatch: 'full', redirectTo: 'dashboard' },
  {
    path: 'dashboard',
    canMatch: [permissionGuard(FinancePermissions.Dashboard.View)],
    loadComponent: placeholder,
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
    loadComponent: placeholder,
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
    loadComponent: placeholder,
    data: { title: 'الصناديق' },
  },
  {
    path: 'categories',
    canMatch: [permissionGuard(FinancePermissions.Categories.View)],
    loadComponent: placeholder,
    data: { title: 'بنود الإيرادات والمصروفات' },
  },
  {
    path: 'settings',
    canMatch: [permissionGuard(SettingsPermissions.View)],
    loadComponent: placeholder,
    data: { title: 'إعدادات الحسابات' },
  },
];
