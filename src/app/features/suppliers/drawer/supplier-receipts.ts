import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { DocumentSummary } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import type { SupplierSummary } from '@data/suppliers/models/supplier.model';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill, type PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';

/** How many receipts stand here; the rest are on the documents page, filtered to the supplier. */
const SHOWN = 10;
const COLUMNS: readonly TableColumn[] = [
  { key: 'receipt', label: 'الإذن', stackRole: 'main', rowHeader: true },
  { key: 'store', label: 'المخزن' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];
const VARIANTS: Readonly<Record<string, PillVariant>> = { Submitted: 'success', Cancelled: 'danger', InTransit: 'warning' };

/** «الاستلامات» of a supplier: its latest receipts in the person's warehouses, and a new one from it (`Inventory.StockEntries.View` / `.Create`). */
@Component({
  selector: 'app-supplier-receipts',
  imports: [AmsCellTemplateDirective, AmsLoadError, AmsLoading, AmsPill, AmsTable, RouterLink],
  template: `
    <section data-testid="supplier-receipts">
      <div class="head">
        <h2 class="section-h">الاستلامات</h2>
        @if (canCreate()) {
          <a class="link" routerLink="/inventory/documents/new" [queryParams]="newReceipt()" data-testid="supplier-new-receipt">استلام جديد منه</a>
        }
      </div>
      @if (receipts.error()) {
        <ams-load-error message="تعذّر تحميل الاستلامات." (retried)="receipts.reload()" />
      } @else if (!receipts.hasValue()) {
        <ams-loading />
      } @else if (rows().length === 0) {
        <p class="muted">لا استلام من هذا المورد في مخازنك.</p>
      } @else {
        <ams-table label="استلامات المورد" [oneLine]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText">
          <ng-template amsCellTemplate="receipt" let-row>
            <a class="ams-row__name" [routerLink]="['/inventory/documents', row.id]" [attr.data-receipt]="row.number"><bdi dir="ltr">{{ row.number }}</bdi></a>
            <span class="ams-row__sub">{{ formatDateOnly(row.postingDate) }}</span>
          </ng-template>
          <ng-template amsCellTemplate="status" let-row>
            <ams-pill [variant]="variantOf(row)">{{ enumLabel('stockDocStatus', row.status) }}</ams-pill>
          </ng-template>
        </ams-table>
        @if (total() > rows().length) {
          <a class="link" routerLink="/inventory/documents" [queryParams]="{ tab: 'pr', supplierId: supplier().id }" data-testid="supplier-all-receipts">عرض الكل ({{ total() }})</a>
        }
      }
    </section>
  `,
  styleUrl: './supplier-parts.scss',
})
export class SupplierReceipts {
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly enumLabel = enumLabel;

  readonly supplier = input.required<SupplierSummary>();
  /** Bought from it, or a donation: what a new receipt from it is. */
  readonly vendor = input(true);

  protected readonly canCreate = computed(() => this.permissions.has(InventoryPermissions.StockEntries.Create));
  protected readonly newReceipt = computed(() => ({ type: 'PurchaseReceipt', receiptKind: this.vendor() ? 'Purchase' : 'Donation', supplierId: this.supplier().id }));

  protected readonly receipts = safeHttpResource<readonly DocumentSummary[]>(() => ({
    url: '/api/inventory/purchase-receipts',
    params: { supplierId: this.supplier().id, page: 0, pageSize: SHOWN },
  }));
  protected readonly rows = computed(() => this.receipts.value() ?? []);
  protected readonly total = computed(() => totalCount(this.receipts.headers(), this.rows().length));

  protected readonly rowId = (r: DocumentSummary): string => r.id;
  protected readonly cellText = (r: DocumentSummary, key: string): string =>
    key === 'store' ? (this.reference.warehouses().get(r.targetWarehouseId ?? '')?.nameAr ?? '—') : '';
  protected variantOf(r: DocumentSummary): PillVariant {
    return VARIANTS[r.status] ?? 'archived';
  }
}
