import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { number } from '@core/format/format';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { LineSupplyPlan } from '@data/kitchen/models/kv2.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';

/**
 * KW3/KW4 (BRD §10, SU-1..SU-4), KD-8: ask for a line's - or a whole request's - materials. Stock counts only in the
 * kitchen's own store; what the store lacks is bought (one purchase order). No main warehouse is offered. For one line
 * the dialog shows the supply plan first (from the kitchen store, to purchase).
 */
@Component({
  selector: 'app-kitchen-request-materials-dialog',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog
      [(open)]="open"
      [title]="lineId() ? 'طلب مواد البند' : 'طلب مواد الطلب'"
      size="lg"
      saveLabel="إرسال الطلب"
      [busy]="busy()"
      testId="kitchen-request-materials"
      (saved)="submit()"
    >
      <div class="formgrid">
        <p class="muted wide">يُحسب المتوفر من مخزن المطبخ فقط، ويُشترى ما ينقص بأمر شراء.</p>
        <ams-field kind="date" label="تاريخ التسليم المطلوب (اختياري)" [value]="deliveryDate()" (valueChange)="deliveryDate.set($any($event))" />
        <ams-field kind="textarea" label="ملاحظات (اختياري)" [value]="notes()" (valueChange)="notes.set($any($event) ?? '')" />
      </div>
      @if (lineId()) {
        @if (plan.isLoading() && !plan.hasValue()) {
          <p class="muted">جارٍ حساب خطة التوريد…</p>
        } @else if (plan.error()) {
          <p class="error">تعذّر حساب خطة التوريد.</p>
        } @else if (planValue(); as p) {
          <table class="mini" data-testid="kitchen-supply-plan">
            <thead>
              <tr>
                <th>الصنف</th><th class="n">المطلوب</th><th class="n">محتفظ به</th><th class="n">في الطريق</th>
                <th class="n">من مخزن المطبخ</th><th class="n">للشراء</th>
              </tr>
            </thead>
            <tbody>
              @for (i of p.items; track i.itemId) {
                <tr>
                  <td>{{ i.itemNameAr ?? '—' }}</td>
                  <td class="n" dir="ltr">{{ number(i.required) }}</td>
                  <td class="n" dir="ltr">{{ number(i.retained) }}</td>
                  <td class="n" dir="ltr">{{ number(i.pending) }}</td>
                  <td class="n" dir="ltr">{{ number(i.fromStore) }}</td>
                  <td class="n" dir="ltr">{{ number(i.purchase) }}</td>
                </tr>
              } @empty {
                <tr><td colspan="6" class="muted">لا شيء ينقص هذا البند.</td></tr>
              }
            </tbody>
          </table>
        }
      }
      @if (error(); as e) {
        <p class="error" role="alert">{{ e }}</p>
      }
    </ams-dialog>
  `,
  styles: `
    .wide { grid-column: 1 / -1; margin: 0; }
    .muted { color: var(--text-2); font-size: var(--fs-sm); }
    .error { color: var(--danger); font-size: var(--fs-sm); }
    .mini { width: 100%; border-collapse: collapse; font-size: var(--fs-sm); margin-top: var(--s3); }
    .mini th, .mini td { padding: var(--s2); border-bottom: 1px solid var(--border); text-align: start; }
    .mini th { color: var(--text-2); font-weight: 500; }
    .mini .n { text-align: end; }
  `,
})
export class RequestMaterialsDialog {
  private readonly api = inject(KitchenProductionApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  /** One line, or a whole request (exactly one of the two). */
  readonly lineId = input<string | null>(null);
  readonly requestId = input<string | null>(null);
  readonly done = output<void>();

  protected readonly deliveryDate = signal<string | null>(null);
  protected readonly notes = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly number = number;

  protected readonly plan = safeRxResource({
    params: () => (this.open() && this.lineId() ? { lineId: this.lineId()! } : undefined),
    stream: ({ params }) => this.api.supplyPlan(params.lineId),
  });
  protected readonly planValue = computed<LineSupplyPlan | null>(() => (this.plan.hasValue() ? (this.plan.value() ?? null) : null));

  constructor() {
    effect(() => {
      if (this.open()) {
        untracked(() => {
          this.deliveryDate.set(null);
          this.notes.set('');
          this.error.set(null);
        });
      }
    });
  }

  protected async submit(): Promise<void> {
    const body = { sourceWarehouseId: null, purchase: true, requestedDeliveryDate: this.deliveryDate(), notes: this.notes().trim() || null };
    this.busy.set(true);
    this.error.set(null);
    try {
      const lineId = this.lineId();
      const requestId = this.requestId();
      if (lineId) {
        const r = await firstValueFrom(this.api.requestMaterials(lineId, body));
        this.toast.show(`أُرسل طلب المواد ${r.number}.`, 'success');
      } else if (requestId) {
        const rs = await firstValueFrom(this.api.requestMaterialsForRequest(requestId, body));
        this.toast.show(rs.length ? `أُرسلت ${rs.length} طلبات مواد.` : 'لا شيء ينقص بنود الطلب.', 'success');
      }
      this.open.set(false);
      this.done.emit();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر إرسال الطلب.');
    } finally {
      this.busy.set(false);
    }
  }
}
