import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { KitchenLookupsApiService, type KitchenFundLookupItem, type ProductLookupItem } from '@data/kitchen/kitchen-lookups-api.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { LinePurchaseItem, RequestPurchaseResult } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { ToastBus } from '@util/toast-bus';

/** One line the window can buy for: its name, what it still lacks, and (KL) the warehouse and fund the PO follows. */
export interface PurchaseLineChoice {
  readonly id: string;
  readonly label: string;
  readonly hint: string | null;
  readonly warehouseId?: string | null;
  readonly warehouseNameAr?: string | null;
  readonly fundId?: string | null;
}

/** One item on the order: in any of the item's units, an optional price, for one of the picked lines. */
interface ItemRow {
  readonly key: number;
  readonly lineId: string;
  readonly itemId: string;
  readonly nameAr: string;
  readonly quantity: number | null;
  /** '' = the item's stock unit. */
  readonly uomId: string;
  readonly unitPrice: number | null;
}

/**
 * KL (owner, 2026-12-05): «إنشاء أمر شراء» for one or more production lines. It opens on the items only - what the picked
 * lines still lack, each editable (quantity, unit, price), removable, plus any item added by hand - with the notes and
 * «إرسال للاعتماد». «المزيد من التفاصيل» shows the rest, prefilled from the line: the lines it buys for, the warehouse it is
 * delivered to (always the line's own), the fund, the supplier (none = «الجمعية»), the delivery date and an existing Draft
 * PO to add to. No sponsor on a PO, and its date is never edited (the server stamps it). Finance approves and sends it.
 */
@Component({
  selector: 'app-kitchen-line-purchase-order-dialog',
  imports: [AmsButton, AmsDialog, AmsEntityPicker, AmsField, AmsSupplierLookupPicker],
  template: `
    <ams-dialog
      [(open)]="open"
      title="إنشاء أمر شراء"
      subtitle="الأصناف التي تنقص البند - تعتمده المالية قبل إرساله"
      [size]="details() ? 'lg' : 'md'"
      saveLabel="إنشاء أمر الشراء"
      [busy]="busy()"
      [dirty]="dirty()"
      testId="kitchen-po-dialog"
      (saved)="save()"
    >
      <div class="rows">
        <section class="items" aria-label="الأصناف" data-testid="po-items">
          @if (loadingItems()) {
            <p class="muted">جارٍ حساب ما ينقص…</p>
          } @else {
            @for (r of items(); track r.key) {
              <div class="item" data-testid="po-item">
                <div class="item__name">
                  <span class="name">{{ r.nameAr }}</span>
                  @if (picked().size > 1) {
                    <span class="muted small">{{ lineLabel(r.lineId) }}</span>
                  }
                </div>
                <ams-field kind="number" label="الكمية" [minValue]="0" [step]="0.001" [value]="r.quantity" (valueChange)="patch(r.key, { quantity: $any($event) })" />
                <ams-field kind="select" label="الوحدة" [options]="unitOptions(r.itemId)" [value]="r.uomId" (valueChange)="patch(r.key, { uomId: $any($event) ?? '' })" />
                <ams-field kind="number" label="سعر الوحدة (اختياري)" [minValue]="0" [step]="0.01" [value]="r.unitPrice" (valueChange)="patch(r.key, { unitPrice: $any($event) })" />
                <ams-button variant="ghost" size="sm" [attr.aria-label]="'إزالة ' + r.nameAr" (click)="remove(r.key)">إزالة</ams-button>
              </div>
            } @empty {
              <p class="muted">لا ينقص البند شيء. أضف صنفًا إن أردت الشراء.</p>
            }
            <ams-entity-picker
              label="إضافة صنف"
              placeholder="ابحث عن صنف…"
              [options]="productOptions()"
              [value]="null"
              (valueChange)="addItem($event)"
              (searchChanged)="searchProducts($event)"
            />
          }
        </section>
        <ams-field kind="textarea" label="ملاحظات (اختياري)" [value]="notes()" (valueChange)="notes.set($any($event) ?? ''); dirty.set(true)" />
        <label class="check">
          <input type="checkbox" [checked]="sendForApproval()" (change)="sendForApproval.set(!sendForApproval()); dirty.set(true)" data-testid="po-send-for-approval" />
          <span>إرسال للاعتماد الآن <span class="muted small">(تراه المالية «أُرسل للاعتماد»)</span></span>
        </label>

        @if (!details()) {
          <div>
            <ams-button variant="ghost" data-testid="po-more" (click)="details.set(true)">المزيد من التفاصيل</ams-button>
          </div>
        } @else {
          @if (lines().length > 1) {
            <fieldset class="lines">
              <legend>البنود</legend>
              @for (l of lines(); track l.id) {
                <label class="line">
                  <input type="checkbox" [checked]="picked().has(l.id)" (change)="toggle(l.id)" [attr.data-testid]="'po-line-' + l.id" />
                  <span class="name">{{ l.label }}</span>
                  @if (l.hint) {
                    <span class="muted small">{{ l.hint }}</span>
                  }
                </label>
              }
            </fieldset>
          }
          <dl class="deflist">
            <dt>يُسلَّم إلى</dt>
            <dd>{{ warehouseName() }}</dd>
          </dl>
          <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [value]="fundId()" (valueChange)="fundId.set($any($event) ?? ''); dirty.set(true)" />
          <ams-supplier-lookup-picker
            label="المورد (اختياري)"
            type="Vendor"
            [search]="searchSuppliers"
            [selectedLabel]="supplierLabel()"
            [value]="supplierId()"
            (valueChange)="supplierId.set($event); dirty.set(true)"
          />
          <p class="muted small">بلا مورد: «الجمعية». الأسعار اختيارية هنا وتُكتب عند الاستلام.</p>
          <ams-field kind="date" label="تاريخ التسليم المطلوب (اختياري)" [value]="deliveryDate()" (valueChange)="deliveryDate.set($any($event) ?? ''); dirty.set(true)" />
          @if (drafts().length) {
            <ams-field kind="select" label="أمر الشراء" [options]="poOptions()" [value]="poId()" (valueChange)="poId.set($any($event) ?? ''); dirty.set(true)" />
          }
        }
        @if (error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styles: `
    .rows { display: grid; gap: var(--s3); }
    .items { display: grid; gap: var(--s2); }
    .item { display: grid; grid-template-columns: minmax(8rem, 1.4fr) 1fr 1fr 1fr auto; gap: var(--s2); align-items: end; padding-block-end: var(--s2); border-block-end: 1px solid var(--border); }
    .item__name { display: grid; align-self: center; }
    .lines { border: 1px solid var(--border); border-radius: var(--radius); padding: var(--s2) var(--s3); margin: 0; display: grid; gap: var(--s2); max-height: 30vh; overflow-y: auto; }
    .lines legend { padding: 0 var(--s1); font-weight: 600; }
    .line, .check { display: flex; align-items: baseline; gap: var(--s2); flex-wrap: wrap; cursor: pointer; }
    .line input, .check input { flex: none; }
    .name { font-weight: 500; }
    .small { font-size: 0.85em; }
    .muted { color: var(--muted); margin: 0; }
    .error { color: var(--danger); margin: 0; }
    .deflist { display: grid; grid-template-columns: auto 1fr; gap: var(--s1) var(--s3); margin: 0; }
    .deflist dt { color: var(--muted); }
    .deflist dd { margin: 0; }
    @media (max-width: 760px) {
      .item { grid-template-columns: 1fr 1fr; }
      .item__name { grid-column: 1 / -1; }
    }
  `,
})
export class LinePurchaseOrderDialog {
  private readonly api = inject(KitchenProductionApiService);
  private readonly lookups = inject(KitchenLookupsApiService);
  private readonly orders = inject(PurchaseOrdersApiService);
  private readonly itemsApi = inject(ItemsApiService);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly lines = input<readonly PurchaseLineChoice[]>([]);
  /** The lines ticked when the window opens (empty = all). */
  readonly preselect = input<readonly string[]>([]);
  readonly done = output<RequestPurchaseResult>();

  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly details = signal(false);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly items = signal<readonly ItemRow[]>([]);
  protected readonly loadingItems = signal(false);
  protected readonly notes = signal('');
  protected readonly sendForApproval = signal(true);
  protected readonly supplierId = signal<string | null>(null);
  protected readonly poId = signal('');
  protected readonly fundId = signal('');
  protected readonly deliveryDate = signal('');
  protected readonly funds = signal<readonly KitchenFundLookupItem[]>([]);
  protected readonly drafts = signal<readonly PurchaseOrderSummary[]>([]);
  protected readonly products = signal<readonly ProductLookupItem[]>([]);
  private readonly uoms = signal<ReadonlyMap<string, readonly ResolvableUom[]>>(new Map());
  protected readonly busy = signal(false);
  protected readonly dirty = signal(false);
  protected readonly error = signal<string | null>(null);
  private nextKey = 0;
  private loadSeq = 0;

  protected readonly supplierLabel = computed(() => {
    const id = this.supplierId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });
  private readonly firstPicked = computed(() => this.lines().find((l) => this.picked().has(l.id)) ?? this.lines()[0] ?? null);
  protected readonly warehouseName = computed(() => this.firstPicked()?.warehouseNameAr ?? 'مخزن البند');
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'صندوق البند' },
    ...this.funds().map((f) => ({ value: f.id, label: f.nameAr })),
  ]);
  protected readonly poOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'أمر شراء جديد' },
    ...this.drafts().map((d) => ({ value: d.id, label: `إضافة إلى ${d.number} (مسودة${d.supplierNameAr ? ' — ' + d.supplierNameAr : ''})` })),
  ]);
  protected readonly productOptions = computed<readonly EntityPickerOption[]>(() =>
    this.products()
      .filter((p) => p.isActive && !p.isTemplate)
      .map((p) => ({ id: p.id, label: `${p.nameAr} (${p.unitNameAr})` })),
  );

  private readonly canListOrders = computed(() =>
    this.permissions.hasAny([InventoryPermissions.PurchaseOrders.View, InventoryPermissions.PurchaseOrders.FinanceApprove, KitchenPermissions.Purchases.Receive]),
  );

  private readonly onOpen = effect(() => {
    if (!this.open()) return;
    const pre = this.preselect();
    this.picked.set(new Set(pre.length ? pre : this.lines().map((l) => l.id)));
    this.details.set(false);
    this.notes.set('');
    this.sendForApproval.set(true);
    this.supplierId.set(null);
    this.poId.set('');
    this.fundId.set(this.firstPicked()?.fundId ?? '');
    this.deliveryDate.set('');
    this.dirty.set(false);
    this.error.set(null);
    void this.loadItems();
    void this.loadFunds();
    void this.loadDrafts();
  });

  protected lineLabel(id: string): string {
    return this.lines().find((l) => l.id === id)?.label ?? '—';
  }

  protected unitOptions(itemId: string): readonly FieldOption[] {
    const list = this.uoms().get(itemId) ?? [];
    const stock = list.find((u) => u.source === 'Stock');
    return [
      { value: '', label: stock ? `${stock.nameAr} (وحدة المخزون)` : 'وحدة المخزون' },
      ...list.filter((u) => u.source !== 'Stock').map((u) => ({ value: u.uomId, label: u.nameAr })),
    ];
  }

  /** What each picked line still lacks (`toBuy`), one row per (line, item). */
  private async loadItems(): Promise<void> {
    const seq = ++this.loadSeq;
    const ids = [...this.picked()];
    this.loadingItems.set(true);
    try {
      const views = await Promise.all(ids.map((id) => firstValueFrom(this.api.lineMaterials(id))));
      if (seq !== this.loadSeq) return;
      const rows: ItemRow[] = [];
      for (const v of views)
        for (const m of v.items)
          if (m.toBuy > 0)
            rows.push({ key: this.nextKey++, lineId: v.lineId, itemId: m.itemId, nameAr: m.itemNameAr ?? '—', quantity: m.toBuy, uomId: '', unitPrice: null });
      this.items.set(rows);
      for (const r of rows) this.loadUoms(r.itemId);
    } catch (e) {
      if (seq !== this.loadSeq) return;
      this.items.set([]);
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر حساب ما ينقص البند.');
    } finally {
      if (seq === this.loadSeq) this.loadingItems.set(false);
    }
  }

  private loadUoms(itemId: string): void {
    if (this.uoms().has(itemId)) return;
    this.itemsApi.uoms(itemId).subscribe({
      next: (rows) => this.uoms.update((m) => new Map(m).set(itemId, rows)),
      error: () => this.uoms.update((m) => new Map(m).set(itemId, [])),
    });
  }

  private async loadFunds(): Promise<void> {
    try {
      this.funds.set(await firstValueFrom(this.lookups.funds()));
    } catch {
      this.funds.set([]);
    }
  }

  /** The Draft POs the lines can be added to: delivered to the same warehouse. */
  private async loadDrafts(): Promise<void> {
    const warehouse = this.firstPicked()?.warehouseId;
    if (!this.canListOrders() || !warehouse) return this.drafts.set([]);
    try {
      this.drafts.set(await firstValueFrom(this.orders.list({ status: 'Draft', warehouseId: warehouse })));
    } catch {
      this.drafts.set([]);
    }
  }

  protected searchProducts(text: string): void {
    if (text.trim().length < 2) return this.products.set([]);
    this.lookups.searchProducts(text).subscribe({ next: (rows) => this.products.set(rows), error: () => this.products.set([]) });
  }

  protected addItem(id: string | null): void {
    const p = id ? this.products().find((x) => x.id === id) : null;
    const line = this.firstPicked();
    if (!p || !line) return;
    this.items.update((rows) => [...rows, { key: this.nextKey++, lineId: line.id, itemId: p.id, nameAr: p.nameAr, quantity: null, uomId: '', unitPrice: null }]);
    this.loadUoms(p.id);
    this.products.set([]);
    this.dirty.set(true);
  }

  protected patch(key: number, change: Partial<ItemRow>): void {
    this.items.update((rows) => rows.map((r) => (r.key === key ? { ...r, ...change } : r)));
    this.dirty.set(true);
  }

  protected remove(key: number): void {
    this.items.update((rows) => rows.filter((r) => r.key !== key));
    this.dirty.set(true);
  }

  protected toggle(id: string): void {
    const next = new Set(this.picked());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.picked.set(next);
    this.poId.set('');
    this.dirty.set(true);
    void this.loadItems();
    void this.loadDrafts();
  }

  protected async save(): Promise<void> {
    const ids = this.lines()
      .map((l) => l.id)
      .filter((id) => this.picked().has(id));
    if (!ids.length) return this.error.set('اختر بندًا واحدًا على الأقل.');
    const rows = this.items().filter((r) => this.picked().has(r.lineId));
    if (!rows.length) return this.error.set('أضف صنفًا واحدًا على الأقل.');
    if (rows.some((r) => !r.quantity || r.quantity <= 0)) return this.error.set('أدخل كمية أكبر من صفر لكل صنف.');
    if (rows.some((r) => r.unitPrice != null && r.unitPrice < 0)) return this.error.set('السعر لا يكون سالبًا.');
    const items: LinePurchaseItem[] = rows.map((r) => ({
      itemId: r.itemId,
      quantity: r.quantity!,
      uomId: r.uomId || null,
      unitPrice: r.unitPrice && r.unitPrice > 0 ? r.unitPrice : null,
      lineId: r.lineId,
    }));
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(
        this.api.createLinesPurchaseOrder({
          lineIds: ids,
          destinationWarehouseId: null,
          fundId: this.fundId() || null,
          supplierId: this.supplierId(),
          purchaseOrderId: this.poId() || null,
          requestedDeliveryDate: this.deliveryDate() || null,
          items,
          notes: this.notes().trim() || null,
          sendForApproval: this.sendForApproval(),
        }),
      );
      this.toast.show(
        result.appended ? 'أُضيفت المواد إلى أمر الشراء.' : this.sendForApproval() ? 'أُنشئ أمر الشراء وأُرسل للاعتماد.' : 'أُنشئ أمر الشراء.',
        'success',
      );
      this.open.set(false);
      this.done.emit(result);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر إنشاء أمر الشراء.');
    } finally {
      this.busy.set(false);
    }
  }
}
