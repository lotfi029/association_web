import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { money } from '@core/format/format';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { safeRxResource } from '@util/safe-resource';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { useOpenParam } from '../spn-open-param';
import { PAGE_SIZE, options, orderStatusVariant, spnLabel } from '../spn-shared';
import { SpnOrderWindow } from './spn-order-window';

/** SPN «أوامر الصرف» (`/api/spn/orders`): the list and the order window (approve, execute, cancel, confirm lines). */
@Component({
  selector: 'app-spn-orders-tab',
  imports: [AmsDate, AmsEmpty, AmsField, AmsPager, AmsPill, SpnLookupPicker, SpnOrderWindow],
  template: `
    <div class="toolbar">
      <app-spn-lookup-picker label="الكفالة" [search]="sponsorshipSearch" [value]="sponsorshipId()" (valueChange)="setFilter(sponsorshipId, $event)" [(selectedLabel)]="sponsorshipLabel" />
      <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [value]="fundId()" (valueChange)="setFilter(fundId, $event)" />
      <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="setFilter(status, $event)" />
      <ams-field kind="select" label="النوع" [options]="kindOptions" [value]="kind()" (valueChange)="setFilter(kind, $event)" />
    </div>

    @if (list.value(); as l) {
      @if (l.items.length) {
        <div class="table-wrap">
          <table class="sp-table" data-testid="spn-orders">
            <thead><tr><th>الرقم</th><th>الكفالة</th><th>الصندوق</th><th>النوع</th><th>الإجمالي</th><th>البنود</th><th>أُعدّ في</th><th>الحالة</th></tr></thead>
            <tbody>
              @for (o of l.items; track o.id) {
                <tr>
                  <td><button class="linkbtn" (click)="open.show(o.id)" dir="ltr">{{ o.number }}</button></td>
                  <td><span dir="ltr">{{ o.sponsorshipNumber }}</span> {{ o.sponsorshipNameAr }}</td>
                  <td>{{ o.fundNameAr ?? '—' }}</td>
                  <td>{{ label('spnNature', o.kind) }}</td>
                  <td class="num">{{ money(o.total) }}</td>
                  <td class="num">{{ o.confirmedCount }} / {{ o.lineCount }}</td>
                  <td><ams-date [value]="o.createdAtUtc" /></td>
                  <td><ams-pill [variant]="statusVariant(o.status)">{{ label('spnOrderStatus', o.status) }}</ams-pill></td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <ams-pager [page]="page()" [pageSize]="pageSize()" [totalCount]="l.totalCount" (pageChanged)="page.set($event.page); pageSize.set($event.pageSize)" />
      } @else {
        <ams-empty message="لا أوامر صرف مطابقة. تُعدّ الأوامر من تبويب «المستحق»." />
      }
    } @else if (list.error()) {
      <p class="error" role="alert">تعذّر تحميل أوامر الصرف. <button class="linkbtn" (click)="list.reload()">إعادة المحاولة</button></p>
    } @else {
      <p class="muted">جارٍ التحميل…</p>
    }

    <app-spn-order-window [open]="!!open.id()" (openChange)="!$event && open.close()" [orderId]="open.id()" (changed)="list.reload()" />
  `,
  styleUrl: '../spn.scss',
})
export class SpnOrdersTab {
  private readonly api = inject(SpnApiService);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly statusVariant = orderStatusVariant;
  protected readonly open = useOpenParam();

  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...options('spnOrderStatus', ['Prepared', 'Approved', 'Executed', 'Completed', 'Cancelled'])];
  protected readonly kindOptions: readonly FieldOption[] = [{ value: '', label: 'الكل' }, ...options('spnNature', ['Cash', 'Goods'])];
  private readonly funds = safeRxResource({ params: () => ({}), stream: () => this.api.funds(false) });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...(this.funds.value() ?? []).map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  protected readonly sponsorshipId = signal<string | null>(null);
  protected readonly sponsorshipLabel = signal<string | null>(null);
  protected readonly fundId = signal<string | null>('');
  protected readonly status = signal<string | null>('');
  protected readonly kind = signal<string | null>('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(PAGE_SIZE);

  protected readonly sponsorshipSearch: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.sponsorships({ search: text || null, page: 0, pageSize: 20 }));
    return page.items.map((s) => ({ id: s.id, label: `${s.number} — ${s.nameAr}` }));
  };

  protected readonly list = safeRxResource({
    params: () => ({
      sponsorshipId: this.sponsorshipId(),
      fundId: this.fundId() || null,
      status: this.status() || null,
      kind: this.kind() || null,
      page: this.page() - 1,
      pageSize: this.pageSize(),
    }),
    stream: ({ params }) => this.api.orders(params),
  });

  protected setFilter(target: { set(v: string | null): void }, value: string | null): void {
    target.set(value);
    this.page.set(1);
  }
}
