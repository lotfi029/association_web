import { Component, computed, effect, inject } from '@angular/core';
import { number } from '@core/format/format';
import type { MealWasteSummary } from '@data/kitchen/models/meal-waste.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { mealWasteReasonLabel } from '../../meal-batches/drawer/meal-batch-drawer';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { TableColumn } from '@ui/table/table';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { PagingQuery } from '@core/paging/paging-query';
import { totalCount } from '@util/server-paging';
import { safeHttpResource } from '@util/safe-resource';

const SYSTEM_ACTOR_LABEL = 'آلي (النظام)';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'quantity', label: 'الكمية' },
  { key: 'reason', label: 'السبب' },
  { key: 'employee', label: 'بواسطة' },
];

/** M7 — `/kitchen/waste` (K8). Read-only; the actual waste form lives in the meal-batch drawer,
 * scoped to one batch's own remaining quantity. A null `employeeId` is the automatic
 * `MealExpiryWriteOffJob` (D-KIT-16) — the only system-authored path, shown as "آلي (النظام)". */
@Component({
  selector: 'app-waste-list-page',
  imports: [AmsCard, AmsEmpty, AmsPagedTable],
  templateUrl: './waste-list.html',
  styleUrl: './waste-list.scss',
})
export class WasteListPage {
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;

  /** API RV6 (INV-F7, KIT-M3): server paging; back to page 1 when the header kitchen changes. */
  protected readonly paging = new PagingQuery(() => this.scopeStore.selectedKitchenId(), { ready: () => this.scopeStore.kitchenScopeLoaded(), total: (): number => this.total() });
  protected readonly waste = safeHttpResource<readonly MealWasteSummary[]>(() => {
    const kitchenId = this.scopeStore.selectedKitchenId();
    return { url: '/api/meal-waste', params: { ...(kitchenId ? { kitchenId } : {}), ...this.paging.params() } };
  });
  protected readonly items = computed(() => this.waste.value() ?? []);
  protected readonly total = computed(() => totalCount(this.waste.headers(), this.items().length));

  constructor() {
    effect(() => {
      const ids = [...new Set(this.items().map((i) => i.employeeId).filter((id): id is string => id !== null))];
      if (ids.length > 0) this.referenceStore.resolveEmployeeNames(ids);
    });
  }

  protected readonly rowId = (row: MealWasteSummary) => row.id;
  protected readonly cellText = (row: MealWasteSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'quantity':
        return number(row.quantity);
      case 'reason':
        return mealWasteReasonLabel(row.reason);
      case 'employee':
        return row.employeeId ? (this.referenceStore.employeeNames().get(row.employeeId)?.fullNameAr ?? '—') : SYSTEM_ACTOR_LABEL;
      default:
        return '';
    }
  };
}
