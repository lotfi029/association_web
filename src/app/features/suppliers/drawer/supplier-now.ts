import { Component, input } from '@angular/core';
import type { SupplierSummary } from '@data/suppliers/models/supplier.model';
import { telHref } from '@util/phone';

/** «الآن» of a supplier (association_docs#246): who to call, and the rest of its data. */
@Component({
  selector: 'app-supplier-now',
  template: `
    <section>
      <h2 class="section-h">البيانات</h2>
      <dl class="values" data-testid="supplier-facts">
        <dt>الهاتف</dt>
        <dd>
          @if (telHref(supplier().phone); as tel) {
            <a dir="ltr" [href]="tel" [attr.aria-label]="'اتصال ' + supplier().phone">{{ supplier().phone }}</a>
          } @else {
            <bdi>{{ supplier().phone || '—' }}</bdi>
          }
        </dd>
        <dt>مسؤول التواصل</dt>
        <dd>{{ supplier().contactPerson || '—' }}</dd>
        <dt>البريد</dt>
        <dd><bdi>{{ supplier().email || '—' }}</bdi></dd>
        <dt>العنوان</dt>
        <dd>{{ supplier().address || '—' }}</dd>
        <dt>الرقم الضريبي</dt>
        <dd><bdi>{{ supplier().taxNumber || '—' }}</bdi></dd>
        <dt>ملاحظات</dt>
        <dd>{{ supplier().notes || '—' }}</dd>
      </dl>
    </section>
  `,
  styleUrl: './supplier-parts.scss',
})
export class SupplierNow {
  protected readonly telHref = telHref;
  readonly supplier = input.required<SupplierSummary>();
}
