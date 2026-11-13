import { PagingQuery } from '@core/paging/paging-query';
import { AmsPager } from '@ui/pager/pager';
import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { money, number } from '@core/format/format';
import type { MealBatchPage } from '@data/kitchen/models/meal-batch.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AmsUseBy } from '@ui/use-by/use-by';
import { MealBatchDrawer } from '../drawer/meal-batch-drawer';
import { safeHttpResource } from '@util/safe-resource';

const COLUMNS: readonly TableColumn[] = [
  { key: 'meal', label: 'الوجبة' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'sponsor', label: 'الراعي' },
  { key: 'remaining', label: 'المتبقي' },
  { key: 'unitCost', label: 'تكلفة الحصة' },
  { key: 'useBy', label: 'صالحة حتى' },
];

/** M7 — `/kitchen/meal-batches` (KFIX-1/F2, K7's own "meals on hand"). Read-only; `onlyAvailable`
 * defaults to `true` server-side, this screen's own toggle flips it to see expired/fully-used
 * batches too. */
@Component({
  selector: 'app-meal-batches-list-page',
  imports: [AmsCard, AmsCellTemplateDirective, AmsEmpty, AmsField, AmsPager, AmsTable, AmsUseBy, MealBatchDrawer],
  templateUrl: './meal-batches-list.html',
  styleUrl: './meal-batches-list.scss',
})
export class MealBatchesListPage {
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  private readonly permissions = inject(PermissionService);
  /** W7 (cost visibility): the «تكلفة الحصة» column only for `Kitchen.Costing.View` (the Cook's `unitCost` is null). */
  protected readonly columns = computed(() =>
    this.permissions.has(KitchenPermissions.Costing.View) ? COLUMNS : COLUMNS.filter((c) => c.key !== 'unitCost'),
  );
  protected readonly drawer = drawerParam();
  protected readonly number = number;
  protected readonly money = money;

  /** Follows the header kitchen; the select below overrides it until the header changes again. */
  protected readonly kitchenId = linkedSignal(() => this.scopeStore.selectedKitchenId() ?? '');
  protected readonly mealId = signal('');
  protected readonly includeUnavailable = signal(false);

  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المطابخ' },
    ...[...this.referenceStore.activeKitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })),
  ]);
  protected readonly mealOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الوجبات' },
    ...[...this.referenceStore.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  ]);

  /** UIA-P: 1-based in the URL (`page`, `pageSize`), 0-based on the wire; a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.kitchenId(), this.mealId(), this.includeUnavailable()], { ready: () => this.scopeStore.kitchenScopeLoaded(), total: (): number => this.totalCount() });

  protected readonly batches = safeHttpResource<MealBatchPage>(() => {
    const params = new URLSearchParams({ onlyAvailable: String(!this.includeUnavailable()), ...this.paging.params() });
    if (this.kitchenId()) params.set('kitchenId', this.kitchenId());
    if (this.mealId()) params.set('mealId', this.mealId());
    return `/api/meal-batches?${params.toString()}`;
  });

  protected readonly items = computed(() => this.batches.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.batches.value()?.totalCount ?? 0);

  protected readonly rowId = (row: MealBatchPage['items'][number]) => row.id;
  protected readonly cellText = (row: MealBatchPage['items'][number], key: string): string => {
    switch (key) {
      case 'meal':
        return this.referenceStore.meals().get(row.mealId)?.nameAr ?? '—';
      case 'kitchen':
        return this.referenceStore.kitchens().get(row.kitchenId)?.nameAr ?? '—';
      case 'sponsor':
        return row.sponsorNameAr || '—';
      case 'remaining':
        return `${number(row.remainingQty)} / ${number(row.producedQty)}`;
      case 'unitCost':
        return row.isPartiallyValued ? `${money(row.unitCost)} *` : money(row.unitCost);
      default:
        return '';
    }
  };

  protected onBatchSaved(): void {
    this.batches.reload();
  }
}
