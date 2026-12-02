import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions, KitchenPermissions } from '@core/permissions/permissions';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import type { PurchaseOrderSummary } from '@data/inventory/models/purchase-order.model';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { RequestPurchaseResult } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { ToastBus } from '@util/toast-bus';

/** One line the window can buy for: its name and, when known, what it still lacks («ينقصه …»). */
export interface PurchaseLineChoice {
  readonly id: string;
  readonly label: string;
  readonly hint: string | null;
}

/**
 * KPW-5/6 (owner decision 3, «full flexibility»): «إنشاء أمر شراء» for a production request's lines. The caller passes the
 * lines it may buy for (approved, waiting for materials or ready) and which start ticked; the API buys what each still
 * lacks from the request's one plan. A supplier is optional (none = the request's default, else «الجمعية»), and the order
 * can be a new Draft PO or lines added to a Draft PO of the kitchen store that already exists. Finance approves and sends it.
 */
@Component({
  selector: 'app-kitchen-purchase-order-dialog',
  imports: [AmsDialog, AmsField, AmsSupplierLookupPicker],
  template: `
    <ams-dialog
      [(open)]="open"
      title="إنشاء أمر شراء"
      subtitle="لما ينقص البنود المختارة - تعتمده المالية قبل إرساله"
      size="md"
      saveLabel="إنشاء أمر الشراء"
      [busy]="busy()"
      [dirty]="dirty()"
      testId="kitchen-po-dialog"
      (saved)="save()"
    >
      <div class="rows">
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
          } @empty {
            <p class="muted">لا بنود تنتظر مواد.</p>
          }
        </fieldset>
        <ams-supplier-lookup-picker
          label="المورد (اختياري)"
          type="Vendor"
          [search]="searchSuppliers"
          [selectedLabel]="supplierLabel()"
          [value]="supplierId()"
          (valueChange)="supplierId.set($event); dirty.set(true)"
        />
        <p class="muted small">بلا مورد: مورد الطلب إن وُجد، وإلا «الجمعية». الأسعار اختيارية هنا وتُكتب عند الاستلام.</p>
        @if (drafts().length) {
          <ams-field kind="select" label="أمر الشراء" [options]="poOptions()" [value]="poId()" (valueChange)="poId.set($any($event) ?? ''); dirty.set(true)" />
        }
        @if (error(); as e) {
          <p class="error" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styles: `
    .rows { display: grid; gap: var(--s3); }
    .lines { border: 1px solid var(--border); border-radius: var(--radius); padding: var(--s2) var(--s3); margin: 0; display: grid; gap: var(--s2); max-height: 40vh; overflow-y: auto; }
    .lines legend { padding: 0 var(--s1); font-weight: 600; }
    .line { display: flex; align-items: baseline; gap: var(--s2); flex-wrap: wrap; cursor: pointer; }
    .line input { flex: none; }
    .name { font-weight: 500; }
    .small { font-size: 0.85em; }
    .muted { color: var(--muted); margin: 0; }
    .error { color: var(--danger); margin: 0; }
  `,
})
export class PurchaseOrderDialog {
  private readonly api = inject(KitchenProductionApiService);
  private readonly orders = inject(PurchaseOrdersApiService);
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly requestId = input.required<string>();
  readonly kitchenId = input<string | null>(null);
  readonly lines = input<readonly PurchaseLineChoice[]>([]);
  /** The lines ticked when the window opens (empty = all). */
  readonly preselect = input<readonly string[]>([]);
  readonly done = output<RequestPurchaseResult>();

  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly picked = signal<ReadonlySet<string>>(new Set());
  protected readonly supplierId = signal<string | null>(null);
  protected readonly poId = signal('');
  protected readonly drafts = signal<readonly PurchaseOrderSummary[]>([]);
  protected readonly busy = signal(false);
  protected readonly dirty = signal(false);
  protected readonly error = signal<string | null>(null);

  protected readonly supplierLabel = computed(() => {
    const id = this.supplierId();
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? null) : null;
  });
  protected readonly poOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'أمر شراء جديد' },
    ...this.drafts().map((d) => ({ value: d.id, label: `إضافة إلى ${d.number} (مسودة${d.supplierNameAr ? ' — ' + d.supplierNameAr : ''})` })),
  ]);

  private readonly canListOrders = computed(() =>
    this.permissions.hasAny([InventoryPermissions.PurchaseOrders.View, InventoryPermissions.PurchaseOrders.FinanceApprove, KitchenPermissions.Purchases.Receive]),
  );

  private readonly onOpen = effect(() => {
    if (!this.open()) return;
    const pre = this.preselect();
    this.picked.set(new Set(pre.length ? pre : this.lines().map((l) => l.id)));
    this.supplierId.set(null);
    this.poId.set('');
    this.dirty.set(false);
    this.error.set(null);
    void this.loadDrafts();
  });

  private async loadDrafts(): Promise<void> {
    const kitchen = this.kitchenId();
    if (!kitchen || !this.canListOrders()) return this.drafts.set([]);
    try {
      this.drafts.set(await firstValueFrom(this.orders.list({ status: 'Draft', kitchenId: kitchen, kind: 'Kitchen' })));
    } catch {
      this.drafts.set([]);
    }
  }

  protected toggle(id: string): void {
    const next = new Set(this.picked());
    if (next.has(id)) next.delete(id);
    else next.add(id);
    this.picked.set(next);
    this.dirty.set(true);
  }

  protected async save(): Promise<void> {
    const ids = this.lines()
      .map((l) => l.id)
      .filter((id) => this.picked().has(id));
    if (!ids.length) return this.error.set('اختر بندًا واحدًا على الأقل.');
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(
        this.api.createPurchaseOrder(this.requestId(), { lineIds: ids, supplierId: this.supplierId(), purchaseOrderId: this.poId() || null }),
      );
      this.toast.show(result.appended ? 'أُضيفت المواد إلى أمر الشراء.' : 'أُنشئ أمر الشراء وينتظر اعتماد المالية.', 'success');
      this.open.set(false);
      this.done.emit(result);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر إنشاء أمر الشراء.');
    } finally {
      this.busy.set(false);
    }
  }
}
