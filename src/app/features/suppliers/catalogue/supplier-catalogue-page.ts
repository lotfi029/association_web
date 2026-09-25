import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { SuppliersPermissions } from '@core/permissions/permissions';
import { SupplierProductsApiService } from '@data/suppliers/supplier-products-api.service';
import { SuppliersApiService } from '@data/suppliers/suppliers-api.service';
import type { SupplierProductItem, SupplierSummary } from '@data/suppliers/models/supplier.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsPill } from '@ui/pill/pill';

interface ProductCatalogueGroup {
  readonly productId: string;
  readonly productName: string;
  readonly items: readonly SupplierProductItem[];
}

/**
 * M2 — `/suppliers/catalogue` (prototype `vCatalog`): "من يورّد كل صنف، ومن المورد المفضّل".
 * There is no "list every supplier-product link" endpoint — only `by-product/{id}` and
 * `suppliers/{id}/products` (by supplier). This page composes the by-supplier route across every
 * active supplier and groups the results by `productId` client-side (suppliers are typically far
 * fewer than products, so this is the cheaper direction to fan out in) — the same deliberate
 * composition-over-a-missing-flat-endpoint approach as the standalone Needs page.
 */
@Component({
  selector: 'app-supplier-catalogue-page',
  imports: [AmsButton, AmsCard, AmsPill],
  templateUrl: './supplier-catalogue-page.html',
  styleUrl: './supplier-catalogue-page.scss',
})
export class SupplierCataloguePage {
  private readonly suppliersApi = inject(SuppliersApiService);
  private readonly catalogueApi = inject(SupplierProductsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  protected readonly SuppliersPermissions = SuppliersPermissions;
  protected readonly referenceStore = inject(ReferenceStore);

  protected readonly suppliers = httpResource<readonly SupplierSummary[]>(() => '/api/suppliers');

  private readonly linksBySupplier = signal<ReadonlyMap<string, readonly SupplierProductItem[]>>(new Map());
  protected readonly loadingLinks = signal(true);
  private readonly requestedSupplierIds = new Set<string>();

  protected readonly groups = computed<readonly ProductCatalogueGroup[]>(() => {
    const byProduct = new Map<string, SupplierProductItem[]>();
    for (const items of this.linksBySupplier().values()) {
      for (const item of items) {
        const list = byProduct.get(item.productId) ?? [];
        list.push(item);
        byProduct.set(item.productId, list);
      }
    }
    const products = this.referenceStore.products();
    return [...byProduct.entries()].map(([productId, items]) => ({
      productId,
      productName: products.get(productId)?.nameAr ?? productId,
      items,
    }));
  });

  constructor() {
    effect(() => {
      const suppliers = this.suppliers.value();
      if (suppliers) this.loadAll(suppliers);
    });
  }

  private async loadAll(suppliers: readonly SupplierSummary[]): Promise<void> {
    this.loadingLinks.set(true);
    const results = await Promise.all(
      suppliers
        .filter((s) => !this.requestedSupplierIds.has(s.id))
        .map(async (s) => {
          this.requestedSupplierIds.add(s.id);
          try {
            return [s.id, await firstValueFrom(this.suppliersApi.products(s.id))] as const;
          } catch {
            return [s.id, [] as readonly SupplierProductItem[]] as const;
          }
        }),
    );
    if (results.length > 0) {
      const next = new Map(this.linksBySupplier());
      for (const [id, items] of results) next.set(id, items);
      this.linksBySupplier.set(next);
    }
    this.loadingLinks.set(false);
  }

  protected supplierName(supplierId: string): string {
    return this.suppliers.value()?.find((s) => s.id === supplierId)?.nameAr ?? supplierId;
  }

  protected readonly settingPreferredId = signal<string | null>(null);

  protected async setPreferred(item: SupplierProductItem): Promise<void> {
    this.settingPreferredId.set(item.id);
    try {
      await firstValueFrom(this.catalogueApi.setPreferred(item.id));
      this.toast.show('تم تعيين المورد المفضّل.', 'success');
      this.requestedSupplierIds.clear();
      await this.loadAll(this.suppliers.value() ?? []);
    } catch (error: unknown) {
      this.toast.show(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.', 'danger');
    } finally {
      this.settingPreferredId.set(null);
    }
  }
}
