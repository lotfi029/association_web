import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { roleLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import {
  AmsPermissionMatrix,
  PermissionMatrixChange,
  PermissionMatrixEntry,
  PermissionMatrixRow,
} from '@ui/permission-matrix/permission-matrix';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { RoleCopyFailed } from '../form/role-copy-failed';
import { RoleDelete } from '../form/role-delete';
import { RoleForm } from '../form/role-form';
import type { PermissionCatalogEntry, RoleDetail, RoleMember } from '../models/role.model';
import { RoleFacts } from '../record/role-facts';
import { RoleMembers } from '../record/role-members';
import { roleDescription, roleKind } from '../role-words';
import { RoleApiService } from '../services/role-api.service';
import { safeHttpResource } from '@util/safe-resource';

/**
 * The body of a role's page (association_docs#183): its name with where it stands, its facts, the permissions, the members.
 * The name and description are edited in a window; a role the association added is deleted after a question. The
 * permissions card models the desired state as a complete `Set<string>` (matching
 * `SetRolePermissionsCommand`'s full-replace contract) — `added`/`removed` are derived from it
 * only for the own-role elevation guard (`Role.CannotElevateOwnRole`), never modelled as
 * add/remove lists themselves.
 */
@Component({
  selector: 'app-role-detail',
  imports: [AmsButton, AmsCard, AmsConfirmDialog, AmsDialog, AmsLoadError, AmsLoading, AmsPill, AmsPermissionMatrix, AmsRecordTop, RoleCopyFailed, RoleDelete, RoleFacts, RoleForm, RoleMembers],
  templateUrl: './role-detail.html',
  styleUrl: './role-detail.scss',
})
export class RoleDetailView {
  private readonly api = inject(RoleApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly IdentityPermissions = IdentityPermissions;

  readonly roleId = input.required<string | null>();
  readonly deleted = output<void>();

  protected readonly roleLabel = roleLabel;
  protected readonly description = roleDescription;

  protected readonly detail = safeHttpResource<RoleDetail>(() => {
    const id = this.roleId();
    return id ? `/api/roles/${id}` : undefined;
  });

  protected readonly heading = computed(() => {
    const d = this.detail.value();
    return d ? roleLabel(d.name, d.nameAr) : '';
  });
  protected readonly kind = computed(() => {
    const d = this.detail.value();
    return d ? roleKind(d) : null;
  });
  protected readonly missing = computed(() => (this.detail.error() as { status?: number } | undefined)?.status === 404);
  protected readonly canDelete = computed(() => {
    const d = this.detail.value();
    return !!d && !d.isDefault && this.permissions.has(IdentityPermissions.Roles.Delete);
  });

  /** Members are fetched eagerly — the permissions section's own-role elevation guard (`isMemberOfThisRole`) needs it too. */
  protected readonly members = safeHttpResource<readonly RoleMember[]>(() => {
    const id = this.roleId();
    return id ? `/api/roles/${id}/members` : undefined;
  });

  protected readonly catalogResource = safeHttpResource<readonly PermissionCatalogEntry[]>(
    () => '/api/permissions/catalog',
  );

  protected readonly catalog = computed<readonly PermissionMatrixEntry[]>(() => this.catalogResource.value() ?? []);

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
  protected readonly desiredPermissions = signal<ReadonlySet<string>>(new Set());
  protected readonly savingPermissions = signal(false);
  protected readonly permissionsError = signal<string | null>(null);

  constructor() {
    // Seeds `desiredPermissions` from the server's own set whenever `detail` resolves — a
    // `linkedSignal` would also fit, but `effect` matches this codebase's existing convention.
    effect(() => {
      const d = this.detail.value();
      if (d) {
        this.desiredPermissions.set(new Set(d.permissions));
      }
    });
  }

  private readonly baselinePermissions = computed<ReadonlySet<string>>(() => new Set(this.detail.value()?.permissions ?? []));

  protected readonly added = computed(() => {
    const baseline = this.baselinePermissions();
    return new Set([...this.desiredPermissions()].filter((p) => !baseline.has(p)));
  });

  protected readonly isMemberOfThisRole = computed(() => {
    const self = this.permissions.employeeId();
    return !!self && (this.members.value() ?? []).some((m) => m.employeeId === self);
  });

  protected readonly canUpdate = computed(() => this.permissions.has(IdentityPermissions.Roles.Update));

  protected readonly bypassesLackCheck = computed(() =>
    this.permissions.has(IdentityPermissions.Roles.AssignPermissions),
  );

  protected readonly permissionRows = computed<ReadonlyMap<string, PermissionMatrixRow>>(() => {
    const desired = this.desiredPermissions();
    const map = new Map<string, PermissionMatrixRow>();
    for (const entry of this.catalog()) {
      const granted = desired.has(entry.permission);
      // Who only reads the roles gets no reason on each row: one line at the top says why nothing can be changed.
      const locked = this.canUpdate() && !this.bypassesLackCheck() && !this.permissions.has(entry.permission);
      map.set(entry.permission, {
        state: granted ? 'granted' : 'inherited',
        locked,
        lockedReason: locked ? 'لا تملك هذه الصلاحية بنفسك، ولا تملك صلاحية إسناد الصلاحيات.' : undefined,
      });
    }
    return map;
  });

  protected onPermissionChanged(change: PermissionMatrixChange): void {
    const next = new Set(this.desiredPermissions());
    if (change.state === 'granted') {
      next.add(change.permission);
    } else {
      next.delete(change.permission);
    }
    this.desiredPermissions.set(next);
  }

  // ─── FIX-I1: «حفظ التغييرات» confirms first — what is added and removed, and how many members it reaches ─────────
  protected readonly confirmSave = signal(false);

  /** The permissions this save removes (in the saved set, not in the desired one). */
  protected readonly removed = computed(() => {
    const desired = this.desiredPermissions();
    return new Set([...this.baselinePermissions()].filter((p) => !desired.has(p)));
  });

  /** One line per changed permission, by its Arabic name. */
  protected readonly changeLines = computed(() => {
    const labels = new Map(this.catalog().map((e) => [e.permission, e.labelAr]));
    const line = (p: string) => ({ permission: p, label: labels.get(p) ?? p });
    return {
      added: [...this.added()].sort().map(line),
      removed: [...this.removed()].sort().map(line),
    };
  });

  protected readonly memberCount = computed(() => (this.members.value() ?? []).length);

  /** Opens the confirmation; the save runs from its «حفظ». */
  protected askSavePermissions(): void {
    if (this.isMemberOfThisRole() && !this.bypassesLackCheck() && this.added().size > 0) {
      this.permissionsError.set('لا يمكنك إضافة صلاحية إلى دور تنتمي إليه دون امتلاك صلاحية إسناد الصلاحيات.');
      return;
    }
    this.permissionsError.set(null);
    this.confirmSave.set(true);
  }

  protected async savePermissions(): Promise<void> {
    const id = this.roleId();
    if (!id) return;
    // G5-extension: a member of this role, without AssignPermissions, cannot add a new
    // permission to it — removing one is fine (can only narrow their own access).
    if (this.isMemberOfThisRole() && !this.bypassesLackCheck() && this.added().size > 0) {
      this.permissionsError.set('لا يمكنك إضافة صلاحية إلى دور تنتمي إليه دون امتلاك صلاحية إسناد الصلاحيات.');
      return;
    }
    this.savingPermissions.set(true);
    this.permissionsError.set(null);
    try {
      // Full replace — the complete desired set, every time.
      await firstValueFrom(this.api.setPermissions(id, [...this.desiredPermissions()]));
      this.confirmSave.set(false);
      this.toast.show('تم حفظ الصلاحيات.', 'success');
      this.detail.reload();
    } catch (error: unknown) {
      this.confirmSave.set(false);
      this.permissionsError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingPermissions.set(false);
    }
  }

  protected resetPermissions(): void {
    this.desiredPermissions.set(this.baselinePermissions());
    this.permissionsError.set(null);
  }

  protected readonly permissionsDirty = computed(() => {
    const desired = this.desiredPermissions();
    const baseline = this.baselinePermissions();
    if (desired.size !== baseline.size) return true;
    for (const p of desired) if (!baseline.has(p)) return true;
    return false;
  });
}
