import { Component, computed, inject, signal } from '@angular/core';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnPaymentItem } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker } from '../spn-lookup-picker';
import { queryValue } from '../spn-open-param';
import { SpnSearches } from '../spn-searches';
import { PAGE_SIZE, httpError, options, paymentStatusVariant, spnLabel } from '../spn-shared';
import { SpnPaymentForm } from './spn-payment-form';

/** SPN «الدفعات» (`/api/spn/payments`): money members paid in, recorded by one person and approved by another. */
@Component({
  selector: 'app-spn-payments-tab',
  imports: [AmsButton, AmsDate, AmsEmpty, AmsField, AmsPager, AmsPill, AmsReasonDialog, SpnLookupPicker, SpnPaymentForm],
  template: `
    <div class="toolbar">
      <app-spn-lookup-picker label="الكفيل" [search]="searches.sponsor" [value]="supplierId()" (valueChange)="setFilter(supplierId, $event)" [(selectedLabel)]="supplierLabel" />
      <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [value]="fundId()" (valueChange)="setFilter(fundId, $event)" />
      <ams-field kind="select" label="الحالة" [options]="statusOptions" [value]="status()" (valueChange)="setFilter(status, $event)" />
      <ams-field kind="date" label="من" [value]="from()" (valueChange)="setFilter(from, $event)" />
      <ams-field kind="date" label="إلى" [value]="to()" (valueChange)="setFilter(to, $event)" />
      <span class="spacer"></span>
      @if (canRecord()) {
        <ams-button variant="primary" (click)="formOpen.set(true)" data-testid="spn-payment-new">تسجيل دفعة</ams-button>
      }
    </div>

    @if (list.value(); as l) {
      @if (l.items.length) {
        <div class="table-wrap">
          <table class="sp-table" data-testid="spn-payments">
            <thead><tr><th>الرقم</th><th>الكفيل</th><th>الكفالة</th><th>الصندوق</th><th>المبلغ</th><th>تاريخ الدفع</th><th>المرجع</th><th>الحالة</th><th></th></tr></thead>
            <tbody>
              @for (p of l.items; track p.id) {
                <tr>
                  <td dir="ltr">{{ p.number }}</td>
                  <td>{{ p.supplierNameAr ?? '—' }}</td>
                  <td><span dir="ltr">{{ p.sponsorshipNumber }}</span> {{ p.sponsorshipNameAr }}</td>
                  <td>{{ p.fundNameAr ?? '—' }}</td>
                  <td class="num">{{ money(p.amount) }}</td>
                  <td><ams-date [value]="p.paidOn" /></td>
                  <td>{{ p.reference ?? '—' }}</td>
                  <td>
                    <ams-pill [variant]="statusVariant(p.status)">{{ label('spnPaymentStatus', p.status) }}</ams-pill>
                    @if (p.decisionNote) { <span class="muted">{{ p.decisionNote }}</span> }
                  </td>
                  <td class="actions">
                    @if (p.status === 'Pending') {
                      @if (p.canDecide) {
                        <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="run(api.decidePayment(p.id, true, null), 'اعتُمدت الدفعة.')">اعتماد</ams-button>
                        <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="rejecting.set(p)">رفض</ams-button>
                      } @else if (canApprove()) {
                        <span class="muted">سجّلتها أنت — يعتمدها شخص آخر</span>
                      }
                      @if (canRecord()) {
                        <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="cancelling.set(p)">إلغاء</ams-button>
                      }
                    }
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
        <ams-pager [page]="page()" [pageSize]="pageSize()" [totalCount]="l.totalCount" (pageChanged)="page.set($event.page); pageSize.set($event.pageSize)" />
      } @else {
        <ams-empty message="لا دفعات مطابقة." />
      }
    } @else if (list.error()) {
      <p class="error" role="alert">تعذّر تحميل الدفعات. <button class="linkbtn" (click)="list.reload()">إعادة المحاولة</button></p>
    } @else {
      <p class="muted">جارٍ التحميل…</p>
    }

    <app-spn-payment-form [(open)]="formOpen" [presetSupplierId]="presetSupplier" (saved)="list.reload()" />
    <ams-reason-dialog [open]="!!rejecting()" (openChange)="!$event && rejecting.set(null)" title="رفض الدفعة" fieldLabel="السبب" confirmLabel="رفض" (confirmed)="reject($event)" />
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
  protected readonly canRecord = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorPayments.Record));
  protected readonly canApprove = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorPayments.Approve));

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
  protected readonly from = signal<string | null>(null);
  protected readonly to = signal<string | null>(null);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(PAGE_SIZE);

  protected readonly list = safeRxResource({
    params: () => ({
      supplierId: this.supplierId(),
      fundId: this.fundId() || null,
      status: this.status() || null,
      from: this.from(),
      to: this.to(),
      page: this.page() - 1,
      pageSize: this.pageSize(),
    }),
    stream: ({ params }) => this.api.payments(params),
  });

  protected readonly formOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly rejecting = signal<SpnPaymentItem | null>(null);
  protected readonly cancelling = signal<SpnPaymentItem | null>(null);

  constructor() {
    openOnNewParam(() => this.canRecord(), () => true, () => this.formOpen.set(true), ['supplierId']);
    if (this.presetSupplier) void this.searches.sponsorLabel(this.presetSupplier).then((l) => this.supplierLabel.set(l));
  }

  protected setFilter(target: { set(v: string | null): void }, value: string | null): void {
    target.set(value);
    this.page.set(1);
  }

  protected reject(note: string): void {
    const p = this.rejecting();
    this.rejecting.set(null);
    if (p) this.run(this.api.decidePayment(p.id, false, note), 'رُفضت الدفعة.');
  }

  protected cancel(reason: string): void {
    const p = this.cancelling();
    this.cancelling.set(null);
    if (p) this.run(this.api.cancelPayment(p.id, reason), 'أُلغيت الدفعة.');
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
