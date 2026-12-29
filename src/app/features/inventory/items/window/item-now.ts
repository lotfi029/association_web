import { Component, computed, inject, input, output } from '@angular/core';
import { of } from 'rxjs';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemStockLevel, ItemSummary } from '@data/inventory/models/item.model';
import type { LowStockRow, StockBalanceRow } from '@data/inventory/models/stock-report.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { quantityToBuy } from '@data/inventory/shortage';
import { StockReportsApiService } from '@data/inventory/stock-reports-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { safeRxResource } from '@util/safe-resource';
import type { ItemBuying } from '../item-buy';

/** One warehouse, and one unit of it: variants kept in different units are never added up. */
interface Place {
  readonly key: string;
  readonly level: ItemStockLevel;
  /** Its value and average cost; null when the reader is not shown them, or nothing is there. */
  readonly worth: StockBalanceRow | null;
  /** What «شراء» here starts an order for; empty where the person may not order. */
  readonly shortages: readonly LowStockRow[];
  /** Its row of the low-stock report; null where the item is not short. */
  readonly short: LowStockRow | null;
}

const keyOf = (warehouseId: string, uomId: string | null | undefined): string => `${warehouseId}|${uomId ?? ''}`;

/**
 * «الآن» of an item (association_docs#235): what it needs, then its balance in each warehouse beside «حد الطلب», with what is on
 * its way. «شراء» stands beside the shortage it is for. An item with variants then names the variants that run low.
 */
@Component({
  selector: 'app-item-now',
  imports: [AmsButton, AmsCellTemplateDirective, AmsLoadError, AmsLoading, AmsOpener, AmsTable],
  template: `
    @if (levelsRes.error()) {
      <ams-load-error message="تعذّر تحميل أرصدة الصنف." (retried)="reload()" />
    } @else if (!levelsRes.hasValue()) {
      <ams-loading />
    } @else {
      @if (need(); as says) {
        <div class="note" [class.note--warning]="says.warns" data-testid="item-need">
          <p>{{ says.text }}</p>
          @if (says.offersLevels && canSetLevels()) {
            <ams-button (click)="levelsAsked.emit()" data-testid="item-levels-set">تحديد حد الطلب</ams-button>
          }
        </div>
      }

      <section>
        <h2 class="section-h">الرصيد في المخازن</h2>
        @if (places().length) {
          <ams-table data-testid="item-balances" label="الرصيد في المخازن" [oneLine]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="columns()" [rows]="places()" [rowId]="placeId" [cellText]="placeText">
            <ng-template amsCellTemplate="warehouse" let-row>
              <strong class="ams-row__name" [title]="row.level.warehouseNameAr">{{ row.level.warehouseNameAr }}</strong>
              @if (onTheWay(row); as way) {
                <span class="ams-row__sub" [title]="way">{{ way }}</span>
              }
            </ng-template>
            <ng-template amsCellTemplate="qty" let-row>
              <span class="ams-cell" [class.low]="row.level.belowMinimum">{{ placeText(row, 'qty') }}</span>
            </ng-template>
            <ng-template amsCellTemplate="value" let-row>
              <span class="ams-cell">{{ placeText(row, 'value') }}</span>
              @if (row.worth?.rate !== null && row.worth?.rate !== undefined) {
                <span class="ams-row__sub">متوسط {{ money(row.worth.rate) }}</span>
              }
            </ng-template>
            <ng-template amsCellTemplate="action" let-row>
              @if (row.shortages.length) {
                <ams-button (click)="bought.emit(row.shortages)">شراء</ams-button>
              }
            </ng-template>
          </ams-table>
          <p class="total" data-testid="item-total">
            <span>كل المخازن: <b>{{ total() }}</b></span>
            @if (totalValue(); as value) {
              <span> القيمة: <b>{{ value }}</b></span>
            }
          </p>
          @if (draftsRes.error()) {
            <p class="muted" data-testid="item-drafts">تعذّر التحقق من المسودات التي فيها هذا الصنف. راجع أوامر الشراء قبل الشراء.</p>
          } @else if (drafts().length) {
            <div class="muted" data-testid="item-drafts">
              @for (p of drafts(); track p.warehouseId) {
                <p>{{ p.nameAr }}: الصنف في مسودة لم تُؤكَّد: @for (n of p.numbers; track n; let last = $last) {<bdi class="code" dir="ltr">{{ n }}</bdi>{{ last ? '.' : '، ' }}} لم تُطرح كميتها.</p>
              }
            </div>
          }
        } @else {
          <p class="muted">لا رصيد لهذا الصنف في أي مخزن.</p>
        }
      </section>

      @if (variantShortages().length) {
        <section>
          <h2 class="section-h">متغيرات تحت حد الطلب</h2>
          <ams-table data-testid="item-variant-shortages" label="متغيرات تحت حد الطلب" [oneLine]="true" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="shortageColumns()" [rows]="variantShortages()" [rowId]="shortageId" [cellText]="shortageText">
            <ng-template amsCellTemplate="variant" let-row>
              <ams-opener look="name" [hover]="row.itemNameAr" (click)="itemAsked.emit(row.itemId)">{{ row.itemNameAr }}</ams-opener>
            </ng-template>
            <ng-template amsCellTemplate="action" let-row>
              @if (buying().buyable([row]).length) {
                <ams-button (click)="bought.emit([row])">شراء</ams-button>
              }
            </ng-template>
          </ams-table>
        </section>
      }
    }
  `,
  styleUrl: './item-parts.scss',
})
export class ItemNow {
  private readonly items = inject(ItemsApiService);
  private readonly reports = inject(StockReportsApiService);
  private readonly orders = inject(PurchaseOrdersApiService);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);

  readonly item = input.required<ItemSummary>();
  /** The name of its stock unit. */
  readonly unit = input.required<string>();
  /** Its rows of the low-stock report: its own, or its variants'. */
  readonly shortages = input.required<readonly LowStockRow[]>();
  /** That report is here, still on its way, or could not be read. */
  readonly checked = input.required<'yes' | 'loading' | 'failed'>();
  readonly buying = input.required<ItemBuying>();
  /** Changes when something was done to the item: the balances are read again. */
  readonly version = input(0);
  readonly bought = output<readonly LowStockRow[]>();
  /** «حد الطلب» is to be set. */
  readonly levelsAsked = output<void>();
  readonly itemAsked = output<string>();

  protected readonly money = money;
  protected readonly canSetLevels = computed(() => this.permissions.has(InventoryPermissions.Products.SetStockLevel));

  private readonly asked = computed(() => ({ id: this.item().id, version: this.version() }));
  protected readonly levelsRes = safeRxResource({ params: () => this.asked(), stream: ({ params }) => this.items.stockLevels(params.id) });
  /** The value is one more read: without it the balances still show. */
  private readonly worthRes = safeRxResource({
    params: () => this.asked(),
    stream: ({ params }) => (params.id ? this.reports.balance({ itemIds: [params.id], groupBy: 'warehouse', page: 0, pageSize: 500 }) : of(null)),
  });

  private readonly levels = computed(() => this.levelsRes.value() ?? []);
  /** A level of 0 is none: nothing is ever under it. */
  private readonly hasLevels = computed(() => this.levels().some((l) => !!l.minimum));
  protected readonly variantShortages = computed(() => (this.item().isActive ? this.shortages().filter((r) => r.itemId !== this.item().id) : []));
  protected readonly places = computed<readonly Place[]>(() => {
    const worth = new Map((this.worthRes.value()?.rows ?? []).map((r) => [keyOf(r.id, r.stockUomId), r]));
    const short = this.item().isActive ? this.shortages().filter((r) => r.itemId === this.item().id) : [];
    const own = this.buying().buyable(short);
    return this.levels().map((level) => {
      const key = keyOf(level.warehouseId, level.uomId);
      return {
        key, level, worth: worth.get(key) ?? null, shortages: own.filter((r) => r.warehouseId === level.warehouseId),
        short: short.find((r) => r.warehouseId === level.warehouseId) ?? null,
      };
    });
  });

  private readonly shortPlaces = computed(() => this.places().filter((p) => p.short));
  /** The draft orders that hold the item, asked for only when it is short and by who may read them. */
  protected readonly draftsRes =safeRxResource({
    params: () => (this.shortPlaces().length && this.permissions.has(InventoryPermissions.PurchaseOrders.View) ? this.asked() : undefined),
    stream: ({ params }) => this.orders.list({ kind: 'All', status: 'Draft', itemId: params.id }),
  });
  /** Which drafts hold it in each warehouse that is short: «شراء» does not subtract them, so nobody orders it twice by accident. */
  protected readonly drafts = computed(() => {
    const drafts = this.draftsRes.value() ?? [];
    return this.shortPlaces()
      .map(({ level: l }) => ({ warehouseId: l.warehouseId, nameAr: l.warehouseNameAr, numbers: drafts.filter((o) => o.warehouseId === l.warehouseId).map((o) => o.number) }))
      .filter((p) => p.numbers.length);
  });

  /** What the item needs, in one sentence; null while it is not known yet. «الرصيد كافٍ» is said only when it was checked: an item without
   * variants by its own balances, the variants by the low-stock report. */
  protected readonly need = computed<{ readonly text: string; readonly warns: boolean; readonly offersLevels?: boolean } | null>(() => {
    if (!this.item().isActive) return { text: 'هذا الصنف موقوف، ولا يدخل مستندًا جديدًا. أرصدته وسجله كما هي.', warns: true };
    if (this.variantShortages().length) return { text: 'رصيد بعض المتغيرات تحت حد الطلب.', warns: true };
    const hasVariants = this.item().kind === 'Template';
    const low = (hasVariants ? this.shortages() : this.levels().filter((l) => l.belowMinimum)).map((r) => r.warehouseNameAr);
    if (low.length) return { text: `الرصيد تحت حد الطلب في ${low.join(' و')}.`, warns: true };
    if (hasVariants && this.checked() === 'failed') return { text: 'تعذّر التحقق من حد الطلب للمتغيرات.', warns: true };
    if (hasVariants && this.checked() === 'loading') return null;
    return this.hasLevels()
      ? { text: 'الرصيد كافٍ: لا مخزن تحت حد الطلب.', warns: false }
      : { text: 'لا حد طلب لهذا الصنف، فلن يظهر بين الأصناف التي تحتاج إلى شراء.', warns: false, offersLevels: true };
  });

  /** What each unit has in all the warehouses. */
  protected readonly total = computed(() => {
    const sums = new Map<string, number>();
    for (const { level } of this.places()) {
      const unit = level.uomNameAr ?? this.unit();
      sums.set(unit, (sums.get(unit) ?? 0) + level.onHand);
    }
    return [...sums].map(([unit, qty]) => `${number(qty)} ${unit}`).join(' · ');
  });
  /** Empty when the reader is not shown values. */
  protected readonly totalValue = computed(() => {
    const report = this.worthRes.value();
    const value: number | null | undefined = report?.totalValue;
    return value === null || value === undefined ? '' : money(value);
  });
  private readonly showsValue = computed(() => this.places().some((p) => ((p.worth?.value ?? null) as number | null) !== null));

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'warehouse', label: 'المخزن', stackRole: 'main', rowHeader: true },
    { key: 'qty', label: 'الرصيد' },
    { key: 'minimum', label: 'حد الطلب' },
    ...(this.showsValue() ? [{ key: 'value', label: 'القيمة', drops: 1 }] : []),
    ...(this.places().some((p) => p.shortages.length) ? [{ key: 'action', label: 'الإجراء', stackRole: 'action' as const }] : []),
  ]);
  protected readonly placeId = (p: Place): string => p.key;
  protected readonly placeText = (p: Place, key: string): string => {
    switch (key) {
      case 'qty':
        return `${number(p.level.onHand)} ${p.level.uomNameAr ?? this.unit()}`;
      case 'minimum':
        return number(p.level.minimum || null);
      case 'value':
        return money(p.worth?.value);
      default:
        return '';
    }
  };

  /** What a warehouse lacks, by the rule of «شراء», and what will change its balance: ordered, on its way in, or written in a draft that
   * takes it out. */
  protected onTheWay({ level: l, short }: Place): string {
    const lacks = short && quantityToBuy(short, this.reference.units().get(l.uomId ?? '')?.allowsFractions ?? true);
    // Where nothing is short only the levels say what is ordered, and they count drafts too.
    const ordered = short ? short.onOrder && `في أوامر مؤكدة ${number(short.onOrder)}` : l.onOrder && `في أوامر الشراء ${number(l.onOrder)}`;
    return [lacks ? `مطلوب شراء ${number(lacks)}` : '', ordered, l.inTransit ? `في الطريق ${number(l.inTransit)}` : '', l.reserved ? `محجوز ${number(l.reserved)}` : '']
      .filter(Boolean)
      .join(' · ');
  }

  protected readonly shortageColumns = computed<readonly TableColumn[]>(() => [
    { key: 'variant', label: 'المتغير', stackRole: 'main', rowHeader: true },
    { key: 'warehouse', label: 'المخزن' },
    { key: 'qty', label: 'الرصيد من حد الطلب' },
    ...(this.buying().buyable(this.variantShortages()).length ? [{ key: 'action', label: 'الإجراء', stackRole: 'action' as const }] : []),
  ]);
  protected readonly shortageId = (r: LowStockRow): string => `${r.itemId}|${r.warehouseId}`;
  protected readonly shortageText = (r: LowStockRow, key: string): string =>
    key === 'warehouse' ? r.warehouseNameAr : key === 'qty' ? `${number(r.qty)} من ${number(r.minQty)}` : '';

  protected reload(): void {
    this.levelsRes.reload();
    this.worthRes.reload();
  }
}
