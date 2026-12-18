import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { money } from '@core/format/format';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatInstantCairo } from '@util/date';
import { PagingQuery } from '@core/paging/paging-query';
import type { SpnOrderSummary } from '@data/sponsors/models/spn.model';
import { AmsPill } from '@ui/pill/pill';
import { safeRxResource } from '@util/safe-resource';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { useOpenParam } from '../spn-open-param';
import { financeStateVariant, options, orderStatusVariant, spnLabel } from '../spn-shared';
import { SpnOrderWindow } from './spn-order-window';

/** SPN «أوامر الصرف» (`/api/spn/orders`): the list and the order window (approve, execute, cancel, confirm lines). */
@Component({
  selector: 'app-spn-orders-tab',
  imports: [AmsCard, AmsCellTemplateDirective, AmsEmpty, AmsField, AmsFitRows, AmsPagedTable, AmsPill, SpnLookupPicker, SpnOrderWindow],
  template: `
    <ams-card class="board" [flush]="true">
      <div class="toolbar">
        <app-spn-lookup-picker label="الكفالة" [search]="sponsorshipSearch" [value]="sponsorshipId()" (valueChange)="sponsorshipId.set($event)" [(selectedLabel)]="sponsorshipLabel" />
        <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [value]="fundId()" (valueChange)="fundId.set($event)" />
        <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="status.set($event)" />
        <ams-field kind="select" label="النوع" [options]="kindOptions" [value]="kind()" (valueChange)="kind.set($event)" />
      </div>

      <div class="rows" amsFitRows [rowHeight]="56" [reserve]="150" (fitRows)="fitSize.set($event)">
        @if (list.value(); as l) {
          @if (l.items.length) {
            <ams-paged-table
              data-testid="spn-orders"
              label="أوامر الصرف"
              [stack]="true"
              [customizable]="false"
              [columns]="columns"
              [rows]="l.items"
              [page]="paging.page()"
              [pageSize]="paging.pageSize()"
              [fitSize]="paging.fitSize()"
              [fitting]="paging.fitting()"
              [totalCount]="l.totalCount"
              (pageChanged)="paging.changed($event)"
              [rowId]="rowId"
              [cellText]="cellText"
              (rowClicked)="open.show($event.id)"
            >
              <ng-template amsCellTemplate="number" let-row><span dir="ltr">{{ row.number }}</span></ng-template>
              <ng-template amsCellTemplate="sponsorship" let-row><span dir="ltr">{{ row.sponsorshipNumber }}</span> {{ row.sponsorshipNameAr }}</ng-template>
              <ng-template amsCellTemplate="finance" let-row>
                @if (row.financeState) {
                  <ams-pill [variant]="financeVariant(row.financeState)">{{ label('financeState', row.financeState) }}</ams-pill>
                } @else { — }
              </ng-template>
              <ng-template amsCellTemplate="status" let-row>
                <ams-pill [variant]="statusVariant(row.status)">{{ label('spnOrderStatus', row.status) }}</ams-pill>
              </ng-template>
            </ams-paged-table>
          } @else {
            <ams-empty message="لا أوامر صرف مطابقة. تُعدّ الأوامر من تبويب «المستحق»." />
          }
        } @else if (list.error()) {
          <p class="error" role="alert">تعذّر تحميل أوامر الصرف. <button class="linkbtn" (click)="list.reload()">إعادة المحاولة</button></p>
        } @else {
          <div class="loading">جارٍ التحميل…</div>
        }
      </div>
    </ams-card>

    <app-spn-order-window [open]="!!open.id()" (openChange)="!$event && open.close()" [orderId]="open.id()" (changed)="list.reload()" />
  `,
  styleUrl: '../spn.scss',
})
export class SpnOrdersTab {
  private readonly api = inject(SpnApiService);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly statusVariant = orderStatusVariant;
  protected readonly financeVariant = financeStateVariant;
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

  protected readonly sponsorshipSearch: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.sponsorships({ search: text || null, page: 0, pageSize: 20 }));
    return page.items.map((s) => ({ id: s.id, label: `${s.number} — ${s.nameAr}` }));
  };

  private readonly filters = computed(() => ({
    sponsorshipId: this.sponsorshipId(),
    fundId: this.fundId() || null,
    status: this.status() || null,
    kind: this.kind() || null,
  }));
  protected readonly fitSize = signal<number | null>(null);
  protected readonly paging: PagingQuery = new PagingQuery(() => this.filters(), { firstPage: 0, total: (): number => this.list.value()?.totalCount ?? 0, fit: () => this.fitSize() });
  protected readonly list = safeRxResource({
    params: () => (this.paging.sizeReady() ? { ...this.filters(), ...this.paging.params() } : undefined),
    stream: ({ params }) => this.api.orders(params),
  });

  protected readonly columns: readonly TableColumn[] = [
    { key: 'number', label: 'الرقم', stackRole: 'end' },
    { key: 'sponsorship', label: 'الكفالة', stackRole: 'main' },
    { key: 'fund', label: 'الصندوق', hideAt: 'drawer' },
    { key: 'kind', label: 'النوع' },
    { key: 'total', label: 'الإجمالي', numeric: true },
    { key: 'lines', label: 'البنود', numeric: true, hideAt: 'tablet' },
    { key: 'created', label: 'أُعدّ في', hideAt: 'tablet' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
    { key: 'finance', label: 'المالية', hideAt: 'tablet' },
  ];
  protected readonly rowId = (r: SpnOrderSummary): string => r.id;
  protected readonly cellText = (r: SpnOrderSummary, key: string): string => {
    switch (key) {
      case 'number':
        return r.number;
      case 'sponsorship':
        return `${r.sponsorshipNumber} ${r.sponsorshipNameAr}`;
      case 'fund':
        return r.fundNameAr ?? '—';
      case 'kind':
        return spnLabel('spnNature', r.kind);
      case 'total':
        return money(r.total);
      case 'lines':
        return `${r.confirmedCount} / ${r.lineCount}`;
      case 'created':
        return formatInstantCairo(r.createdAtUtc);
      case 'status':
        return spnLabel('spnOrderStatus', r.status);
      default:
        return '';
    }
  };
}
