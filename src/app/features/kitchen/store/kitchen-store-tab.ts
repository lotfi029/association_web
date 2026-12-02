import { Component, computed, effect, inject, signal } from '@angular/core';
import { money, number } from '@core/format/format';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { KitchenStoreItem } from '@data/kitchen/models/kv2.model';
import { ScopeStore } from '@data/reference/scope.store';
import { safeRxResource } from '@util/safe-resource';
import { formatInstantCairo } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { KitchenListShell, matchesSearch, type ListChip } from '../shared/kitchen-list-shell';
import { KitchenMaterialBar } from '../shared/kitchen-material-bar';
import type { KitchenStoreItemMovement } from '@data/kitchen/models/kv2.model';
import { LineNamesStore } from '@data/kitchen/line-names.store';

const CHIPS: readonly { key: string; label: string; test: (i: KitchenStoreItem) => boolean }[] = [
  { key: 'attributed', label: 'مخصص لبنود', test: (i) => i.attributed > 0 },
  { key: 'shared', label: 'مشترك', test: (i) => i.shared > 0 },
  { key: 'transit', label: 'في الطريق', test: (i) => i.inTransit > 0 },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'item', label: 'الصنف' },
  { key: 'qty', label: 'الرصيد', numeric: true },
  { key: 'bar', label: 'التوزيع' },
  { key: 'attributed', label: 'مخصص للبنود', numeric: true },
  { key: 'shared', label: 'مشترك', numeric: true },
  { key: 'inTransit', label: 'في الطريق', numeric: true },
  { key: 'rate', label: 'السعر', numeric: true },
  { key: 'value', label: 'القيمة', numeric: true },
];

const MOVE_COLUMNS: readonly TableColumn[] = [
  { key: 'at', label: 'التاريخ' },
  { key: 'line', label: 'البند' },
  { key: 'kind', label: 'الحركة' },
  { key: 'qty', label: 'الكمية', numeric: true },
  { key: 'value', label: 'القيمة', numeric: true },
  { key: 'doc', label: 'المستند' },
];

/**
 * KW5 (BRD SU-6, §12.3, prototype `kstore`) — «المخزن حسب البند»: the header kitchen's store (`GET /api/kitchen/store`).
 * Per item the balance, what is attributed to production lines (retained), the shared rest and what is on its way. Rate and
 * value are null without `Kitchen.Costing.View` - «—». «كل المطابخ» asks to pick one kitchen first.
 */
@Component({
  selector: 'app-kitchen-kitchen-store-tab',
  imports: [AmsButton, AmsDialog, AmsEmpty, AmsTable, AmsCellTemplateDirective, KitchenListShell, KitchenMaterialBar],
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
          <ams-table label="مخزن المطبخ" [stack]="true" [columns]="columns" [rows]="rows()" [rowId]="rowId" [cellText]="cellText" (rowClicked)="openItem($event.itemId)">
            <ng-template amsCellTemplate="bar" let-row>
              <app-kitchen-material-bar [reserved]="row.attributed" [free]="row.shared" [onWay]="row.inTransit" />
            </ng-template>
          </ams-table>
        }
      </app-kitchen-list-shell>
    }
    <ams-dialog
      [open]="!!openItemId()"
      (openChange)="$event || openItemId.set(null)"
      [title]="'حركات ' + (openName() ?? 'الصنف')"
      subtitle="ما دخل البنود وخرج منها في مخزن المطبخ (آخر 200 حركة)"
      size="lg"
      [showSave]="false"
      cancelLabel="إغلاق"
      testId="kstore-item"
    >
      @if (moves.isLoading() && !moves.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (moves.error()) {
        <p class="inline-error" role="alert">تعذّر تحميل الحركات. <ams-button size="sm" (click)="moves.reload()">إعادة المحاولة</ams-button></p>
      } @else if (moveRows().length === 0) {
        <ams-empty message="لا حركات لهذا الصنف." />
      } @else {
        <ams-table label="حركات الصنف" [stack]="true" [columns]="moveColumns" [rows]="moveRows()" [rowId]="moveId" [cellText]="moveText" [interactiveRows]="false">
          <ng-template amsCellTemplate="line" let-row><bdi>{{ lineNames.label(row.lineId, row.lineNumber) }}</bdi></ng-template>
          <ng-template amsCellTemplate="doc" let-row><span dir="ltr">{{ row.documentNumber ?? '—' }}</span></ng-template>
        </ams-table>
      }
    </ams-dialog>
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

  /** Kitchen store A: a row opens the item's movements by line. */
  protected readonly openItemId = signal<string | null>(null);
  protected openItem(id: string): void {
    this.openItemId.set(id);
  }
  protected readonly openName = computed(() => this.items().find((i) => i.itemId === this.openItemId())?.itemNameAr ?? null);
  protected readonly moveColumns = MOVE_COLUMNS;
  protected readonly moves = safeRxResource({
    params: () => {
      const k = this.kitchenId();
      const i = this.openItemId();
      return k && i ? { k, i } : undefined;
    },
    stream: ({ params }) => this.api.storeItem(params.k, params.i),
  });
  protected readonly moveRows = computed(() => this.moves.value()?.movements ?? []);
  protected readonly lineNames = inject(LineNamesStore);
  private readonly resolveNames = effect(() => this.lineNames.resolve(this.moveRows().map((m) => m.lineId)));
  protected readonly moveId = (m: KitchenStoreItemMovement) => `${m.atUtc}|${m.lineId}|${m.kind}|${m.documentNumber ?? ''}|${m.qty}`;
  protected readonly moveText = (m: KitchenStoreItemMovement, key: string): string => {
    switch (key) {
      case 'at':
        return formatInstantCairo(m.atUtc);
      case 'line':
        return this.lineNames.label(m.lineId, m.lineNumber);
      case 'kind':
        return enumLabel('lineMaterialKind', m.kind);
      case 'qty':
        return number(m.qty);
      case 'value':
        return money(m.value);
      case 'doc':
        return m.documentNumber ?? '—';
      default:
        return '';
    }
  };

  protected readonly rowId = (row: KitchenStoreItem) => row.itemId;
  protected readonly cellText = (row: KitchenStoreItem, key: string): string => {
    switch (key) {
      case 'item':
        return row.itemNameAr ?? '—';
      case 'qty':
        return number(row.qty);
      case 'bar':
        return `محجوز ${number(row.attributed)} · حر ${number(row.shared)}`;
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
