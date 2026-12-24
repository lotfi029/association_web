import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom, forkJoin, of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { RequestPurchaseResult } from '@data/kitchen/models/kv2.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsLoadError } from '@ui/load-state/load-state';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { KitchenPurchaseRows, type PurchaseFill, type PurchaseTarget } from './purchase-rows';

/** One line the window can buy for: its name, what it still lacks, and (KL) the warehouse and fund the PO follows. */
export interface PurchaseLineChoice {
  readonly id: string;
  readonly label: string;
  readonly hint: string | null;
  readonly warehouseId?: string | null;
  readonly warehouseNameAr?: string | null;
  readonly fundId?: string | null;
}

/**
 * KL (owner, 2026-12-05): «إنشاء أمر شراء» for several production lines at once: what the picked lines still lack in
 * `app-kitchen-purchase-rows`, with the lines themselves among its details. The order is created as a Draft. One line is
 * bought for inside its own window (`window/steps/buy-step.ts`).
 */
@Component({
  selector: 'app-kitchen-line-purchase-order-dialog',
  imports: [AmsDialog, AmsLoadError, KitchenPurchaseRows],
  template: `
    <ams-dialog
      [(open)]="open"
      title="إنشاء أمر شراء"
      subtitle="الأصناف التي تنقص البند"
      size="md"
      [saveLabel]="part()?.draft() ? 'إضافة إلى أمر الشراء' : 'إنشاء أمر الشراء'"
      [busy]="busy()"
      [dirty]="part()?.dirty() ?? false"
      testId="kitchen-po-dialog"
      (saved)="save()"
    >
      @if (open()) {
        @if (needs.error()) {
          <ams-load-error [compact]="true" message="تعذّر حساب ما ينقص البنود." (retried)="needs.reload()" />
        } @else {
          <app-kitchen-purchase-rows [items]="fills()" [target]="target()" [loading]="needs.isLoading() && !needs.hasValue()" [disabled]="busy()">
            @if (lines().length > 1) {
              <fieldset purchaseDetails>
                <legend>البنود</legend>
                @for (l of lines(); track l.id) {
                  <label>
                    <input type="checkbox" [checked]="picked().has(l.id)" (change)="toggle(l.id)" [attr.data-testid]="'po-line-' + l.id" />
                    <span>{{ l.label }}</span>
                    @if (l.hint) {
                      <span class="hint">{{ l.hint }}</span>
                    }
                  </label>
                }
              </fieldset>
            }
          </app-kitchen-purchase-rows>
        }
        @if (error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
      }
    </ams-dialog>
  `,
  styles: `
    fieldset { display: grid; gap: var(--s2); max-height: 30vh; margin: 0; padding: var(--s2) var(--s3); overflow-y: auto; border: 1px solid var(--border); border-radius: var(--r-input); }
    legend { padding: 0 var(--s1); font-weight: 600; }
    label { display: flex; flex-wrap: wrap; align-items: baseline; gap: var(--s2); cursor: pointer; }
    input { flex: none; }
    .hint { font-size: var(--fs-sm); color: var(--text-2); }
    .error { margin: var(--s3) 0 0; color: var(--danger); }
  `,
})
export class LinePurchaseOrderDialog {
  private readonly api = inject(KitchenProductionApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly lines = input<readonly PurchaseLineChoice[]>([]);
  /** The lines ticked when the window opens (empty = all). */
  readonly preselect = input<readonly string[]>([]);
  readonly done = output<RequestPurchaseResult>();

  protected readonly part = viewChild(KitchenPurchaseRows);
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      const ids = this.preselect().length ? this.preselect() : this.lines().map((l) => l.id);
      untracked(() => {
        this.picked.set(new Set(ids));
        this.error.set(null);
      });
    });
  }

  private readonly pickedLines = computed(() => this.lines().filter((l) => this.picked().has(l.id)));
  /** What each picked line still lacks (`toBuy`). */
  protected readonly needs = safeRxResource({
    params: () => (this.open() ? this.pickedLines() : undefined),
    stream: ({ params: lines }) => (lines.length ? forkJoin(lines.map((l) => this.api.lineMaterials(l.id))) : of([])),
  });
  protected readonly fills = computed<readonly PurchaseFill[]>(() => {
    const several = this.pickedLines().length > 1;
    const nameOf = new Map(this.lines().map((l) => [l.id, l.label]));
    return (this.needs.value() ?? []).flatMap((view) =>
      view.items
        .filter((i) => i.toBuy > 0)
        .map((i) => ({ itemId: i.itemId, nameAr: i.itemNameAr ?? '—', quantity: i.toBuy, unitPrice: i.unitPrice, lineId: view.lineId, lineName: several ? nameOf.get(view.lineId) : null })),
    );
  });
  /** The order goes to the lines' warehouse and is paid from the first one's fund, as the API does. */
  protected readonly target = computed<PurchaseTarget>(() => {
    const first = this.pickedLines()[0] ?? this.lines()[0];
    return {
      lineId: first?.id ?? null,
      lineName: this.pickedLines().length > 1 ? first.label : null,
      warehouseId: first?.warehouseId ?? null,
      warehouseNameAr: first?.warehouseNameAr ?? null,
      fundId: first?.fundId ?? null,
    };
  });

  protected toggle(id: string): void {
    const next = new Set(this.picked());
    if (!next.delete(id)) next.add(id);
    this.picked.set(next);
  }

  protected async save(): Promise<void> {
    const lineIds = this.pickedLines().map((l) => l.id);
    if (!lineIds.length) return this.error.set('اختر بندًا واحدًا على الأقل.');
    this.error.set(null);
    const entry = this.part()?.read();
    if (!entry) return;
    this.busy.set(true);
    try {
      const result = await firstValueFrom(this.api.createLinesPurchaseOrder({ lineIds, destinationWarehouseId: null, ...entry, sendForApproval: false }));
      this.toast.show(result.appended ? 'أُضيفت المواد إلى أمر الشراء.' : 'أُنشئ أمر الشراء كمسودة.', 'success');
      this.open.set(false);
      this.done.emit(result);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر إنشاء أمر الشراء.');
    } finally {
      this.busy.set(false);
    }
  }
}
