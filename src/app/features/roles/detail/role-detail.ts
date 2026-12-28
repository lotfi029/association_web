import { Component, computed, inject, input, linkedSignal, output, signal, viewChild } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { roleLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { RoleCopyFailed } from '../form/role-copy-failed';
import { RoleDelete } from '../form/role-delete';
import { RoleForm } from '../form/role-form';
import type { PermissionCatalogEntry, RoleDetail, RoleMember } from '../models/role.model';
import { allowedBy } from '../permission-sets';
import { RoleFacts } from '../record/role-facts';
import { RoleMembers } from '../record/role-members';
import { roleDescription, roleKind } from '../role-words';
import { RolePermissions } from './role-permissions';
import { safeHttpResource } from '@util/safe-resource';

/** What `role` follows: which role, what was read of it, and whether the API says it is gone. */
interface RoleRead {
  readonly id: string | null;
  readonly read: RoleDetail | undefined;
  readonly gone: boolean;
}

/**
 * The body of a role's page (association_docs#183): its name with where it stands, its facts, the permissions, the members.
 * The name and description are edited in a window; a role the association added is deleted after a question. The permissions
 * are `RolePermissions`, which keeps what was changed until it is saved.
 */
@Component({
  selector: 'app-role-detail',
  imports: [AmsButton, AmsCard, AmsDialog, AmsLoadError, AmsLoading, AmsPill, AmsRecordTop, RoleCopyFailed, RoleDelete, RoleFacts, RoleForm, RoleMembers, RolePermissions],
  templateUrl: './role-detail.html',
  styleUrl: './role-detail.scss',
})
export class RoleDetailView {
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  readonly roleId = input.required<string | null>();
  readonly deleted = output<void>();

  protected readonly roleLabel = roleLabel;
  protected readonly description = roleDescription;

  protected readonly detail = safeHttpResource<RoleDetail>(() => {
    const id = this.roleId();
    return id ? `/api/roles/${id}` : undefined;
  });
  protected readonly missing = computed(() => (this.detail.error() as { status?: number } | undefined)?.status === 404);
  /** The role as it was last read. After a save it is read again: when that fails the role stays, and with it the permission
   * changes that wait in the editor. Only another role, or one that is gone, takes its place. */
  protected readonly role = linkedSignal<RoleRead, RoleDetail | null>({
    source: () => ({ id: this.roleId(), read: this.detail.value(), gone: this.missing() }),
    computation: ({ id, read, gone }, last) => read ?? (!gone && last?.source.id === id ? last.value : null),
  }).asReadonly();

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

  protected readonly catalog = safeHttpResource<readonly PermissionCatalogEntry[]>(() => '/api/permissions/catalog');
  protected readonly canUpdate = computed(() => this.permissions.has(IdentityPermissions.Roles.Update));

  // ─── info ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly roleForm = viewChild(RoleForm);
  protected readonly removal = viewChild(RoleDelete);

  protected startEditInfo(): void {
    this.editingInfo.set(true);
  }

  protected infoSaved(): void {
    this.editingInfo.set(false);
    this.toast.show('حُفظ الدور.', 'success');
    this.detail.reload();
  }

  // ─── permissions ──────────────────────────────────────────────────────────────────────
  private readonly editor = viewChild(RolePermissions);

  /** The page's `leaveGuard` asks here. */
  mayLeave(): boolean | Promise<boolean> {
    return this.editor()?.mayLeave() ?? true;
  }

  /** The new set is on the page at once; the read after it brings what the API makes of it. */
  protected onPermissionsSaved(permissions: readonly string[]): void {
    const effectivePermissions = [...allowedBy(permissions, this.catalog.value() ?? [])];
    const d = this.role();
    if (d) this.detail.value.set({ ...d, permissions, effectivePermissions });
    this.detail.reload();
  }
}
