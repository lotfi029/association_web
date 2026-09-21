import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, input, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import type { CreateLookupBody, LookupItem, LookupResource, UpdateLookupBody } from '../models/lookup.model';
import { LookupApiService } from '../services/lookup-api.service';

interface LookupFormModel {
  nameAr: string;
  nameEn: string;
}

const EMPTY_FORM: LookupFormModel = { nameAr: '', nameEn: '' };

/**
 * H3 — the two lookup screens (المسميات الوظيفية / أنواع التعاقد) are structurally identical CRUD
 * surfaces, so this is one component parameterised by `resource`/`title`, mounted twice on
 * `LookupsPage`, rather than two near-copies. `id: number` throughout, matching the `{id:int}`
 * route constraint (the one place in this API that isn't `Guid`).
 */
@Component({
  selector: 'app-lookup-panel',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill],
  templateUrl: './lookup-panel.html',
  styleUrl: './lookup-panel.scss',
})
export class LookupPanel {
  private readonly api = inject(LookupApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly SettingsPermissions = SettingsPermissions;

  readonly resource = input.required<LookupResource>();
  readonly title = input.required<string>();

  protected readonly items = httpResource<readonly LookupItem[]>(() => `/api/${this.resource()}`);
  protected readonly rows = computed(() => this.items.value() ?? []);

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<LookupFormModel>(EMPTY_FORM);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected updateCreateField<K extends keyof LookupFormModel>(key: K, value: LookupFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    if (!f.nameAr.trim()) {
      this.createError.set('الاسم بالعربية مطلوب.');
      return;
    }
    const body: CreateLookupBody = { nameAr: f.nameAr.trim(), nameEn: f.nameEn.trim() || null };
    this.creating.set(true);
    this.createError.set(null);
    try {
      await firstValueFrom(this.api.create(this.resource(), body));
      this.toast.show('تمت الإضافة.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.items.reload();
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  // ─── edit (nameAr/nameEn) ─────────────────────────────────────────────────────────────────
  protected readonly editingId = signal<number | null>(null);
  protected readonly editForm = signal<LookupFormModel>(EMPTY_FORM);
  protected readonly saving = signal(false);
  protected readonly editError = signal<string | null>(null);

  protected openEdit(row: LookupItem): void {
    this.editingId.set(row.id);
    this.editForm.set({ nameAr: row.nameAr, nameEn: row.nameEn ?? '' });
    this.editError.set(null);
  }

  protected updateEditField<K extends keyof LookupFormModel>(key: K, value: LookupFormModel[K]): void {
    this.editForm.set({ ...this.editForm(), [key]: value });
  }

  protected async submitEdit(row: LookupItem): Promise<void> {
    const f = this.editForm();
    if (!f.nameAr.trim()) {
      this.editError.set('الاسم بالعربية مطلوب.');
      return;
    }
    // PUT carries IsActive too — there is no separate activate/deactivate route. Resend the
    // row's own current status unchanged; this form only edits the names.
    const body: UpdateLookupBody = { nameAr: f.nameAr.trim(), nameEn: f.nameEn.trim() || null, isActive: row.isActive };
    this.saving.set(true);
    this.editError.set(null);
    try {
      await firstValueFrom(this.api.update(this.resource(), row.id, body));
      this.toast.show('تم الحفظ.', 'success');
      this.editingId.set(null);
      this.items.reload();
    } catch (error: unknown) {
      this.editError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.saving.set(false);
    }
  }

  // ─── active toggle — a full PUT resending the row's own current names, per the API shape ───
  protected readonly togglingId = signal<number | null>(null);

  protected async toggleActive(row: LookupItem): Promise<void> {
    this.togglingId.set(row.id);
    const body: UpdateLookupBody = { nameAr: row.nameAr, nameEn: row.nameEn, isActive: !row.isActive };
    try {
      await firstValueFrom(this.api.update(this.resource(), row.id, body));
      this.toast.show(row.isActive ? 'تم إلغاء التفعيل.' : 'تم التفعيل.', 'success');
      this.items.reload();
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.togglingId.set(null);
    }
  }
}
