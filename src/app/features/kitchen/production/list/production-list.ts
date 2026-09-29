import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { formatDateOnly } from '@core/date/date';
import { ProductionOrdersApiService } from '@data/kitchen/production-orders-api.service';
import type { CreateProductionOrderCommand, ProductionOrderSummary } from '@data/kitchen/models/production-order.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { ProductionDrawer } from '../drawer/production-drawer';
import { wholeNumberError } from '@util/quantity';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'meal', label: 'الوجبة' },
  { key: 'servings', label: 'الحصص' },
  { key: 'productionDate', label: 'تاريخ الإنتاج' },
  { key: 'status', label: 'الحالة' },
];

interface CreateFormModel {
  kitchenId: string;
  mealId: string;
  servings: number | null;
}

/** M7 — `/kitchen/production` (K7). Draft order (lines auto-generated from the meal's own active
 * recipe), then Produce (consumes ingredients FEFO, creates a `MealBatch`) or Cancel — Cancelled is
 * reachable only from Draft; once Produced, never cancelled or reversed. No create-time date (R3) —
 * `productionDate` is set only at Produce. */
@Component({
  selector: 'app-production-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsCellTemplateDirective, AmsTable, ProductionDrawer],
  templateUrl: './production-list.html',
  styleUrl: './production-list.scss',
})
export class ProductionListPage {
  private readonly api = inject(ProductionOrdersApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly KitchenPermissions = KitchenPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly docStatusPill = docStatusPill;
  protected readonly formatDateOnly = formatDateOnly;

  protected readonly orders = httpResource<readonly ProductionOrderSummary[]>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    return kitchenId ? `/api/production-orders?kitchenId=${kitchenId}` : '/api/production-orders';
  });
  protected readonly items = computed(() => this.orders.value() ?? []);

  /** M9 F2/R2: the caller's own operable kitchens only — see `AdjustmentsListPage`'s identical
   * comment (Inventory side). */
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scopeStore
      .kitchenScope()
      .kitchens.filter((k) => k.isActive && this.scopeStore.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );
  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.referenceStore.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  );

  protected readonly rowId = (row: ProductionOrderSummary) => row.id;
  protected readonly cellText = (row: ProductionOrderSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'meal':
        return this.referenceStore.meals().get(row.mealId)?.nameAr ?? '—';
      case 'servings':
        return String(row.servings);
      case 'productionDate':
        return formatDateOnly(row.productionDate);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>({ kitchenId: '', mealId: '', servings: null });
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected openCreateForm(): void {
    const scopedKitchenId = this.scopeStore.selectedKitchenId();
    this.createForm.set({ kitchenId: scopedKitchenId ?? this.kitchenOptions()[0]?.value ?? '', mealId: '', servings: null });
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    const kitchenId = f.kitchenId || this.kitchenOptions()[0]?.value;
    if (!kitchenId || !f.mealId || !f.servings) {
      this.createError.set('المطبخ والوجبة وعدد الحصص حقول مطلوبة.');
      return;
    }
    const servingsError = wholeNumberError(f.servings, { label: 'عدد الحصص' }); // W1 (M9.5 G5)
    if (servingsError) {
      this.createError.set(servingsError);
      return;
    }
    const command: CreateProductionOrderCommand = { kitchenId, mealId: f.mealId, servings: f.servings };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء أمر الإنتاج.', 'success');
      this.showCreateForm.set(false);
      this.orders.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onOrderSaved(): void {
    this.orders.reload();
  }
}
