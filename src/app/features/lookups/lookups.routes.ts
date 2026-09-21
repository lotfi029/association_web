import { Routes } from '@angular/router';
import { SettingsPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

export const LOOKUPS_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(SettingsPermissions.View)],
    loadComponent: () => import('./page/lookups-page').then((m) => m.LookupsPage),
  },
];
