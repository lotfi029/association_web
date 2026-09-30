import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SettingsPermissions } from '@core/permissions/permissions';
import { ContributionKindsApiService } from '@data/inventory/contribution-kinds-api.service';
import type { ContributionKindSummary, CreateContributionKindCommand } from '@data/inventory/models/inventory.model';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';

const COLUMNS: readonly TableColumn[] = [
  { key: 'nameAr', label: 'الاسم' },
  { key: 'routesToInventory', label: 'يدخل المخزن' },
  { key: 'isActive', label: 'الحالة' },
];

interface FormModel {
  nameAr: string;
  routesToInventory: boolean;
  isActive: boolean;
}

const EMPTY_FORM: FormModel = { nameAr: '', routesToInventory: false, isActive: true };

/** M1 — `/inventory/contribution-kinds` (prototype `vCks`). No separate activate/deactivate
 * route here (unlike Products/Categories/Units/Warehouses) — `isActive` travels on the same
 * `update` body as everything else, so editing a row is the only way to change its status. */
@Component({
  selector: 'app-contribution-kinds-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective],
  templateUrl: './contribution-kinds-page.html',
  styleUrl: './contribution-kinds-page.scss',
})
export class ContributionKindsPage {
  private readonly api = inject(ContributionKindsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly SettingsPermissions = SettingsPermissions;
  protected readonly columns = COLUMNS;

  protected readonly kinds = httpResource<readonly ContributionKindSummary[]>(() => '/api/inventory/contribution-kinds?includeInactive=true');
  protected readonly items = computed(() => this.kinds.value() ?? []);

  protected readonly rowId = (row: ContributionKindSummary) => row.id;
  protected readonly cellText = (row: ContributionKindSummary, key: string): string => {
    switch (key) {
      case 'nameAr':
        return row.nameAr;
      case 'routesToInventory':
        return row.routesToInventory ? 'نعم' : 'لا';
      case 'isActive':
        return row.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<FormModel>(EMPTY_FORM);
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected updateCreateField<K extends keyof FormModel>(key: K, value: FormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    if (!f.nameAr.trim()) {
      this.createError.set('الاسم بالعربية مطلوب.');
      return;
    }
    const command: CreateContributionKindCommand = {
      nameAr: f.nameAr.trim(),
      nameEn: null,
      routesToInventory: f.routesToInventory,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      await firstValueFrom(this.api.create(command));
      this.toast.show('تم إضافة النوع.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.kinds.reload();
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  // ─── inline edit ──────────────────────────────────────────────────────────────────────────
  protected readonly editingId = signal<string | null>(null);
  protected readonly editForm = signal<FormModel>(EMPTY_FORM);
  protected readonly savingId = signal<string | null>(null);
  protected readonly editError = signal<string | null>(null);

  /** D8/BR-007: the English name as loaded — never rendered, resent unchanged on update so the stored value is kept. */
  private loadedNameEn: string | null = null;

  protected startEdit(row: ContributionKindSummary): void {
    this.editingId.set(row.id);
    this.loadedNameEn = row.nameEn ?? null;
    this.editForm.set({
      nameAr: row.nameAr,
      routesToInventory: row.routesToInventory,
      isActive: row.isActive,
    });
    this.editError.set(null);
  }

  protected updateEditField<K extends keyof FormModel>(key: K, value: FormModel[K]): void {
    this.editForm.set({ ...this.editForm(), [key]: value });
  }

  protected async saveEdit(id: string): Promise<void> {
    const f = this.editForm();
    if (!f.nameAr.trim()) {
      this.editError.set('الاسم بالعربية مطلوب.');
      return;
    }
    this.savingId.set(id);
    this.editError.set(null);
    try {
      await firstValueFrom(this.api.update(id, { nameAr: f.nameAr.trim(), nameEn: this.loadedNameEn, isActive: f.isActive }));
      this.toast.show('تم الحفظ.', 'success');
      this.editingId.set(null);
      this.kinds.reload();
    } catch (error: unknown) {
      this.editError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.savingId.set(null);
    }
  }
}
