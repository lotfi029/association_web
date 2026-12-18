import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import { SpnConfirmWindow } from './spn-confirm-window';
import type { SpnPaymentItem } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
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
import { SpnPaymentForm } from './spn-payment-form';

/** SPN «الدفعات» (`/api/spn/payments`): money members paid in, recorded, then confirmed in one action (NOAPP). */
@Component({
  selector: 'app-spn-payments-tab',
  imports: [AmsButton, AmsCard, AmsCellTemplateDirective, AmsDateRange, AmsEmpty, AmsField, AmsFitRows, AmsPagedTable, AmsPill, AmsReasonDialog, SpnConfirmWindow, SpnLookupPicker, SpnPaymentForm],
  template: `
    <ams-card class="board" [flush]="true">
      <div class="toolbar">
        <app-spn-lookup-picker label="الكفيل" [search]="searches.sponsor" [value]="supplierId()" (valueChange)="supplierId.set($event)" [(selectedLabel)]="supplierLabel" />
        <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [value]="fundId()" (valueChange)="fundId.set($event)" />
        <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="status.set($event)" />
        <ams-date-range fromLabel="من تاريخ" toLabel="إلى تاريخ" [(from)]="from" [(to)]="to" />
        <span class="spacer"></span>
        @if (canRecord()) {
          <ams-button variant="primary" (click)="formOpen.set(true)" data-testid="spn-payment-new">تسجيل دفعة</ams-button>
        }
      </div>

      <div class="rows" amsFitRows [rowHeight]="56" [reserve]="150" (fitRows)="fitSize.set($event)">
        @if (list.value(); as l) {
          @if (l.items.length) {
            <ams-paged-table
              data-testid="spn-payments"
              label="الدفعات"
              [stack]="true"
              [customizable]="false"
              [interactiveRows]="false"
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
            >
              <ng-template amsCellTemplate="number" let-row><span dir="ltr">{{ row.number }}</span></ng-template>
              <ng-template amsCellTemplate="sponsorship" let-row><span dir="ltr">{{ row.sponsorshipNumber }}</span> {{ row.sponsorshipNameAr }}</ng-template>
              <ng-template amsCellTemplate="finance" let-row>
                @if (row.financeState) {
                  <ams-pill [variant]="financeVariant(row.financeState)" data-testid="spn-payment-finance">{{ label('financeState', row.financeState) }}</ams-pill>
                } @else { — }
              </ng-template>
              <ng-template amsCellTemplate="status" let-row>
                <ams-pill [variant]="statusVariant(row.status)">{{ label('spnPaymentStatus', row.status) }}</ams-pill>
                @if (row.decisionNote) { <span class="muted"> {{ row.decisionNote }}</span> }
              </ng-template>
              <ng-template amsCellTemplate="actions" let-row>
                @if (row.status === 'Pending') {
                  <span class="btnrow">
                    @if (canRecord()) {
                      <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="confirming.set(row)" data-testid="spn-payment-confirm">تأكيد</ams-button>
                    }
                    @if (canRecord()) {
                      <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="cancelling.set(row)">إلغاء</ams-button>
                    }
                  </span>
                }
              </ng-template>
            </ams-paged-table>
          } @else {
            <ams-empty message="لا دفعات مطابقة." />
          }
        } @else if (list.error()) {
          <p class="error" role="alert">تعذّر تحميل الدفعات. <button class="linkbtn" (click)="list.reload()">إعادة المحاولة</button></p>
        } @else {
          <div class="loading">جارٍ التحميل…</div>
        }
      </div>
    </ams-card>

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
  private readonly funds = safeRxResource({ params: () => ({}), stream: () => this.api.funds(false) });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...(this.funds.value() ?? []).map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

  protected readonly supplierId = signal<string | null>(this.presetSupplier);
  protected readonly supplierLabel = signal<string | null>(null);
  protected readonly fundId = signal<string | null>('');
  protected readonly status = signal<string | null>('');
  protected readonly from = signal('');
  protected readonly to = signal('');

  private readonly filters = computed(() => ({
    supplierId: this.supplierId(),
    fundId: this.fundId() || null,
    status: this.status() || null,
    from: this.from() || null,
    to: this.to() || null,
  }));
  protected readonly fitSize = signal<number | null>(null);
  protected readonly paging: PagingQuery = new PagingQuery(() => this.filters(), { firstPage: 0, total: (): number => this.list.value()?.totalCount ?? 0, fit: () => this.fitSize() });
  protected readonly list = safeRxResource({
    params: () => (this.paging.sizeReady() ? { ...this.filters(), ...this.paging.params() } : undefined),
    stream: ({ params }) => this.api.payments(params),
  });

  protected readonly columns: readonly TableColumn[] = [
    { key: 'number', label: 'الرقم', stackRole: 'end' },
    { key: 'sponsor', label: 'الكفيل', stackRole: 'main' },
    { key: 'sponsorship', label: 'الكفالة', hideAt: 'drawer' },
    { key: 'fund', label: 'الصندوق', hideAt: 'tablet' },
    { key: 'amount', label: 'المبلغ', numeric: true },
    { key: 'paidOn', label: 'تاريخ الدفع' },
    { key: 'reference', label: 'المرجع', hideAt: 'tablet' },
    { key: 'status', label: 'الحالة' },
    { key: 'finance', label: 'المالية', hideAt: 'tablet' },
    { key: 'actions', label: 'إجراءات', stackRole: 'action' },
  ];
  protected readonly rowId = (r: SpnPaymentItem): string => r.id;
  protected readonly cellText = (r: SpnPaymentItem, key: string): string => {
    switch (key) {
      case 'number':
        return r.number;
      case 'sponsor':
        return r.supplierNameAr ?? '—';
      case 'sponsorship':
        return `${r.sponsorshipNumber} ${r.sponsorshipNameAr}`;
      case 'fund':
        return r.fundNameAr ?? '—';
      case 'amount':
        return money(r.amount);
      case 'paidOn':
        return formatDateOnly(r.paidOn);
      case 'reference':
        return r.reference ?? '—';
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

  /** PTY close-out B: after a confirm, re-read that payment and say whether its income was posted or waits in Finance
   * (an inactive sponsor's payment is kept as a Draft even with an account). */
  protected async onConfirmed(): Promise<void> {
    const row = this.confirming();
    this.confirming.set(null);
    this.list.reload();
    if (!row) return;
    let state: string | null | undefined;
    try {
      const page = await firstValueFrom(this.api.payments({ sponsorshipId: row.sponsorshipId, page: 0, pageSize: 500 }));
      state = page.items.find((p) => p.id === row.id)?.financeState;
    } catch {
      state = null;
    }
    this.toast.show(state === 'Posted' ? 'أُكّدت الدفعة ورُحّلت.' : 'أُكّدت الدفعة — بانتظار الترحيل في المالية.', 'success');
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
