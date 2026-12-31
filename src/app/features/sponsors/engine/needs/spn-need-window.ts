import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type { SpnCostItem, SpnCostKind, SpnNeedDetail } from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsCellTemplateDirective, AmsTable } from '@ui/table/table';
import { formatDateOnly, todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { SpnEndDialog, type SpnEndInput } from '../spn-end-dialog';
import { SpnEvents } from '../spn-events';
import { httpError, needStatusVariant, options, recipientLink, spnLabel } from '../spn-shared';
import { SpnRecipientName } from '../spn-recipient-name';
import { spnTable } from '../spn-table';

/** SPN: one need in a floating window - its data, costs (propose, apply, withdraw), «تفعيل», assignments and history. */
@Component({
  selector: 'app-spn-need-window',
  imports: [RouterLink, AmsButton, AmsCellTemplateDirective, AmsDate, AmsDialog, AmsField, AmsLoadError, AmsLoading, AmsMenuButton, AmsPill, AmsReasonDialog, AmsTable, SpnEndDialog, SpnEvents, SpnRecipientName],
  template: `
    <ams-dialog [(open)]="open" [title]="heading()" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="spn-need-window">
      @if (detail(); as d) {
        <div class="ams-table-list even sp-body">
        <div class="btnrow">
          <ams-pill [variant]="statusVariant(d.need.status)">{{ label('spnNeedStatus', d.need.status) }}</ams-pill>
          @if (d.need.hasPendingCost) {
            <ams-pill variant="warning">تكلفة مقترحة لم تُطبّق</ams-pill>
          }
        </div>

        <dl class="review">
          <dt>المستفيد</dt><dd><a [routerLink]="recipientLink(d.need.recipient)"><app-spn-recipient-name [of]="d.need.recipient" /></a></dd>
          @if (d.need.recipient.kind === 'Family') {
            <dt>الفرد</dt><dd>{{ d.need.beneficiaryNameAr ?? 'الأسرة كلها' }}</dd>
          }
          <dt>النوع</dt><dd>{{ label('spnNeedKind', d.need.kind) }}@if (d.need.durationNameAr) { — كل {{ d.need.durationNameAr }} }</dd>
          <dt>الطبيعة</dt><dd>{{ label('spnNature', d.need.nature) }}@if (d.need.nature === 'Goods') { — {{ label('spnPriceSource', d.priceSource) }} }</dd>
          <dt>الاستحقاق</dt><dd><ams-date [value]="d.need.dueDate" />@if (d.need.endDate) { حتى <ams-date [value]="d.need.endDate" /> }</dd>
          <dt>التكلفة الحالية</dt><dd>{{ d.need.currentAmount === null ? '—' : money(d.need.currentAmount) }}@if (d.need.quantity) { — الكمية {{ d.need.quantity }} }</dd>
          @if (d.need.cashAlternativeAmount !== null) {
            <dt>البديل النقدي</dt><dd>{{ money(d.need.cashAlternativeAmount) }}</dd>
          }
          <dt>الكفالة</dt>
          <dd>
            @if (d.need.sponsorshipId) {
              <a routerLink="/sponsorships" [queryParams]="{ tab: 'sponsorships', open: d.need.sponsorshipId }" dir="ltr">{{ d.need.sponsorshipNumber }}</a> {{ d.need.sponsorshipNameAr }}
            } @else { لم يُكفل بعد }
          </dd>
          @if (d.notes) {
            <dt>ملاحظات</dt><dd>{{ d.notes }}</dd>
          }
          @if (d.endReason) {
            <dt>سبب الإنهاء</dt><dd>{{ d.endReason }} (<ams-date [value]="d.endedOn" />)</dd>
          }
        </dl>

        <h3 class="sec">التكاليف</h3>
        @if (d.costs.length) {
            <ams-table data-testid="spn-need-costs" label="التكاليف" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="costTable.columns" [cellText]="costTable.cellText" [rows]="d.costs" [rowId]="byId">
                <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="costVariant(row)">{{ label('spnCostStatus', row.status) }}</ams-pill></ng-template>
                <ng-template amsCellTemplate="actions" let-row>
                  @if (row.status === 'Proposed' && canManage() && d.need.status !== 'Draft' && d.need.status !== 'PendingApproval') {
                    <span class="cell-actions">
                      <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="run(api.applyCost(row.id), 'طُبّقت التكلفة.')">تطبيق</ams-button>
                      <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="rejectCost.set(row.id)">سحب</ams-button>
                    </span>
                  }
                </ng-template>
            </ams-table>
        } @else {
          <p class="muted">لا تكاليف.</p>
        }

        <h3 class="sec">الكفالات المسندة</h3>
        @if (d.assignments.length) {
            <ams-table label="الكفالات المسندة" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="assignmentTable.columns" [cellText]="assignmentTable.cellText" [rows]="d.assignments" [rowId]="byId">
                <ng-template amsCellTemplate="sponsorship" let-row><a class="link" routerLink="/sponsorships" [queryParams]="{ tab: 'sponsorships', open: row.sponsorshipId }" dir="ltr">{{ row.sponsorshipNumber }}</a></ng-template>
                <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="row.status === 'Active' ? 'success' : 'archived'">{{ row.status === 'Active' ? 'نشط' : 'منتهٍ' }}</ams-pill></ng-template>
            </ams-table>
        } @else {
          <p class="muted">لم يُسند لكفالة بعد.</p>
        }

        <h3 class="sec">السجل</h3>
        <app-spn-events [events]="d.events" />
        </div>
      } @else if (loadError()) {
        <ams-load-error [message]="loadError()" hint="" (retried)="load()" />
      } @else {
        <ams-loading />
      }
      <span amsDialogFooter class="foot">
        @if (detail(); as d) {
          @if (canManage()) {
            @if (d.need.status === 'Draft') {
              <ams-button variant="primary" [disabled]="busy()" (click)="run(api.submitNeed(d.need.id), 'فُعّل الاحتياج.')" data-testid="spn-need-submit">تفعيل</ams-button>
              <ams-button variant="secondary" (click)="edit.emit(d.need.id)" data-testid="spn-need-edit">تعديل</ams-button>
            }
            @if (d.need.status === 'PendingApproval') {
              <ams-button variant="primary" [disabled]="busy()" (click)="run(api.submitNeed(d.need.id), 'فُعّل الاحتياج.')" data-testid="spn-need-approve">تفعيل</ams-button>
              <ams-button variant="secondary" (click)="returnOpen.set(true)" data-testid="spn-need-return">إرجاع</ams-button>
            }
            @if (d.need.status === 'Approved' || d.need.status === 'Sponsored') {
              <ams-button variant="secondary" (click)="openPropose()" data-testid="spn-need-propose">تغيير التكلفة</ams-button>
            }
          }
          <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="spn-need-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run([d.need.id], $event)" />
          @if (canManage() && (d.need.status === 'Approved' || d.need.status === 'Sponsored')) {
            <span class="apart"><ams-button variant="danger" (click)="endOpen.set(true)" data-testid="spn-need-end">إنهاء</ams-button></span>
          }
        }
      </span>
    </ams-dialog>

    <ams-dialog [(open)]="proposeOpen" title="تغيير التكلفة" saveLabel="حفظ المقترح" [busy]="busy()" (saved)="propose()" testId="spn-cost-propose">
      @if (detail()?.need?.nature === 'Goods') {
        <ams-field kind="select" label="النوع" [options]="costKindOptions" [(value)]="pKind" />
      }
      @if (pKind() === 'Cost' && detail()?.need?.nature === 'Goods') {
        <div class="grid2">
          <ams-field kind="number" label="الكمية" [(value)]="pQuantity" />
          @if (detail()?.priceSource === 'Manual') {
            <ams-field kind="number" label="سعر الوحدة" [(value)]="pUnitPrice" />
          }
        </div>
      } @else {
        <ams-field kind="number" label="المبلغ" [(value)]="pAmount" />
      }
      <ams-field kind="date" label="يسري من" [minDate]="today" [(value)]="pFrom" />
      <ams-field kind="textarea" label="السبب" [(value)]="pReason" />
      @if (pError()) {
        <p class="error" role="alert">{{ pError() }}</p>
      }
    </ams-dialog>

    <ams-reason-dialog [(open)]="returnOpen" title="إرجاع الاحتياج" description="يعود الاحتياج مسودةً لتعديله." confirmLabel="إرجاع" (confirmed)="returnNeed($event)" />
    <ams-reason-dialog [open]="!!rejectCost()" (openChange)="!$event && rejectCost.set(null)" title="سحب التكلفة المقترحة" fieldLabel="السبب" confirmLabel="سحب" (confirmed)="reject($event)" />
    <app-spn-end-dialog [(open)]="endOpen" title="إنهاء الاحتياج" description="تتوقف استحقاقاته من هذا التاريخ، وما مضى يبقى كما هو." [busy]="busy()" (confirmed)="end($event)" testId="spn-need-end-dialog" />
  `,
  styleUrl: '../spn.scss',
})
export class SpnNeedWindow {
  protected readonly byId = (r: { readonly id: string }): string => r.id;
  protected readonly costTable = spnTable<SpnCostItem>([
    { key: 'kind', label: 'النوع', stackRole: 'main', text: (c) => spnLabel('spnCostKind', c.kind) },
    { key: 'quantity', label: 'الكمية', numeric: true, text: (c) => String(c.quantity ?? '—') },
    { key: 'unitPrice', label: 'سعر الوحدة', numeric: true, text: (c) => (c.unitPrice === null ? '—' : money(c.unitPrice)) },
    { key: 'amount', label: 'المبلغ', numeric: true, text: (c) => money(c.amount) },
    { key: 'from', label: 'من', text: (c) => formatDateOnly(c.effectiveFrom) },
    { key: 'status', label: 'الحالة', stackRole: 'end', text: (c) => spnLabel('spnCostStatus', c.status) },
    { key: 'reason', label: 'السبب', text: (c) => c.decisionNote ?? c.reason ?? '—' },
    { key: 'actions', label: 'إجراءات', stackRole: 'action', text: () => '' },
  ]);
  protected readonly assignmentTable = spnTable<SpnNeedDetail['assignments'][number]>([
    { key: 'sponsorship', label: 'الكفالة', stackRole: 'main', text: (a) => a.sponsorshipNumber },
    { key: 'member', label: 'الكفيل', text: (a) => a.memberNameAr ?? 'رصيد الكفالة' },
    { key: 'from', label: 'من', text: (a) => formatDateOnly(a.fromDate) },
    { key: 'to', label: 'إلى', text: (a) => (a.toDate ? formatDateOnly(a.toDate) : '—') },
    { key: 'status', label: 'الحالة', stackRole: 'end', text: (a) => (a.status === 'Active' ? 'نشط' : 'منتهٍ') },
  ]);
  protected readonly recipientLink = recipientLink;
  protected readonly api = inject(SpnApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  protected readonly exporting = injectDocumentsExport('spn-needs', true);

  readonly open = model(false);
  readonly needId = input<string | null>(null);
  readonly changed = output<void>();
  readonly edit = output<string>();

  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly statusVariant = needStatusVariant;
  protected readonly today = todayCairo();
  protected readonly canManage = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Manage));
  protected readonly costKindOptions = options('spnCostKind', ['Cost', 'CashAlternative']);

  protected readonly detail = signal<SpnNeedDetail | null>(null);
  protected readonly loadError = signal('');
  protected readonly busy = signal(false);
  protected readonly heading = computed(() => {
    const d = this.detail();
    return d ? `${d.need.number} — ${d.need.titleAr}` : 'الاحتياج';
  });

  protected readonly returnOpen = signal(false);
  protected readonly endOpen = signal(false);
  protected readonly rejectCost = signal<string | null>(null);
  protected readonly proposeOpen = signal(false);
  protected readonly pKind = signal<string | null>('Cost');
  protected readonly pQuantity = signal<number | null>(null);
  protected readonly pUnitPrice = signal<number | null>(null);
  protected readonly pAmount = signal<number | null>(null);
  protected readonly pFrom = signal<string | null>(todayCairo());
  protected readonly pReason = signal<string | null>('');
  protected readonly pError = signal('');

  constructor() {
    effect(() => {
      const id = this.needId();
      if (this.open() && id) untracked(() => this.load());
      if (!this.open()) untracked(() => this.detail.set(null));
    });
  }

  load(): void {
    const id = this.needId();
    if (!id) return;
    this.loadError.set('');
    firstValueFrom(this.api.need(id))
      .then((d) => this.detail.set(d))
      .catch((e: unknown) => {
        const http = httpError(e);
        this.loadError.set(http?.status === 404 ? 'الاحتياج غير موجود.' : http ? this.errors.messageFor(http) : 'تعذّر تحميل الاحتياج.');
      });
  }

  protected costVariant(c: SpnCostItem) {
    return c.status === 'Approved' ? 'success' : c.status === 'Rejected' ? 'danger' : 'warning';
  }

  protected run(call: Observable<unknown>, done: string): void {
    this.busy.set(true);
    firstValueFrom(call)
      .then(() => {
        this.toast.show(done, 'success');
        this.load();
        this.changed.emit();
      })
      .catch((e: unknown) => this.fail(e))
      .finally(() => this.busy.set(false));
  }

  private fail(e: unknown): void {
    const http = httpError(e);
    this.toast.show(http ? this.errors.messageFor(http) : 'تعذّر تنفيذ الإجراء.', 'danger');
  }

  protected returnNeed(reason: string): void {
    const id = this.needId();
    if (!id) return;
    this.returnOpen.set(false);
    this.run(this.api.returnNeed(id, reason), 'أُرجع الاحتياج مسودةً.');
  }

  protected reject(note: string): void {
    const costId = this.rejectCost();
    this.rejectCost.set(null);
    if (costId) this.run(this.api.withdrawCost(costId, note), 'سُحبت التكلفة.');
  }

  protected end(input: SpnEndInput): void {
    const id = this.needId();
    if (!id) return;
    this.endOpen.set(false);
    this.run(this.api.endNeed(id, input.on, input.reason), 'أُنهي الاحتياج.');
  }

  protected openPropose(): void {
    const d = this.detail();
    this.pKind.set('Cost');
    this.pQuantity.set(d?.need.quantity ?? null);
    this.pUnitPrice.set(null);
    this.pAmount.set(d?.need.currentAmount ?? null);
    this.pFrom.set(todayCairo());
    this.pReason.set('');
    this.pError.set('');
    this.proposeOpen.set(true);
  }

  protected propose(): void {
    const d = this.detail();
    if (!d) return;
    const goodsCost = d.need.nature === 'Goods' && this.pKind() === 'Cost';
    const from = this.pFrom();
    this.pError.set(
      !from || from < this.today ? 'اختر تاريخًا من اليوم فصاعدًا.'
      : goodsCost && !((this.pQuantity() ?? 0) > 0) ? 'اكتب الكمية.'
      : !goodsCost && !((this.pAmount() ?? 0) > 0) ? 'اكتب المبلغ.'
      : '',
    );
    if (this.pError() || !from) return;
    const kind: SpnCostKind = d.need.nature === 'Goods' && this.pKind() === 'CashAlternative' ? 'CashAlternative' : 'Cost';
    const cost = goodsCost
      ? { quantity: this.pQuantity(), unitPrice: d.priceSource === 'Manual' ? this.pUnitPrice() : null, amount: null }
      : { quantity: null, unitPrice: null, amount: this.pAmount() };
    this.busy.set(true);
    firstValueFrom(this.api.proposeCost(d.need.id, { kind, cost, effectiveFrom: from, reason: (this.pReason() ?? '').trim() || null }))
      .then(() => {
        this.proposeOpen.set(false);
        this.toast.show('حُفظت التكلفة المقترحة - طبّقها من القائمة.', 'success');
        this.load();
        this.changed.emit();
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.pError.set(http ? this.errors.messageFor(http) : 'تعذّر الإرسال.');
      })
      .finally(() => this.busy.set(false));
  }
}
