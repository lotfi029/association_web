import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { money } from '@core/format/format';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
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
  imports: [AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPagedTable, AmsPill, SpnLookupPicker, SpnOrderWindow],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="أوامر الصرف"
      testId="spn-orders"
      [hasFilters]="true"
      [filtersChosen]="filtersChosen()"
      [loading]="loading()"
      [failed]="!!list.error()"
      [rowCount]="list.value()?.items?.length ?? 0"
      errorMessage="تعذّر تحميل أوامر الصرف."
      emptyTitle="لا أوامر صرف مطابقة. تُعدّ الأوامر من تبويب «المستحق»."
      (filtersOpened)="filtersOpen.set(true)"
      (retried)="list.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      <ams-paged-table
        data-testid="spn-orders"
        label="أوامر الصرف"
        [asList]="true"
        [stack]="true"
        [customizable]="false"
        [columns]="columns"
        [rows]="list.value()?.items ?? []"
        [page]="paging.page()"
        [pageSize]="paging.pageSize()"
        [fitSize]="paging.fitSize()"
        [fitting]="paging.fitting()"
        [totalCount]="list.value()?.totalCount ?? 0"
        (pageChanged)="paging.changed($event)"
        [rowId]="rowId"
        [cellText]="cellText"
        (rowClicked)="open.show($event.id)"
        [selectable]="true"
        [(selectedIds)]="selected"
      >
        <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="spn-orders-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(selected(), $event)" />
        <ng-template amsCellTemplate="number" let-row><bdi dir="ltr">{{ row.number }}</bdi></ng-template>
        <ng-template amsCellTemplate="sponsorship" let-row>
          <span class="ams-row__name" [title]="row.sponsorshipNameAr">{{ row.sponsorshipNameAr }}</span>
          <span class="ams-row__sub"><bdi dir="ltr">{{ row.sponsorshipNumber }}</bdi></span>
        </ng-template>
        <ng-template amsCellTemplate="finance" let-row>
          @if (row.financeState) {
            <ams-pill [variant]="financeVariant(row.financeState)">{{ label('financeState', row.financeState) }}</ams-pill>
          } @else { — }
        </ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="statusVariant(row.status)">{{ label('spnOrderStatus', row.status) }}</ams-pill>
        </ng-template>
      </ams-paged-table>
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="spn-orders-filters">
      <div class="grid2">
        <app-spn-lookup-picker class="full" label="الكفالة" [search]="sponsorshipSearch" [value]="sponsorshipId()" (valueChange)="sponsorshipId.set($event)" [(selectedLabel)]="sponsorshipLabel" />
        <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="status.set($event)" />
        <ams-field kind="select" label="النوع" [options]="kindOptions" [value]="kind()" (valueChange)="kind.set($event)" />
      </div>
    </ams-dialog>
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

  protected readonly sponsorshipId = signal<string | null>(null);
  protected readonly sponsorshipLabel = signal<string | null>(null);
  protected readonly status = signal<string | null>('');
  protected readonly kind = signal<string | null>('');

  protected readonly sponsorshipSearch: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.sponsorships({ search: text || null, page: 0, pageSize: 20 }));
    return page.items.map((s) => ({ id: s.id, label: `${s.number} — ${s.nameAr}` }));
  };

  private readonly filters = computed(() => ({
    sponsorshipId: this.sponsorshipId(),
    status: this.status() || null,
    kind: this.kind() || null,
  }));
  protected readonly filtersOpen = signal(false);
  protected readonly filtersChosen = computed(() => Object.values(this.filters()).filter(Boolean).length);
  protected readonly paging: PagingQuery = new PagingQuery(() => this.filters(), { firstPage: 0, total: (): number => this.list.value()?.totalCount ?? 0, fit: true });
  protected readonly list = safeRxResource({
    params: () => (this.paging.sizeReady() ? { ...this.filters(), ...this.paging.params() } : undefined),
    stream: ({ params }) => this.api.orders(params),
  });

  protected readonly loading = computed(() => this.list.isLoading() || !this.paging.sizeReady());
  /** EXP-B: «تصدير» of the ticked rows; another page or filter starts the choice again. */
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.filters(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('spn-orders');

  protected readonly columns: readonly TableColumn[] = [
    { key: 'number', label: 'الرقم', stackRole: 'end' },
    { key: 'sponsorship', label: 'الكفالة', stackRole: 'main' },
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
