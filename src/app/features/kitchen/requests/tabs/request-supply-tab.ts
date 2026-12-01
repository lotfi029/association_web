import { Component, computed, inject, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { number } from '@core/format/format';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { MaterialRequestSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { safeRxResource } from '@util/safe-resource';
import { kitchenPill } from '../../shared/kitchen-pill';

/**
 * KD-2: «التوريد» of a production request - the material requests its approval raised (one per line and source warehouse),
 * each with its transfer and, for what was missing, the one purchase order of the request. Read from the kitchen's material
 * requests of the request's season, kept to the request's own lines.
 */
@Component({
  selector: 'app-kitchen-request-supply-tab',
  imports: [RouterLink, AmsCard, AmsDate, AmsPill],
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
                <a [routerLink]="['/kitchen/supply']" [queryParams]="{ tab: 'purchase-orders', open: po.id }" dir="ltr" [attr.data-testid]="'supply-po-' + po.number">{{ po.number }}</a>
                <ams-pill [variant]="pp.variant">{{ pp.label }}</ams-pill>
              </li>
            }
          </ul>
          <p class="muted">يعتمده مدير المطبخ (يختار المورد) ثم المدير المالي، ويستلمه المطبخ بالسعر الفعلي.</p>
        </ams-card>
      }
      <ams-card heading="طلبات المواد">
        <div class="scroll">
          <table class="mini" data-testid="request-supply-table">
            <thead>
              <tr><th>الطلب</th><th>البند</th><th>من</th><th>مطلوب قبل</th><th>الأصناف</th><th>التحويل</th><th>الحالة</th></tr>
            </thead>
            <tbody>
              @for (m of rows(); track m.id) {
                @let st = pill(m.status);
                <tr>
                  <td dir="ltr">{{ m.number }}</td>
                  <td>
                    @if (m.lineId) {
                      <a [routerLink]="['/kitchen/lines', m.lineId]" dir="ltr">{{ m.lineNumber }}</a>
                    } @else {
                      —
                    }
                  </td>
                  <td>{{ warehouse(m.sourceWarehouseId) }}</td>
                  <td><ams-date [value]="m.neededBy" /></td>
                  <td>
                    @for (l of m.lines; track l.itemId) {
                      <span class="item">
                        {{ l.itemNameAr ?? '—' }}
                        @if (l.transferQty > 0) {
                          · تحويل <span dir="ltr">{{ number(l.receivedQty) }} / {{ number(l.transferQty) }}</span>
                        }
                        @if (l.purchaseQty > 0) {
                          · شراء <span dir="ltr">{{ number(l.purchaseReceivedQty) }} / {{ number(l.purchaseQty) }}</span>
                        }
                      </span>
                    }
                  </td>
                  <td>
                    @if (m.transferDocumentNumber) {
                      @let tp = transferPill(m.transferStatus);
                      <span dir="ltr">{{ m.transferDocumentNumber }}</span>
                      <ams-pill [variant]="tp.variant">{{ tp.label }}</ams-pill>
                    } @else {
                      —
                    }
                  </td>
                  <td><ams-pill [variant]="st.variant">{{ st.label }}</ams-pill></td>
                </tr>
              } @empty {
                <tr><td colspan="7" class="muted">لا طلبات مواد بعد - تُنشأ عند اعتماد الطلب أو من «طلب المواد».</td></tr>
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
    .scroll { overflow-x: auto; }
    .item { display: block; }
    .pos { list-style: none; margin: 0; padding: 0; display: flex; flex-direction: column; gap: var(--s2); }
    .pos li { display: flex; align-items: center; gap: var(--s2); }
  `,
})
export class RequestSupplyTab {
  private readonly api = inject(KitchenProductionApiService);
  private readonly reference = inject(ReferenceStore);
  protected readonly number = number;

  readonly kitchenId = input.required<string>();
  readonly seasonId = input.required<string>();
  readonly lineIds = input.required<readonly string[]>();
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
  protected transferPill(status: string | null) {
    return kitchenPill('kitchenTransferStatus', status);
  }
  protected poPill(status: string | null) {
    return docStatusPill(status ?? '');
  }
  protected warehouse(id: string): string {
    return this.reference.warehouses().get(id)?.nameAr ?? '—';
  }
}
