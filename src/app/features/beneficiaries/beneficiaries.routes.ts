import { Routes } from '@angular/router';
import { BeneficiariesPermissions, SettingsPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

const shellPage = () => import('@ui/route-shell-page/route-shell-page').then((m) => m.AmsRouteShellPage);

/** M0. Placeholder leaves only — `docs/WEB-MODULES-PLAN.md` §3.2's Beneficiaries route list, all
 * three built in M2 per §4's session table ("social statuses and case types" — the `lookups`
 * leaf — are explicitly part of M2's own scope, alongside the beneficiary list and needs). */
export const BENEFICIARIES_ROUTES: Routes = [
  {
    path: 'list',
    canMatch: [permissionGuard(BeneficiariesPermissions.Beneficiaries.View)],
    loadComponent: shellPage,
    data: { title: 'المستفيدون', message: 'قيد التنفيذ في M2.' },
  },
  {
    path: 'needs',
    canMatch: [permissionGuard(BeneficiariesPermissions.Needs.View)],
    loadComponent: shellPage,
    data: { title: 'الاحتياجات', message: 'قيد التنفيذ في M2.' },
  },
  {
    path: 'lookups',
    canMatch: [permissionGuard(SettingsPermissions.View)],
    loadComponent: shellPage,
    data: { title: 'البيانات الأساسية', message: 'قيد التنفيذ في M2.' },
  },
];
