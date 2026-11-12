import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SuppliersPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import type { CreateSupplierCommand, SupplierSummary, SupplierType } from '@data/suppliers/models/supplier.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { SupplierDrawer } from '../drawer/supplier-drawer';

const BASE_COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'الاسم' },
  { key: 'supplierType', label: 'النوع' },
  { key: 'phone', label: 'الهاتف' },
  { key: 'contactPerson', label: 'مسؤول التواصل' },
];
const CATALOGUE_COUNT_COLUMN: TableColumn = { key: 'catalogueCount', label: '#أصناف الكتالوج', numeric: true };
const STATUS_COLUMN: TableColumn = { key: 'isActive', label: 'الحالة' };

/** Prototype `SUPT` map (`design/association-prototype.html`, search that exact string), ported
 * verbatim: variant + Arabic label per `SupplierType`. */
const SUPPLIER_TYPE_INFO: Record<SupplierType, { readonly variant: PillVariant; readonly label: string }> = {
  Vendor: { variant: 'accent', label: 'مورد' },
  DonorOrganisation: { variant: 'success', label: 'متبرع مؤسسي' },
  DonorIndividual: { variant: 'success', label: 'متبرع فرد' },
  Government: { variant: 'info', label: 'جهة حكومية' },
  Other: { variant: 'archived', label: 'أخرى' },
};

const SUPPLIER_TYPE_OPTIONS: readonly FieldOption[] = (Object.keys(SUPPLIER_TYPE_INFO) as SupplierType[]).map((value) => ({
  value,
  label: SUPPLIER_TYPE_INFO[value].label,
}));

interface CreateFormModel {
  nameAr: string;
  supplierType: SupplierType;
  phone: string;
  email: string;
  contactPerson: string;
}

const EMPTY_FORM: CreateFormModel = {
  nameAr: '',
  supplierType: 'Vendor',
  phone: '',
  email: '',
  contactPerson: '',
};

/** M2 — `/suppliers/list` (prototype `vSups`). "لا توجد قراءة لمورد منفرد؛ التفاصيل من سطر القائمة
 * + أصنافه" — there's no `GET /api/suppliers/{id}` (confirmed against the real endpoints), so the
 * drawer reads the row this list already has (same `product`/`warehouse`-input pattern M1 settled
 * on after finding the duplicate-fetch staleness bug), plus its own catalogue fetch for the
 * second tab. */
@Component({
  selector: 'app-suppliers-list-page',
  imports: [AmsQuickCreate, AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsPagedTable, AmsCellTemplateDirective, SupplierDrawer],
  templateUrl: './suppliers-list.html',
  styleUrl: './suppliers-list.scss',
})
export class SuppliersListPage {
  private readonly api = inject(SuppliersApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly SuppliersPermissions = SuppliersPermissions;
  /** M9 F8/R13: the "#أصناف الكتالوج" column (and the per-row fetch below) only for a caller who
   * holds `SupplierProducts.View` — see `WarehousesListPage`'s identical comment. */
  protected readonly columns = computed<readonly TableColumn[]>(() =>
    this.permissions.has(SuppliersPermissions.SupplierProducts.View)
      ? [...BASE_COLUMNS, CATALOGUE_COUNT_COLUMN, STATUS_COLUMN]
      : [...BASE_COLUMNS, STATUS_COLUMN],
  );
  protected readonly drawer = drawerParam();
  protected readonly supplierTypeOptions = SUPPLIER_TYPE_OPTIONS;

  protected readonly includeInactive = signal(false);

  protected readonly suppliers = httpResource<readonly SupplierSummary[]>(() => ({
    url: '/api/suppliers',
    params: { includeInactive: this.includeInactive() },
  }));
  protected readonly items = computed(() => this.suppliers.value() ?? []);

  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(() => [this.includeInactive()], { total: (): number => this.items().length });
  protected readonly pageRows = computed(() => clientPage(this.items(), this.paging.page(), this.paging.pageSize()));
  /** Always `includeInactive: true` — the source for `SupplierDrawer`'s `supplier` input. */
  protected readonly allSuppliers = httpResource<readonly SupplierSummary[]>(() => '/api/suppliers?includeInactive=true');
  protected readonly openSupplier = computed(() => (this.allSuppliers.value() ?? []).find((s) => s.id === this.drawer.id()) ?? null);

  /** `supplierId -> catalogue item count`, populated by the effect below — never written from
   * `cellText` itself (the M1 NG0600 lesson: a template-render-time signal write throws). */
  private readonly catalogueCountCache = signal<ReadonlyMap<string, number>>(new Map());
  private readonly requestedCatalogueIds = new Set<string>();

  protected readonly rowId = (row: SupplierSummary) => row.id;
  protected readonly cellText = (row: SupplierSummary, key: string): string => {
    switch (key) {
      case 'name':
        return row.nameAr;
      case 'supplierType':
        return SUPPLIER_TYPE_INFO[row.supplierType as SupplierType]?.label ?? enumLabel('supplierType', row.supplierType);
      case 'phone':
        return row.phone ?? '—';
      case 'contactPerson':
        return row.contactPerson ?? '—';
      case 'catalogueCount':
        return String(this.catalogueCountCache().get(row.id) ?? '…');
      case 'isActive':
        return row.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

  protected typeVariant(row: SupplierSummary): PillVariant {
    return SUPPLIER_TYPE_INFO[row.supplierType as SupplierType]?.variant ?? 'accent';
  }

  constructor() {
    effect(() => {
      if (!this.permissions.has(SuppliersPermissions.SupplierProducts.View)) return;
      for (const row of this.items()) {
        if (this.requestedCatalogueIds.has(row.id)) continue;
        this.requestedCatalogueIds.add(row.id);
        firstValueFrom(this.api.products(row.id)).then(
          (products) => this.catalogueCountCache.update((current) => new Map(current).set(row.id, products.length)),
          () => this.catalogueCountCache.update((current) => new Map(current).set(row.id, 0)),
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
      this.createError.set('الاسم بالعربية مطلوب.');
      return;
    }
    const command: CreateSupplierCommand = {
      nameAr: f.nameAr.trim(),
      supplierType: f.supplierType,
      phone: f.phone.trim() || null,
      email: f.email.trim() || null,
      contactPerson: f.contactPerson.trim() || null,
    };
    this.creating.set(true);
    this.createError.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(command));
      this.toast.show('تمت الإضافة.', 'success');
      this.showCreateForm.set(false);
      this.createForm.set(EMPTY_FORM);
      this.suppliers.reload();
      this.allSuppliers.reload();
      this.referenceStore.invalidateAll();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.creating.set(false);
    }
  }

  protected onSupplierSaved(): void {
    this.suppliers.reload();
    this.allSuppliers.reload();
    this.catalogueCountCache.set(new Map());
    this.requestedCatalogueIds.clear();
    // M9 F17: a supplier name/status change must invalidate `ReferenceStore`'s own cache too — it
    // has no way to know a write happened here otherwise.
    this.referenceStore.invalidateAll();
  }
}
