import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { AsksBeforeLeaving } from '@core/router/leave-guard';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import type { CreateWarehouseCommand, WarehouseCategorySummary, WarehouseSummary, WarehouseType } from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { checkedOf } from '@util/dom';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { WarehouseDrawer } from '../drawer/warehouse-drawer';
import { warehouseTypeLabel, WAREHOUSE_TYPE_OPTIONS } from '../warehouse-types';

const COLUMNS: readonly TableColumn[] = [
  { key: 'nameAr', label: 'المخزن', stackRole: 'main' },
  { key: 'warehouseType', label: 'النوع' },
  { key: 'category', label: 'الفئة' },
  { key: 'address', label: 'العنوان', drops: 1 },
  { key: 'isActive', label: 'الحالة', stackRole: 'end' },
];

interface CreateFormModel {
  readonly nameAr: string;
  readonly warehouseType: WarehouseType;
  readonly categoryId: string;
  readonly address: string;
  readonly notes: string;
}
const EMPTY_FORM: CreateFormModel = { nameAr: '', warehouseType: 'Main', categoryId: '', address: '', notes: '' };

/** «المخازن» in the inventory's «الإعدادات» (association_docs#247): a row opens its window. Read with `Warehouses.View`. */
@Component({
  selector: 'app-warehouses-list-page',
  imports: [AmsButton, AmsCellTemplateDirective, AmsField, AmsLeaveConfirm, AmsListFrame, AmsPageFrame, AmsPill, AmsQuickCreate, AmsTable, WarehouseDrawer],
  templateUrl: './warehouses-list.html',
  styleUrl: './warehouses-list.scss',
})
export class WarehousesListPage implements AsksBeforeLeaving {
  private readonly api = inject(WarehousesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly warehouseTypeOptions = WAREHOUSE_TYPE_OPTIONS;
  protected readonly checkedOf = checkedOf;

  protected readonly includeInactive = signal(false);
  /** D12: '' = the main stock (the API's default `kind=Main`), 'all' = every warehouse, else one category. */
  protected readonly categoryFilter = signal('');

  private readonly categories = safeHttpResource<readonly WarehouseCategorySummary[]>(() => '/api/inventory/warehouse-categories?includeInactive=true');
  /** D12: the categories a new warehouse can take: the active ones. */
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() =>
    (this.categories.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  );
  protected readonly filterOptions = computed<readonly FieldOption[]>(() => [{ value: 'all', label: 'كل المخازن' }, ...this.categoryOptions()]);
  private readonly generalCategoryId = computed(() => (this.categories.value() ?? []).find((c) => c.isGeneral)?.id ?? '');

  protected readonly warehouses = safeHttpResource<readonly WarehouseSummary[]>(() => {
    const filter = this.categoryFilter();
    const params: Record<string, string | boolean> = { includeInactive: this.includeInactive() };
    if (filter === 'all') params['kind'] = 'All';
    else if (filter) params['categoryId'] = filter;
    return { url: '/api/inventory/warehouses', params };
  });
  protected readonly items = computed(() => this.warehouses.value() ?? []);

  /** Every warehouse, whatever the list shows: the open one may be stopped, or outside the main stock. */
  private readonly allWarehouses = safeHttpResource<readonly WarehouseSummary[]>(() => '/api/inventory/warehouses?includeInactive=true&kind=All');
  protected readonly openWarehouse = computed(() => (this.allWarehouses.value() ?? []).find((w) => w.id === this.drawer.id()) ?? null);

  protected readonly rowId = (row: WarehouseSummary) => row.id;
  protected readonly cellText = (row: WarehouseSummary, key: string): string => {
    switch (key) {
      case 'warehouseType':
        return warehouseTypeLabel(row.warehouseType);
      case 'category':
        return row.categoryNameAr ?? '—';
      case 'address':
        return row.address ?? '—';
      default:
        return row.nameAr;
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly showCreateForm = signal(false);
  protected readonly createForm = signal<CreateFormModel>(EMPTY_FORM);
  protected readonly typed = computed(() => (Object.keys(EMPTY_FORM) as (keyof CreateFormModel)[]).some((k) => this.createForm()[k] !== EMPTY_FORM[k]));
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  protected openForm(): void {
    this.createForm.set(EMPTY_FORM);
    this.createError.set(null);
    this.showCreateForm.set(true);
  }

  protected updateCreateField<K extends keyof CreateFormModel>(key: K, value: CreateFormModel[K]): void {
    this.createForm.set({ ...this.createForm(), [key]: value });
  }

  protected async submitCreate(): Promise<void> {
    const f = this.createForm();
    if (!f.nameAr.trim()) {
      this.createError.set('الاسم مطلوب.');
      return;
    }
    const categoryId = f.categoryId || this.generalCategoryId();
    if (!categoryId) {
      this.createError.set('اختر الفئة.');
      return;
    }
    const command: CreateWarehouseCommand = {
      nameAr: f.nameAr.trim(),
      warehouseType: f.warehouseType,
      categoryId,
      address: f.address.trim() || null,
      notes: f.notes.trim() || null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تم إنشاء المخزن.', 'success');
      this.showCreateForm.set(false);
      this.warehouses.reload();
      this.allWarehouses.reload();
      this.creating.set(false); // the window of the new one is a navigation, and none is let through while a save runs
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.refusalFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onWarehouseSaved(): void {
    this.warehouses.reload();
    this.allWarehouses.reload();
    this.referenceStore.invalidateAll();
  }

  // ─── leaving ──────────────────────────────────────────────────────────────────────────────
  private readonly leave = viewChild.required(AmsLeaveConfirm);

  private readonly record = viewChild.required(WarehouseDrawer);

  /** The route's `leaveGuard` asks here, about the open window: the form of a new one, or a warehouse's own. */
  mayLeave(): boolean | Promise<boolean> {
    if (this.drawer.id()) return this.record().mayLeave();
    return this.leave().mayLeave({ saving: this.creating(), changed: this.showCreateForm() && this.typed() });
  }
}
