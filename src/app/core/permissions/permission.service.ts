import { Injectable, computed, inject } from '@angular/core';
import { TokenStore } from '@core/auth/token-store';
import { decodeAccessToken } from './jwt';
import type { Permission } from './permissions';

/**
 * Decodes the current access token's `permissions` claim into a signal and exposes `has()`.
 *
 * This is UI convenience, not a security boundary — all 70 API routes are enforced
 * server-side (`RequirePermission` on every endpoint); nothing here needs to be trusted to keep
 * the system safe, only to keep the UI honest about what the user can do.
 *
 * Permission changes take up to 15 minutes to reach a live token: role and permission-override
 * changes do not bump the employee's security stamp, so an already-issued token keeps its old
 * permission set until it naturally expires (open question 1 in the backend's PROGRESS.md).
 */
@Injectable({ providedIn: 'root' })
export class PermissionService {
  private readonly tokenStore = inject(TokenStore);

  private readonly claims = computed(() => {
    const token = this.tokenStore.accessToken();
    return token ? decodeAccessToken(token) : null;
  });

  readonly permissions = computed<readonly string[]>(() => this.claims()?.permissions ?? []);
  readonly roles = computed<readonly string[]>(() => this.claims()?.roles ?? []);
  readonly displayName = computed(() => this.claims()?.name ?? '');
  /** The signed-in employee's own id (`sub` claim) — used for self-only checks like
   * `Leave.RequestOwnOnly` and for hiding a control on "your own row" (e.g. leave entitlement). */
  readonly employeeId = computed(() => this.claims()?.sub ?? null);

  has(permission: Permission | string): boolean {
    return this.permissions().includes(permission);
  }

  hasAny(permissions: readonly (Permission | string)[]): boolean {
    return permissions.some((p) => this.has(p));
  }
}
