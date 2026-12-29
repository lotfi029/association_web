import { Component, computed, inject, input, output, signal } from '@angular/core';
import { number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { ItemAttributeRef, ItemSummary } from '@data/inventory/models/item.model';
import type { LowStockRow, StockBalanceReport, StockBalanceRow } from '@data/inventory/models/stock-report.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { safeHttpResource } from '@util/safe-resource';
import { balanceText } from '../item-shortage';
import { VariantsDialog } from '../variants/variants-dialog';

/** «المتغيرات» of an item (association_docs#235): every variant, stopped ones too, with its balance and state; a press opens it. */
@Component({
  selector: 'app-item-variants',
  imports: [AmsButton, AmsCellTemplateDirective, AmsLoadError, AmsLoading, AmsPill, AmsTable, VariantsDialog],
  template: `
    <section>
      <div class="head">
        <h2 class="section-h">المتغيرات</h2>
        @if (canCreate()) {
          <ams-button (click)="creating.set(true)" data-testid="item-variants-new">متغيرات جديدة</ams-button>
        }
      </div>
      @if (variantsRes.error()) {
        <ams-load-error message="تعذّر تحميل المتغيرات." (retried)="variantsRes.reload()" />
      } @else if (!variantsRes.hasValue()) {
        <ams-loading />
      } @else if (variants().length === 0) {
        <p class="muted">لا متغيرات لهذا الصنف بعد.</p>
      } @else {
        <ams-table data-testid="item-variants" label="المتغيرات" [oneLine]="true" [stack]="true" [customizable]="false" [columns]="columns()" [rows]="variants()" [rowId]="rowId" [cellText]="cellText" (rowClicked)="opened.emit($event.id)">
          <ng-template amsCellTemplate="name" let-row>
            <strong class="ams-row__name" [title]="row.nameAr">{{ row.nameAr }}</strong>
            <span class="ams-row__sub"><bdi dir="ltr">{{ row.code }}</bdi></span>
          </ng-template>
          <ng-template amsCellTemplate="state" let-row>
            @if (!row.isActive) {
              <ams-pill variant="archived">موقوف</ams-pill>
            } @else if (low().has(row.id)) {
              <ams-pill variant="warning">تحت حد الطلب</ams-pill>
            } @else {
              <ams-pill variant="success">نشط</ams-pill>
            }
          </ng-template>
        </ams-table>
      }
    </section>
    <app-variants-dialog [(open)]="creating" [templateId]="item().id" [templateName]="item().nameAr" [attributes]="attributes()" (created)="created.emit(); variantsRes.reload()" />
  `,
  styleUrl: './item-parts.scss',
})
export class ItemVariants {
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);

  readonly item = input.required<ItemSummary>();
  readonly attributes = input.required<readonly ItemAttributeRef[]>();
  /** The variants' rows of the low-stock report. */
  readonly shortages = input.required<readonly LowStockRow[]>();
  readonly opened = output<string>();
  readonly created = output<void>();

  protected readonly creating = signal(false);
  protected readonly canCreate = computed(() => this.permissions.has(InventoryPermissions.Products.Create));
  private readonly canSeeBalance = computed(() => this.permissions.hasAny([InventoryPermissions.Reports.View, InventoryPermissions.Stock.View]));

  protected readonly variantsRes = safeHttpResource<readonly ItemSummary[]>(() => ({
    url: '/api/inventory/items',
    params: { templateId: this.item().id, includeInactive: true },
  }));
  protected readonly variants = computed(() => this.variantsRes.value() ?? []);
  protected readonly low = computed(() => new Set(this.shortages().map((r) => r.itemId)));

  private readonly balancesRes = safeHttpResource<StockBalanceReport>(() =>
    this.canSeeBalance()
      ? { url: '/api/inventory/reports/stock-balance', params: { itemIds: [this.item().id], groupBy: 'item', page: 0, pageSize: 500 } }
      : undefined,
  );
  private readonly balances = computed<ReadonlyMap<string, StockBalanceRow> | null>(() => {
    const report = this.balancesRes.value();
    return report ? new Map(report.rows.map((r) => [r.id, r])) : null;
  });

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'name', label: 'المتغير', stackRole: 'main', rowHeader: true },
    ...(this.canSeeBalance() ? [{ key: 'balance', label: 'الرصيد' }] : []),
    { key: 'state', label: 'الحالة', stackRole: 'end' },
  ]);
  protected readonly rowId = (v: ItemSummary): string => v.id;
  protected readonly cellText = (v: ItemSummary, key: string): string => {
    const all = this.balances();
    if (key !== 'balance' || !all) return '—';
    const row = all.get(v.id);
    return balanceText(row ? [row] : [], this.reference.units().get(v.stockUomId)?.nameAr ?? '—', number);
  };
}
