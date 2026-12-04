import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { WarehousesApiService } from '@data/inventory/warehouses-api.service';
import type {
  CreateWarehouseCommand,
  WarehouseCategorySummary,
  WarehouseSummary,
  WarehouseType,
} from '@data/inventory/models/inventory.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { WarehouseDrawer } from '../drawer/warehouse-drawer';
import { safeHttpResource } from '@util/safe-resource';

const BASE_COLUMNS: readonly TableColumn[] = [
  { key: 'code', label: 'الكود' },
  { key: 'nameAr', label: 'الاسم' },
  { key: 'warehouseType', label: 'النوع' },
  { key: 'category', label: 'الفئة' },
  { key: 'address', label: 'العنوان' },
];
const KEEPERS_COLUMN: TableColumn = { key: 'keepers', label: 'أمناء المخزن' };
const STATUS_COLUMN: TableColumn = { key: 'isActive', label: 'الحالة' };

const WAREHOUSE_TYPE_LABELS: Record<WarehouseType, string> = {
  Main: 'رئيسي',
  Branch: 'فرع',
  ColdStorage: 'تبريد',
  Other: 'أخرى',
};

const WAREHOUSE_TYPE_OPTIONS: readonly FieldOption[] = (Object.keys(WAREHOUSE_TYPE_LABELS) as WarehouseType[]).map((value) => ({
  value,
  label: WAREHOUSE_TYPE_LABELS[value],
}));

interface CreateFormModel {
  code: string;
  nameAr: string;
  warehouseType: WarehouseType;
  categoryId: string;
  address: string;
  notes: string;
}

const EMPTY_FORM: CreateFormModel = { code: '', nameAr: '', warehouseType: 'Main', categoryId: '', address: '', notes: '' };


/** M1 — `/inventory/warehouses` (prototype `vWhs`). The "أمناء المخزن" column needs employee
 * names per warehouse, which the list endpoint doesn't return (only the drawer's own
 * `GET /{id}/keepers` does) — resolved here with one `keepers()` call per row, debounced by the
 * browser's own request handling; acceptable at this list's size (warehouses are a short list). */
@Component({
  selector: 'app-warehouses-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsTable, AmsCellTemplateDirective, WarehouseDrawer],
  templateUrl: './warehouses-list.html',
  styleUrl: './warehouses-list.scss',
})
export class WarehousesListPage {
  private readonly api = inject(WarehousesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly InventoryPermissions = InventoryPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  /** M9 F8/R13: the "أمناء المخزن" column (and the per-row fetch it drives, below) only for a
   * caller who holds `AssignKeeper` — `GET /{id}/keepers` itself requires it server-side, so every
   * row's fetch 403'd for anyone else and rendered as a permanent "…". */
  protected readonly columns = computed<readonly TableColumn[]>(() =>
    this.permissions.has(InventoryPermissions.Warehouses.AssignKeeper) ? [...BASE_COLUMNS, KEEPERS_COLUMN, STATUS_COLUMN] : [...BASE_COLUMNS, STATUS_COLUMN],
  );
  protected readonly drawer = drawerParam();
  protected readonly warehouseTypeLabels = WAREHOUSE_TYPE_LABELS;
  protected readonly warehouseTypeOptions = WAREHOUSE_TYPE_OPTIONS;

  protected readonly includeInactive = signal(false);
  /** D12: '' = the main stock (the API's default `kind=Main`), 'all' = every warehouse, else one category. */
  protected readonly categoryFilter = signal('');

  protected readonly categories = safeHttpResource<readonly WarehouseCategorySummary[]>(
    () => '/api/inventory/warehouse-categories?includeInactive=true',
  );
  protected readonly filterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'المخزون الرئيسي' },
    { value: 'all', label: 'كل المخازن' },
    ...(this.categories.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  ]);
  /** D12: the categories a new warehouse can take (active ones); the general one first. */
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() =>
    (this.categories.value() ?? []).filter((c) => c.isActive).map((c) => ({ value: c.id, label: c.nameAr })),
  );
  private readonly generalCategoryId = computed(() => (this.categories.value() ?? []).find((c) => c.isGeneral)?.id ?? '');

  protected readonly warehouses = safeHttpResource<readonly WarehouseSummary[]>(() => {
    const filter = this.categoryFilter();
    const params: Record<string, string | boolean> = { includeInactive: this.includeInactive() };
    if (filter === 'all') params['kind'] = 'All';
    else if (filter) params['categoryId'] = filter;
    return { url: '/api/inventory/warehouses', params };
  });
  protected readonly items = computed(() => this.warehouses.value() ?? []);

  /** Always `includeInactive: true` — the source for `WarehouseDrawer`'s `warehouse` input, same
   * reasoning as `ProductsListPage.allProducts`. */
  protected readonly allWarehouses = safeHttpResource<readonly WarehouseSummary[]>(() => '/api/inventory/warehouses?includeInactive=true&kind=All');
  protected readonly openWarehouse = computed(() => (this.allWarehouses.value() ?? []).find((w) => w.id === this.drawer.id()) ?? null);

  /** `warehouseId -> "name, name"` — populated by the `effect()` below, never written from
   * `cellText`/`keeperNamesFor` themselves. Angular signals forbid writing to a signal while a
   * template is being rendered (NG0600) — the original version of this tried to kick off each
   * row's fetch (and mark it "loading") from inside `cellText`, which is called *during* the
   * table's own render pass, and reliably threw NG0600 the moment more than one row needed a
   * lookup. An `effect()` runs as its own separate reactive job, outside any template render, so
   * it can freely write the cache once each fetch's `.then()` resolves (already async, so it was
   * never the write itself doing the writing mid-render — it was the synchronous "mark as loading"
   * write that ran inline with the read). */
  private readonly keeperNamesCache = signal<ReadonlyMap<string, string>>(new Map());
  private readonly requestedKeeperIds = new Set<string>();

  protected readonly rowId = (row: WarehouseSummary) => row.id;
  protected readonly cellText = (row: WarehouseSummary, key: string): string => {
    switch (key) {
      case 'code':
        return row.code;
      case 'nameAr':
        return row.nameAr;
      case 'warehouseType':
        return WAREHOUSE_TYPE_LABELS[row.warehouseType as WarehouseType] ?? row.warehouseType;
      case 'category':
        return row.categoryNameAr ?? '—';
      case 'address':
        return row.address ?? '—';
      case 'keepers':
        return this.keeperNamesCache().get(row.id) ?? '…';
      case 'isActive':
        return row.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

  constructor() {
    effect(() => {
      if (!this.permissions.has(InventoryPermissions.Warehouses.AssignKeeper)) return;
      for (const row of this.items()) {
        if (this.requestedKeeperIds.has(row.id)) continue;
        this.requestedKeeperIds.add(row.id);
        firstValueFrom(this.api.keepers(row.id)).then(
          (keepers) => {
            const text = keepers.length ? keepers.map((k) => k.fullNameAr).join('، ') : 'لا يوجد';
            this.keeperNamesCache.update((current) => new Map(current).set(row.id, text));
          },
          () => this.keeperNamesCache.update((current) => new Map(current).set(row.id, '—')),
        );
      }
    });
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
      this.createForm.set(EMPTY_FORM);
      this.warehouses.reload();
      this.allWarehouses.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onWarehouseSaved(): void {
    this.warehouses.reload();
    this.allWarehouses.reload();
    this.keeperNamesCache.set(new Map());
    this.requestedKeeperIds.clear();
    this.referenceStore.invalidateAll();
  }
}
