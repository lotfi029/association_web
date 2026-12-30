import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, signal, untracked } from '@angular/core';
import { todayCairo } from '@core/date/date';
import { money, number, qty } from '@core/format/format';
import type { DocumentHeaderInput, IssueTo, ReceiptKind } from '@data/inventory/models/document.model';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsEntryRow } from '@ui/entry-row/entry-row';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { showFirstProblem } from '@util/dom';
import { FamilyPicker, ItemPicker } from '../shared/pickers';
import { DocumentEffect } from '../window/document-effect';
import { DraftDevices } from './draft-devices';
import { DraftFiles } from './draft-files';
import { ADJUSTMENT_REASONS } from '../shared/document-rules';
import { type DraftLine, takesNumbers } from './draft-rules';
import { DraftStore, operable } from './draft-store';

/** What is typed of a stock document: its data, its items and what they do to the balance. The same in its window and on its page. */
@Component({
  selector: 'app-draft-fields',
  imports: [AmsButton, AmsEntryRow, AmsField, AmsSegmented, AmsSupplierLookupPicker, DocumentEffect, DraftDevices, DraftFiles, FamilyPicker, ItemPicker],
  templateUrl: './draft-fields.html',
  styleUrls: ['../window/document-parts.scss', './draft-fields.scss'],
})
export class DraftFields {
  protected readonly store = inject(DraftStore);
  protected readonly scope = inject(ScopeStore);
  protected readonly reference = this.store.reference;
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  protected readonly money = money;
  protected readonly today = todayCairo();

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
    effect(() => {
      const { supplierId, familyId } = this.store.header();
      untracked(() => {
        if (supplierId) this.reference.resolveSuppliers([supplierId]);
        if (familyId) this.reference.resolveBeneficiaries([familyId]);
      });
    });
    // A press that was refused: the first thing it says comes into sight, however far the form is scrolled.
    effect(() => {
      if (this.store.refusals()) afterNextRender(() => showFirstProblem(this.host), { injector: this.injector });
    });
  }

  // ─── the data ────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => {
    const mine = operable(this.scope).map((w) => ({ value: w.id, label: w.nameAr }));
    // The one the document has stays in the list, even where the reader could not pick it again.
    const { sourceWarehouseId, targetWarehouseId } = this.store.header();
    const own = this.store.fields().source ? sourceWarehouseId : targetWarehouseId;
    return own && !mine.some((o) => o.value === own) ? [...mine, { value: own, label: this.reference.warehouses().get(own)?.nameAr ?? '—' }] : mine;
  });
  /** Any store may take a transfer; one that asks for its receipt says so. */
  protected readonly targetOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.activeWarehouses().values()]
      .filter((w) => w.id !== this.store.header().sourceWarehouseId)
      .map((w) => ({ value: w.id, label: `${w.nameAr}${w.requireReceiving ? ' · يؤكد الاستلام' : ''}` })),
  );
  /** The only warehouse a field offers fills it by itself (`ams-field`): nobody typed that. In a saved draft it is a change to save. */
  protected setWarehouse(change: Partial<DocumentHeaderInput>, offered: number): void {
    this.store.patch(change, offered > 1 || this.store.doc() !== null);
  }
  protected warehouse(id: string | null): string {
    return (id && this.reference.warehouses().get(id)?.nameAr) || 'مخزنها';
  }

  /** Who the goods of a return come back from, or go back to; none for what was used inside. */
  protected readonly returnParty = computed(() => {
    const { supplierId, familyId } = this.store.header();
    const name = supplierId ? this.reference.suppliers().get(supplierId)?.nameAr : familyId ? this.reference.beneficiaries().get(familyId)?.fullNameAr : null;
    return name ? `${this.store.type() === 'PurchaseReceipt' ? 'إلى' : 'من'} ${name}` : null;
  });

  protected readonly donation = computed(() => this.store.header().receiptKind === 'Donation');
  protected readonly kinds: readonly SegmentOption[] = [
    { value: 'Purchase', label: 'شراء' },
    { value: 'Donation', label: 'تبرع عيني' },
  ];
  protected setKind(value: string): void {
    this.store.patch({ receiptKind: value as ReceiptKind, supplierId: null });
  }
  protected readonly supplierName = computed(() => {
    const id = this.store.header().supplierId;
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : null;
  });
  /** The API refuses a vendor as a donor. */
  protected readonly searchDonors: typeof this.reference.searchSuppliers = async (query) =>
    (await this.reference.searchSuppliers({ ...query, type: undefined })).filter((r) => r.supplierType !== 'Vendor');

  protected readonly issueTo: readonly SegmentOption[] = [
    { value: 'Family', label: 'أسرة' },
    { value: 'Internal', label: 'استخدام داخلي' },
  ];
  protected setIssueTo(value: string): void {
    this.store.patch({ issueTo: value as IssueTo, familyId: null, beneficiaryId: null, reason: null });
  }

  /** A reason of an older count stays, though the list has it no more. */
  protected readonly reasons = computed<readonly FieldOption[]>(() => {
    const now = this.store.header().reason;
    return [...ADJUSTMENT_REASONS, ...(now && !ADJUSTMENT_REASONS.includes(now) ? [now] : [])].map((r) => ({ value: r, label: r }));
  });

  // ─── the items ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly hasPrice = computed(() => takesNumbers(this.store.type()) && !this.store.isReturn());
  /** A «صنف عهدة» is lent, never issued, and it moves in one step only. */
  protected readonly takesDevices = computed(() => this.hasPrice() || (this.store.type() === 'StockTransfer' && !this.store.twoStep()));
  /** An item opens its balance once, and is counted once. */
  protected readonly excluded = computed(() => new Set(this.store.type() === 'OpeningBalance' || this.store.isCount() ? this.store.lines().map((l) => l.itemId) : []));

  protected readonly added = signal(0);
  /** The next thing to type is its quantity. */
  protected add(itemId: string | null): void {
    if (!itemId) return;
    const key = this.store.add(itemId);
    this.added.update((n) => n + 1);
    afterNextRender(() => this.host.querySelector<HTMLElement>(`[data-line="${key}"] input`)?.focus(), { injector: this.injector });
  }

  protected itemName(id: string): string {
    return this.reference.items().get(id)?.nameAr ?? '—';
  }
  private unitName(itemId: string): string {
    return this.reference.items().get(itemId)?.unitNameAr || '—';
  }
  /** `''` is the stock unit; another one says what it comes to. */
  protected unitOptions(l: DraftLine): readonly FieldOption[] {
    return this.store.units(l.itemId).map((u) => (u.source === 'Stock' ? { value: '', label: u.nameAr } : { value: u.uomId, label: `${u.nameAr} = ${number(u.factor)} ${this.unitName(l.itemId)}` }));
  }
  protected step(l: DraftLine): number {
    const whole = (allows: boolean | undefined): boolean => allows === false;
    return whole(this.reference.items().get(l.itemId)?.allowsFractions) || (l.uomId && whole(this.reference.units().get(l.uomId)?.allowsFractions)) ? 1 : 0.001;
  }
  /** Under the item's name: its unit, what is typed in it, and what the warehouse has. */
  protected note(l: DraftLine): string | null {
    if (this.store.isCount()) return this.store.moved(l) ? `كان الرصيد ${this.inStock(l, this.store.savedBalance(l))} عند حفظ المسودة` : null;
    const unit = this.unitName(l.itemId);
    const typed = l.uomId ? this.store.stockQty(l) : null;
    const has = this.store.available(l);
    return [l.remaining === null ? null : `الباقي ${qty(l.remaining, unit)}`, typed === null ? (l.remaining === null ? unit : null) : `= ${qty(typed, unit)}`, has === null ? null : `المتاح ${qty(has, unit)}`].filter(Boolean).join(' · ');
  }

  /** `''` is every group. */
  protected readonly groupId = signal('');
  protected readonly groups = computed<readonly FieldOption[]>(() => [{ value: '', label: 'كل الأقسام' }, ...this.reference.categoryOptions()]);

  /** A quantity in the item's stock unit; «—» while it is not known. */
  protected inStock(l: DraftLine, value: number | null): string {
    return qty(value, this.unitName(l.itemId));
  }

  /** The items of the effect, by name and stock unit. */
  protected readonly named = computed(() =>
    this.store.lines().map((l) => ({ itemId: l.itemId, itemNameAr: this.itemName(l.itemId), stockUomId: this.reference.items().get(l.itemId)?.stockUomId ?? '' })),
  );
}
