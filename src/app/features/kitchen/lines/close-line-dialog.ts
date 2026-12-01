import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { number } from '@core/format/format';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { LineCardMaterial, LineDisposition, WarehouseLookupItem } from '@data/kitchen/models/kv2.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/** API `LineClosing` actions (KM-5). */
type Action = 'Retain' | 'Return' | 'Waste';

interface DispositionRow {
  readonly material: LineCardMaterial;
  action: Action;
  targetWarehouseId: string | null;
}

/**
 * KW4 (BRD §9.1 "Closing a line", KM-5): close-out (a ToClose line - `Kitchen.Production.Produce`) or close short (any open
 * line, with a reason - `Kitchen.Production.Cancel`). Every item the line still retains gets one disposition: keep it in
 * the kitchen store (shared stock), return it to an active main warehouse, or waste it.
 */
@Component({
  selector: 'app-kitchen-close-line-dialog',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog
      [(open)]="open"
      [title]="mode() === 'out' ? 'إغلاق البند (مكتمل)' : 'إغلاق البند ناقصًا'"
      size="lg"
      [danger]="mode() === 'short'"
      [saveLabel]="mode() === 'out' ? 'إغلاق البند' : 'إغلاق ناقصًا'"
      [busy]="busy()"
      testId="kitchen-close-line"
      (saved)="submit()"
    >
      @if (mode() === 'short') {
        <ams-field kind="textarea" label="سبب الإغلاق" [value]="reason()" (valueChange)="reason.set($any($event) ?? '')" />
      }
      @if (rows().length) {
        <p class="muted">ما زال البند يحتفظ بهذه المواد. حدّد مصير كل منها:</p>
        <table class="mini" data-testid="kitchen-close-dispositions">
          <thead><tr><th>الصنف</th><th class="n">المحتفظ به</th><th>المصير</th><th>المخزن</th></tr></thead>
          <tbody>
            @for (r of rows(); track r.material.itemId; let i = $index) {
              <tr>
                <td>{{ r.material.itemNameAr ?? '—' }}</td>
                <td class="n" dir="ltr">{{ number(r.material.retained) }}</td>
                <td>
                  <select [value]="r.action" (change)="setAction(i, $event)" aria-label="المصير">
                    <option value="Retain">يبقى في مخزن المطبخ (مشترك)</option>
                    <option value="Return">إرجاع لمخزن رئيسي</option>
                    <option value="Waste">هدر</option>
                  </select>
                </td>
                <td>
                  @if (r.action === 'Return') {
                    <select [value]="r.targetWarehouseId ?? ''" (change)="setWarehouse(i, $event)" aria-label="المخزن">
                      <option value="">اختر…</option>
                      @for (w of warehouses(); track w.id) {
                        <option [value]="w.id">{{ w.nameAr }}</option>
                      }
                    </select>
                  } @else {
                    <span class="muted">—</span>
                  }
                </td>
              </tr>
            }
          </tbody>
        </table>
      } @else {
        <p class="muted">لا يحتفظ البند بأي مواد.</p>
      }
      <p class="impact" data-testid="kitchen-close-impact">{{ impact() }}</p>
      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    .muted { color: var(--text-2); font-size: var(--fs-sm); }
    .error { color: var(--danger); font-size: var(--fs-sm); }
    .impact { margin: 0; padding: var(--s2) var(--s3); border-radius: var(--r-sm); background: var(--accent-bg); color: var(--accent-fg); font-size: var(--fs-sm); }
    .mini { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); margin-block: var(--s3); }
    .mini th, .mini td { padding: var(--s2); border-bottom: 1px solid var(--border); text-align: start; }
    .mini th { color: var(--text-2); font-weight: 500; }
    .mini .n { text-align: end; }
  `,
})
export class CloseLineDialog {
  private readonly api = inject(KitchenRunsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  readonly open = model(false);
  readonly mode = input<'out' | 'short'>('out');
  readonly lineId = input.required<string>();
  /** The card's materials; only those with something retained get a disposition. */
  readonly materials = input<readonly LineCardMaterial[]>([]);
  readonly closed = output<void>();

  protected readonly rows = signal<DispositionRow[]>([]);
  protected readonly reason = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly number = number;

  private readonly warehouseRes = safeHttpResource<readonly WarehouseLookupItem[]>(() =>
    this.open() && this.permissions.has(KitchenPermissions.Kitchens.View) ? '/api/kitchen/lookups/warehouses' : undefined,
  );
  protected readonly warehouses = computed(() => (this.warehouseRes.value() ?? []).filter((w) => w.isActive && !w.kitchenId));

  constructor() {
    effect(() => {
      if (this.open()) {
        const materials = this.materials();
        untracked(() => {
          this.rows.set(materials.filter((m) => m.retained > 0).map((material) => ({ material, action: 'Retain', targetWarehouseId: null })));
          this.reason.set('');
          this.error.set(null);
        });
      }
    });
  }

  /** K-R3 (action windows A): what the confirm will do, before it is pressed. */
  protected readonly impact = computed(() => {
    const rs = this.rows();
    const n = (a: Action) => rs.filter((r) => r.action === a).length;
    const parts = [
      `يغلق البند${this.mode() === 'short' ? ' ناقصًا' : ''}`,
      n('Retain') ? `يبقى ${n('Retain')} صنف مشتركًا في مخزن المطبخ` : '',
      n('Return') ? `يُرجَع ${n('Return')} صنف لمخزن رئيسي` : '',
      n('Waste') ? `يُسجَّل ${n('Waste')} صنف هدرًا` : '',
    ].filter(Boolean);
    return parts.join('، ') + '.';
  });

  protected setAction(index: number, event: Event): void {
    const action = (event.target as HTMLSelectElement).value as Action;
    this.rows.update((rs) => rs.map((r, i) => (i === index ? { ...r, action } : r)));
  }

  protected setWarehouse(index: number, event: Event): void {
    const id = (event.target as HTMLSelectElement).value || null;
    this.rows.update((rs) => rs.map((r, i) => (i === index ? { ...r, targetWarehouseId: id } : r)));
  }

  protected async submit(): Promise<void> {
    if (this.mode() === 'short' && !this.reason().trim()) {
      this.error.set('اكتب سبب الإغلاق.');
      return;
    }
    if (this.rows().some((r) => r.action === 'Return' && !r.targetWarehouseId)) {
      this.error.set('اختر المخزن لكل صنف يُرجَع.');
      return;
    }
    const dispositions: LineDisposition[] = this.rows().map((r) => ({
      itemId: r.material.itemId,
      action: r.action,
      targetWarehouseId: r.action === 'Return' ? r.targetWarehouseId : null,
    }));
    this.busy.set(true);
    this.error.set(null);
    try {
      if (this.mode() === 'out') await firstValueFrom(this.api.closeOut(this.lineId(), { dispositions }));
      else await firstValueFrom(this.api.closeShort(this.lineId(), { reason: this.reason().trim(), dispositions }));
      this.toast.show('أُغلق البند.', 'success');
      this.open.set(false);
      this.closed.emit();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر إغلاق البند.');
    } finally {
      this.busy.set(false);
    }
  }
}
