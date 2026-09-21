import { inject } from '@angular/core';
import { CanMatchFn, Router } from '@angular/router';
import { TokenStore } from '@core/auth/token-store';
import { PermissionService } from './permission.service';
import type { Permission } from './permissions';

/** Blocks a lazy route from loading at all if the user isn't signed in. Redirects to /login. */
export const authGuard: CanMatchFn = () => {
  const tokenStore = inject(TokenStore);
  const router = inject(Router);
  if (tokenStore.isAuthenticated()) return true;
  return router.createUrlTree(['/login']);
};

/**
 * `canMatch: [permissionGuard('HR.Employees.View')]` — same UI-convenience caveat as
 * `PermissionService`: this only decides what the client shows; the API enforces the real
 * boundary on every one of the 70 routes regardless of what this guard does.
 */
export function permissionGuard(permission: Permission | string): CanMatchFn {
  return () => {
    const permissionService = inject(PermissionService);
    const router = inject(Router);
    if (permissionService.has(permission)) return true;
    return router.createUrlTree(['/not-authorized']);
  };
}
