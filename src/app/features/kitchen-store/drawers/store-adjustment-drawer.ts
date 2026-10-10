import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, resource, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { AdjustmentsApiService } from '@data/inventory/adjustments-api.service';
import { ADJUSTMENT_SELECTABLE_REASONS, type AdjustmentDetail, type AdjustmentReason } from '@data/inventory/models/adjustment.model';
import { StockApiService } from '@data/inventory/stock-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { quantityError, quantityRules } from '@util/quantity';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';

interface CountLine {
  readonly key: string;
  readonly productId: string;
  /** null = an untracked product (counted as a whole). */
  readonly batchId: string | null;
  readonly warehouseId: string;
  readonly quantity: number;
}

/**
 * W4 (KS-W1 W3, prototype v3.5 `ksAdj` → `adj` drawer) — «تسوية جرد» of a kitchen store: the store's balance rows
 * (product, batch, system quantity) with a counted quantity each; «حفظ وتأكيد التسوية» creates the adjustment, adds the rows
 * whose count differs, and confirms it. Above `AdjustmentApprovalThreshold` the server refuses the creator's own confirm
 * (the error is shown and the Draft stays for another confirmer). `Inventory.Adjustments.*` OR `Kitchen.Store.Operate`.
 */
@Component({
  selector: 'app-store-adjustment-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsStatusFlow],
  templateUrl: './store-adjustment-drawer.html',
  styleUrl: './store-drawers.scss',
})
export class StoreAdjustmentDrawer {
  private readonly api = inject(AdjustmentsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly docStatusPill = docStatusPill;
  protected readonly enumLabel = enumLabel;

  readonly storeId = input<string | null>(null);
  readonly storeName = input<string>('');
  readonly adjustmentId = input<string | null>(null);
  readonly open = input(false);
  readonly canOperate = input(false);
  readonly closed = output<void>();
  readonly changed = output<void>();

  private readonly createdId = signal<string | null>(null);
  protected readonly currentId = computed(() => this.adjustmentId() ?? this.createdId());

  protected readonly detail = httpResource<AdjustmentDetail>(() => {
    const id = this.currentId();
    return this.open() && id ? `/api/inventory/adjustments/${id}` : undefined;
  });
  private readonly stockApi = inject(StockApiService);
  /** WEBF-2: every stock row of the store (`listAll`), never only the first 200 — a missing row is a missing count line. */
  private readonly stock = resource({
    params: () => {
      const store = this.storeId();
      return this.open() && store && !this.currentId() ? { store } : undefined;
    },
    loader: ({ params }) => this.stockApi.listAll(params.store),
  });
  /**
   * One count line per batch of a batch-tracked product, and one per untracked product (its stock rows summed): the
   * server takes an untracked line's counted quantity as the product's whole balance in the store, without a batch.
   */
  protected readonly rows = computed<readonly CountLine[]>(() => {
    const lines = new Map<string, CountLine>();
    for (const r of this.stock.hasValue() ? this.stock.value().items : []) {
      if (r.quantity <= 0) continue;
      const untracked = this.referenceStore.batchesOf(r.warehouseId).get(r.batchId)?.batchNumber === '(none)';
      const key = untracked ? `p:${r.productId}` : `b:${r.batchId}`;
      const prev = lines.get(key);
      lines.set(key, {
        key,
        productId: r.productId,
        batchId: untracked ? null : r.batchId,
        warehouseId: r.warehouseId,
        quantity: Math.round(((prev?.quantity ?? 0) + r.quantity) * 1000) / 1000,
      });
    }
    return [...lines.values()];
  });

  protected readonly reasonOptions: readonly FieldOption[] = ADJUSTMENT_SELECTABLE_REASONS.map((r) => ({ value: r, label: enumLabel('adjustmentReason', r) }));
  protected readonly reason = signal<AdjustmentReason>('PhysicalCountDifference');
  protected readonly reasonText = signal('');
  /** count line key → counted quantity (only the lines the user touched). */
  protected readonly counted = signal<ReadonlyMap<string, number | null>>(new Map());

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    useResolvedNames(
      computed(() => [...new Set([...this.rows().map((r) => r.productId), ...(this.detail.value()?.items ?? []).map((i) => i.productId)])]),
      'product',
    );
    effect(() => {
      if (!this.open()) {
        this.createdId.set(null);
        this.counted.set(new Map());
        this.reason.set('PhysicalCountDifference');
        this.reasonText.set('');
        this.error.set(null);
      }
    });
  }

  protected rules(productId: string) {
    return quantityRules(this.referenceStore.products().get(productId)?.allowsFractions);
  }

  protected countedFor(row: CountLine): number | null {
    const v = this.counted().get(row.key);
    return v === undefined ? row.quantity : v;
  }

  protected setCounted(row: CountLine, value: number | null): void {
    this.counted.update((m) => new Map(m).set(row.key, value));
  }

  protected readonly changedRows = computed(() => this.rows().filter((r) => this.countedFor(r) !== r.quantity));

  protected async save(): Promise<void> {
    const store = this.storeId();
    const changes = this.changedRows();
    if (!store) return;
    if (changes.length === 0) {
      this.error.set('لم تتغير أي كمية عن رصيد النظام.');
      return;
    }
    for (const row of changes) {
      const err = quantityError(this.countedFor(row), this.referenceStore.products().get(row.productId)?.allowsFractions, {
        allowZero: true,
        label: 'الكمية المعدودة',
      });
      if (err) {
        this.error.set(`${this.productName(row.productId)}: ${err}`);
        return;
      }
    }
    await this.run(async () => {
      const { id } = await firstValueFrom(
        this.api.create({ warehouseId: store, adjustmentDate: todayCairo(), reason: this.reason(), reasonText: this.reasonText().trim() || null }),
      );
      this.createdId.set(id);
      for (const row of changes) {
        await firstValueFrom(this.api.addItem(id, { productId: row.productId, batchId: row.batchId, countedQuantity: this.countedFor(row)! }));
      }
      this.changed.emit();
      await firstValueFrom(this.api.confirm(id));
      this.toast.show('تم تأكيد التسوية — عُدّل رصيد المخزن.', 'success');
      this.detail.reload();
      this.referenceStore.invalidateAll();
      this.changed.emit();
    });
    // a refused confirm (threshold) leaves the Draft open in the drawer
    if (this.createdId()) this.detail.reload();
  }

  protected async confirm(): Promise<void> {
    const id = this.currentId();
    if (!id) return;
    await this.run(async () => {
      await firstValueFrom(this.api.confirm(id));
      this.toast.show('تم تأكيد التسوية — عُدّل رصيد المخزن.', 'success');
      this.detail.reload();
      this.referenceStore.invalidateAll();
      this.changed.emit();
    });
  }

  protected async discard(): Promise<void> {
    const id = this.currentId();
    if (!id) return;
    await this.run(async () => {
      await firstValueFrom(this.api.cancel(id));
      this.toast.show('تم إلغاء مسودة التسوية.', 'success');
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
