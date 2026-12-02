import { Component, computed, inject, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import { number } from '@core/format/format';
import { PURCHASE_ORDER_WINDOW } from '@core/kitchen/purchase-order-window';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { MaterialRequestSummary } from '@data/kitchen/models/kv2.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { safeRxResource } from '@util/safe-resource';
import { kitchenPill } from '../../shared/kitchen-pill';

/**
 * KD-2 / KD-N: the purchase part of «المواد والشراء» of a production request - the one purchase order its approval raised
 * (its next step opens the PO window in place: kitchen approval, finance approval, receipt) and the material requests behind
 * it, one per line. Supply comes only from the kitchen store (KD-7), so there is no source warehouse or transfer to show.
 * Read from the kitchen's material requests of the request's season, kept to the request's own lines.
 */
@Component({
  selector: 'app-kitchen-request-supply-tab',
  imports: [RouterLink, AmsButton, AmsCard, AmsDate, AmsPill],
  template: `
    @if (res.error()) {
      <p class="note note--danger" role="status">تعذّر تحميل طلبات المواد. <button type="button" class="linklike" (click)="reload()">إعادة المحاولة</button></p>
    } @else if (res.hasValue()) {
      @if (purchaseOrders().length) {
        <ams-card heading="أمر الشراء">
          <ul class="pos">
            @for (po of purchaseOrders(); track po.id) {
              @let pp = poPill(po.status);
              <li>
                <span dir="ltr">{{ po.number }}</span>
                <ams-pill [variant]="pp.variant">{{ pp.label }}</ams-pill>
                <ams-button size="sm" [variant]="nextStep(po.status) ? 'primary' : 'secondary'" [attr.data-testid]="'supply-po-' + po.number" (click)="openPo(po.id)">
                  {{ nextStep(po.status) ?? 'فتح أمر الشراء' }}
                </ams-button>
              </li>
            }
          </ul>
          <p class="muted">الخطوات: يعتمده مدير المطبخ ويختار المورد، ثم يعتمده المدير المالي، ثم يستلمه المطبخ بالسعر الفعلي.</p>
        </ams-card>
      }
      <ams-card heading="طلبات المواد لكل بند">
        <div class="scroll">
          <table class="mini" data-testid="request-supply-table">
            <thead>
              <tr><th>الطلب</th><th>البند</th><th>مطلوب قبل</th><th>الأصناف</th><th>الحالة</th></tr>
            </thead>
            <tbody>
              @for (m of rows(); track m.id) {
                @let st = pill(m.status);
                <tr>
                  <td dir="ltr">{{ m.number }}</td>
                  <td>
                    @if (m.lineId) {
                      <a [routerLink]="['/kitchen/lines', m.lineId]">{{ lineName(m.lineId, m.lineNumber) }}</a>
                    } @else {
                      —
                    }
                  </td>
                  <td><ams-date [value]="m.neededBy" /></td>
                  <td>
                    @for (l of m.lines; track l.itemId) {
                      <span class="item">
                        {{ l.itemNameAr ?? '—' }}
                        @if (l.purchaseQty > 0) {
                          · استُلم <span dir="ltr">{{ number(l.purchaseReceivedQty) }} / {{ number(l.purchaseQty) }}</span>
                        }
                      </span>
                    }
                  </td>
                  <td><ams-pill [variant]="st.variant">{{ st.label }}</ams-pill></td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="muted">لا شيء للشراء بعد - يُطلب ما ينقص تلقائيًا عند اعتماد الطلب.</td></tr>
              }
            </tbody>
          </table>
        </div>
      </ams-card>
    } @else {
      <div class="loading">جارٍ التحميل…</div>
    }
  `,
  styleUrl: '../../lines/kitchen-page.scss',
  styles: `
    .scroll { overflow-x: auto; position: relative; }
    .item { display: block; }
    .pos { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
    .pos li { display: flex; align-items: center; gap: var(--s2); }
  `,
})
export class RequestSupplyTab {
  private readonly api = inject(KitchenProductionApiService);
  private readonly poWindow = inject(PURCHASE_ORDER_WINDOW);
  protected readonly number = number;

  readonly kitchenId = input.required<string>();
  readonly seasonId = input.required<string>();
  readonly lineIds = input.required<readonly string[]>();
  /** Each line's display name (its own name, else its meal's), by id. */
  readonly lineNames = input<ReadonlyMap<string, string>>(new Map());
  /** A PO action ran - the page reads the request again. */
  readonly changed = output<void>();
  /** Bumped by the page after an approve or a material request, so the tab reads again. */
  readonly version = input(0);

  protected readonly res = safeRxResource({
    params: () => ({ kitchenId: this.kitchenId(), seasonId: this.seasonId(), v: this.version() }),
    stream: ({ params }) => this.api.materialRequests({ kitchenId: params.kitchenId, seasonId: params.seasonId }),
  });
  protected readonly rows = computed<readonly MaterialRequestSummary[]>(() => {
    const ids = new Set(this.lineIds());
    const all = this.res.hasValue() ? (this.res.value() ?? []) : [];
    return all.filter((m) => m.lineId !== null && ids.has(m.lineId)).slice().sort((a, b) => a.number.localeCompare(b.number));
  });
  protected readonly purchaseOrders = computed(() => {
    const seen = new Map<string, { id: string; number: string; status: string | null }>();
    for (const m of this.rows()) {
      if (m.purchaseOrderId && !seen.has(m.purchaseOrderId)) seen.set(m.purchaseOrderId, { id: m.purchaseOrderId, number: m.purchaseOrderNumber ?? '—', status: m.purchaseOrderStatus });
    }
    return [...seen.values()];
  });

  reload(): void {
    this.res.reload();
  }
  protected pill(status: string) {
    return kitchenPill('kitchenMaterialRequestStatus', status);
  }
  protected poPill(status: string | null) {
    return docStatusPill(status ?? '');
  }
  protected lineName(id: string, number: string | null): string {
    return this.lineNames().get(id) ?? number ?? '—';
  }
  /** The PO's next step, by its status; null once nothing is left to do on it. */
  protected nextStep(status: string | null): string | null {
    switch (status) {
      case 'Draft':
        return 'اعتماد المطبخ';
      case 'KitchenApproved':
        return 'اعتماد المالية';
      case 'Sent':
      case 'PartiallyReceived':
        return 'استلام';
      default:
        return null;
    }
  }
  protected openPo(id: string): void {
    this.poWindow.open(id, {
      changed: () => {
        this.reload();
        this.changed.emit();
      },
    });
  }
}
