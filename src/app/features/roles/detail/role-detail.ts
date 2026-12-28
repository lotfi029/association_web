import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal, viewChild } from '@angular/core';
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
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsRecordTop } from '@ui/record-top/record-top';
import type { PermissionCatalogEntry, RoleDetail, RoleMember, UpdateRoleBody } from '../models/role.model';
import { allowedBy } from '../permission-sets';
import { RoleFacts } from '../record/role-facts';
import { RoleMembers } from '../record/role-members';
import { roleDescription, roleKind } from '../role-words';
import { RoleApiService } from '../services/role-api.service';
import { RolePermissions } from './role-permissions';
import { safeHttpResource } from '@util/safe-resource';

interface InfoFormModel {
  name: string;
  nameAr: string;
  description: string;
}

/**
 * The body of a role's page (association_docs#183): its name with where it stands, its facts, the permissions, the members.
 * The name and description are edited in a window; any role but a system role is deleted through a confirm. The permissions
 * are `RolePermissions`, which keeps what was changed until it is saved.
 */
@Component({
  selector: 'app-role-detail',
  imports: [AmsButton, AmsCard, AmsConfirmDialog, AmsDialog, AmsField, AmsLoadError, AmsLoading, AmsPill, AmsRecordTop, RoleFacts, RoleMembers, RolePermissions],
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
    return !!d && !d.isSystemRole && this.permissions.has(IdentityPermissions.Roles.Delete);
  });

  protected readonly members = safeHttpResource<readonly RoleMember[]>(() => {
    const id = this.roleId();
    return id ? `/api/roles/${id}/members` : undefined;
  });

  protected readonly catalog = safeHttpResource<readonly PermissionCatalogEntry[]>(() => '/api/permissions/catalog');
  protected readonly canUpdate = computed(() => this.permissions.has(IdentityPermissions.Roles.Update));

  // ─── info ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<InfoFormModel>({ name: '', nameAr: '', description: '' });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);

  protected startEditInfo(): void {
    const d = this.detail.value();
    if (!d) return;
    this.infoForm.set({ name: d.name, nameAr: d.nameAr ?? '', description: d.description ?? '' });
    this.infoError.set(null);
    this.editingInfo.set(true);
  }

  protected updateInfoField<K extends keyof InfoFormModel>(key: K, value: InfoFormModel[K]): void {
    this.infoForm.set({ ...this.infoForm(), [key]: value });
  }

  protected async saveInfo(): Promise<void> {
    const id = this.roleId();
    if (!id) return;
    const f = this.infoForm();
    if (!f.name.trim()) {
      this.infoError.set('رمز الدور مطلوب.');
      return;
    }
    const body: UpdateRoleBody = { name: f.name.trim(), nameAr: f.nameAr.trim() || null, description: f.description.trim() || null };
    this.savingInfo.set(true);
    this.infoError.set(null);
    try {
      await firstValueFrom(this.api.update(id, body));
      this.toast.show('تم الحفظ.', 'success');
      this.editingInfo.set(false);
      this.detail.reload();
    } catch (error: unknown) {
      this.infoError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingInfo.set(false);
    }
  }

  protected readonly confirmDelete = signal(false);
  protected readonly deleting = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  protected async deleteRole(): Promise<void> {
    const id = this.roleId();
    if (!id) return;
    this.deleting.set(true);
    this.deleteError.set(null);
    try {
      await firstValueFrom(this.api.remove(id));
      this.toast.show('تم حذف الدور.', 'success');
      this.confirmDelete.set(false);
      this.deleted.emit();
    } catch (error: unknown) {
      this.deleteError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.deleting.set(false);
    }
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
    this.detail.value.update((d) => d && { ...d, permissions, effectivePermissions });
    this.detail.reload();
  }
}
