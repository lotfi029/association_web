import { Component, computed, inject, input } from '@angular/core';
import { formatDateOnly } from '@core/date/date';
import { money, number, qty } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import type { DocumentDetail, DocumentLine } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { isolate } from '@util/date';
import { docTypeText, lineAmount, linesTotal, primaryWarehouse } from '../shared/document-rules';

/**
 * A finished stock document on paper (association_docs#240): the shared print page around its two sides and its items. It is only on
 * paper (`print-only`). It stands beside the document's window and never inside it: the window cuts what is longer than itself.
 */
@Component({
  selector: 'app-document-sheet',
  imports: [AmsPrintPage],
  template: `
    @let d = doc();
    <ams-print-page data-testid="doc-sheet" [title]="title()" [subtitle]="subtitle()" [signers]="signers">
      <div class="print-only sheet">
        <dl>
          <div>
            <dt>من</dt>&ngsp;<dd data-testid="sheet-from">{{ sides().from }}</dd>
          </div>
          <div>
            <dt>إلى</dt>&ngsp;<dd data-testid="sheet-to">{{ sides().to }}</dd>
          </div>
          @for (f of facts(); track f.label) {
            <div>
              <dt>{{ f.label }}</dt>&ngsp;<dd>{{ f.text }}</dd>
            </div>
          }
        </dl>
        <table data-testid="sheet-lines">
          <thead>
            <tr>
              <th scope="col">م</th>
              <th scope="col">الصنف</th>
              @if (isCount()) {
                <th scope="col">الرصيد</th>
                <th scope="col">المعدود</th>
                <th scope="col">الفرق</th>
              } @else {
                <th scope="col">{{ wasReceived() ? 'أُرسل' : 'الكمية' }}</th>
                @if (wasReceived()) {
                  <th scope="col">استُلم</th>
                }
                @if (hasPrices()) {
                  <th scope="col">سعر الوحدة</th>
                  <th scope="col">القيمة</th>
                }
              }
            </tr>
          </thead>
          <tbody>
            @for (l of d.lines; track l.id) {
              <tr>
                <td>{{ $index + 1 }}</td>
                <td>{{ l.itemNameAr }} <bdi dir="ltr">{{ l.itemCode }}</bdi></td>
                @if (isCount()) {
                  <td>{{ qty(l.systemQty, unit(l.stockUomId)) }}</td>
                  <td>{{ l.countedQty === null ? 'لم يُعدّ' : qty(l.countedQty, unit(l.stockUomId)) }}</td>
                  <td>
                    <bdi dir="ltr">{{ number(l.difference) }}</bdi>
                    @if (l.difference !== null) {
                      &ngsp;{{ unit(l.stockUomId) }}
                    }
                  </td>
                } @else {
                  <td>
                    {{ qty(l.qty, unit(l.uomId)) }}
                    @if (l.uomId !== l.stockUomId) {
                      &ngsp;<span class="stock">{{ qty(l.stockQty, unit(l.stockUomId)) }}</span>
                    }
                  </td>
                  @if (wasReceived()) {
                    <td>{{ qty(l.receivedQty, unit(l.uomId)) }}</td>
                  }
                  @if (hasPrices()) {
                    <td>{{ money(l.rate) }}</td>
                    <td>{{ money(lineAmount(l)) }}</td>
                  }
                }
              </tr>
              @if (serials(l); as numbers) {
                <tr class="serials">
                  <td></td>
                  <td [attr.colspan]="columns() - 1">
                    الأرقام التسلسلية:
                    @for (n of numbers; track $index; let last = $last) {<bdi dir="ltr">{{ n }}</bdi>{{ last ? '' : '، ' }}}
                  </td>
                </tr>
              }
            }
          </tbody>
          @if (hasPrices()) {
            <tfoot>
              <tr>
                <td colspan="4">الإجمالي</td>
                <td>{{ money(total()) }}</td>
              </tr>
            </tfoot>
          }
        </table>
        @if (d.notes) {
          <p class="notes" data-testid="sheet-notes"><strong>ملاحظات:</strong>&ngsp;{{ d.notes }}</p>
        }
      </div>
    </ams-print-page>
  `,
  styles: `
    dl {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: var(--s2) var(--s4);
      margin: 0 0 var(--s3);
    }
    dl div {
      display: flex;
      gap: var(--s2);
    }
    dt::after {
      content: ':';
    }
    dd {
      margin: 0;
      font-weight: 700;
      overflow-wrap: anywhere;
    }
    th,
    td {
      text-align: start;
    }
    /* Under the last item only, not at the foot of every page. */
    tfoot {
      display: table-row-group;
    }
    .stock {
      display: block;
    }
    /* A long list goes on to the next page, under the column titles; its first lines stay with the item. */
    .serials {
      break-before: avoid;
      break-inside: auto;
      overflow-wrap: anywhere;
    }
    /* A number is whole on one line, unless it is longer than the line. */
    .serials bdi {
      display: inline-block;
      max-width: 100%;
    }
    .notes {
      margin: var(--s3) 0 0;
      white-space: pre-line;
      overflow-wrap: anywhere;
    }
  `,
})
export class DocumentSheet {
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  readonly doc = input.required<DocumentDetail>();

  protected readonly signers = ['سلَّم', 'استلم'];
  protected readonly lineAmount = lineAmount;
  protected readonly money = money;
  protected readonly number = number;
  protected readonly qty = qty;
  protected readonly title = computed(() => docTypeText(this.doc().header));
  protected readonly subtitle = computed(() => `${isolate(this.doc().header.number)} · ${formatDateOnly(this.doc().header.postingDate)}`);

  protected readonly isCount = computed(() => this.doc().header.docType === 'StockAdjustment');
  protected readonly wasReceived = computed(() => this.doc().lines.some((l) => l.receivedQty !== null));

  /** The sheet leaves the office: only a receipt has prices, and only when the person who prints it may see them. */
  protected readonly hasPrices = computed(() => {
    const h = this.doc().header;
    return h.docType === 'PurchaseReceipt' && !h.isReturn && this.permissions.has(InventoryPermissions.Reports.View);
  });
  protected readonly total = computed(() => linesTotal(this.doc().lines));
  /** Of a sheet that is not a count: no device is ever on one. */
  protected readonly columns = computed(() => 3 + (this.wasReceived() ? 1 : 0) + (this.hasPrices() ? 2 : 0));

  /** The numbers of a lending item's devices: typed on a receipt, the devices' own on a transfer; null when it has none. */
  protected serials(l: DocumentLine): readonly string[] | null {
    const numbers = l.serialNumbers ?? l.unitSerials;
    return l.isLendable && numbers?.length ? numbers : null;
  }

  /** What else the two sides sign for. */
  protected readonly facts = computed(() => {
    const d = this.doc();
    return [
      { label: 'رقم مرجعي', text: d.referenceNumber },
      { label: 'السبب', text: this.isCount() ? d.reason : null },
      { label: 'سبب العجز', text: d.shortfallReason },
    ].filter((f) => f.text);
  });

  /** Who hands over and who receives: the warehouse on one side, whoever it deals with on the other. A return goes the other way. */
  protected readonly sides = computed<{ readonly from: string; readonly to: string }>(() => {
    const h = this.doc().header;
    if (h.docType === 'StockTransfer') return { from: this.warehouse(h.sourceWarehouseId), to: this.warehouse(h.targetWarehouseId) };
    const store = this.warehouse(primaryWarehouse(h));
    return (h.docType === 'StockIssue') !== h.isReturn ? { from: store, to: this.other() } : { from: this.other(), to: store };
  });
  private readonly other = computed(() => {
    const { header: h, reason } = this.doc();
    if (h.docType === 'StockAdjustment') return 'العدّ الفعلي';
    if (h.docType === 'OpeningBalance') return 'الأرصدة القائمة';
    if (h.supplierId) return this.reference.suppliers().get(h.supplierId)?.nameAr ?? '—';
    if (h.familyId) return this.reference.beneficiaries().get(h.familyId)?.fullNameAr ?? '—';
    if (h.issueTo === 'Kitchen') return 'المطبخ';
    // The return of an internal issue has neither its party nor its reason.
    return (!h.isReturn && reason) || 'استخدام داخلي';
  });
  private warehouse(id: string | null): string {
    return (id && this.reference.warehouses().get(id)?.nameAr) || '—';
  }
  protected unit(id: string): string {
    return this.reference.units().get(id)?.nameAr ?? '';
  }
}
