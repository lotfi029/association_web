import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, viewChild } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import type { StockReceiptDetail } from '@data/inventory/models/receipt.model';
import { ReceiptsApiService } from '@data/inventory/receipts-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { quantityError, quantityRules } from '@util/quantity';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEntityPicker } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { StoreProductOption, StoreProductSearch } from './store-product-search';

interface LineForm {
  productId: string | null;
  quantity: number | null;
  batchNumber: string;
  expiryDate: string;
  unitValue: number | null;
}
const EMPTY_LINE: LineForm = { productId: null, quantity: null, batchNumber: '', expiryDate: '', unitValue: null };

/**
 * W4 (KS-W1 W3, prototype v3.5 `ksRcv` → `rcv` drawer) — «استلام في المخزن»: a receipt into a kitchen store, from either
 * module. `receiptId` null = a new Draft (supplier via the supplier lookup, contribution kind, date, reference); then
 * lines (product, quantity, batch, expiry, unit value) and «تأكيد الاستلام». The same `/api/inventory/receipts` calls the
 * inventory receipts screen makes: `Inventory.Receipts.*` OR `Kitchen.Store.Operate`, and the server's managed-from rule
 * (403 `Warehouse.ManagedFromOtherModule`) decides — `canOperate` only hides the buttons.
 */
@Component({
  selector: 'app-store-receipt-drawer',
  imports: [AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsReasonDialog, AmsStatusFlow, AmsSupplierLookupPicker],
  templateUrl: './store-receipt-drawer.html',
  styleUrl: './store-drawers.scss',
})
export class StoreReceiptDrawer {
  private readonly api = inject(ReceiptsApiService);
  private readonly productSearch = inject(StoreProductSearch);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly docStatusPill = docStatusPill;

  /** The store the new receipt goes into (ignored for an existing receipt). */
  readonly storeId = input<string | null>(null);
  readonly storeName = input<string>('');
  /** An existing receipt; null with `open` = a new one. */
  readonly receiptId = input<string | null>(null);
  readonly open = input(false);
  readonly canOperate = input(false);
  readonly closed = output<void>();
  readonly changed = output<void>();

  private readonly createdId = signal<string | null>(null);
  protected readonly currentId = computed(() => this.receiptId() ?? this.createdId());

  protected readonly detail = httpResource<StockReceiptDetail>(() => {
    const id = this.currentId();
    return this.open() && id ? `/api/inventory/receipts/${id}` : undefined;
  });

  constructor() {
    useResolvedNames(
      computed(() => [...new Set((this.detail.value()?.items ?? []).map((i) => i.productId))]),
      'product',
    );
    useResolvedNames(
      computed(() => {
        const d = this.detail.value();
        return d ? [d.supplierId] : [];
      }),
      'supplier',
    );
    effect(() => {
      if (!this.open()) {
        this.createdId.set(null);
        this.header.set({ supplierId: null, contributionKindId: '', receiptDate: todayCairo(), referenceNumber: '' });
        this.lineForm.set(EMPTY_LINE);
        this.error.set(null);
      }
    });
  }


  // ─── header (new receipt) ─────────────────────────────────────────────────────────────────
  protected readonly header = signal<{ supplierId: string | null; contributionKindId: string; receiptDate: string; referenceNumber: string }>({
    supplierId: null,
    contributionKindId: '',
    receiptDate: todayCairo(),
    referenceNumber: '',
  });
  protected readonly kinds = httpResource<readonly { id: string; nameAr: string; isActive: boolean }[]>(() =>
    this.open() && !this.currentId() ? '/api/inventory/lookups/contribution-kinds?includeInactive=false' : undefined,
  );
  protected readonly kindOptions = computed<readonly FieldOption[]>(() =>
    (this.kinds.value() ?? []).filter((k) => k.isActive).map((k) => ({ value: k.id, label: k.nameAr })),
  );
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected readonly supplierLabel = computed(() => {
    const id = this.header().supplierId;
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? null) : null;
  });

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  protected setHeader<K extends 'supplierId' | 'contributionKindId' | 'receiptDate' | 'referenceNumber'>(key: K, value: string | null): void {
    this.header.update((h) => ({ ...h, [key]: value }));
  }

  protected async createDraft(): Promise<void> {
    const h = this.header();
    const storeId = this.storeId();
    if (!storeId || !h.supplierId || !h.contributionKindId || !h.receiptDate) {
      this.error.set('المورد ونوع المساهمة والتاريخ حقول مطلوبة.');
      return;
    }
    await this.run(async () => {
      const { id } = await firstValueFrom(
        this.api.create({
          supplierId: h.supplierId!,
          warehouseId: storeId,
          contributionKindId: h.contributionKindId,
          receiptDate: h.receiptDate,
          referenceNumber: h.referenceNumber.trim() || null,
          notes: null,
        }),
      );
      this.createdId.set(id);
      this.toast.show('أُنشئت مسودة الاستلام — أضف البنود ثم أكّدها.', 'success');
      this.changed.emit();
    });
  }

  // ─── lines ────────────────────────────────────────────────────────────────────────────────
  protected readonly lineForm = signal<LineForm>(EMPTY_LINE);
  protected readonly productOptions = signal<readonly StoreProductOption[]>([]);
  protected readonly productSearching = signal(false);
  protected readonly productLabel = computed(() => {
    const id = this.lineForm().productId;
    return id ? (this.productOptions().find((o) => o.id === id)?.label ?? this.referenceStore.products().get(id)?.nameAr ?? null) : null;
  });
  protected readonly lineAllowsFractions = computed(() => {
    const id = this.lineForm().productId;
    return id ? (this.productOptions().find((o) => o.id === id)?.allowsFractions ?? true) : true;
  });
  protected readonly lineRules = computed(() => quantityRules(this.lineAllowsFractions()));

  protected async onProductSearch(text: string): Promise<void> {
    this.productSearching.set(true);
    try {
      this.productOptions.set(await this.productSearch.search(text));
    } finally {
      this.productSearching.set(false);
    }
  }

  protected setLine<K extends keyof LineForm>(key: K, value: LineForm[K]): void {
    this.lineForm.update((l) => ({ ...l, [key]: value }));
  }

  protected async addLine(): Promise<void> {
    const id = this.currentId();
    const l = this.lineForm();
    if (!id) return;
    if (!l.productId) {
      this.error.set('اختر الصنف.');
      return;
    }
    const qtyError = quantityError(l.quantity, this.lineAllowsFractions());
    if (qtyError) {
      this.error.set(qtyError);
      return;
    }
    await this.run(async () => {
      await firstValueFrom(
        this.api.addItem(id, {
          productId: l.productId!,
          quantity: l.quantity!,
          batchNumber: l.batchNumber.trim() || null,
          expiryDate: l.expiryDate || null,
          unitValue: l.unitValue ?? null,
          notes: null,
        }),
      );
      this.lineForm.set(EMPTY_LINE);
      this.detail.reload();
    });
  }

  protected async removeLine(itemId: string): Promise<void> {
    await this.run(async () => {
      await firstValueFrom(this.api.removeItem(itemId));
      this.detail.reload();
    });
  }

  protected async confirm(): Promise<void> {
    const id = this.currentId();
    if (!id) return;
    await this.run(async () => {
      await firstValueFrom(this.api.confirm(id));
      this.toast.show(`تم تأكيد الاستلام ${this.detail.value()?.receiptNumber ?? ''} — دخلت الكميات رصيد ${this.storeName() || 'المخزن'}.`, 'success');
      this.detail.reload();
      this.referenceStore.invalidateAll();
      this.changed.emit();
    });
  }

  private readonly cancelDialog = viewChild.required(AmsReasonDialog);
  protected async cancelDraft(): Promise<void> {
    const id = this.currentId();
    const reason = await this.cancelDialog().request();
    if (!id || reason === null) return;
    await this.run(async () => {
      await firstValueFrom(this.api.cancel(id, reason));
      this.toast.show('أُلغيت مسودة الاستلام.', 'success');
      this.detail.reload();
      this.changed.emit();
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
    } catch (error: unknown) {
      this.error.set(error instanceof HttpErrorResponse ? this.errorDisplay.messageFor(error) : 'حدث خطأ.');
    } finally {
      this.busy.set(false);
    }
  }

  protected productName(id: string): string {
    return this.referenceStore.products().get(id)?.nameAr ?? '—';
  }
}
