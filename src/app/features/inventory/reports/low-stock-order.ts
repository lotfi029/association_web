import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, ElementRef, computed, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { hasCode } from '@core/errors/api-error';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ItemStockLevel } from '@data/inventory/models/item.model';
import type { LowStockRow } from '@data/inventory/models/stock-report.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import type { PurchaseOrderStore } from '@data/kitchen/purchase-order-stores';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import type { ReadAllRows } from '@ui/report-shell/report-view-model';
import { countAr } from '@util/date';
import { quantityError, quantityRules } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';

/** A warehouse the caller may order for, and the side its order is managed from. */
export interface LowStockStore extends PurchaseOrderStore {
  readonly side: 'inventory' | 'kitchen';
}

/** What the person changed in a row. */
interface Edit {
  readonly ticked?: boolean;
  readonly qty?: number | null;
}

/** One item of an order being created. */
interface OrderLine {
  readonly key: string;
  readonly itemId: string;
  readonly name: string;
  readonly unit: string | null;
  readonly fractions: boolean | undefined;
  readonly qty: number | null;
  readonly added: boolean;
  /** The server's words when it was not added. */
  readonly refusal: string | null;
  /** The quantity last sent, whose answer may have been lost. */
  readonly sent: number | null;
}

/** One warehouse's order; `id` once its header is in, and from then on the header is never sent again. */
interface Order {
  readonly store: LowStockStore;
  readonly id: string | null;
  readonly refusal: string | null;
  readonly lines: readonly OrderLine[];
}

/** How many items are asked about at the same time. */
const READS_AT_ONCE = 4;

const itemsText = (n: number): string => countAr(n, 'صنف واحد', 'صنفان', 'أصناف', 'صنفًا');
const keyOf = (row: LowStockRow): string => `${row.itemId}_${row.warehouseId}`;

const orderDone = (o: Order): boolean => o.id !== null && o.lines.every((l) => l.added);

/**
 * «أمر شراء» from the low-stock report: every row that matches, ticked with its shortage, then one draft order for each
 * warehouse through the calls the purchase-order window makes (the header, then a call for each item). Those are not one
 * transaction: an item that is refused leaves its order a draft without it, named here with the server's words and
 * tried again on its own. One order then opens in its own window; more are listed as links.
 */
@Component({
  selector: 'app-low-stock-order',
  imports: [AmsButton, AmsDrawer, AmsField, AmsLoadError, AmsLoading, AmsOpener, AmsPill],
  templateUrl: './low-stock-order.html',
  styleUrl: './low-stock-order.scss',
})
export class LowStockOrder {
  private readonly itemsApi = inject(ItemsApiService);
  private readonly ordersApi = inject(PurchaseOrdersApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly orderWindow = inject(PURCHASE_ORDER_WINDOW);
  private readonly content = viewChild.required<ElementRef<HTMLElement>>('content');

  readonly stores = input.required<ReadonlyMap<string, LowStockStore>>();
  /** Every row that matches the report's filters. */
  readonly readAll = input.required<ReadAllRows>();
  readonly closed = output<void>();

  protected readonly number = number;
  protected readonly itemsText = itemsText;
  protected readonly quantityRules = quantityRules;
  private gone = false;

  private readonly rows = signal<readonly LowStockRow[] | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly leftOut = signal(0);
  /** What each item's stock-levels read said; `null` when it failed. */
  private readonly levels = signal<ReadonlyMap<string, readonly ItemStockLevel[] | null>>(new Map());
  private readonly edits = signal<Readonly<Record<string, Edit>>>({});

  protected readonly lines = computed(() => {
    const levels = this.levels();
    const edits = this.edits();
    return (this.rows() ?? []).map((row) => {
      const key = keyOf(row);
      const edit = edits[key] ?? {};
      const here = levels.get(row.itemId)?.filter((l) => l.warehouseId === row.warehouseId) ?? [];
      const onOrder = here.some((l) => l.onOrder > 0);
      const level = here.length === 1 ? here[0] : null;
      const fractions = level?.uomId ? this.reference.units().get(level.uomId)?.allowsFractions : undefined;
      const ticked = edit.ticked ?? !onOrder;
      const qty = edit.qty === undefined ? row.shortfall : edit.qty;
      return { key, row, onOrder, unit: level?.uomNameAr ?? null, fractions, checked: levels.has(row.itemId), ticked, qty, error: ticked ? quantityError(qty, fractions) : null };
    });
  });
  /** The rows under their warehouse: each is one order. */
  protected readonly groups = computed(() => {
    if (!this.rows()) return null;
    const lines = this.lines();
    return [...this.stores().values()].map((store) => ({ store, lines: lines.filter((l) => l.row.warehouseId === store.id) })).filter((g) => g.lines.length > 0);
  });

  private readonly picked = computed(() => this.lines().filter((l) => l.ticked));
  protected readonly allTicked = computed(() => this.picked().length === this.lines().length);
  protected readonly orderCount = computed(() => new Set(this.picked().map((l) => l.row.warehouseId)).size);
  /** Why the confirm button is off, or null. */
  private readonly notYet = computed(() => {
    const picked = this.picked();
    if (picked.length === 0) return 'اختر صنفًا واحدًا على الأقل.';
    if (picked.some((l) => l.error)) return 'صحّح الكميات المعلّمة أولًا.';
    // An item already on an open order would be ordered twice without a word.
    if (picked.some((l) => !l.checked)) return 'جارٍ التحقق من أوامر الشراء المفتوحة…';
    return null;
  });
  protected readonly canConfirm = computed(() => this.notYet() === null);
  protected readonly says = computed(() => {
    const n = this.orderCount();
    return this.notYet() ?? `${n > 2 ? 'ستُنشأ' : 'سيُنشأ'} ${countAr(n, 'أمر شراء واحد', 'أمرا شراء', 'أوامر شراء', 'أمر شراء')}${n > 1 ? '، أمر لكل مخزن' : ''}.`;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => (this.gone = true));
    // The inputs are set by then.
    queueMicrotask(() => void this.load());
  }

  protected async load(): Promise<void> {
    this.loadError.set(null);
    const result = await this.readAll()(() => !this.gone);
    if (this.gone) return;
    if ('error' in result) return this.loadError.set(result.error);
    if (result.loaded < result.total) return this.loadError.set(`قُرئ ${result.loaded} صف من ${result.total}. أغلق النافذة وضيّق التصفية ثم حاول مرة أخرى.`);
    const all = result.tables[0].rows as readonly LowStockRow[];
    // A row that moved between two pages while they were read comes twice.
    const mine = [...new Map(all.filter((r) => this.stores().has(r.warehouseId)).map((r) => [keyOf(r), r])).values()];
    this.leftOut.set(all.filter((r) => !this.stores().has(r.warehouseId)).length);
    this.rows.set(mine);
    void this.readLevels([...new Set(mine.map((r) => r.itemId))]);
  }

  /** The unit and the open orders of every item, a few at a time. */
  private async readLevels(items: string[]): Promise<void> {
    const next = async (): Promise<void> => {
      for (let id = items.shift(); id && !this.gone; id = items.shift()) {
        const item = id;
        const levels = await firstValueFrom(this.itemsApi.stockLevels(item)).catch(() => null);
        this.levels.update((m) => new Map(m).set(item, levels));
      }
    };
    await Promise.all(Array.from({ length: READS_AT_ONCE }, next));
  }

  protected tick(key: string, event: Event): void {
    this.edit(key, { ticked: (event.target as HTMLInputElement).checked });
  }

  protected tickAll(event: Event): void {
    const ticked = (event.target as HTMLInputElement).checked;
    this.edits.update((e) => ({ ...e, ...Object.fromEntries(this.lines().map((l) => [l.key, { ...e[l.key], ticked }])) }));
  }

  protected setQty(key: string, qty: string | number | null): void {
    this.edit(key, { qty: typeof qty === 'number' ? qty : null });
  }

  private edit(key: string, change: Edit): void {
    this.edits.update((e) => ({ ...e, [key]: { ...e[key], ...change } }));
  }

  // ─── creating ───
  /** Empty until the first confirm. */
  protected readonly orders = signal<readonly Order[]>([]);
  protected readonly busy = signal(false);
  protected readonly results = computed(() =>
    this.orders().map((o) => {
      const refused = o.lines.filter((l) => !l.added);
      const added = o.lines.length - refused.length;
      return {
        ...o,
        addedText: added === 0 ? 'لم يُضف إليه أي صنف.' : `مسودة، ${countAr(added, 'أُضيف صنف واحد', 'أُضيف صنفان', 'أصناف أُضيفت', 'صنفًا أُضيف')}.`,
        refused: refused.map((l) => ({ ...l, error: quantityError(l.qty, l.fractions) })),
      };
    }),
  );
  protected readonly unfinished = computed(() => this.orders().some((o) => !orderDone(o)));
  protected readonly canRetry = computed(() => this.results().every((o) => o.refused.every((l) => !l.error)));
  protected readonly outcome = computed(() => {
    const orders = this.orders();
    const left = orders.flatMap((o) => (o.id ? o.lines.filter((l) => !l.added) : [])).length;
    const missing = orders.filter((o) => !o.id).length;
    if (missing === 0 && left === 0) return `${countAr(orders.length, 'أُنشئ أمر شراء واحد', 'أُنشئ أمرا شراء', 'أوامر شراء أُنشئت', 'أمر شراء أُنشئ')}. افتح كل أمر لإكماله.`;
    return [
      left ? `لم يُضف ${itemsText(left)}.` : '',
      missing ? `لم يُنشأ ${countAr(missing, 'أمر شراء واحد', 'أمرا شراء', 'أوامر شراء', 'أمر شراء')}.` : '',
      missing < orders.length ? 'الأوامر المنشأة باقية مسودات بما أُضيف إليها.' : '',
    ]
      .filter(Boolean)
      .join(' ');
  });
  protected readonly progress = computed(() => {
    const lines = this.orders().flatMap((o) => o.lines);
    return { done: lines.filter((l) => l.added).length, all: lines.length };
  });

  protected async create(): Promise<void> {
    if (this.busy() || !this.canConfirm()) return;
    const ticked = (this.groups() ?? []).map((g) => ({ store: g.store, lines: g.lines.filter((l) => l.ticked) })).filter((g) => g.lines.length > 0);
    this.orders.set(
      ticked.map(({ store, lines }) => ({
        store,
        id: null,
        refusal: null,
        lines: lines.map((l) => ({ key: l.key, itemId: l.row.itemId, name: l.row.itemNameAr, unit: l.unit, fractions: l.fractions, qty: l.qty, added: false, refusal: null, sent: null })),
      })),
    );
    await this.send();
  }

  protected async retry(): Promise<void> {
    if (!this.busy() && this.canRetry()) await this.send();
  }

  /** Sends what is not in yet. It goes on to the end when the page is left, so no order is cut short. */
  private async send(): Promise<void> {
    this.busy.set(true);
    // The pressed button goes away: the focus stays in the window.
    this.content().nativeElement.focus();
    for (const [at, order] of this.orders().entries()) {
      const id = order.id ?? (await this.sendHeader(at, order));
      if (!id) continue;
      for (const line of order.lines) if (!line.added) await this.sendLine(at, id, line);
    }
    this.busy.set(false);
    const orders = this.orders();
    const done = orders.every(orderDone);
    if (this.gone) {
      this.toast.show(done ? 'أُنشئت مسودة أمر الشراء.' : 'لم تكتمل مسودة أمر الشراء: بعض الأصناف لم تُضف.', done ? 'success' : 'danger');
    } else if (done && orders.length === 1) {
      this.closed.emit();
      this.openOrder(orders[0]);
    }
  }

  private async sendHeader(at: number, order: Order): Promise<string | null> {
    try {
      const { id } = await firstValueFrom(this.ordersApi.create({ warehouseId: order.store.id, supplierId: null, notes: null }));
      this.patchOrder(at, { id, refusal: null });
      return id;
    } catch (error: unknown) {
      this.patchOrder(at, { refusal: this.wordsOf(error) });
      return null;
    }
  }

  private async sendLine(at: number, orderId: string, line: OrderLine): Promise<void> {
    const quantity = line.qty ?? 0;
    try {
      await firstValueFrom(this.ordersApi.addLine(orderId, { productId: line.itemId, quantity }));
      this.patchLine(at, line.key, { added: true, refusal: null });
    } catch (error: unknown) {
      // Already there with this quantity: the first call went in and only its answer was lost.
      const added = line.sent === quantity && hasCode(error, 'PurchaseOrder.DuplicateProduct');
      this.patchLine(at, line.key, { added, refusal: added ? null : this.wordsOf(error), sent: quantity });
    }
  }

  private wordsOf(error: unknown): string {
    return error instanceof HttpErrorResponse ? this.errors.refusalFor(error) : 'حدث خطأ.';
  }

  private patchOrder(at: number, change: Partial<Order>): void {
    this.orders.update((orders) => orders.map((o, i) => (i === at ? { ...o, ...change } : o)));
  }

  private patchLine(at: number, key: string, change: Partial<OrderLine>): void {
    this.patchOrder(at, { lines: this.orders()[at].lines.map((l) => (l.key === key ? { ...l, ...change } : l)) });
  }

  protected setRetryQty(at: number, key: string, qty: string | number | null): void {
    this.patchLine(at, key, { qty: typeof qty === 'number' ? qty : null });
  }

  protected openOrder({ id, store }: Pick<Order, 'id' | 'store'>): void {
    if (id) this.orderWindow.open(id, { side: store.side, stores: [{ id: store.id, nameAr: store.nameAr }] });
  }

  protected close(): void {
    if (!this.busy()) this.closed.emit();
  }
}
