import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, output, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { recordPageLink } from '@core/nav/record-pages';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import {
  BeneficiariesPermissions,
  FinancePermissions,
  InventoryPermissions,
  SuppliersPermissions,
} from '@core/permissions/permissions';
import type { DocumentSummary } from '@data/inventory/models/document.model';
import { totalCount } from '@util/server-paging';
import { SupplierProductsApiService } from '@data/suppliers/supplier-products-api.service';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import type {
  SupplierProductItem,
  SupplierSummary,
  SupplierType,
  UpdateSupplierRequest,
} from '@data/suppliers/models/supplier.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { SupplierMoney } from './supplier-money';
import { SupplierSponsorships } from './supplier-sponsorships';
import { AmsDate } from '@ui/date/date';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';

const TABS: readonly DrawerTab[] = [
  { id: 'info', label: 'البيانات' },
  { id: 'cat', label: 'أصناف الكتالوج' },
];
/** D5: «الاستلامات» — the latest receipts from this supplier (INV3: purchase receipts, `Inventory.StockEntries.View`). */
const RECEIPTS_TAB: DrawerTab = { id: 'rcv', label: 'الاستلامات' };
/** W10: «الكفالات» (+ «إعدادات الكافل») — a donor only, and only with `Beneficiaries.Sponsorships.View`. */
const SPONSORSHIPS_TAB: DrawerTab = { id: 'spn', label: 'الكفالات' };

/** What was paid to the supplier and what came from them, `Finance.Transactions.View`. */
const MONEY_TAB: DrawerTab = { id: 'fin', label: 'المستندات المالية' };

const SUPPLIER_TYPE_INFO: Record<
  SupplierType,
  { readonly variant: PillVariant; readonly label: string }
> = {
  Vendor: { variant: 'accent', label: 'مورد' },
  DonorOrganisation: { variant: 'success', label: 'متبرع مؤسسي' },
  DonorIndividual: { variant: 'success', label: 'متبرع فرد' },
  Government: { variant: 'info', label: 'جهة حكومية' },
  Other: { variant: 'archived', label: 'أخرى' },
};


interface InfoFormModel {
  nameAr: string;
  supplierType: string;
  phone: string;
  email: string;
  address: string;
  contactPerson: string;
  taxNumber: string;
  notes: string;
}

/** M2 — the supplier drawer (prototype `su`/`sup` kind). No `GET /api/suppliers/{id}` exists, so
 * `supplier` is a required input from the list page's own already-loaded row (M1's
 * duplicate-fetch-staleness lesson) rather than a second fetch here. */
@Component({
  selector: 'app-supplier-drawer',
  imports: [AmsDate, RouterLink, AmsButton, AmsDrawer, AmsField, AmsPill, SupplierMoney, SupplierSponsorships],
  templateUrl: './supplier-drawer.html',
  styleUrl: './supplier-drawer.scss',
})
export class SupplierDrawer {
  private readonly api = inject(SuppliersApiService);
  private readonly catalogueApi = inject(SupplierProductsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it - the same list tab guard as its route (R2, SFW-FIX-4). */
  protected readonly pageLink = computed(() => recordPageLink('supplier', this.supplierId(), (p) => this.permissions.has(p)));
  protected readonly SuppliersPermissions = SuppliersPermissions;
  protected readonly referenceStore = inject(ReferenceStore);
  /** PNK: the type select reads the type table (active types, plus the supplier's own one if it was deactivated);
   * the value is the type's code, which the API resolves. */
  private readonly typeRows = safeRxResource({ stream: () => this.api.types(true) });
  protected readonly supplierTypeOptions = computed<readonly FieldOption[]>(() => {
    const current = this.supplier()?.supplierType;
    return [...(this.typeRows.value() ?? [])]
      .filter((t) => t.isActive || t.code === current)
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((t) => ({ value: t.code, label: t.nameAr }));
  });

  readonly supplierId = input.required<string | null>();
  readonly supplier = input.required<SupplierSummary | null>();
  readonly closed = output<void>();
  readonly saved = output<void>();

  protected readonly canSeeSponsorships = computed(
    () =>
      this.permissions.has(BeneficiariesPermissions.Sponsorships.View) &&
      !!this.supplier() &&
      this.supplier()?.supplierType !== 'Vendor',
  );
  /** INV3-W5: the supplier's receipts are V3 purchase receipts (`/purchase-receipts?supplierId=`, `Inventory.StockEntries.View`;
   * the list narrows to the caller's warehouses); «+ وارد» opens a new receipt with the supplier (Purchase for a vendor,
   * Donation otherwise). */
  protected readonly canSeeReceipts = computed(() =>
    this.permissions.has(InventoryPermissions.StockEntries.View),
  );
  protected readonly canCreateReceipt = computed(() =>
    this.permissions.has(InventoryPermissions.StockEntries.Create),
  );
  protected readonly canSeeMoney = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  protected readonly tabs = computed<readonly DrawerTab[]>(() => [
    ...TABS,
    ...(this.canSeeReceipts() ? [RECEIPTS_TAB] : []),
    ...(this.canSeeMoney() ? [MONEY_TAB] : []),
    ...(this.canSeeSponsorships() ? [SPONSORSHIPS_TAB] : []),
  ]);

  protected readonly receipts = safeHttpResource<readonly DocumentSummary[]>(() => {
    const id = this.supplierId();
    return this.activeTabId() === 'rcv' && id && this.canSeeReceipts()
      ? {
          url: '/api/inventory/purchase-receipts',
          params: { supplierId: id, page: '0', pageSize: '10' },
        }
      : undefined;
  });
  protected readonly recentReceipts = computed(() =>
    this.receipts.hasValue() ? this.receipts.value() : [],
  );
  protected readonly receiptsTotal = computed(() =>
    totalCount(this.receipts.headers(), this.recentReceipts().length),
  );
  protected readonly newReceiptQuery = computed(() => {
    const d = this.supplier();
    return d
      ? {
          type: 'PurchaseReceipt',
          receiptKind: d.supplierType === 'Vendor' ? 'Purchase' : 'Donation',
          supplierId: d.id,
        }
      : {};
  });
  /** A document's status pill - the document pages' words (the shared `STATUS_MAP` reads «Submitted» as a kitchen request's). */
  protected statusPill(status: string): { readonly variant: PillVariant; readonly label: string } {
    switch (status) {
      case 'Submitted':
        return { variant: 'success', label: enumLabel('stockDocStatus', status) };
      case 'Cancelled':
        return { variant: 'danger', label: enumLabel('stockDocStatus', status) };
      case 'InTransit':
        return { variant: 'warning', label: enumLabel('stockDocStatus', status) };
      default:
        return { variant: 'archived', label: enumLabel('stockDocStatus', 'Draft') };
    }
  }
  protected readonly activeTabId = signal('info');

  protected supplierTypeLabel(type: string): string {
    const d = this.supplier();
    if (d?.supplierType === type && d.supplierTypeNameAr) return d.supplierTypeNameAr;
    return SUPPLIER_TYPE_INFO[type as SupplierType]?.label ?? enumLabel('supplierType', type);
  }

  protected supplierTypeVariant(type: string): PillVariant {
    return SUPPLIER_TYPE_INFO[type as SupplierType]?.variant ?? 'neutral';
  }

  // ─── info tab ─────────────────────────────────────────────────────────────────────────────
  protected readonly editingInfo = signal(false);
  protected readonly infoForm = signal<InfoFormModel>({
    nameAr: '',
    supplierType: 'Vendor',
    phone: '',
    email: '',
    address: '',
    contactPerson: '',
    taxNumber: '',
    notes: '',
  });
  protected readonly savingInfo = signal(false);
  protected readonly infoError = signal<string | null>(null);
  protected readonly togglingActive = signal(false);

  protected startEditInfo(): void {
    const d = this.supplier();
    if (!d) return;
    this.infoForm.set({
      nameAr: d.nameAr,
      supplierType: d.supplierType,
      phone: d.phone ?? '',
      email: d.email ?? '',
      address: d.address ?? '',
      contactPerson: d.contactPerson ?? '',
      taxNumber: d.taxNumber ?? '',
      notes: d.notes ?? '',
    });
    this.infoError.set(null);
    this.editingInfo.set(true);
  }

  protected updateInfoField<K extends keyof InfoFormModel>(key: K, value: InfoFormModel[K]): void {
    this.infoForm.set({ ...this.infoForm(), [key]: value });
  }

  protected async saveInfo(): Promise<void> {
    const id = this.supplierId();
    if (!id) return;
    const f = this.infoForm();
    if (!f.nameAr.trim()) {
      this.infoError.set('الاسم بالعربية مطلوب.');
      return;
    }
    const request: UpdateSupplierRequest = {
      nameAr: f.nameAr.trim(),
      supplierType: f.supplierType,
      phone: f.phone.trim() || null,
      email: f.email.trim() || null,
      address: f.address.trim() || null,
      contactPerson: f.contactPerson.trim() || null,
      taxNumber: f.taxNumber.trim() || null,
      notes: f.notes.trim() || null,
    };
    this.savingInfo.set(true);
    this.infoError.set(null);
    try {
      await firstValueFrom(this.api.update(id, request));
      this.toast.show('تم الحفظ.', 'success');
      this.editingInfo.set(false);
      this.saved.emit();
    } catch (error: unknown) {
      this.infoError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
    } finally {
      this.savingInfo.set(false);
    }
  }

  protected async toggleActive(): Promise<void> {
    const id = this.supplierId();
    const d = this.supplier();
    if (!id || !d) return;
    this.togglingActive.set(true);
    try {
      await firstValueFrom(this.api.setActive(id, !d.isActive));
      this.toast.show(d.isActive ? 'تم الإيقاف.' : 'تم التفعيل.', 'success');
      this.saved.emit();
    } catch (error: unknown) {
      this.toast.show(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
        'danger',
      );
    } finally {
      this.togglingActive.set(false);
    }
  }

  // ─── catalogue tab ────────────────────────────────────────────────────────────────────────
  protected readonly catalogue = safeHttpResource<readonly SupplierProductItem[]>(() => {
    const id = this.supplierId();
    return id && this.activeTabId() === 'cat' ? `/api/suppliers/${id}/products` : undefined;
  });

  protected productName(productId: string): string {
    return this.referenceStore.items().get(productId)?.nameAr ?? '—';
  }

  protected readonly unlinkingId = signal<string | null>(null);
  protected readonly catalogueError = signal<string | null>(null);

  protected readonly productOptions = () =>
    [...this.referenceStore.activeItems().values()].map((p) => ({ value: p.id, label: p.nameAr }));

  protected readonly showLinkForm = signal(false);
  protected readonly linkProductId = signal('');
  protected readonly linkSku = signal('');
  protected readonly linking = signal(false);

  protected openLinkForm(): void {
    this.linkProductId.set(this.productOptions()[0]?.value ?? '');
    this.linkSku.set('');
    this.catalogueError.set(null);
    this.showLinkForm.set(true);
  }

  protected async submitLink(): Promise<void> {
    const supplierId = this.supplierId();
    // Falls back to whatever the select currently shows as its first option — `linkProductId` is
    // only seeded once, when the form opens, and `ReferenceStore.activeItems()` may still have
    // been empty (loading) at that exact moment (the same "select shows a value before the bound
    // model catches up" gap M1's product-create form hit). Reading the live options here instead
    // of trusting the stale seed keeps the two in sync regardless of that timing.
    const productId = this.linkProductId() || this.productOptions()[0]?.value;
    if (!supplierId || !productId) return;
    this.linking.set(true);
    this.catalogueError.set(null);
    try {
      await firstValueFrom(
        this.catalogueApi.link({
          supplierId,
          productId,
          supplierSku: this.linkSku().trim() || null,
        }),
      );
      this.toast.show('تم ربط الصنف.', 'success');
      this.showLinkForm.set(false);
      this.catalogue.reload();
    } catch (error: unknown) {
      this.catalogueError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
    } finally {
      this.linking.set(false);
    }
  }

  protected readonly settingPreferredId = signal<string | null>(null);

  protected async setPreferred(item: SupplierProductItem): Promise<void> {
    this.settingPreferredId.set(item.id);
    this.catalogueError.set(null);
    try {
      await firstValueFrom(this.catalogueApi.setPreferred(item.id));
      this.toast.show('تم تعيين المورد المفضّل.', 'success');
      this.catalogue.reload();
    } catch (error: unknown) {
      this.catalogueError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
    } finally {
      this.settingPreferredId.set(null);
    }
  }

  protected async unlink(item: SupplierProductItem): Promise<void> {
    this.unlinkingId.set(item.id);
    this.catalogueError.set(null);
    try {
      await firstValueFrom(this.catalogueApi.unlink(item.id));
      this.toast.show('تم فك الربط.', 'success');
      this.catalogue.reload();
    } catch (error: unknown) {
      this.catalogueError.set(
        error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.',
      );
    } finally {
      this.unlinkingId.set(null);
    }
  }

  protected onClose(): void {
    this.activeTabId.set('info');
    this.editingInfo.set(false);
    this.showLinkForm.set(false);
    this.closed.emit();
  }
}
