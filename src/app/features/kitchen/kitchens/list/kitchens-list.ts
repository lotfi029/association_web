import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { KitchensApiService } from '@data/kitchen/kitchens-api.service';
import type { CreateKitchenCommand, KitchenSummary } from '@data/kitchen/models/kitchen.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { KitchenDrawer } from '../drawer/kitchen-drawer';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'nameAr', label: 'الاسم' },
  { key: 'location', label: 'الموقع' },
  { key: 'isActive', label: 'الحالة' },
];

interface CreateFormModel {
  nameAr: string;
  location: string;
}

const EMPTY_FORM: CreateFormModel = { nameAr: '', location: '' };

/** M6 — `/kitchen/kitchens` (prototype `vKitchens`). Kitchen CRUD plus staff assign/remove,
 * deliberately unscoped (K0 disagreement 6), mirroring Inventory's own warehouses screen exactly. */
@Component({
  selector: 'app-kitchens-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, KitchenDrawer],
  templateUrl: './kitchens-list.html',
  styleUrl: './kitchens-list.scss',
})
export class KitchensListPage {
  private readonly api = inject(KitchensApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();

  protected readonly includeInactive = signal(false);

  protected readonly kitchens = safeHttpResource<readonly KitchenSummary[]>(() => ({
    url: '/api/kitchens',
    params: { includeInactive: this.includeInactive() },
  }));
  protected readonly items = computed(() => this.kitchens.value() ?? []);

  /** Always `includeInactive: true` — the source for `KitchenDrawer`'s `kitchen` input, same
   * reasoning as `WarehousesListPage.allWarehouses`. */
  protected readonly allKitchens = safeHttpResource<readonly KitchenSummary[]>(() => '/api/kitchens?includeInactive=true');
  protected readonly openKitchen = computed(() => (this.allKitchens.value() ?? []).find((k) => k.id === this.drawer.id()) ?? null);

  protected readonly rowId = (row: KitchenSummary) => row.id;
  protected readonly cellText = (row: KitchenSummary, key: string): string => {
    switch (key) {
      case 'nameAr':
        return row.nameAr;
      case 'location':
        return row.location ?? '—';
      case 'isActive':
        return row.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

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
    if (!f.nameAr.trim()) {
      this.createError.set('الاسم بالعربية حقل مطلوب.');
      return;
    }
    const command: CreateKitchenCommand = { nameAr: f.nameAr.trim(), location: f.location.trim() || null };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء المطبخ.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.kitchens.reload();
      this.allKitchens.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onKitchenSaved(): void {
    this.kitchens.reload();
    this.allKitchens.reload();
    this.referenceStore.invalidateAll();
  }
}
