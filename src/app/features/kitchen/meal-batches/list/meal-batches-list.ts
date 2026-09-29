import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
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
  imports: [AmsCard, AmsEmpty, AmsField, AmsCellTemplateDirective, AmsTable, AmsUseBy, MealBatchDrawer],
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

  protected readonly kitchenId = signal('');
  protected readonly mealId = signal('');
  protected readonly includeUnavailable = signal(false);
  protected readonly page = signal(0);
  protected readonly pageSize = 50;

  constructor() {
    effect(() => {
      this.kitchenId.set(this.scopeStore.selectedKitchenId() ?? '');
      this.page.set(0);
    });
  }

  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المطابخ' },
    ...[...this.referenceStore.activeKitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })),
  ]);
  protected readonly mealOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الوجبات' },
    ...[...this.referenceStore.activeMeals().values()].map((m) => ({ value: m.id, label: m.nameAr })),
  ]);

  protected readonly batches = httpResource<MealBatchPage>(() => {
    const params = new URLSearchParams({
      onlyAvailable: String(!this.includeUnavailable()),
      page: String(this.page()),
      pageSize: String(this.pageSize),
    });
    if (this.kitchenId()) params.set('kitchenId', this.kitchenId());
    if (this.mealId()) params.set('mealId', this.mealId());
    return `/api/meal-batches?${params.toString()}`;
  });

  protected readonly items = computed(() => this.batches.value()?.items ?? []);
  protected readonly totalCount = computed(() => this.batches.value()?.totalCount ?? 0);
  protected readonly pageCount = computed(() => Math.max(1, Math.ceil(this.totalCount() / this.pageSize)));

  protected nextPage(): void {
    if (this.page() + 1 < this.pageCount()) this.page.update((p) => p + 1);
  }

  protected prevPage(): void {
    if (this.page() > 0) this.page.update((p) => p - 1);
  }

  protected onFilterChange(): void {
    this.page.set(0);
  }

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
