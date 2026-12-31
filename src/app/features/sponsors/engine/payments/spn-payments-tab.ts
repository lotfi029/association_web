import { Component, computed, inject, linkedSignal, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { SpnConfirmWindow } from './spn-confirm-window';
import type { SpnPaymentItem } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { PagingQuery } from '@core/paging/paging-query';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker } from '../spn-lookup-picker';
import { queryValue } from '../spn-open-param';
import { SpnSearches } from '../spn-searches';
import { financeStateVariant, httpError, options, paymentStatusVariant, spnLabel } from '../spn-shared';
import { confirmedText } from './payment-confirmed';
import { SpnPaymentForm } from './spn-payment-form';

/** SPN «الدفعات» (`/api/spn/payments`): money members paid in, recorded, then confirmed in one action (NOAPP). */
@Component({
  selector: 'app-spn-payments-tab',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDateRange, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPagedTable, AmsPill, AmsReasonDialog, SpnConfirmWindow, SpnLookupPicker, SpnPaymentForm],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="الدفعات"
      testId="spn-payments"
      [hasFilters]="true"
      [filtersChosen]="filtersChosen()"
      [loading]="loading()"
      [failed]="!!list.error()"
      [rowCount]="list.value()?.items?.length ?? 0"
      errorMessage="تعذّر تحميل الدفعات."
      emptyTitle="لا دفعات مطابقة."
      (filtersOpened)="filtersOpen.set(true)"
      (retried)="list.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      @if (canRecord()) {
        <ams-button listCreate variant="primary" (click)="formOpen.set(true)" data-testid="spn-payment-new">تسجيل دفعة</ams-button>
      }
      <ams-paged-table
        data-testid="spn-payments"
        label="الدفعات"
        [asList]="true"
        [stack]="true"
        [customizable]="false"
        [interactiveRows]="false"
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
        [selectable]="true"
        [(selectedIds)]="selected"
      >
        <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="spn-payments-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(selected(), $event)" />
        <ng-template amsCellTemplate="sponsor" let-row>
          <span class="ams-row__name" [title]="row.supplierNameAr ?? ''">{{ row.supplierNameAr ?? '—' }}</span>
          <span class="ams-row__sub"><bdi dir="ltr">{{ row.number }}</bdi></span>
        </ng-template>
        <ng-template amsCellTemplate="sponsorship" let-row>
          <span class="ams-row__name" [title]="row.sponsorshipNameAr">{{ row.sponsorshipNameAr }}</span>
          <span class="ams-row__sub"><bdi dir="ltr">{{ row.sponsorshipNumber }}</bdi></span>
        </ng-template>
        <ng-template amsCellTemplate="paidOn" let-row>
          {{ cellText(row, 'paidOn') }}
          @if (row.reference) { <span class="ams-row__sub" [class.ams-row__sub--whole]="row.reference.length <= 16" [title]="row.reference">المرجع <bdi dir="ltr">{{ row.reference }}</bdi></span> }
        </ng-template>
        <ng-template amsCellTemplate="finance" let-row>
          @if (row.financeState) {
            <ams-pill [variant]="financeVariant(row.financeState)" data-testid="spn-payment-finance">{{ label('financeState', row.financeState) }}</ams-pill>
          } @else { — }
        </ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="statusVariant(row.status)">{{ label('spnPaymentStatus', row.status) }}</ams-pill>
          @if (row.decisionNote) { <span class="ams-row__sub" [title]="row.decisionNote">{{ row.decisionNote }}</span> }
        </ng-template>
        <ng-template amsCellTemplate="actions" let-row>
          @if (row.status === 'Pending' && canRecord()) {
            <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="confirming.set(row)" data-testid="spn-payment-confirm">تأكيد</ams-button>
            <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="cancelling.set(row)">إلغاء</ams-button>
          }
        </ng-template>
      </ams-paged-table>
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="spn-payments-filters">
      <div class="grid2">
        <app-spn-lookup-picker class="full" label="الكفيل" [search]="searches.sponsor" [value]="supplierId()" (valueChange)="supplierId.set($event)" [(selectedLabel)]="supplierLabel" />
        <ams-date-range class="full" fromLabel="من تاريخ" toLabel="إلى تاريخ" [(from)]="from" [(to)]="to" />
        <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="status.set($event)" />
      </div>
    </ams-dialog>
    <app-spn-payment-form [(open)]="formOpen" [presetSupplierId]="presetSupplier" (saved)="list.reload()" />
    <app-spn-confirm-window [paymentId]="confirming()?.id ?? null" [amount]="confirming()?.amount ?? null" [sponsorNameAr]="confirming()?.supplierNameAr ?? null" (closed)="confirming.set(null)" (confirmed)="onConfirmed()" />
    <ams-reason-dialog [open]="!!cancelling()" (openChange)="!$event && cancelling.set(null)" title="إلغاء الدفعة" fieldLabel="السبب" confirmLabel="إلغاء الدفعة" (confirmed)="cancel($event)" />
  `,
  styleUrl: '../spn.scss',
})
export class SpnPaymentsTab {
  protected readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly searches = inject(SpnSearches);
  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly statusVariant = paymentStatusVariant;
  protected readonly financeVariant = financeStateVariant;
  protected readonly canRecord = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorPayments.Record));

  protected readonly presetSupplier = queryValue('supplierId');
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...options('spnPaymentStatus', ['Pending', 'Approved', 'Rejected', 'Cancelled'])];

  protected readonly supplierId = signal<string | null>(this.presetSupplier);
  protected readonly supplierLabel = signal<string | null>(null);
  protected readonly status = signal<string | null>('');
  protected readonly from = signal('');
  protected readonly to = signal('');

  private readonly filters = computed(() => ({
    supplierId: this.supplierId(),
    status: this.status() || null,
    from: this.from() || null,
    to: this.to() || null,
  }));
  protected readonly filtersOpen = signal(false);
  protected readonly filtersChosen = computed(() => [this.supplierId(), this.status(), this.from() || this.to()].filter(Boolean).length);
  protected readonly paging: PagingQuery = new PagingQuery(() => this.filters(), { firstPage: 0, total: (): number => this.list.value()?.totalCount ?? 0, fit: true });
  protected readonly list = safeRxResource({
    params: () => (this.paging.sizeReady() ? { ...this.filters(), ...this.paging.params() } : undefined),
    stream: ({ params }) => this.api.payments(params),
  });

  protected readonly loading = computed(() => this.list.isLoading() || !this.paging.sizeReady());
  /** EXP-B: «تصدير» of the ticked rows; another page or filter starts the choice again. */
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.filters(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('spn-payments');

  protected readonly columns: readonly TableColumn[] = [
    { key: 'sponsor', label: 'الكفيل', stackRole: 'main' },
    { key: 'sponsorship', label: 'الكفالة', hideAt: 'drawer' },
    { key: 'amount', label: 'المبلغ', numeric: true },
    { key: 'paidOn', label: 'تاريخ الدفع' },
    { key: 'status', label: 'الحالة' },
    { key: 'finance', label: 'المالية', hideAt: 'tablet' },
    { key: 'actions', label: 'إجراءات', stackRole: 'action' },
  ];
  protected readonly rowId = (r: SpnPaymentItem): string => r.id;
  protected readonly cellText = (r: SpnPaymentItem, key: string): string => {
    switch (key) {
      case 'sponsor':
        return r.supplierNameAr ?? '—';
      case 'sponsorship':
        return `${r.sponsorshipNumber} ${r.sponsorshipNameAr}`;
      case 'amount':
        return money(r.amount);
      case 'paidOn':
        return formatDateOnly(r.paidOn);
      case 'status':
        return spnLabel('spnPaymentStatus', r.status);
      default:
        return '';
    }
  };

  protected readonly formOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly cancelling = signal<SpnPaymentItem | null>(null);

  constructor() {
    openOnNewParam(() => this.canRecord(), () => true, () => this.formOpen.set(true), ['supplierId']);
    if (this.presetSupplier) void this.searches.sponsorLabel(this.presetSupplier).then((l) => this.supplierLabel.set(l));
  }

  protected cancel(reason: string): void {
    const p = this.cancelling();
    this.cancelling.set(null);
    if (p) this.run(this.api.cancelPayment(p.id, reason), 'أُلغيت الدفعة.');
  }

  /** PTY P6: the payment being confirmed in the confirm window (the account to post at once). */
  protected readonly confirming = signal<SpnPaymentItem | null>(null);

  protected async onConfirmed(): Promise<void> {
    const row = this.confirming();
    this.confirming.set(null);
    this.list.reload();
    if (row) this.toast.show(await confirmedText(this.api, row), 'success');
  }

  protected run(call: Observable<unknown>, done: string): void {
    this.busy.set(true);
    firstValueFrom(call)
      .then(() => {
        this.toast.show(done, 'success');
        this.list.reload();
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.toast.show(http ? this.errors.messageFor(http) : 'تعذّر تنفيذ الإجراء.', 'danger');
      })
      .finally(() => this.busy.set(false));
  }
}
