import { Component, computed, inject, input, output } from '@angular/core';
import { money, number } from '@core/format/format';
import type { DocStatus, DocumentLine, DocumentPreview, DocumentPreviewRow } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsTableCards } from '@ui/table/table-cards';

/**
 * «الأثر على الرصيد» (association_docs#237): per item and warehouse the balance before, the change and the balance after, in the
 * stock unit - what finishing the document will do, or what it did. The average cost has its column only when the server sends it.
 * Why a document cannot be finished is said by who draws this (`problems`), at the top of the document.
 */
@Component({
  selector: 'app-document-effect',
  imports: [AmsLoadError, AmsLoading, AmsTableCards],
  template: `
    <section aria-label="الأثر على الرصيد" class="block">
      <h2 class="section-h">الأثر على الرصيد</h2>
      @if (preview(); as p) {
        @if (p.rows.length) {
          <table amsCards class="lines ams-cards-phone" data-testid="doc-effect">
            <thead>
              <tr>
                <th scope="col">الصنف</th>
                <th scope="col">المخزن</th>
                <th scope="col" class="num">قبل</th>
                <th scope="col" class="num">التغيير</th>
                <th scope="col" class="num">بعد</th>
                @if (hasRate()) {
                  <th scope="col" class="num">متوسط التكلفة</th>
                }
              </tr>
            </thead>
            <tbody>
              @for (r of p.rows; track r.itemId + r.warehouseId) {
                <tr>
                  <th scope="row"><strong>{{ item(r)?.itemNameAr ?? '—' }}</strong></th>
                  <td data-label="المخزن">{{ warehouse(r) }}</td>
                  <td class="num" data-label="قبل">{{ number(r.qtyBefore) }}</td>
                  <td class="num" data-label="التغيير" [class.in]="r.qtyChange > 0" [class.out]="r.qtyChange < 0">
                    <bdi dir="ltr">{{ r.qtyChange > 0 ? '+' : '' }}{{ number(r.qtyChange) }}</bdi> {{ unit(r) }}
                  </td>
                  <td class="num" data-label="بعد"><strong>{{ number(r.qtyAfter) }}</strong></td>
                  @if (hasRate()) {
                    <td class="num" data-label="متوسط التكلفة">
                      {{ money(r.rateAfter) }}
                      @if (r.rateBefore !== r.rateAfter && r.qtyBefore > 0) {
                        <span class="was">كان {{ money(r.rateBefore) }}</span>
                      }
                    </td>
                  }
                </tr>
              }
            </tbody>
          </table>
        } @else {
          <p class="muted" data-testid="doc-no-effect">{{ nothing() }}</p>
        }
        @if (p.adjustmentValue !== null && p.rows.length) {
          <p class="muted">قيمة التسوية {{ money(p.adjustmentValue) }}</p>
        }
      } @else if (failed()) {
        <ams-load-error message="تعذّر حساب الأثر على الرصيد." (retried)="retried.emit()" />
      } @else {
        <ams-loading [rows]="2" />
      }
    </section>
  `,
  styleUrl: './document-parts.scss',
})
export class DocumentEffect {
  private readonly reference = inject(ReferenceStore);

  readonly preview = input<DocumentPreview | null>(null);
  readonly failed = input(false);
  /** The document's own lines: they name the items and their stock unit. */
  readonly lines = input.required<readonly Pick<DocumentLine, 'itemId' | 'itemNameAr' | 'stockUomId'>[]>();
  readonly status = input.required<DocStatus>();
  readonly retried = output<void>();

  protected readonly number = number;
  protected readonly money = money;
  private readonly byItem = computed(() => new Map(this.lines().map((l) => [l.itemId, l])));
  protected readonly hasRate = computed(() => (this.preview()?.rows ?? []).some((r) => r.rateAfter !== null));
  protected readonly nothing = computed(() => {
    if (this.preview()?.problems.length) return 'يظهر الأثر بعد إكمال البيانات.';
    return this.status() === 'Draft' ? 'لا يتغير أي رصيد بهذا المستند.' : 'لم يتغير أي رصيد بهذا المستند.';
  });

  protected item(r: DocumentPreviewRow) {
    return this.byItem().get(r.itemId);
  }
  protected unit(r: DocumentPreviewRow): string {
    return this.reference.units().get(this.item(r)?.stockUomId ?? '')?.nameAr ?? '';
  }
  protected warehouse(r: DocumentPreviewRow): string {
    return this.reference.warehouses().get(r.warehouseId)?.nameAr ?? '—';
  }
}
