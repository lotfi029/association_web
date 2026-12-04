import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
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
import { AmsField } from '@ui/field/field';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { SupplierDrawer } from '../drawer/supplier-drawer';
import { safeHttpResource } from '@util/safe-resource';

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

  protected readonly includeInactive = signal(false);

  /** FIX-S2: the page is «الموردون» — vendors only (`supplierType=Vendor`); donors and sponsors live on «الكفلاء
   * والمتبرعون» (`/sponsors`), and a non-vendor opened here by id (an old link, a search hit) is sent to its sponsor page. */
  protected readonly suppliers = safeHttpResource<readonly SupplierSummary[]>(() => ({
    url: '/api/suppliers',
    params: { includeInactive: this.includeInactive(), supplierType: 'Vendor' },
  }));
  protected readonly items = computed(() => this.suppliers.value() ?? []);

  /** UIA-P: the API answers the whole list, so it pages here (search and filters first) — server paging later. */
  protected readonly paging = new PagingQuery(() => [this.includeInactive()], { total: (): number => this.items().length });
  protected readonly pageRows = computed(() => clientPage(this.items(), this.paging.page(), this.paging.pageSize()));
  /** The drawer's supplier: from the list already read; RVF - a second read (inactive included) only when the opened
   *  supplier is not in it (an inactive one while «غير النشطين» is off). */
  private readonly openInList = computed(() => this.items().find((s) => s.id === this.drawer.id()) ?? null);
  protected readonly allSuppliers = safeHttpResource<readonly SupplierSummary[]>(() =>
    this.drawer.id() && !this.openInList() && !this.suppliers.isLoading() ? '/api/suppliers?includeInactive=true' : undefined);
  protected readonly openSupplier = computed(
    () => this.openInList() ?? (this.allSuppliers.value() ?? []).find((s) => s.id === this.drawer.id()) ?? null);

  private readonly router = inject(Router);

  constructor() {
    // FIX-S2: a donor / sponsor id opened on the vendors page goes to its own page under «الكفلاء والمتبرعون».
    effect(() => {
      const s = this.openSupplier();
      if (s && s.supplierType !== 'Vendor') {
        void this.router.navigate(['/sponsors', s.id], { replaceUrl: true });
      }
    });
  }

  protected readonly rowId = (row: SupplierSummary) => row.id;
  protected readonly cellText = (row: SupplierSummary, key: string): string => {
    switch (key) {
      case 'name':
        return row.nameAr;
      case 'supplierType':
        return row.supplierTypeNameAr || SUPPLIER_TYPE_INFO[row.supplierType as SupplierType]?.label || enumLabel('supplierType', row.supplierType);
      case 'phone':
        return row.phone ?? '—';
      case 'contactPerson':
        return row.contactPerson ?? '—';
      case 'catalogueCount':
        return row.catalogueCount == null ? '—' : String(row.catalogueCount); // RVF: counted by the list read (was one read per row)
      case 'isActive':
        return row.isActive ? 'نشط' : 'غير نشط';
      default:
        return '';
    }
  };

  protected typeVariant(row: SupplierSummary): PillVariant {
    return SUPPLIER_TYPE_INFO[row.supplierType as SupplierType]?.variant ?? 'neutral';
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
    // M9 F17: a supplier name/status change must invalidate `ReferenceStore`'s own cache too — it
    // has no way to know a write happened here otherwise.
    this.referenceStore.invalidateAll();
  }
}
