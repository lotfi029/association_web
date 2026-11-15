import { Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';
import { forkJoin, map, of } from 'rxjs';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { StockReportsApiService } from '@data/inventory/stock-reports-api.service';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';

interface StoreRow {
  readonly id: string;
  readonly kitchenNameAr: string;
  readonly storeId: string | null;
  readonly storeNameAr: string;
  readonly storeCode: string | null;
  readonly isActive: boolean | null;
  readonly requireReceiving: boolean | null;
}

const COLUMNS: readonly TableColumn[] = [
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'store', label: 'مخزن المطبخ' },
  { key: 'code', label: 'الكود' },
  { key: 'active', label: 'الحالة' },
  { key: 'receiving', label: 'الاستلام' },
  { key: 'qty', label: 'الكمية', numeric: true },
  { key: 'value', label: 'القيمة', numeric: true },
  { key: 'link', label: '' },
];

/**
 * KW5 (KV2; replaces the INV3-W WD3 placeholder) — «مخازن المطابخ» on the Inventory side: each kitchen's V3 store warehouse
 * (`GET /api/kitchens/{id}/store`, `Kitchen.Kitchens.View`) with its balance from the stock-balance report grouped by
 * warehouse (`Inventory.Stock.View` or `Reports.View`, AF-7), and a link to that store's balance. Kitchen stock enters only by
 * the kitchen's material requests (two-step transfers) and its purchase orders - an Inventory stock issue to a kitchen stays
 * refused by the API (`Issue.KitchenNotAvailable`). A caller without `Kitchen.Kitchens.View` still sees the kitchen stores by
 * name from the warehouse list (no kitchen column).
 */
@Component({
  selector: 'app-kitchen-store-page',
  imports: [RouterLink, AmsButton, AmsCard, AmsEmpty, AmsPill, AmsTable, AmsCellTemplateDirective],
  template: `
    <p class="banner">
      يتسلم مخزن المطبخ المواد بطلبات المطبخ (تحويل من المخزن على خطوتين يستلمه المطبخ) وبأوامر الشراء؛ لا يُصرف إليه بإذن صرف من
      المخزون.
    </p>
    @if (stores.isLoading() && !stores.hasValue()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else if (stores.error()) {
      <p class="inline-error" role="alert">تعذّر تحميل مخازن المطابخ. <ams-button size="sm" (click)="stores.reload()">إعادة المحاولة</ams-button></p>
    } @else if (rows().length === 0) {
      <ams-card><ams-empty message="لا توجد مخازن مطابخ." /></ams-card>
    } @else {
      <ams-card [flush]="true">
        <ams-table label="مخازن المطابخ" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" [interactiveRows]="false">
          <ng-template amsCellTemplate="active" let-row>
            @if (row.isActive === null) {
              —
            } @else {
              <ams-pill [variant]="row.isActive ? 'success' : 'archived'">{{ row.isActive ? 'نشط' : 'غير نشط' }}</ams-pill>
            }
          </ng-template>
          <ng-template amsCellTemplate="code" let-row><span dir="ltr">{{ row.storeCode ?? '—' }}</span></ng-template>
          <ng-template amsCellTemplate="link" let-row>
            @if (row.storeId && canBalance()) {
              <a [routerLink]="['/inventory/stock']" [queryParams]="{ tab: 'balance', 'f.warehouseId': row.storeId }">الرصيد بالأصناف</a>
            }
          </ng-template>
        </ams-table>
      </ams-card>
    }
  `,
  styleUrl: './kitchen-store-page.scss',
})
export class KitchenStorePage {
  private readonly masters = inject(KitchenMastersApiService);
  private readonly reports = inject(StockReportsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly scope = inject(ScopeStore);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;

  private readonly canKitchens = computed(() => this.permissions.has(KitchenPermissions.Kitchens.View));
  protected readonly canBalance = computed(
    () => this.permissions.has(InventoryPermissions.Stock.View) || this.permissions.has(InventoryPermissions.Reports.View),
  );

  /** The kitchens to show: the whole list with `Kitchens.View` (their store links are read per kitchen). */
  private readonly kitchenIds = computed(() => (this.canKitchens() ? [...this.referenceStore.kitchens().keys()].sort() : []));

  protected readonly stores = safeRxResource({
    params: () => ({ ids: this.kitchenIds() }),
    stream: ({ params }) => {
      if (!params.ids.length) return of<readonly StoreRow[]>([]);
      return forkJoin(params.ids.map((id) => this.masters.storeLink(id))).pipe(
        map((links) =>
          links.map<StoreRow>((l) => ({
            id: l.kitchenId,
            kitchenNameAr: this.referenceStore.kitchens().get(l.kitchenId)?.nameAr ?? '—',
            storeId: l.storeWarehouseId,
            storeNameAr: l.storeNameAr ?? 'لا يوجد مخزن',
            storeCode: l.storeCode,
            isActive: l.storeIsActive,
            requireReceiving: l.requireReceiving,
          })),
        ),
      );
    },
  });
  protected readonly rows = computed(() =>
    [...(this.canKitchens() ? (this.stores.value() ?? []) : this.storesFromWarehouses())].sort((a, b) => a.kitchenNameAr.localeCompare(b.kitchenNameAr, 'ar') || a.storeNameAr.localeCompare(b.storeNameAr, 'ar')),
  );

  /** Every warehouse's balance in one read (≤ 500 warehouses), joined by store id. */
  private readonly balance = safeRxResource({
    params: () => (this.canBalance() ? true : undefined),
    stream: () => this.reports.balance({ groupBy: 'warehouse', page: 0, pageSize: 500 }),
  });
  private readonly balanceById = computed(() => new Map((this.balance.value()?.rows ?? []).map((r) => [r.id, r])));

  protected readonly rowId = (row: StoreRow) => row.id;
  protected readonly cellText = (row: StoreRow, key: string): string => {
    const b = row.storeId ? this.balanceById().get(row.storeId) : undefined;
    switch (key) {
      case 'kitchen':
        return row.kitchenNameAr;
      case 'store':
        return row.storeNameAr;
      case 'code':
        return row.storeCode ?? '—';
      case 'active':
        return row.isActive === null ? '—' : row.isActive ? 'نشط' : 'غير نشط';
      case 'receiving':
        return row.requireReceiving === null ? '—' : row.requireReceiving ? 'على خطوتين' : 'مباشر';
      case 'qty':
        return this.canBalance() && row.storeId ? number(b?.qty ?? 0) : '—';
      case 'value':
        return this.canBalance() && row.storeId ? money(b?.value ?? 0) : '—';
      default:
        return '';
    }
  };

  /** Without `Kitchen.Kitchens.View`: the kitchen stores the warehouse list knows (no kitchen name to show). Reactive -
   * read inside `rows`. */
  private storesFromWarehouses(): readonly StoreRow[] {
    const ids = new Set(this.scope.warehouseScope().warehouses.map((w) => w.id));
    return [...this.referenceStore.warehouses().values()]
      .filter((w) => w.isKitchenStore && (this.scope.warehouseScope().hasAll || ids.has(w.id)))
      .map((w) => ({
        id: w.id,
        kitchenNameAr: '—',
        storeId: w.id,
        storeNameAr: w.nameAr,
        storeCode: w.code || null,
        isActive: w.isActive,
        requireReceiving: w.requireReceiving ?? null,
      }));
  }
}
