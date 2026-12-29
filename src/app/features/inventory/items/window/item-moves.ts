import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { number } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemSummary } from '@data/inventory/models/item.model';
import type { StockLedgerReport, StockLedgerRow } from '@data/inventory/models/stock-report.model';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { canViewDoc, DOC_META, DOC_TABS, DOC_TYPES, isDocType } from '../../documents/shared/document-rules';

interface CountLink {
  readonly label: string;
  readonly count: number;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
}

/**
 * «الحركات» of an item (association_docs#235): the stock ledger of the item (an item with variants: theirs too), the newest first, so its
 * balance can be explained. Above it, how many documents, orders and devices name the item: each count opens its list filtered to it,
 * and only a list the person may open is there.
 */
@Component({
  selector: 'app-item-moves',
  imports: [AmsCellTemplateDirective, AmsLoadError, AmsLoading, AmsPagedTable, RouterLink],
  template: `
    @if (links().length) {
      <section>
        <h2 class="section-h">أين يظهر هذا الصنف</h2>
        <ul class="counts" data-testid="item-counts">
          @for (l of links(); track l.label) {
            <li><a [routerLink]="l.path" [queryParams]="l.query">{{ l.label }} {{ number(l.count) }}</a></li>
          }
        </ul>
      </section>
    }
    <section>
      <h2 class="section-h">الحركات</h2>
      @if (ledger.error()) {
        <ams-load-error message="تعذّر تحميل حركات الصنف." (retried)="ledger.reload()" />
      } @else if (!ledger.hasValue()) {
        <ams-loading />
      } @else if (rows().length === 0) {
        <p class="muted">لا حركات على هذا الصنف.</p>
      } @else {
        <ams-paged-table
          data-testid="item-moves"
          label="حركات الصنف"
          [oneLine]="true"
          [stack]="true"
          [customizable]="false"
          [interactiveRows]="false"
          [columns]="columns()"
          [rows]="rows()"
          [rowId]="rowId"
          [cellText]="cellText"
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="total()"
          (pageChanged)="paging.changed($event)"
        >
          <ng-template amsCellTemplate="voucher" let-row>
            <span class="ams-row__name">{{ cellText(row, 'voucher') }}</span>
            <span class="ams-row__sub">
              @if (documentOf(row); as id) {
                <a [routerLink]="['/inventory/documents', id]"><bdi dir="ltr">{{ row.voucherNo }}</bdi></a>
              } @else {
                <bdi dir="ltr">{{ row.voucherNo }}</bdi>
              }
            </span>
          </ng-template>
          <ng-template amsCellTemplate="qty" let-row>
            <bdi dir="ltr">{{ cellText(row, 'qty') }}</bdi>
          </ng-template>
        </ams-paged-table>
      }
    </section>
  `,
  styleUrl: './item-parts.scss',
})
export class ItemMoves {
  private readonly api = inject(ItemsApiService);
  private readonly permissions = inject(PermissionService);
  readonly item = input.required<ItemSummary>();
  readonly version = input(0);

  protected readonly number = number;
  private readonly has = (permission: string): boolean => this.permissions.has(permission);
  private readonly many = computed(() => this.item().kind === 'Template');

  protected readonly paging = new PagingQuery(() => this.item().id, { pageParam: 'mPage', sizeParam: 'mPageSize', total: (): number => this.total() });
  protected readonly ledger = safeHttpResource<StockLedgerReport>(() => {
    this.version();
    return {
      url: '/api/inventory/reports/stock-ledger',
      params: { [this.many() ? 'templateId' : 'itemId']: this.item().id, sort: '-date', ...this.paging.params() },
    };
  });
  protected readonly rows = computed(() => this.ledger.value()?.rows ?? []);
  protected readonly total = computed(() => this.ledger.value()?.totalCount ?? 0);

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'voucher', label: 'الحركة', stackRole: 'main', rowHeader: true },
    ...(this.many() ? [{ key: 'item', label: 'الصنف' }] : []),
    { key: 'date', label: 'التاريخ' },
    { key: 'warehouse', label: 'المخزن', drops: 2 },
    { key: 'qty', label: 'الكمية' },
    { key: 'after', label: 'الرصيد بعدها' },
  ]);
  protected readonly rowId = (r: StockLedgerRow): string => r.id;
  protected readonly cellText = (r: StockLedgerRow, key: string): string => {
    switch (key) {
      case 'voucher':
        return `${r.isReversal ? 'إلغاء ' : ''}${r.voucherTypeAr}`;
      case 'item':
        return r.itemNameAr;
      case 'date':
        return formatDateOnly(r.postingDate);
      case 'warehouse':
        return r.warehouseNameAr;
      case 'qty':
        return `${r.qty > 0 ? '+' : ''}${number(r.qty)}`;
      case 'after':
        return number(r.qtyAfter);
      default:
        return '';
    }
  };

  /** The document a movement comes from, for a person who may open it. A kitchen movement has none. */
  protected documentOf(r: StockLedgerRow): string | null {
    return isDocType(r.voucherType) && canViewDoc(r.voucherType, this.has) ? r.voucherId : null;
  }

  private readonly connections = safeRxResource({ params: () => ({ id: this.item().id, version: this.version() }), stream: ({ params }) => this.api.connections(params.id) });
  protected readonly links = computed<readonly CountLink[]>(() => {
    const counts = new Map((this.connections.value() ?? []).map((c) => [c.kind, c.count]));
    const id = this.item().id;
    const { PurchaseOrders, Lending } = InventoryPermissions;
    const offered: readonly (Omit<CountLink, 'count'> & { readonly kind: string })[] = [
      ...DOC_TYPES.filter((t) => canViewDoc(t, this.has)).map((t) => ({
        kind: t, label: DOC_META[t].title, path: '/inventory/documents', query: { tab: DOC_TABS[t], itemId: id },
      })),
      ...(this.has(PurchaseOrders.View) ? [{ kind: 'PurchaseOrder', label: 'أوامر الشراء', path: '/inventory/purchase-orders', query: { tab: 'purchase-orders', itemId: id } }] : []),
      ...(this.has(Lending.View) ? [{ kind: 'LendableUnit', label: 'الأجهزة', path: '/inventory/lending', query: { tab: 'units', productId: id } }] : []),
    ];
    return offered.map(({ kind, ...link }) => ({ ...link, count: counts.get(kind) ?? 0 })).filter((l) => l.count > 0);
  });
}
