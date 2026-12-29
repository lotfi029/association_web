import { Component, computed, effect, inject, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { LendingReconcileRow } from '@data/inventory/models/lending.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsCard } from '@ui/card/card';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { safeHttpResource } from '@util/safe-resource';
import { BALANCE_CHECK } from './inventory-settings';

const COLUMNS: readonly TableColumn[] = [
  { key: 'item', label: 'الصنف', stackRole: 'main' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'balance', label: 'الرصيد', numeric: true },
  { key: 'devices', label: 'الأجهزة', numeric: true },
];

/**
 * «مطابقة الأرصدة» (association_docs#247): in every warehouse the balance of a «صنف عهدة» equals its devices there. The API lists only
 * where they differ (`GET /api/inventory/lending/reconcile`, `Inventory.Stock.View`). A check with nothing to save.
 */
@Component({
  selector: 'app-inventory-balance-check',
  imports: [AmsCard, AmsCellTemplateDirective, AmsLoadError, AmsLoading, AmsTable, RouterLink],
  template: `
    <ams-card [heading]="heading" subheading="رصيد كل صنف عهدة في المخزن يساوي عدد أجهزته فيه." data-testid="balance-check">
      @if (res.value(); as rows) {
        @if (rows.length) {
          <p class="note note--warn">هذه الأصناف يختلف رصيدها عن عدد أجهزتها. راجع حركات الصنف وأجهزته.</p>
          <ams-table [label]="heading"[oneLine]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="columns" [rows]="rows" [rowId]="rowId" [cellText]="cellText">
            <ng-template amsCellTemplate="item" let-r>
              @if (canOpen) {
                <a class="ams-row__name" [routerLink]="['/inventory/items', r.itemId]" [queryParams]="{ section: 'lending' }" [title]="itemName(r)">{{ itemName(r) }}</a>
              } @else {
                <span class="ams-row__name">{{ itemName(r) }}</span>
              }
              <span class="ams-row__sub ams-row__sub--whole"><bdi dir="ltr">{{ r.itemCode }}</bdi></span>
            </ng-template>
          </ams-table>
        } @else {
          <p class="note" data-testid="balance-check-ok">عدد الأجهزة يطابق الرصيد في كل المخازن.</p>
        }
      } @else if (res.error()) {
        <ams-load-error [compact]="true" message="تعذّر التحقق من المطابقة." (retried)="res.reload()" />
      } @else {
        <ams-loading [compact]="true" />
      }
    </ams-card>
  `,
  styleUrl: './inventory-settings-page.scss',
})
export class InventoryBalanceCheck {
  private readonly reference = inject(ReferenceStore);
  protected readonly canOpen = inject(PermissionService).has(InventoryPermissions.Products.View);
  protected readonly res = safeHttpResource<readonly LendingReconcileRow[]>(() => '/api/inventory/lending/reconcile');

  protected readonly heading = BALANCE_CHECK;
  protected readonly columns = COLUMNS;
  protected readonly rowId = (r: LendingReconcileRow): string => `${r.itemId}/${r.warehouseId}`;
  protected readonly itemName = (r: LendingReconcileRow): string => this.reference.items().get(r.itemId)?.nameAr ?? '—';
  private readonly warehouses = computed(() => this.reference.warehouses());
  protected readonly cellText = (r: LendingReconcileRow, key: string): string => {
    switch (key) {
      case 'warehouse':
        return this.warehouses().get(r.warehouseId)?.nameAr ?? '—';
      case 'balance':
        return String(r.balance);
      case 'devices':
        return String(r.units);
      default:
        return this.itemName(r);
    }
  };

  constructor() {
    effect(() => {
      const rows = this.res.value() ?? [];
      untracked(() => {
        this.reference.resolveItems([...new Set(rows.map((r) => r.itemId))]);
        this.reference.resolveWarehouses([...new Set(rows.map((r) => r.warehouseId))]);
      });
    });
  }
}
