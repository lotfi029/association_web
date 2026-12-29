import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { roleLabel } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { RoleCopyFailed } from '../form/role-copy-failed';
import { RoleDelete } from '../form/role-delete';
import { RoleForm } from '../form/role-form';
import { RoleRestore } from '../form/role-restore';
import type { PermissionCatalogEntry, RoleMember } from '../models/role.model';
import { changeFromDefault } from '../permission-sets';
import { RoleChanged } from '../record/role-changed';
import { RoleFacts } from '../record/role-facts';
import { RoleMembers } from '../record/role-members';
import { readRole } from '../role-read';
import { roleDescription, roleKind } from '../role-words';
import { RolePermissions } from './role-permissions';
import { safeHttpResource } from '@util/safe-resource';

/**
 * The body of a role's page (association_docs#183): its name with where it stands, its facts, the permissions, the members.
 * The name and description are edited in a window; a role the association added is deleted after a question. The permissions
 * are `RolePermissions`, which keeps what was changed until it is saved.
 */
@Component({
  selector: 'app-role-detail',
  imports: [AmsButton, AmsCard, AmsDialog, AmsLeaveConfirm, AmsLoadError, AmsLoading, AmsPill, AmsRecordTop, RoleChanged, RoleCopyFailed, RoleDelete, RoleFacts, RoleForm, RoleMembers, RolePermissions, RoleRestore],
  templateUrl: './role-detail.html',
  styleUrl: './role-detail.scss',
})
export class RoleDetailView {
  private readonly permissions = inject(PermissionService);

  readonly roleId = input.required<string | null>();
  readonly deleted = output<void>();

  protected readonly roleLabel = roleLabel;
  protected readonly description = roleDescription;

  protected readonly catalog = safeHttpResource<readonly PermissionCatalogEntry[]>(() => '/api/permissions/catalog');
  protected readonly detail = readRole(this.roleId, this.catalog.value, () => this.removal()?.busy() ?? false);
  protected readonly role = this.detail.role;

  protected readonly heading = computed(() => {
    const d = this.role();
    return d ? roleLabel(d.name, d.nameAr) : '';
  });
  protected readonly kind = computed(() => {
    const d = this.role();
    return d ? roleKind(d) : null;
  });
  protected readonly canDelete = computed(() => {
    const d = this.role();
    return !!d && !d.isDefault && this.permissions.has(IdentityPermissions.Roles.Delete);
  });

  protected readonly members = safeHttpResource<readonly RoleMember[]>(() => {
    const id = this.roleId();
    return id ? `/api/roles/${id}/members` : undefined;
  });

  /** How the role differs from its definition; null for a role that does not. */
  protected readonly change = computed(() => changeFromDefault(this.role(), this.catalog.value()));
  protected readonly canUpdate = computed(() => this.permissions.has(IdentityPermissions.Roles.Update));

  /** The API's own gate for restoring: who may only edit roles is refused. */
  protected readonly canRestore = computed(() => !!this.change() && this.permissions.has(IdentityPermissions.Roles.AssignPermissions));

  // ─── info ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly roleForm = viewChild(RoleForm);
  protected readonly removal = viewChild(RoleDelete);

  protected startEditInfo(): void {
    this.editingInfo.set(true);
  }

  // ─── permissions ──────────────────────────────────────────────────────────────────────
  protected readonly editor = viewChild(RolePermissions);
  /** For the page to show under its content. */
  readonly saveBar = computed(() => this.editor()?.saveBar());
  protected readonly restoring = viewChild(RoleRestore);

  private readonly leave = viewChild.required(AmsLeaveConfirm);
  /** The page's `leaveGuard` asks here, once for all that waits: the permissions, and the name in its open window. */
  mayLeave(): boolean | Promise<boolean> {
    const [editor, name] = [this.editor(), this.roleForm()];
    return this.leave().mayLeave({
      saving: [this.restoring()?.busy(), editor?.saving(), name?.busy()].some(Boolean),
      changed: (editor?.changeCount() ?? 0) > 0 || !!name?.dirty(),
    });
  }
}
