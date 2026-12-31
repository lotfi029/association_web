import { afterNextRender, Component, computed, ElementRef, inject, Injector, input, linkedSignal, output, viewChild } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { useTypedWork } from '@ui/overlay/typed-work';
import { roleLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { RoleDelete } from '../form/role-delete';
import { RoleForm } from '../form/role-form';
import { RoleRestore } from '../form/role-restore';
import type { PermissionCatalogEntry, RoleMember } from '../models/role.model';
import { changeFromDefault } from '../permission-sets';
import { readRole } from '../role-read';
import { moduleShares, roleDescription, roleKind } from '../role-words';
import { RoleChanged } from './role-changed';
import { RoleFacts } from './role-facts';
import { RoleMembers } from './role-members';

/**
 * A role at the side of «الأدوار والصلاحيات» (association_docs#183, `?open=<id>`): its facts, what it covers in each module it
 * reaches, and its members. Its name and description are edited one step deeper in the same window, and a role the
 * association added is deleted here (#186), a changed default one is restored (#185); the permissions are on the role's page
 * (`/roles/:id`), which the full-page icon and the main button open.
 */
@Component({
  selector: 'app-role-record',
  imports: [AmsButton, AmsDrawer, AmsLeaveConfirm, AmsLoadError, AmsLoading, RoleChanged, RoleDelete, RoleFacts, RoleForm, RoleMembers, RoleRestore],
  templateUrl: './role-record.html',
  styleUrl: './role-record.scss',
})
export class RoleRecord {
  private readonly permissions = inject(PermissionService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);

  /** Null closes the window. */
  readonly roleId = input<string | null>(null);
  readonly closed = output<void>();

  protected readonly members = safeHttpResource<readonly RoleMember[]>(() => {
    const id = this.roleId();
    return id ? `/api/roles/${id}/members` : undefined;
  });
  protected readonly catalog = safeHttpResource<readonly PermissionCatalogEntry[]>(() => (this.roleId() ? '/api/permissions/catalog' : undefined));

  protected readonly record = readRole(this.roleId, this.catalog.value, () => this.removal()?.busy() ?? false);
  protected readonly role = this.record.role;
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
  /** How it differs from its definition; null for a role that does not. */
  protected readonly change = computed(() => changeFromDefault(this.role(), this.catalog.value()));
  protected readonly canUpdate = computed(() => this.permissions.has(IdentityPermissions.Roles.Update));
  protected readonly canDelete = computed(() => this.role()?.isDefault === false && this.permissions.has(IdentityPermissions.Roles.Delete));
  /** The API's own gate for restoring: who may only edit roles is refused. */
  protected readonly canRestore = computed(() => !!this.change() && this.permissions.has(IdentityPermissions.Roles.AssignPermissions));
  protected readonly pageLabel = computed(() => (this.canUpdate() ? 'تعديل الصلاحيات' : 'عرض الصلاحيات'));

  // ---- the name and the description, one step deeper ----
  /** Another role, or none, starts at its facts. */
  protected readonly editing = linkedSignal({ source: this.roleId, computation: () => false });
  protected readonly roleForm = viewChild(RoleForm);
  protected readonly removal = viewChild(RoleDelete);
  protected readonly restoring = viewChild(RoleRestore);

  private readonly leave = viewChild.required(AmsLeaveConfirm);
  private mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.roleForm()?.busy() ?? false, changed: this.roleForm()?.dirty() ?? false });
  }

  constructor() {
    useTypedWork(() => this.roleForm()?.dirty() ?? false);
  }

  protected async leaveEdit(): Promise<void> {
    if (await this.mayLeave()) this.showRole();
  }

  protected async closeWindow(): Promise<void> {
    if (await this.mayLeave()) this.closed.emit();
  }

  /** Back to the role, and to the button that opened the step. */
  protected showRole(): void {
    this.editing.set(false);
    this.focusOn('role-edit');
  }

  private focusOn(button: string): void {
    afterNextRender(() => this.host.querySelector<HTMLElement>(`[data-testid="${button}"] button`)?.focus(), { injector: this.injector });
  }

  /** The button that asked is gone with what it restored, so the focus goes to the first. */
  protected restored(): void {
    this.focusOn('role-open-page');
  }
}
