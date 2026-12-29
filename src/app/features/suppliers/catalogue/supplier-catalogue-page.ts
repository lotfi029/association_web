import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { SupplierProductsApiService } from '@data/suppliers/supplier-products-api.service';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import type { SupplierProductItem, SupplierSummary } from '@data/suppliers/models/supplier.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { safeHttpResource } from '@util/safe-resource';

interface ProductCatalogueGroup {
  readonly productId: string;
  readonly productName: string;
  readonly items: readonly SupplierProductItem[];
}

/** How many picker options to render at once — the product list is a whole-list cache, so the
 * filter runs client-side and only the first matches are offered (type more to narrow). */
const MAX_OPTIONS = 50;

/** `LinkSupplierProductValidator` (`Suppliers.Application/Features/LinkSupplierProduct.cs`). */
const SKU_MAX = 50;
const NOTES_MAX = 500;

/**
 * M2 + M9.5 G11 — `/suppliers/catalogue` (prototype `vCatalog`, «الكتالوج حسب الصنف»): "من يورّد كل
 * صنف، ومن المورد المفضّل". Two views on one page:
 *
 * 1. **A chosen product** (the product picker, fed from `ReferenceStore.activeItems()`, which
 *    needs `Inventory.Products.View`): `GET /api/supplier-products/by-product/{productId}`
 *    (`Inventory.SupplierProducts.View`) lists its suppliers; link a supplier
 *    (`POST /api/supplier-products`, `Inventory.SupplierProducts.Link`), set one preferred
 *    (`PUT /api/supplier-products/{id}/preferred`, `…SetPreferred` — the server clears any other
 *    preferred link for the same product) and unlink after a confirmation
 *    (`DELETE /api/supplier-products/{id}`, `…Unlink` — a soft deactivate server-side per BR-007,
 *    see `UnlinkSupplierProduct.cs`). Every write reloads the list (`onSaved`). All routes and
 *    permissions read from `Suppliers.Infrastructure/Endpoints/SupplierEndpoints.cs`.
 * 2. **No product chosen**: the M2 overview — there is no "list every link" endpoint, so it
 *    composes `GET /api/suppliers/{id}/products` across every supplier (`GET /api/suppliers`,
 *    `Inventory.Suppliers.View` — the route's `canMatch` requires both) and groups by product;
 *    each group's «إدارة» picks that product. Marked stale by any write, refetched on return.
 *
 * Every button and every call is gated on the exact permission the endpoint requires, so no
 * action ever 403s. Names always resolve through `ReferenceStore` — never shown as a GUID.
 *
 * association_docs#234: no page opens it now («حسب الصنف» left the menu, and its address opens the items). The supplier's
 * window links, unlinks and sets the preferred one; by item, that comes with the item's «الموردون» (association_docs#235).
 */
@Component({
  selector: 'app-supplier-catalogue-page',
  imports: [AmsButton, AmsCard, AmsEntityPicker, AmsField, AmsPill],
  templateUrl: './supplier-catalogue-page.html',
  styleUrl: './supplier-catalogue-page.scss',
})
export class SupplierCataloguePage {
  private readonly suppliersApi = inject(SuppliersApiService);
  private readonly catalogueApi = inject(SupplierProductsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly money = money;

  protected readonly canView = computed(() => this.permissions.has(SuppliersPermissions.SupplierProducts.View));
  protected readonly canPickProduct = computed(() => this.permissions.has(InventoryPermissions.Products.View));
  protected readonly canLink = computed(() => this.permissions.has(SuppliersPermissions.SupplierProducts.Link));
  protected readonly canUnlink = computed(() => this.permissions.has(SuppliersPermissions.SupplierProducts.Unlink));
  protected readonly canSetPreferred = computed(() => this.permissions.has(SuppliersPermissions.SupplierProducts.SetPreferred));
  private readonly canListSuppliers = computed(() => this.permissions.has(SuppliersPermissions.Suppliers.View));

  // ─── product picker ─────────────────────────────────────────────────────────────────────────
  protected readonly productId = signal<string | null>(null);
  private readonly productQuery = signal('');

  protected readonly productOptions = computed<readonly EntityPickerOption[]>(() => {
    const query = this.productQuery().trim();
    return [...this.referenceStore.activeItems().values()]
      .filter((p) => !query || p.nameAr.includes(query))
      .sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'))
      .slice(0, MAX_OPTIONS)
      .map((p) => ({ id: p.id, label: p.unitNameAr ? `${p.nameAr} — ${p.unitNameAr}` : p.nameAr }));
  });

  protected readonly productLabel = computed(() => {
    const id = this.productId();
    return id ? (this.referenceStore.items().get(id)?.nameAr ?? '—') : null;
  });

  protected pickProduct(id: string | null): void {
    this.productId.set(id);
    this.productQuery.set('');
    this.closeLinkForm();
    this.confirmingUnlinkId.set(null);
    this.catalogueError.set(null);
    if (id === null && this.overviewStale) this.refreshOverview();
  }

  protected onProductSearch(text: string): void {
    this.productQuery.set(text);
  }

  // ─── the chosen product's suppliers ─────────────────────────────────────────────────────────
  protected readonly links = safeHttpResource<readonly SupplierProductItem[]>(() => {
    const id = this.productId();
    return id && this.canView() ? `/api/supplier-products/by-product/${id}` : undefined;
  });

  /** Preferred first, then by supplier name. */
  protected readonly sortedLinks = computed<readonly SupplierProductItem[]>(() =>
    [...(this.links.value() ?? [])].sort(
      (a, b) => Number(b.isPreferred) - Number(a.isPreferred) || this.supplierName(a.supplierId).localeCompare(this.supplierName(b.supplierId), 'ar'),
    ),
  );

  protected readonly catalogueError = signal<string | null>(null);

  // ─── overview (no product chosen) ───────────────────────────────────────────────────────────
  protected readonly suppliers = safeHttpResource<readonly SupplierSummary[]>(() =>
    this.canListSuppliers() && this.canView() ? { url: '/api/suppliers', params: { includeInactive: true } } : undefined,
  );

  private readonly overviewItems = signal<readonly SupplierProductItem[]>([]);
  protected readonly loadingOverview = signal(true);
  private overviewRun = 0;
  private overviewStale = false;

  protected readonly groups = computed<readonly ProductCatalogueGroup[]>(() => {
    const byProduct = new Map<string, SupplierProductItem[]>();
    for (const item of this.overviewItems()) {
      const list = byProduct.get(item.productId) ?? [];
      list.push(item);
      byProduct.set(item.productId, list);
    }
    const products = this.referenceStore.items();
    return [...byProduct.entries()]
      .map(([productId, items]) => ({
        productId,
        productName: products.get(productId)?.nameAr ?? '—',
        items: items.sort((a, b) => Number(b.isPreferred) - Number(a.isPreferred)),
      }))
      .sort((a, b) => a.productName.localeCompare(b.productName, 'ar'));
  });

  constructor() {
    effect(() => {
      const suppliers = this.suppliers.value();
      if (suppliers) untracked(() => void this.loadOverview(suppliers));
    });
    effect(() => {
      if (this.suppliers.error()) untracked(() => this.loadingOverview.set(false));
    });
  }

  private async loadOverview(suppliers: readonly SupplierSummary[]): Promise<void> {
    const run = ++this.overviewRun;
    this.overviewStale = false;
    this.loadingOverview.set(true);
    const results = await Promise.all(
      suppliers.map(async (s) => {
        try {
          return await firstValueFrom(this.suppliersApi.products(s.id));
        } catch {
          return [] as readonly SupplierProductItem[];
        }
      }),
    );
    if (run !== this.overviewRun) return;
    this.overviewItems.set(results.flat());
    this.loadingOverview.set(false);
  }

  private refreshOverview(): void {
    const suppliers = this.suppliers.value();
    if (suppliers) void this.loadOverview(suppliers);
  }

  /** Every successful write: the chosen product's list reloads; the overview refetches when shown. */
  private onSaved(): void {
    this.links.reload();
    this.overviewStale = true;
  }

  // ─── names ──────────────────────────────────────────────────────────────────────────────────
  protected supplierName(supplierId: string): string {
    return (
      this.referenceStore.suppliers().get(supplierId)?.nameAr ?? this.suppliers.value()?.find((s) => s.id === supplierId)?.nameAr ?? '—'
    );
  }

  protected supplierInactive(supplierId: string): boolean {
    const row = this.referenceStore.suppliers().get(supplierId) ?? this.suppliers.value()?.find((s) => s.id === supplierId);
    return row ? !row.isActive : false;
  }

  protected meta(item: SupplierProductItem): string {
    const parts: string[] = [];
    if (item.supplierSku) parts.push(`كود المورد ${item.supplierSku}`);
    if (item.lastKnownUnitValue !== null) parts.push(`آخر قيمة ${money(item.lastKnownUnitValue)}`);
    if (item.notes) parts.push(item.notes);
    return parts.join(' · ');
  }

  // ─── link ───────────────────────────────────────────────────────────────────────────────────
  protected readonly showLinkForm = signal(false);
  protected readonly linkSupplierId = signal<string | null>(null);
  private readonly supplierQuery = signal('');
  protected readonly linkSku = signal('');
  protected readonly linkValue = signal<number | null>(null);
  protected readonly linkNotes = signal('');
  protected readonly linking = signal(false);

  /** Active suppliers only; one already linked to this product is shown but disabled (the server
   * would answer `SupplierProduct.AlreadyLinked`). */
  protected readonly supplierOptions = computed<readonly EntityPickerOption[]>(() => {
    const query = this.supplierQuery().trim();
    const linked = new Set((this.links.value() ?? []).map((l) => l.supplierId));
    return [...this.referenceStore.activeSuppliers().values()]
      .filter((s) => !query || s.nameAr.includes(query))
      .sort((a, b) => a.nameAr.localeCompare(b.nameAr, 'ar'))
      .slice(0, MAX_OPTIONS)
      .map((s) => ({ id: s.id, label: linked.has(s.id) ? `${s.nameAr} — مرتبط بالفعل` : s.nameAr, disabled: linked.has(s.id) }));
  });

  protected readonly linkSupplierLabel = computed(() => {
    const id = this.linkSupplierId();
    return id ? this.supplierName(id) : null;
  });

  protected onSupplierSearch(text: string): void {
    this.supplierQuery.set(text);
  }

  protected openLinkForm(): void {
    this.linkSupplierId.set(null);
    this.supplierQuery.set('');
    this.linkSku.set('');
    this.linkValue.set(null);
    this.linkNotes.set('');
    this.catalogueError.set(null);
    this.confirmingUnlinkId.set(null);
    this.showLinkForm.set(true);
  }

  protected closeLinkForm(): void {
    this.showLinkForm.set(false);
  }

  protected async submitLink(): Promise<void> {
    const productId = this.productId();
    const supplierId = this.linkSupplierId();
    if (!this.canLink() || !productId) return;
    if (!supplierId) {
      this.catalogueError.set('اختر المورد أولًا.');
      return;
    }
    const sku = this.linkSku().trim();
    const notes = this.linkNotes().trim();
    const value = this.linkValue();
    if (sku.length > SKU_MAX) {
      this.catalogueError.set(`كود المورد لا يتجاوز ${SKU_MAX} حرفًا.`);
      return;
    }
    if (notes.length > NOTES_MAX) {
      this.catalogueError.set(`الملاحظات لا تتجاوز ${NOTES_MAX} حرف.`);
      return;
    }
    if (value !== null && (Number.isNaN(value) || value < 0)) {
      this.catalogueError.set('آخر قيمة يجب أن تكون رقمًا غير سالب.');
      return;
    }
    this.linking.set(true);
    this.catalogueError.set(null);
    try {
      await firstValueFrom(
        this.catalogueApi.link({ supplierId, productId, supplierSku: sku || null, lastKnownUnitValue: value, notes: notes || null }),
      );
      this.toast.show('تم ربط المورد بالصنف.', 'success');
      this.showLinkForm.set(false);
      this.onSaved();
    } catch (error: unknown) {
      this.catalogueError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.linking.set(false);
    }
  }

  // ─── set preferred ──────────────────────────────────────────────────────────────────────────
  protected readonly settingPreferredId = signal<string | null>(null);

  protected async setPreferred(item: SupplierProductItem): Promise<void> {
    if (!this.canSetPreferred()) return;
    this.settingPreferredId.set(item.id);
    this.catalogueError.set(null);
    try {
      await firstValueFrom(this.catalogueApi.setPreferred(item.id));
      this.toast.show('تم تعيين المورد المفضّل.', 'success');
      this.onSaved();
    } catch (error: unknown) {
      this.catalogueError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.settingPreferredId.set(null);
    }
  }

  // ─── unlink (with confirmation) ─────────────────────────────────────────────────────────────
  protected readonly confirmingUnlinkId = signal<string | null>(null);
  protected readonly unlinkingId = signal<string | null>(null);

  protected askUnlink(item: SupplierProductItem): void {
    this.catalogueError.set(null);
    this.showLinkForm.set(false);
    this.confirmingUnlinkId.set(item.id);
  }

  protected async confirmUnlink(item: SupplierProductItem): Promise<void> {
    if (!this.canUnlink()) return;
    this.unlinkingId.set(item.id);
    this.catalogueError.set(null);
    try {
      await firstValueFrom(this.catalogueApi.unlink(item.id));
      this.toast.show('فُك الربط.', 'success');
      this.confirmingUnlinkId.set(null);
      this.onSaved();
    } catch (error: unknown) {
      this.catalogueError.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.unlinkingId.set(null);
    }
  }
}
