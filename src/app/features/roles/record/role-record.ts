import { Component, computed, inject, input, output } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { roleLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import type { PermissionCatalogEntry, RoleDetail, RoleMember } from '../models/role.model';
import { moduleShares, roleDescription, roleKind } from '../role-words';
import { RoleFacts } from './role-facts';
import { RoleMembers } from './role-members';

/**
 * A role at the side of «الأدوار والصلاحيات» (association_docs#183, `?open=<id>`): its facts, what it covers in each module it
 * reaches, and its members. It only shows; the permissions are on the role's page (`/roles/:id`), which the full-page icon
 * and the one button open.
 */
@Component({
  selector: 'app-role-record',
  imports: [AmsButton, AmsDrawer, AmsLoadError, AmsLoading, RoleFacts, RoleMembers],
  templateUrl: './role-record.html',
  styleUrl: './role-record.scss',
})
export class RoleRecord {
  private readonly permissions = inject(PermissionService);

  /** Null closes the window. */
  readonly roleId = input<string | null>(null);
  readonly closed = output<void>();

  protected readonly record = safeHttpResource<RoleDetail>(() => {
    const id = this.roleId();
    return id ? `/api/roles/${id}` : undefined;
  });
  protected readonly members = safeHttpResource<readonly RoleMember[]>(() => {
    const id = this.roleId();
    return id ? `/api/roles/${id}/members` : undefined;
  });
  protected readonly catalog = safeHttpResource<readonly PermissionCatalogEntry[]>(() => (this.roleId() ? '/api/permissions/catalog' : undefined));

  protected readonly role = computed(() => this.record.value());
  protected readonly missing = computed(() => (this.record.error() as { status?: number } | undefined)?.status === 404);
  protected readonly title = computed(() => {
    const r = this.role();
    return r ? roleLabel(r.name, r.nameAr) : 'الدور';
  });
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const r = this.role();
    return r ? [roleKind(r)] : [];
  });
  protected readonly meta = computed(() => {
    const r = this.role();
    return r ? roleDescription(r) : null;
  });
  protected readonly shares = computed(() => {
    const [role, catalog] = [this.role(), this.catalog.value()];
    return role && catalog ? moduleShares(role.effectivePermissions, catalog) : undefined;
  });
  protected readonly pageLabel = computed(() => (this.permissions.has(IdentityPermissions.Roles.Update) ? 'تعديل الصلاحيات' : 'عرض الصلاحيات'));
}
