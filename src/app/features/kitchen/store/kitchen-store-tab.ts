import { Component, computed, inject, signal } from '@angular/core';
import { money, number } from '@core/format/format';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { KitchenStoreItem } from '@data/kitchen/models/kv2.model';
import { ScopeStore } from '@data/reference/scope.store';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsTable, TableColumn } from '@ui/table/table';
import { KitchenListShell, matchesSearch, type ListChip } from '../shared/kitchen-list-shell';

const CHIPS: readonly { key: string; label: string; test: (i: KitchenStoreItem) => boolean }[] = [
  { key: 'attributed', label: 'مخصص لبنود', test: (i) => i.attributed > 0 },
  { key: 'shared', label: 'مشترك', test: (i) => i.shared > 0 },
  { key: 'transit', label: 'في الطريق', test: (i) => i.inTransit > 0 },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'item', label: 'الصنف' },
  { key: 'qty', label: 'الرصيد', numeric: true },
  { key: 'attributed', label: 'مخصص للبنود', numeric: true },
  { key: 'shared', label: 'مشترك', numeric: true },
  { key: 'inTransit', label: 'في الطريق', numeric: true },
  { key: 'rate', label: 'السعر', numeric: true },
  { key: 'value', label: 'القيمة', numeric: true },
];

/**
 * KW5 (BRD SU-6, §12.3, prototype `kstore`) — «المخزن حسب البند»: the header kitchen's store (`GET /api/kitchen/store`).
 * Per item the balance, what is attributed to production lines (retained), the shared rest and what is on its way. Rate and
 * value are null without `Kitchen.Costing.View` - «—». «كل المطابخ» asks to pick one kitchen first.
 */
@Component({
  selector: 'app-kitchen-kitchen-store-tab',
  imports: [AmsButton, AmsEmpty, AmsTable, KitchenListShell],
  template: `
    <div class="pagehead">
      <div>
        <h1>المخزن حسب البند</h1>
        <p>
          ما يدخل مخزن المطبخ بتحويل أو استلام شراء يُخصص للبند الذي يذكره؛ وما لا يذكر بندًا مشترك. يستهلك البند المخصص له أولًا ثم
          المشترك.
        </p>
      </div>
    </div>

    @if (!kitchenId()) {
      <ams-empty message="اختر مطبخًا من أعلى الصفحة لعرض مخزنه." />
    } @else if (store.isLoading() && !store.hasValue()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else if (store.error()) {
      <p class="inline-error" role="alert">تعذّر تحميل مخزن المطبخ. <ams-button size="sm" (click)="store.reload()">إعادة المحاولة</ams-button></p>
    } @else if (store.value(); as s) {
      <app-kitchen-list-shell
        testId="kstore"
        searchPlaceholder="ابحث باسم الصنف"
        [(search)]="search"
        [kpis]="kpis()"
        [chips]="chips()"
        chipsLabel="الرصيد"
        [(chip)]="chip"
        [total]="rows().length"
        unit="صنف"
      >
        @if (rows().length === 0) {
          <ams-empty [message]="s.items.length ? 'لا نتائج لهذه الفلاتر.' : 'لا أصناف في مخزن المطبخ.'" />
        } @else {
          <ams-table label="مخزن المطبخ" [stack]="true" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" [interactiveRows]="false" />
        }
      </app-kitchen-list-shell>
    }
  `,
  styleUrl: './kw-tabs.scss',
})
export class KitchenStoreTab {
  private readonly api = inject(KitchenProductionApiService);
  private readonly scope = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly kitchenId = computed(() => this.scope.selectedKitchenId());
  protected readonly search = signal('');

  protected readonly store = safeRxResource({
    params: () => this.kitchenId() ?? undefined,
    stream: ({ params }) => this.api.store(params),
  });
  protected readonly chip = signal('all');
  private readonly items = computed(() => this.store.value()?.items ?? []);
  protected readonly chips = computed<readonly ListChip[]>(() => {
    const items = this.items();
    const known = this.store.hasValue();
    const n = (f: (i: KitchenStoreItem) => boolean) => (known ? items.filter(f).length : null);
    return [
      { key: 'all', label: 'الكل', count: known ? items.length : null },
      ...CHIPS.map((c) => ({ key: c.key, label: c.label, count: n(c.test) })),
    ];
  });
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const s = this.store.value();
    const items = this.items();
    const values = items.filter((i) => i.value !== null);
    return [
      { key: 'store', label: 'مخزن المطبخ', value: s?.storeNameAr ?? 'لا يوجد مخزن' },
      { key: 'items', label: 'الأصناف', value: number(items.length) },
      { key: 'transit', label: 'أصناف في الطريق', value: number(items.filter((i) => i.inTransit > 0).length) },
      ...(values.length ? [{ key: 'value', label: 'قيمة المخزن', value: money(values.reduce((a, i) => a + (i.value ?? 0), 0)) }] : []),
    ];
  });
  protected readonly rows = computed(() => {
    const test = CHIPS.find((c) => c.key === this.chip())?.test;
    return this.items()
      .filter((i) => (!test || test(i)) && matchesSearch(this.search(), i.itemNameAr))
      .slice()
      .sort((a, b) => (a.itemNameAr ?? '').localeCompare(b.itemNameAr ?? '', 'ar'));
  });

  protected readonly rowId = (row: KitchenStoreItem) => row.itemId;
  protected readonly cellText = (row: KitchenStoreItem, key: string): string => {
    switch (key) {
      case 'item':
        return row.itemNameAr ?? '—';
      case 'qty':
        return number(row.qty);
      case 'attributed':
        return number(row.attributed);
      case 'shared':
        return number(row.shared);
      case 'inTransit':
        return number(row.inTransit);
      case 'rate':
        return money(row.rate);
      case 'value':
        return money(row.value);
      default:
        return '';
    }
  };
}
