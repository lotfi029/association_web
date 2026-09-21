import { Routes } from '@angular/router';
import { IdentityPermissions } from '@core/permissions/permissions';
import { permissionGuard } from '@core/permissions/permission.guard';

/**
 * H6 — the only real content this route hosts is password policy
 * (`GET`/`PUT /api/policy/password`, gated `Identity.PasswordPolicy.*`), not
 * `Settings.View`/`.Update` (that permission gates `/lookups` instead — job titles and contract
 * types, an unrelated H3 screen that happens to share the same generic name). Repointed here so an
 * HR user who holds `Settings.View` but not `Identity.PasswordPolicy.View` correctly sees this as
 * out of reach, rather than reaching an empty/403ing page.
 */
export const SETTINGS_ROUTES: Routes = [
  {
    path: '',
    canMatch: [permissionGuard(IdentityPermissions.PasswordPolicy.View)],
    loadComponent: () => import('./page/settings-page').then((m) => m.SettingsPage),
  },
];
