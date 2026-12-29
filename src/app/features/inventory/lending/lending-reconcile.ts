import { Component, computed, effect, inject, model } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { LendingReconcileRow } from '@data/inventory/models/lending.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsTableCards } from '@ui/table/table-cards';
import { safeHttpResource } from '@util/safe-resource';

/**
 * «مطابقة الأرصدة» (D18): the lending items whose balance in a warehouse is not the number of their devices there. `Inventory.Stock.View`,
 * gated by the caller's button; read when the window opens. association_docs#247 moves it to «الإعدادات».
 */
@Component({
  selector: 'app-lending-reconcile',
  imports: [AmsDialog, AmsLoadError, AmsLoading, AmsTableCards, RouterLink],
  template: `
    <ams-dialog [(open)]="open" title="مطابقة الأرصدة" subtitle="رصيد كل صنف عهدة في المخزن يساوي عدد أجهزته فيه." size="md" [showSave]="false" testId="lnd-reconcile">
      @if (gaps.error()) {
        <ams-load-error message="تعذّر التحقق من المطابقة." (retried)="gaps.reload()" />
      } @else if (!gaps.hasValue()) {
        <ams-loading />
      } @else if (rows().length === 0) {
        <p class="said" data-testid="lnd-reconcile-ok">الأرصدة مطابقة لعدد الأجهزة.</p>
      } @else {
        <p class="said">هذه الأصناف يختلف رصيدها عن عدد أجهزتها في المخزن. راجع حركات الصنف وأجهزته.</p>
        <table amsCards class="gaps ams-cards-phone" data-testid="lnd-reconcile-rows">
          <thead>
            <tr>
              <th scope="col">الصنف</th>
              <th scope="col">المخزن</th>
              <th scope="col">الرصيد</th>
              <th scope="col">الأجهزة</th>
            </tr>
          </thead>
          <tbody>
            @for (r of rows(); track r.itemId + r.warehouseId) {
              <tr>
                <th scope="row">
                  <a [routerLink]="['/inventory/items', r.itemId]" [queryParams]="{ section: 'lending' }">{{ reference.items().get(r.itemId)?.nameAr ?? '—' }}</a>
                  <span class="code"><bdi dir="ltr">{{ r.itemCode }}</bdi></span>
                </th>
                <td data-label="المخزن">{{ reference.warehouses().get(r.warehouseId)?.nameAr ?? '—' }}</td>
                <td data-label="الرصيد">{{ r.balance }}</td>
                <td data-label="الأجهزة">{{ r.units }}</td>
              </tr>
            }
          </tbody>
        </table>
      }
    </ams-dialog>
  `,
  styles: `
    .said { margin: 0 0 var(--s3); }
    .gaps { width: 100%; border-collapse: collapse; }
    .gaps :is(th, td) { padding: var(--s2); border-bottom: 1px solid var(--border); text-align: start; }
    .gaps thead th { color: var(--text-3); font-size: var(--fs-sm); font-weight: 500; }
    .gaps tbody th { font-weight: 500; }
    .code { display: block; color: var(--text-3); font-size: var(--fs-sm); font-weight: 400; }
  `,
})
export class LendingReconcile {
  protected readonly reference = inject(ReferenceStore);
  readonly open = model(false);

  protected readonly gaps = safeHttpResource<readonly LendingReconcileRow[]>(() => (this.open() ? '/api/inventory/lending/reconcile' : undefined));
  protected readonly rows = computed(() => this.gaps.value() ?? []);

  constructor() {
    effect(() => {
      const rows = this.rows();
      if (rows.length) this.reference.resolveItems([...new Set(rows.map((r) => r.itemId))]);
    });
  }
}
