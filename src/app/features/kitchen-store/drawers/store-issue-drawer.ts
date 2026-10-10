import { HttpErrorResponse, httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, resource, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { KitchenIssuesApiService } from '@data/inventory/kitchen-issues-api.service';
import type { KitchenIssueDetail } from '@data/inventory/models/kitchen-issue.model';
import type { OpenKitchenRequestItem } from '@data/inventory/models/kitchen-request.model';
import { StockApiService } from '@data/inventory/stock-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { useResolvedNames } from '@data/reference/use-resolved-names';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsStatusFlow, docStatusPill } from '@ui/status-flow/status-flow';

/**
 * W4 (KS-W1 W3, prototype v3.5 `issueFromReq` from the kitchen store) — «صرف من المخزن»: issues a kitchen's open
 * material request from its own store. Shows each line's remaining quantity next to the store's balance, then
 * «إنشاء إذن صرف» creates the issue (`POST /api/inventory/kitchen-issues` with the request) and adds each remaining
 * line capped at the balance (batches are allocated by the server, nearest expiry first); «تأكيد الصرف» confirms it,
 * which sends the delivery to the kitchen. `Inventory.KitchenIssues.*` OR `Kitchen.Store.Operate`, under the
 * managed-from rule.
 */
@Component({
  selector: 'app-store-issue-drawer',
  imports: [AmsButton, AmsDrawer, AmsStatusFlow],
  templateUrl: './store-issue-drawer.html',
  styleUrl: './store-drawers.scss',
})
export class StoreIssueDrawer {
  private readonly api = inject(KitchenIssuesApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly number = number;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly docStatusPill = docStatusPill;

  readonly storeId = input<string | null>(null);
  readonly storeName = input<string>('');
  /** The request to issue from (a new issue), or null with `issueId` for an existing one. */
  readonly request = input<OpenKitchenRequestItem | null>(null);
  readonly issueId = input<string | null>(null);
  readonly open = input(false);
  readonly canOperate = input(false);
  readonly closed = output<void>();
  readonly changed = output<void>();

  private readonly createdId = signal<string | null>(null);
  protected readonly currentId = computed(() => this.issueId() ?? this.createdId());

  protected readonly detail = httpResource<KitchenIssueDetail>(() => {
    const id = this.currentId();
    return this.open() && id ? `/api/inventory/kitchen-issues/${id}` : undefined;
  });

  private readonly stockApi = inject(StockApiService);
  /** WEBF-2: every stock row of the store (`listAll`) — a balance from the first 200 rows only drops issue lines. */
  private readonly stock = resource({
    params: () => {
      const store = this.storeId();
      return this.open() && store && !this.currentId() ? { store } : undefined;
    },
    loader: ({ params }) => this.stockApi.listAll(params.store),
  });

  /** productId → the store's balance (all batches). */
  protected readonly balance = computed(() => {
    const map = new Map<string, number>();
    for (const row of this.stock.hasValue() ? this.stock.value().items : []) map.set(row.productId, (map.get(row.productId) ?? 0) + row.quantity);
    return map;
  });

  protected readonly remaining = computed(() =>
    (this.request()?.lines ?? [])
      .map((l) => ({ productId: l.productId, remaining: Math.round((l.requestedQty - l.issuedQty) * 1000) / 1000, requested: l.requestedQty, issued: l.issuedQty }))
      .filter((l) => l.remaining > 0),
  );
  protected readonly short = computed(() => this.remaining().some((l) => (this.balance().get(l.productId) ?? 0) < l.remaining));

  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    useResolvedNames(
      computed(() => [
        ...new Set([...(this.request()?.lines ?? []).map((l) => l.productId), ...(this.detail.value()?.items ?? []).map((i) => i.productId)]),
      ]),
      'product',
    );
    effect(() => {
      if (!this.open()) {
        this.createdId.set(null);
        this.error.set(null);
      }
    });
  }

  protected async createIssue(): Promise<void> {
    const request = this.request();
    const store = this.storeId();
    if (!request || !store) return;
    const lines = this.remaining()
      .map((l) => ({ productId: l.productId, quantity: Math.min(l.remaining, this.balance().get(l.productId) ?? 0) }))
      .filter((l) => l.quantity > 0);
    if (lines.length === 0) {
      this.error.set('لا رصيد في المخزن لأي بند متبقٍ من هذا الطلب.');
      return;
    }
    await this.run(async () => {
      const { id } = await firstValueFrom(this.api.create({ warehouseId: store, kitchenId: request.kitchenId, requestId: request.id }));
      this.createdId.set(id);
      for (const line of lines) await firstValueFrom(this.api.addItem(id, { productId: line.productId, quantity: line.quantity, overrideBatchId: null }));
      this.detail.reload();
      this.toast.show('أُنشئ إذن الصرف — راجع الدفعات ثم أكّده.', 'success');
      this.changed.emit();
    });
  }

  protected async removeItem(itemId: string): Promise<void> {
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
      this.toast.show(`تم تأكيد الصرف ${this.detail.value()?.number ?? ''} — أُرسلت الشحنة إلى المطبخ لاستلامها.`, 'success');
      this.detail.reload();
      this.referenceStore.invalidateAll();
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

  protected kitchenName(id: string): string {
    return this.referenceStore.kitchens().get(id)?.nameAr ?? '—';
  }
}
