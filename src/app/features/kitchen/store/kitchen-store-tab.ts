import { Component, computed, inject, signal } from '@angular/core';
import { money, number } from '@core/format/format';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { KitchenStoreItem } from '@data/kitchen/models/kv2.model';
import { ScopeStore } from '@data/reference/scope.store';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsTable, TableColumn } from '@ui/table/table';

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
  imports: [AmsButton, AmsEmpty, AmsField, AmsTable],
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
      <dl class="kv">
        <dt>مخزن المطبخ</dt>
        <dd>{{ s.storeNameAr ?? 'لا يوجد مخزن لهذا المطبخ' }}</dd>
        <dt>عدد الأصناف</dt>
        <dd>{{ s.items.length }}</dd>
      </dl>
      <div class="filters">
        <ams-field label="بحث" placeholder="اسم الصنف" [value]="search()" (valueChange)="search.set($any($event) ?? '')" />
      </div>
      @if (rows().length === 0) {
        <ams-empty message="لا أصناف في مخزن المطبخ." />
      } @else {
        <ams-table label="مخزن المطبخ" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" [interactiveRows]="false" />
      }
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
  protected readonly rows = computed(() => {
    const q = this.search().trim();
    const items = this.store.value()?.items ?? [];
    return (q ? items.filter((i) => (i.itemNameAr ?? '').includes(q)) : items)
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
