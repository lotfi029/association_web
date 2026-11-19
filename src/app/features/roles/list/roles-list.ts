import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, ElementRef, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { IdentityPermissions } from '@core/permissions/permissions';
import { roleLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { RoleDetailView } from '../detail/role-detail';
import type { CreateRoleBody, RoleSummary } from '../models/role.model';
import { RoleApiService } from '../services/role-api.service';
import { safeHttpResource } from '@util/safe-resource';

interface CreateFormModel {
  name: string;
  nameAr: string;
  description: string;
}

const EMPTY_FORM: CreateFormModel = { name: '', nameAr: '', description: '' };

/**
 * HR-REDESIGN (design B): the roles as a card grid; the chosen role's detail (`app-role-detail`, section cards)
 * below it. «دور جديد» and every edit are floating windows.
 */
@Component({
  selector: 'app-roles-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsEmpty, AmsField, AmsPill, RoleDetailView],
  templateUrl: './roles-list.html',
  styleUrl: './roles-list.scss',
})
export class RolesListPage {
  private readonly api = inject(RoleApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly IdentityPermissions = IdentityPermissions;

  protected readonly roles = safeHttpResource<readonly RoleSummary[]>(() => '/api/roles');
  protected readonly items = computed(() => this.roles.value() ?? []);

  protected label(r: RoleSummary): string {
    return roleLabel(r.name, r.nameAr);
  }

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>(EMPTY_FORM);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    if (!f.name.trim()) {
      this.createError.set('رمز الدور مطلوب.');
      return;
    }
    const body: CreateRoleBody = {
      name: f.name.trim(),
      nameAr: f.nameAr.trim() || null,
      description: f.description.trim() || null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(body));
      this.toast.show('تم إنشاء الدور.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.roles.reload();
      // A new role starts with an empty permission set (FR-ROL-002) — select it, its permissions are next.
      this.openRoleId.set(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  // ─── selection ───────────────────────────────────────────────────────────────────────────────
  protected readonly openRoleId = signal<string | null>(null);
  private readonly detail = viewChild<ElementRef<HTMLElement>>('detail');

  /** PHONE: the detail sits under the whole list, so a tapped role brings it into view. */
  protected pick(id: string): void {
    this.openRoleId.set(id);
    if (typeof matchMedia === 'function' && matchMedia('(max-width: 560px)').matches) {
      queueMicrotask(() => this.detail()?.nativeElement.scrollIntoView({ block: 'start', behavior: 'smooth' }));
    }
  }
  /** The chosen role, else the first — the detail always shows one. */
  protected readonly selectedId = computed(() => {
    const id = this.openRoleId();
    return id && this.items().some((r) => r.id === id) ? id : (this.items()[0]?.id ?? null);
  });
  protected readonly selected = computed(() => this.items().find((r) => r.id === this.selectedId()) ?? null);

  protected onRoleSaved(): void {
    this.roles.reload();
  }

  protected onRoleDeleted(): void {
    this.openRoleId.set(null);
    this.roles.reload();
  }
}
