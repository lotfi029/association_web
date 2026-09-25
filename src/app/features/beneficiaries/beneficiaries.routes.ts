import { Routes } from '@angular/router';
import { BeneficiariesPermissions, SettingsPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

/** M2. `docs/WEB-MODULES-PLAN.md` §3.2's Beneficiaries route list, built per §4's session table. */
export const BENEFICIARIES_ROUTES: Routes = [
  {
    path: 'list',
    canMatch: [permissionGuard(BeneficiariesPermissions.Beneficiaries.View)],
    loadComponent: () => import('./list/beneficiaries-list').then((m) => m.BeneficiariesListPage),
  },
  {
    path: 'needs',
    canMatch: [permissionGuard(BeneficiariesPermissions.Needs.View)],
    loadComponent: () => import('./needs/needs-page').then((m) => m.NeedsPage),
  },
  {
    path: 'lookups',
    canMatch: [permissionGuard(SettingsPermissions.View)],
    loadComponent: () => import('./lookups/beneficiary-lookups-page').then((m) => m.BeneficiaryLookupsPage),
  },
];
