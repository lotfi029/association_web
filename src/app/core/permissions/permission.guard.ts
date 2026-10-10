import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';
import { TokenStore } from '@core/auth/token-store';
import { PermissionService } from './permission.service';
import type { Permission } from './permissions';

/** Blocks a lazy route from loading at all if the user isn't signed in. Redirects to /login.
 * WEB-8: a stored pair whose refresh token has expired is a finished session — cleared here, so the page never loads
 * just to fire a burst of 401s that can only end on /login anyway. */
export const authGuard: CanMatchFn = () => {
  const tokenStore = inject(TokenStore);
  const router = inject(Router);
  if (tokenStore.isAuthenticated() && !tokenStore.isRefreshTokenExpired()) return true;
  if (tokenStore.isAuthenticated()) tokenStore.clear();
  return router.createUrlTree(['/login']);
};

/**
 * `canMatch: [permissionGuard('HR.Employees.View')]` — same UI-convenience caveat as
 * `PermissionService`: this only decides what the client shows; the API enforces the real
 * boundary on every one of the 70 routes regardless of what this guard does. Accepts one
 * permission or an array (any-of, e.g. Leaves.View for HR/Manager or Leaves.ViewOwn for a plain
 * Employee — the same either/or the sidebar itself uses to decide whether to show the section).
 */
export function permissionGuard(permission: Permission | string | readonly (Permission | string)[]): CanMatchFn {
  return () => {
    const permissionService = inject(PermissionService);
    const router = inject(Router);
    const allowed = Array.isArray(permission)
      ? permissionService.hasAny(permission as readonly string[])
      : permissionService.has(permission as string);
    if (allowed) return true;
    return router.createUrlTree(['/not-authorized']);
  };
}
