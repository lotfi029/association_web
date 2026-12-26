import { Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { catchError, of } from 'rxjs';
import { PURCHASE_ORDER_READ } from '@core/nav/record-pages';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { kitchenItemSearch } from '@data/kitchen/kitchen-item-search';
import { KitchenLookupsApiService } from '@data/kitchen/kitchen-lookups-api.service';
import type { CreateLinePurchaseOrderRequest, LinePurchaseItem } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsEntityPicker } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { isMoney } from '@util/money';
import { safeRxResource } from '@util/safe-resource';

/** One item to buy as the host works it out; the quantity and the price are in the item's stock unit. */
export interface PurchaseFill {
  readonly itemId: string;
  readonly nameAr: string;
  readonly quantity: number;
  /** null when none is known, or the caller may not see it. */
  readonly unitPrice: number | null;
  /** The line it is for; null for a line that does not exist yet. */
  readonly lineId: string | null;
}

/** What the order follows until something else is chosen, and the line an added item is for. */
export interface PurchaseTarget {
  readonly lineId: string | null;
  readonly warehouseId: string | null;
  readonly warehouseNameAr: string | null;
  readonly fundId: string | null;
}

/** What `read()` gives the host: the call's body but for its lines. */
export type PurchaseEntry = Omit<CreateLinePurchaseOrderRequest, 'lineIds' | 'destinationWarehouseId' | 'items'> & { readonly items: readonly LinePurchaseItem[] };

interface Typed {
  readonly quantity?: number | null;
  readonly unitPrice?: number | null;
  /** '' = the item's stock unit. */
  readonly uomId?: string;
}
interface Problem {
  readonly text: string;
  readonly key?: string;
  readonly field?: 'quantity' | 'unitPrice';
}

const round = (value: number, places: number): number => Math.round(value * 10 ** places) / 10 ** places;
/** To the piastre, as the order keeps it; null for one so small that it would become 0. */
const price = (value: number): number | null => round(value, 2) || (value > 0 ? null : 0);
/** Up to a thousandth, so another unit never buys less than what is short. */
const amount = (value: number): number => Math.ceil(round(value * 1000, 3)) / 1000;

let purchaseRowsIds = 0;

/**
 * association_docs#91: the rows of a purchase (quantity, unit, price, remove, add an item) with its supplier, and under
 * «المزيد من التفاصيل» its fund, delivery date, notes and the draft order to add to. Like `ams-receive-rows` it has no
 * window, no button and sends nothing: the host's button calls `read()` (null, with the reason shown here, when something
 * is wrong), sends the entry, and calls `reset()` to start over. Until a row is touched it follows `items`.
 *
 * A new order starts at once (`sendForApproval`). Items added to a draft (`draft()`, for the host's button to say so) do
 * not start it: starting it would start everything others put in it.
 */
@Component({
  selector: 'app-kitchen-purchase-rows',
  imports: [AmsButton, AmsEntityPicker, AmsField, AmsSupplierLookupPicker],
  templateUrl: './purchase-rows.html',
  styleUrl: './purchase-rows.scss',
})
export class KitchenPurchaseRows {
  private readonly itemsApi = inject(ItemsApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly orders = inject(PurchaseOrdersApiService);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly destroyed = inject(DestroyRef);

  readonly items = input.required<readonly PurchaseFill[]>();
  readonly target = input.required<PurchaseTarget>();
  readonly loading = input(false);
  readonly disabled = input(false);

  // ─── the rows ───────────────────────────────────────────────────────────────────────────────
  private readonly typed = signal<Readonly<Record<string, Typed>>>({});
  private readonly removed = signal<ReadonlySet<string>>(new Set());
  private readonly added = signal<readonly { readonly key: string; readonly itemId: string; readonly nameAr: string }[]>([]);
  private addedKeys = 0;

  protected readonly entries = computed(() => {
    const { lineId } = this.target();
    const filled = this.items().map((i) => ({ ...i, key: `${i.lineId ?? ''}:${i.itemId}` }));
    const added = this.added().map((a) => ({ ...a, lineId, quantity: null, unitPrice: null }));
    return [...filled, ...added]
      .filter((row) => !this.removed().has(row.key))
      .map((row) => {
        const typed = this.typed()[row.key] ?? {};
        const uomId = typed.uomId ?? '';
        const factor = this.units(row.itemId).find((u) => u.uomId === uomId)?.factor ?? 1;
        const filledPrice = row.unitPrice === null ? null : price(row.unitPrice * factor);
        const unitPrice = typed.unitPrice !== undefined ? typed.unitPrice : filledPrice;
        return {
          ...row,
          uomId,
          quantity: typed.quantity !== undefined ? typed.quantity : row.quantity === null ? null : amount(row.quantity / factor),
          unitPrice,
          /** The known price is below what an order can keep, so the field is empty until one is written. */
          tooSmall: unitPrice === null && row.unitPrice !== null && filledPrice === null,
        };
      });
  });

  protected edit(key: string, change: Typed): void {
    this.typed.update((all) => ({ ...all, [key]: { ...all[key], ...change } }));
    this.problem.set(null);
  }

  protected remove(key: string): void {
    this.removed.update((all) => new Set(all).add(key));
    this.problem.set(null);
  }

  // ─── units ──────────────────────────────────────────────────────────────────────────────────
  private readonly uoms = signal<ReadonlyMap<string, readonly ResolvableUom[]>>(new Map());
  private readonly canReadUnits = computed(() => this.permissions.hasAny([InventoryPermissions.Products.View, KitchenPermissions.Meals.View]));
  private units(itemId: string): readonly ResolvableUom[] {
    return this.uoms().get(itemId) ?? [];
  }
  protected unitOptions(itemId: string): readonly FieldOption[] {
    const stock = this.units(itemId).find((u) => u.source === 'Stock');
    return [
      { value: '', label: stock ? `${stock.nameAr} (وحدة المخزون)` : 'وحدة المخزون' },
      ...this.units(itemId)
        .filter((u) => u.source !== 'Stock')
        .map((u) => ({ value: u.uomId, label: u.nameAr })),
    ];
  }

  constructor() {
    const asked = new Set<string>();
    effect(() => {
      if (!this.canReadUnits()) return;
      const ids = this.entries().map((e) => e.itemId);
      untracked(() => {
        for (const id of ids) {
          if (asked.has(id)) continue;
          asked.add(id);
          this.itemsApi
            .uoms(id)
            .pipe(
              catchError(() => of([])),
              takeUntilDestroyed(this.destroyed),
            )
            .subscribe((rows) => this.uoms.update((all) => new Map(all).set(id, rows)));
        }
      });
    });
  }

  // ─── adding an item ─────────────────────────────────────────────────────────────────────────
  protected readonly products = kitchenItemSearch();
  /** The picker keeps what was typed in it, so each item is looked for in a new one. */
  protected readonly picks = signal(0);

  protected searchProducts(text: string): void {
    if (text.trim().length < 2) this.products.clear();
    else void this.products.search(text);
  }

  protected add(productId: string | null): void {
    const product = this.products.found().find((p) => p.id === productId);
    if (!product) return;
    this.added.update((all) => [...all, { key: `+${++this.addedKeys}`, itemId: product.id, nameAr: product.nameAr }]);
    this.products.clear();
    this.picks.update((n) => n + 1);
    this.problem.set(null);
  }

  // ─── the details ────────────────────────────────────────────────────────────────────────────
  protected readonly details = signal(false);
  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly supplierId = signal<string | null>(null);
  protected readonly supplierLabel = computed(() => {
    const id = this.supplierId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });
  protected readonly notes = signal('');
  protected readonly deliveryDate = signal<string | null>(null);

  /** undefined = the target's own; null = left to the line. */
  protected readonly chosenFund = signal<string | null | undefined>(undefined);
  protected readonly fundId = computed(() => (this.chosenFund() === undefined ? this.target().fundId : this.chosenFund()!));
  private readonly funds = safeRxResource({ params: () => this.details() || undefined, stream: () => this.lookups.funds() });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'صندوق البند' },
    ...(this.funds.value() ?? []).map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  /** What the API lets read the orders (`GET /api/inventory/purchase-orders`). */
  private readonly canListOrders = computed(() => this.permissions.hasAny(PURCHASE_ORDER_READ));
  /** Items join only a draft delivered to the same warehouse. */
  private readonly drafts = safeRxResource({
    params: () => (this.details() && this.canListOrders() && this.target().warehouseId) || undefined,
    stream: ({ params: warehouseId }) => this.orders.list({ status: 'Draft', warehouseId }),
  });
  private readonly draftId = signal<string | null>(null);
  /** The draft order the items are added to; null = a new order. */
  readonly draft = computed<PurchaseOrderSummary | null>(() => this.drafts.value()?.find((d) => d.id === this.draftId()) ?? null);
  protected readonly draftOptions = computed<readonly FieldOption[]>(() => {
    const drafts = this.drafts.value() ?? [];
    if (!drafts.length) return [];
    return [
      { value: '', label: 'أمر شراء جديد' },
      ...drafts.map((d) => ({ value: d.id, label: `إضافة إلى ${d.number} (مسودة${d.supplierNameAr ? ' — ' + d.supplierNameAr : ''})` })),
    ];
  });
  protected chooseDraft(id: string | null): void {
    this.draftId.set(id);
  }

  // ─── for the host ───────────────────────────────────────────────────────────────────────────
  readonly dirty = computed(
    () =>
      Object.keys(this.typed()).length > 0 ||
      this.removed().size > 0 ||
      this.added().length > 0 ||
      this.chosenFund() !== undefined ||
      !!(this.supplierId() || this.notes().trim() || this.deliveryDate() || this.draftId()),
  );

  protected readonly problemId = `kitchen-purchase-problem-${++purchaseRowsIds}`;
  protected readonly problem = signal<Problem | null>(null);
  protected refusedBy(key: string, field: 'quantity' | 'unitPrice'): string | null {
    const problem = this.problem();
    return problem?.key === key && problem.field === field ? this.problemId : null;
  }
  private refuse(text: string, key?: string, field?: 'quantity' | 'unitPrice'): null {
    this.problem.set({ text, key, field });
    return null;
  }

  /** The purchase as typed, or null with the first thing that is wrong shown in its row, or under the rows when it is about none. */
  read(): PurchaseEntry | null {
    if (this.loading()) return null;
    const items: LinePurchaseItem[] = [];
    for (const { key, itemId, nameAr, lineId, uomId, quantity, unitPrice } of this.entries()) {
      if (!quantity || !(quantity > 0)) return this.refuse(`أدخل كمية «${nameAr}» أكبر من صفر.`, key, 'quantity');
      if (unitPrice !== null && unitPrice < 0) return this.refuse(`سعر «${nameAr}» لا يكون سالبًا.`, key, 'unitPrice');
      if (unitPrice !== null && !isMoney(unitPrice)) return this.refuse(`اكتب سعر «${nameAr}» برقمين بعد العلامة العشرية على الأكثر.`, key, 'unitPrice');
      items.push({ itemId, quantity, uomId: uomId || null, unitPrice: unitPrice || null, lineId });
    }
    if (!items.length) return this.refuse('أضف صنفًا واحدًا على الأقل.');
    this.problem.set(null);
    const draft = this.draft();
    return {
      fundId: this.fundId(),
      supplierId: this.supplierId(),
      purchaseOrderId: draft?.id ?? null,
      requestedDeliveryDate: this.deliveryDate() || null,
      notes: draft ? null : this.notes().trim() || null,
      sendForApproval: !draft,
      items,
    };
  }

  /** How much of each item the rows buy, in its stock unit; null when a unit's factor is not known. */
  stock(): ReadonlyMap<string, number> | null {
    const total = new Map<string, number>();
    for (const { itemId, uomId, quantity } of this.entries()) {
      const factor = uomId ? this.units(itemId).find((u) => u.uomId === uomId)?.factor : 1;
      if (!factor) return null;
      total.set(itemId, (total.get(itemId) ?? 0) + (quantity ?? 0) * factor);
    }
    return total;
  }

  /** Forgets everything typed, added, removed and chosen. */
  reset(): void {
    this.typed.set({});
    this.removed.set(new Set());
    this.added.set([]);
    this.products.clear();
    this.details.set(false);
    this.supplierId.set(null);
    this.chosenFund.set(undefined);
    this.deliveryDate.set(null);
    this.notes.set('');
    this.draftId.set(null);
    this.problem.set(null);
  }
}
