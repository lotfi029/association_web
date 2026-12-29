import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { cairoDateOf, countAr, formatDateOnly } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';

/** How many orders stand here; the rest are on the orders page, filtered to the supplier. */
const SHOWN = 10;
const COLUMNS: readonly TableColumn[] = [
  { key: 'order', label: 'الأمر', stackRole: 'main', rowHeader: true },
  { key: 'items', label: 'الأصناف', drops: 1 },
  { key: 'needed', label: 'مطلوب قبل' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

/**
 * The purchase orders of a supplier (association_docs#246), the newest first: with `waiting`, only those that wait for receipt. Shown only to a
 * holder of `Inventory.PurchaseOrders.View`; an order opens on its own page.
 */
@Component({
  selector: 'app-supplier-orders',
  imports: [AmsCellTemplateDirective, AmsLoadError, AmsLoading, AmsPill, AmsTable, RouterLink],
  template: `
    <section>
      <h2 class="section-h">{{ waiting() ? 'ينتظر الاستلام منه' : 'أوامر الشراء' }}</h2>
      @if (ordersRes.error()) {
        <ams-load-error message="تعذّر تحميل أوامر الشراء." (retried)="ordersRes.reload()" />
      } @else if (!ordersRes.hasValue()) {
        <ams-loading />
      } @else if (rows().length === 0) {
        <p class="muted">{{ waiting() ? 'لا أمر ينتظر الاستلام من هذا المورد.' : 'لا أوامر شراء لهذا المورد.' }}</p>
      } @else {
        <ams-table [attr.data-testid]="waiting() ? 'supplier-waiting' : 'supplier-orders'" label="أوامر المورد" [oneLine]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText">
          <ng-template amsCellTemplate="order" let-row>
            <a class="ams-row__name" [routerLink]="['/inventory/purchase-orders', row.id]"><bdi dir="ltr">{{ row.number }}</bdi></a>
            <span class="ams-row__sub">{{ writtenOn(row) }}</span>
          </ng-template>
          <ng-template amsCellTemplate="status" let-row>
            <ams-pill [variant]="docStatusPill(row.status).variant">{{ docStatusPill(row.status).label }}</ams-pill>
          </ng-template>
        </ams-table>
        @if (total() > rows().length) {
          <a class="link" routerLink="/inventory/purchase-orders" [queryParams]="{ supplierId: supplierId(), list: waiting() ? 'waiting' : 'all' }" data-testid="supplier-orders-all">عرض الكل ({{ total() }})</a>
        }
      }
    </section>
  `,
  styleUrl: './supplier-parts.scss',
})
export class SupplierOrders {
  private readonly api = inject(PurchaseOrdersApiService);
  protected readonly docStatusPill = docStatusPill;
  protected readonly columns = COLUMNS;

  readonly supplierId = input.required<string>();
  readonly waiting = input(false);

  protected readonly ordersRes = safeRxResource({
    params: () => ({ supplierId: this.supplierId(), kind: 'All', ...(this.waiting() ? { awaitingReceipt: true } : {}), page: 0, pageSize: SHOWN }),
    stream: ({ params }) => this.api.listPage(params),
  });
  protected readonly rows = computed(() => this.ordersRes.value()?.body ?? []);
  protected readonly total = computed(() => totalCount(this.ordersRes.value()?.headers, this.rows().length));

  protected readonly rowId = (o: PurchaseOrderSummary): string => o.id;
  protected readonly cellText = (o: PurchaseOrderSummary, key: string): string => {
    if (key === 'needed') return formatDateOnly(o.requestedDeliveryDate);
    return o.lineCount ? countAr(o.lineCount, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا') : 'لا أصناف بعد';
  };
  protected writtenOn(o: PurchaseOrderSummary): string {
    return formatDateOnly(cairoDateOf(o.createdAtUtc));
  }
}
