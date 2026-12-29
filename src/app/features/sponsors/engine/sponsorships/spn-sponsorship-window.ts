import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { CLOSE_PROGRAM } from '@core/nav/close-program';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService } from '@data/sponsors/spn-api.service';
import type {
  SpnAssignmentItem,
  SpnMemberItem,
  SpnMemberStatement,
  SpnPaymentItem,
  SpnSponsorshipDetail,
  SpnSponsorshipMoney,
} from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsCellTemplateDirective, AmsTable } from '@ui/table/table';
import { isMoney } from '@util/money';
import { formatDateOnly, todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { SpnPaymentForm } from '../payments/spn-payment-form';
import { SpnEndDialog, type SpnEndInput } from '../spn-end-dialog';
import { SpnEvents } from '../spn-events';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { EXPORT_FORMATS, httpError, paymentStatusVariant, recipientLink, recipientText, spnLabel, sponsorshipStatusVariant } from '../spn-shared';
import { SpnRecipientName } from '../spn-recipient-name';
import { spnTable } from '../spn-table';
import { SpnMemberForm } from './spn-member-form';

type EndTarget = { kind: 'member'; id: string; name: string } | { kind: 'assignment'; id: string; name: string };

/**
 * SPN: one sponsorship in a floating window - its state actions, money (per member: required, paid, late, advance), members,
 * assignments (which need each member carries, or the pool), payments and history. Every write is one call to `/api/spn`.
 * BRD: with `inPage` it is the sponsorship's own page (`/sponsorships/<id>`) - the same blocks as cards in two columns,
 * under the page's own header; the window's «فتح كصفحة» opens that page.
 */
@Component({
  selector: 'app-spn-sponsorship-window',
  imports: [
    NgTemplateOutlet,
    RouterLink,
    AmsButton,
    AmsDate,
    AmsDialog,
    AmsField,
    AmsCellTemplateDirective,
    AmsKpiRow,
    AmsLoadError,
    AmsLoading,
    AmsPill,
    AmsReasonDialog,
    AmsRecordTop,
    AmsTable,
    SpnEndDialog,
    SpnEvents,
    SpnLookupPicker,
    SpnMemberForm,
    SpnPaymentForm,
    SpnRecipientName,
  ],
  template: `
    <ng-template #mainAct>
      @if (detail(); as d) {
        @if (canManage() && d.sponsorship.status === 'Draft') {
          <ams-button variant="primary" [disabled]="busy()" (click)="run(api.activate(d.sponsorship.id), 'فُعّلت الكفالة.')" data-testid="spn-sp-activate">تفعيل</ams-button>
        }
        @if (canManage() && d.sponsorship.status === 'Suspended') {
          <ams-button variant="primary" [disabled]="busy()" (click)="run(api.resume(d.sponsorship.id), 'استُؤنفت الكفالة.')" data-testid="spn-sp-resume">استئناف</ams-button>
        }
      }
    </ng-template>
    <ng-template #otherActs>
      @if (detail(); as d) {
        @if (canManage() && d.sponsorship.status !== 'Closed') {
          <ams-button variant="secondary" (click)="edit.emit(d.sponsorship.id)" data-testid="spn-sp-edit">تعديل</ams-button>
          @if (d.sponsorship.status === 'Active') {
            <ams-button variant="secondary" [disabled]="busy()" (click)="run(api.suspend(d.sponsorship.id), 'أُوقفت الكفالة.')" data-testid="spn-sp-suspend">إيقاف مؤقت</ams-button>
          }
          <span [class.apart]="!inPage()"><ams-button variant="danger" (click)="closeSponsorship(d.sponsorship.id)" data-testid="spn-sp-close">إغلاق البرنامج</ams-button></span>
        }
      }
    </ng-template>
    <ng-template #pills>
      @if (detail(); as d) {
        <ams-pill [variant]="statusVariant(d.sponsorship.status)">{{ label('spnSponsorshipStatus', d.sponsorship.status) }}</ams-pill>
        <ams-pill variant="neutral">{{ label('spnSponsorshipType', d.sponsorship.type) }}</ams-pill>
      }
    </ng-template>

    @if (inPage()) {
      <ams-record-top [heading]="detail()?.sponsorship?.nameAr ?? ''" backLabel="كل الكفالات" backLink="/sponsorships" [backQuery]="{ tab: 'sponsorships' }">
        <span recordStatus class="btnrow"><ng-container [ngTemplateOutlet]="pills" /></span>
        <span recordMeta>كفالة رقم <bdi dir="ltr">{{ detail()?.sponsorship?.number ?? '—' }}</bdi>@if (detail()?.sponsorship?.sponsorsAr; as names) { ، {{ names }} }</span>
        @if (hasMain()) {
          <span recordMain><ng-container [ngTemplateOutlet]="mainAct" /></span>
        }
        <ng-container recordActions [ngTemplateOutlet]="otherActs" />
      </ams-record-top>
      <ng-container [ngTemplateOutlet]="body" />
    } @else {
      <ams-dialog [(open)]="open" [title]="heading()" size="lg" [showSave]="false" cancelLabel="إغلاق" [pageLink]="pageLink()" testId="spn-sponsorship-window">
        <ng-container [ngTemplateOutlet]="body" />
        <span amsDialogFooter class="foot">
          <ng-container [ngTemplateOutlet]="mainAct" />
          <ng-container [ngTemplateOutlet]="otherActs" />
        </span>
      </ams-dialog>
    }

    <ng-template #body>
      @if (detail(); as d) {
       <div class="sp-body ams-table-list even" [class.sp-body--page]="inPage()" data-testid="spn-sponsorship-body">
        @if (!inPage()) {
          <div class="btnrow"><ng-container [ngTemplateOutlet]="pills" /></div>
        }
        <div class="sp-col sp-col--side">
        <section class="sp-sec sp-sec--summary">
        @if (inPage()) { <h2 class="sec">البيانات</h2> }
        <dl class="review">
          <dt>المدة</dt><dd><ams-date [value]="d.sponsorship.startDate" />@if (d.sponsorship.endDate) { حتى <ams-date [value]="d.sponsorship.endDate" /> } @else { — مفتوحة }</dd>
          <dt>الأسر</dt><dd>{{ d.sponsorship.activeFamilies }}@if (d.sponsorship.targetFamilies) { من {{ d.sponsorship.targetFamilies }} مستهدفة }</dd>
          <dt>الاحتياجات النشطة</dt><dd>{{ d.sponsorship.activeNeeds }}</dd>
          @if (d.notes) {
            <dt>ملاحظات</dt><dd>{{ d.notes }}</dd>
          }
          @if (d.closeReason) {
            <dt>سبب الإغلاق</dt><dd>{{ d.closeReason }}@if (d.closedOn) { (<ams-date [value]="d.closedOn" />) }</dd>
          }
        </dl>
        </section>
        <section class="sp-sec sp-sec--events">
          <h3 class="sec">السجل</h3>
          <app-spn-events [events]="d.events" />
        </section>
        </div>

        <div class="sp-col sp-col--main">
        @if (moneyView(); as m) {
          <section class="sp-sec sp-sec--money">
          <ams-kpi-row [items]="kpis()" label="أرقام الكفالة" />
          @if (canExport()) {
            <div class="btnrow">
              <span class="muted">تقرير الكفالة:</span>
              @for (f of formats; track f.id) {
                <ams-button variant="ghost" [disabled]="exporting()" (click)="exportAs(f.id)" [attr.data-testid]="'spn-sp-export-' + f.id"><span dir="ltr">{{ f.label }}</span></ams-button>
              }
            </div>
          }
          <p class="muted" data-testid="spn-money-as-of">حتى <ams-date [value]="m.asOf" />@if ((m.fund.realBalance ?? null) !== null) { — في جيب البرنامج {{ money(m.fund.realBalance) }}}</p>
          </section>
        }

        <section class="sp-sec sp-sec--members">
        <h3 class="sec">
          الأعضاء
          <span class="spacer"></span>
          @if (canManage() && d.sponsorship.type === 'Batch' && d.sponsorship.status !== 'Closed') {
            <ams-button variant="secondary" (click)="openMember(null)" data-testid="spn-sp-member-add">إضافة عضو</ams-button>
          }
        </h3>
        @if (d.members.length) {
          <ams-table data-testid="spn-sp-members" label="الأعضاء" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="membersTable.columns" [cellText]="membersTable.cellText" [rows]="d.members" [rowId]="byId">
            <ng-template amsCellTemplate="sponsor" let-row><span class="ams-row__name" [title]="row.supplierNameAr ?? ''">{{ row.supplierNameAr ?? '—' }}</span>@if (row.phone) { <span class="ams-row__sub"><bdi dir="ltr">{{ row.phone }}</bdi></span> }</ng-template>
            <ng-template amsCellTemplate="share" let-row><span class="ams-cell">{{ label('spnShare', row.share) }}</span><span class="ams-row__sub">{{ label('spnPaysIn', row.paysIn) }}</span></ng-template>
            <ng-template amsCellTemplate="paid" let-row>@let mm = memberMoney(row.id);{{ mm ? money(mm.paid) : '—' }}@if (mm && mm.pending > 0) { <span class="ams-row__sub">(معلق {{ money(mm.pending) }})</span> }</ng-template>
            <ng-template amsCellTemplate="late" let-row>@let mm = memberMoney(row.id);<span [class.late-value]="!!mm && mm.late > 0">{{ mm ? money(mm.late) : '—' }}</span></ng-template>
            <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="row.status === 'Active' ? 'success' : 'archived'">{{ label('spnMemberStatus', row.status) }}</ams-pill></ng-template>
            <ng-template amsCellTemplate="actions" let-row>
              <span class="cell-actions">
                <ams-button variant="ghost" size="sm" (click)="openStatement(row)">كشف</ams-button>
                @if (row.status === 'Active' && d.sponsorship.status !== 'Closed') {
                  @if (canRecord()) {
                    <ams-button variant="ghost" size="sm" (click)="openPayment(row.id)">دفعة</ams-button>
                  }
                  @if (canManage()) {
                    <ams-button variant="ghost" size="sm" (click)="openMember(row)">تعديل</ams-button>
                    @if (row.share === 'Fixed') {
                      <ams-button variant="ghost" size="sm" (click)="openAmount(row)">تغيير المبلغ</ams-button>
                    }
                    @if (d.sponsorship.type === 'Batch') {
                      <ams-button variant="ghost" size="sm" (click)="ending.set({ kind: 'member', id: row.id, name: row.supplierNameAr ?? '' })">إنهاء</ams-button>
                    }
                  }
                }
              </span>
            </ng-template>
          </ams-table>
        } @else {
          <p class="muted">لا أعضاء بعد.</p>
        }
        @if (moneyView(); as m) {
          @if (d.sponsorship.type === 'Batch') {
            <p class="muted">مستحق على رصيد الكفالة (الاحتياجات غير المسندة لمسؤول): {{ money(m.poolDue) }}</p>
          }
        }
        </section>

        <section class="sp-sec sp-sec--needs">
        <h3 class="sec">
          الاحتياجات المكفولة
          <span class="spacer"></span>
          @if (canManage() && d.sponsorship.status !== 'Closed') {
            <ams-button variant="secondary" (click)="openAssign()" data-testid="spn-sp-assign">إسناد احتياج</ams-button>
          }
        </h3>
        @if (d.assignments.length) {
          <ams-table data-testid="spn-sp-assignments" label="الاحتياجات المكفولة" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="assignmentsTable.columns" [cellText]="assignmentsTable.cellText" [rows]="d.assignments" [rowId]="byId">
            <ng-template amsCellTemplate="need" let-row><span class="ams-row__name" [title]="row.titleAr">{{ row.titleAr }}</span><span class="ams-row__sub"><a routerLink="/sponsorships" [queryParams]="{ tab: 'needs', open: row.needId }" dir="ltr">{{ row.needNumber }}</a></span></ng-template>
            <ng-template amsCellTemplate="recipient" let-row><a [routerLink]="recipientLink(row.recipient)" [title]="recipientText(row.recipient)"><app-spn-recipient-name [of]="row.recipient" /></a></ng-template>
            <ng-template amsCellTemplate="actions" let-row>
              @if (canManage() && row.status === 'Active' && d.sponsorship.status !== 'Closed') {
                <span class="cell-actions">
                  @if (d.sponsorship.type === 'Batch') {
                    <ams-button variant="ghost" size="sm" (click)="openReassign(row)">نقل</ams-button>
                  }
                  <ams-button variant="ghost" size="sm" (click)="ending.set({ kind: 'assignment', id: row.id, name: row.titleAr })">إنهاء</ams-button>
                </span>
              }
            </ng-template>
          </ams-table>
        } @else {
          <p class="muted">لم يُسند احتياج بعد.</p>
        }
        </section>

        <section class="sp-sec sp-sec--payments">
        <h3 class="sec">
          الدفعات
          <span class="spacer"></span>
          @if (canRecord() && d.sponsorship.status !== 'Closed' && d.members.length) {
            <ams-button variant="secondary" (click)="openPayment(null)" data-testid="spn-sp-payment">تسجيل دفعة</ams-button>
          }
        </h3>
        @if (payments().length) {
          <ams-table data-testid="spn-sp-payments" label="الدفعات" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="paymentsTable.columns" [cellText]="paymentsTable.cellText" [rows]="payments()" [rowId]="byId">
            <ng-template amsCellTemplate="number" let-row><bdi dir="ltr">{{ row.number }}</bdi></ng-template>
            <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="paymentVariant(row.status)">{{ label('spnPaymentStatus', row.status) }}</ams-pill></ng-template>
            <ng-template amsCellTemplate="actions" let-row>
              @if (row.status === 'Pending' && canRecord()) {
                <span class="cell-actions">
                  <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="run(api.confirmPayment(row.id), 'أُكّدت الدفعة.')">تأكيد</ams-button>
                  <ams-button variant="ghost" size="sm" (click)="cancelling.set(row)">إلغاء</ams-button>
                </span>
              }
            </ng-template>
          </ams-table>
        } @else {
          <p class="muted">لا دفعات.</p>
        }
        </section>
        </div>
       </div>
      } @else if (loadError()) {
        <ams-load-error [message]="loadError()" hint="" (retried)="load()" />
      } @else {
        <ams-loading />
      }
    </ng-template>

    @if (detail(); as d) {
      <app-spn-member-form [(open)]="memberOpen" [sponsorshipId]="d.sponsorship.id" [member]="memberEdit()" (saved)="afterChange()" />
      <app-spn-payment-form [(open)]="paymentOpen" [sponsorshipId]="d.sponsorship.id" [presetMemberId]="paymentMember()" (saved)="afterChange()" />
    }

    <ams-dialog [(open)]="assignOpen" title="إسناد احتياج" size="md" saveLabel="إسناد" [busy]="busy()" (saved)="assign()" testId="spn-sp-assign-form">
      <div class="grid2">
        <app-spn-lookup-picker class="full" label="الاحتياج (معتمد وبلا كفيل)" [search]="needSearch" [(value)]="assignNeed" [(selectedLabel)]="assignNeedLabel" />
        <ams-field class="full" kind="select" label="على" [options]="assignMemberOptions()" [(value)]="assignMember" />
        <ams-field kind="date" label="من تاريخ" [minDate]="today" [(value)]="assignFrom" />
      </div>
      @if (dialogError()) {
        <p class="error" role="alert">{{ dialogError() }}</p>
      }
    </ams-dialog>

    <ams-dialog [(open)]="reassignOpen" title="نقل الاحتياج" size="sm" saveLabel="نقل" [busy]="busy()" (saved)="reassign()" testId="spn-sp-reassign">
      <p class="muted">إن كان الإسناد قد بدأ، ينتهي أمس على العضو الحالي ويبدأ اليوم على الجديد.</p>
      <ams-field kind="select" label="إلى" [options]="assignMemberOptions()" [(value)]="assignMember" />
      @if (dialogError()) {
        <p class="error" role="alert">{{ dialogError() }}</p>
      }
    </ams-dialog>

    <ams-dialog [(open)]="amountOpen" title="تغيير مبلغ العضو" size="sm" saveLabel="حفظ" [busy]="busy()" (saved)="changeAmount()" testId="spn-sp-amount">
      <ams-field kind="number" label="المبلغ الجديد" [(value)]="newAmount" />
      <ams-field kind="date" label="يسري من" [minDate]="today" [(value)]="amountFrom" />
      <ams-field kind="textarea" label="السبب (اختياري)" [(value)]="amountReason" />
      @if (dialogError()) {
        <p class="error" role="alert">{{ dialogError() }}</p>
      }
    </ams-dialog>

    <ams-dialog [(open)]="statementOpen" [title]="'كشف حساب ' + (statementMember()?.supplierNameAr ?? '')" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="spn-sp-statement">
      <div class="toolbar">
        <ams-field kind="date" label="من" [(value)]="statementFrom" />
        <ams-field kind="date" label="إلى" [(value)]="statementTo" />
        <span class="ams-field-line"><ams-button variant="secondary" (click)="loadStatement()">عرض</ams-button></span>
      </div>
      @if (statement(); as s) {
        <div class="ams-table-list even">
        <p>المطلوب {{ money(s.member.required) }} — المدفوع {{ money(s.member.paid) }} — المتأخر {{ money(s.member.late) }} — مقدمًا {{ money(s.member.advance) }}</p>
        <h3 class="sec">الاستحقاقات</h3>
        @if (s.dues.length) {
          <ams-table label="الاستحقاقات" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="duesTable.columns" [cellText]="duesTable.cellText" [rows]="s.dues" [rowId]="byRow">
            <ng-template amsCellTemplate="need" let-row><span class="ams-row__name" [title]="row.titleAr">{{ row.titleAr }}</span>@if (row.needNumber) { <span class="ams-row__sub"><bdi dir="ltr">{{ row.needNumber }}</bdi></span> }</ng-template>
            <ng-template amsCellTemplate="late" let-row>@if (row.isLate) { <ams-pill variant="danger">متأخر</ams-pill> }</ng-template>
          </ams-table>
        } @else {
          <p class="muted">لا استحقاقات في الفترة.</p>
        }
        <h3 class="sec">الدفعات</h3>
        @if (s.payments.length) {
          <ams-table label="الدفعات" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="memberPaymentsTable.columns" [cellText]="memberPaymentsTable.cellText" [rows]="s.payments" [rowId]="byId">
            <ng-template amsCellTemplate="number" let-row><bdi dir="ltr">{{ row.number }}</bdi></ng-template>
            <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="paymentVariant(row.status)">{{ label('spnPaymentStatus', row.status) }}</ams-pill></ng-template>
          </ams-table>
        } @else {
          <p class="muted">لا دفعات في الفترة.</p>
        }
        </div>
      } @else if (dialogError()) {
        <p class="error" role="alert">{{ dialogError() }}</p>
      }
    </ams-dialog>

    <app-spn-end-dialog
      [open]="!!ending()"
      (openChange)="!$event && ending.set(null)"
      [title]="endTitle()"
      [description]="endDescription()"
      [busy]="busy()"
      (confirmed)="end($event)"
      testId="spn-sp-end"
    />
    <ams-reason-dialog [open]="!!cancelling()" (openChange)="!$event && cancelling.set(null)" title="إلغاء الدفعة" fieldLabel="السبب" confirmLabel="إلغاء الدفعة" (confirmed)="cancelPayment($event)" />
  `,
  styleUrl: '../spn.scss',
})
export class SpnSponsorshipWindow {
  protected readonly recipientText = recipientText;
  protected readonly recipientLink = recipientLink;
  protected readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);

  readonly open = model(false);
  readonly sponsorshipId = input<string | null>(null);
  /** BRD: rendered inline as the sponsorship's page (no window around it). */
  readonly inPage = input(false);
  readonly changed = output<void>();
  readonly edit = output<string>();

  protected readonly money = money;
  protected readonly label = spnLabel;
  protected readonly statusVariant = sponsorshipStatusVariant;
  protected readonly paymentVariant = paymentStatusVariant;
  protected readonly formats = EXPORT_FORMATS;
  protected readonly today = todayCairo();
  protected readonly canManage = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Manage));
  protected readonly canExport = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Export));
  protected readonly canRecord = computed(() => this.permissions.has(BeneficiariesPermissions.SponsorPayments.Record));

  protected readonly detail = signal<SpnSponsorshipDetail | null>(null);
  /** One main button at a time, and none while the sponsorship runs or is closed. */
  protected readonly hasMain = computed(() => this.canManage() && ['Draft', 'Suspended'].includes(this.detail()?.sponsorship.status ?? ''));

  protected readonly byId = (r: { readonly id: string }): string => r.id;
  private readonly rowIds = new WeakMap<object, string>();
  private lastRow = 0;
  /** A due has no id of its own. */
  protected readonly byRow = (r: object): string => {
    if (!this.rowIds.has(r)) this.rowIds.set(r, String(++this.lastRow));
    return this.rowIds.get(r)!;
  };
  protected readonly membersTable = spnTable<SpnMemberItem>([
    { key: 'sponsor', label: 'الكفيل', stackRole: 'main', text: (m) => m.supplierNameAr ?? '—' },
    { key: 'share', label: 'المشاركة', text: (m) => spnLabel('spnShare', m.share) },
    { key: 'amount', label: 'المبلغ', numeric: true, text: (m) => (m.currentAmount === null ? '—' : `${money(m.currentAmount)} / ${m.durationNameAr}`) },
    { key: 'required', label: 'المطلوب', numeric: true, text: (m) => this.memberFigure(m.id, 'required') },
    { key: 'paid', label: 'المدفوع', numeric: true, text: (m) => this.memberFigure(m.id, 'paid') },
    { key: 'late', label: 'المتأخر', numeric: true, text: (m) => this.memberFigure(m.id, 'late') },
    { key: 'advance', label: 'مقدمًا', numeric: true, text: (m) => this.memberFigure(m.id, 'advance') },
    { key: 'status', label: 'الحالة', stackRole: 'end', text: (m) => spnLabel('spnMemberStatus', m.status) },
    { key: 'actions', label: 'إجراءات', stackRole: 'action', text: () => '' },
  ]);
  protected readonly assignmentsTable = spnTable<SpnAssignmentItem>([
    { key: 'need', label: 'الاحتياج', stackRole: 'main', text: (a) => a.titleAr },
    { key: 'recipient', label: 'المستفيد', text: (a) => recipientText(a.recipient) },
    { key: 'person', label: 'الفرد', text: (a) => a.beneficiaryNameAr ?? '—' },
    { key: 'nature', label: 'الطبيعة', text: (a) => spnLabel('spnNature', a.nature) },
    { key: 'member', label: 'على', text: (a) => a.memberNameAr ?? 'رصيد الكفالة' },
    { key: 'amount', label: 'التكلفة', numeric: true, text: (a) => (a.currentAmount === null ? '—' : money(a.currentAmount)) },
    { key: 'from', label: 'من', text: (a) => formatDateOnly(a.fromDate) },
    { key: 'to', label: 'إلى', text: (a) => (a.toDate ? formatDateOnly(a.toDate) : '—') },
    { key: 'actions', label: 'إجراءات', stackRole: 'action', text: () => '' },
  ]);
  protected readonly paymentsTable = spnTable<SpnPaymentItem>([
    { key: 'number', label: 'الرقم', text: (p) => p.number },
    { key: 'sponsor', label: 'الكفيل', stackRole: 'main', text: (p) => p.supplierNameAr ?? '—' },
    { key: 'amount', label: 'المبلغ', numeric: true, text: (p) => money(p.amount) },
    { key: 'paidOn', label: 'التاريخ', text: (p) => formatDateOnly(p.paidOn) },
    { key: 'reference', label: 'المرجع', text: (p) => p.reference ?? '—' },
    { key: 'status', label: 'الحالة', stackRole: 'end', text: (p) => spnLabel('spnPaymentStatus', p.status) },
    { key: 'actions', label: 'إجراءات', stackRole: 'action', text: () => '' },
  ]);
  protected readonly duesTable = spnTable<SpnMemberStatement['dues'][number]>([
    { key: 'day', label: 'اليوم', text: (r) => formatDateOnly(r.day) },
    { key: 'need', label: 'البند', stackRole: 'main', text: (r) => r.titleAr },
    { key: 'amount', label: 'المبلغ', numeric: true, text: (r) => money(r.amount) },
    { key: 'covered', label: 'المغطى', numeric: true, text: (r) => money(r.covered) },
    { key: 'late', label: 'الحالة', stackRole: 'end', text: (r) => (r.isLate ? 'متأخر' : '') },
  ]);
  protected readonly memberPaymentsTable = spnTable<SpnMemberStatement['payments'][number]>([
    { key: 'number', label: 'الرقم', stackRole: 'main', text: (p) => p.number },
    { key: 'paidOn', label: 'التاريخ', text: (p) => formatDateOnly(p.paidOn) },
    { key: 'amount', label: 'المبلغ', numeric: true, text: (p) => money(p.amount) },
    { key: 'status', label: 'الحالة', stackRole: 'end', text: (p) => spnLabel('spnPaymentStatus', p.status) },
  ]);
  protected readonly moneyView = signal<SpnSponsorshipMoney | null>(null);
  protected readonly payments = signal<readonly SpnPaymentItem[]>([]);
  protected readonly loadError = signal('');
  protected readonly busy = signal(false);
  protected readonly exporting = signal(false);
  protected readonly dialogError = signal('');

  /** The sponsorship's page, for the window's «فتح كصفحة» (the page has the same guard as this window's list). */
  protected readonly pageLink = computed(() => (this.inPage() || !this.sponsorshipId() ? null : `/sponsorships/${this.sponsorshipId()}`));

  protected readonly heading = computed(() => {
    const d = this.detail();
    return d ? `${d.sponsorship.number} — ${d.sponsorship.nameAr}` : 'الكفالة';
  });

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const m = this.moneyView();
    if (!m) return [];
    const required = m.members.reduce((s, r) => s + r.required, 0);
    const late = m.members.reduce((s, r) => s + r.late, 0);
    return [
      { key: 'required', label: 'المطلوب حتى اليوم', value: money(required) },
      { key: 'received', label: 'المحصّل', value: money(m.received) },
      { key: 'pending', label: 'دفعات معلقة', value: money(m.pending) },
      { key: 'late', label: 'المتأخر', value: money(late), tone: late > 0 ? 'danger' : null },
      { key: 'spent', label: 'المصروف', value: money(m.spent), detail: (m.waiting ?? 0) > 0 ? `${money(m.waiting)} بانتظار الترحيل` : null },
      { key: 'balance', label: 'المتبقي من المحصّل', value: money(m.fund.balance), tone: m.fund.balance < 0 ? 'danger' : null },
    ];
  });

  // ---- dialogs ----
  protected readonly memberOpen = signal(false);
  protected readonly memberEdit = signal<SpnMemberItem | null>(null);
  protected readonly paymentOpen = signal(false);
  protected readonly paymentMember = signal<string | null>(null);
  protected readonly assignOpen = signal(false);
  protected readonly reassignOpen = signal(false);
  protected readonly reassigning = signal<SpnAssignmentItem | null>(null);
  protected readonly assignNeed = signal<string | null>(null);
  protected readonly assignNeedLabel = signal<string | null>(null);
  protected readonly assignMember = signal<string | null>(null);
  protected readonly assignFrom = signal<string | null>(this.today);
  protected readonly amountOpen = signal(false);
  protected readonly amountMember = signal<SpnMemberItem | null>(null);
  protected readonly newAmount = signal<number | null>(null);
  protected readonly amountFrom = signal<string | null>(this.today);
  protected readonly amountReason = signal<string | null>('');
  protected readonly statementOpen = signal(false);
  protected readonly statementMember = signal<SpnMemberItem | null>(null);
  protected readonly statementFrom = signal<string | null>(null);
  protected readonly statementTo = signal<string | null>(null);
  protected readonly statement = signal<SpnMemberStatement | null>(null);
  protected readonly ending = signal<EndTarget | null>(null);
  protected readonly cancelling = signal<SpnPaymentItem | null>(null);

  protected readonly assignMemberOptions = computed<readonly FieldOption[]>(() => {
    const d = this.detail();
    if (!d) return [];
    const active = d.members.filter((m) => m.status === 'Active');
    if (d.sponsorship.type === 'Direct') return active.map((m) => ({ value: m.id, label: m.supplierNameAr ?? '—' }));
    return [
      { value: '', label: 'رصيد الكفالة (الأعضاء بالمبلغ الثابت)' },
      ...active.filter((m) => m.share === 'Responsible').map((m) => ({ value: m.id, label: `${m.supplierNameAr ?? '—'} — مسؤول` })),
    ];
  });

  protected readonly needSearch: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.needs({ search: text || null, unassigned: true, status: 'Approved', page: 0, pageSize: 20 }));
    // SPN-R (A2): a sponsor never sponsors himself - hide the needs whose recipient is one of this sponsorship's members.
    const own = new Set((this.detail()?.members ?? []).map((m) => m.supplierId));
    return page.items
      .filter((n) => !(n.recipient.kind === 'Sponsor' && own.has(n.recipient.id)))
      .map((n) => ({ id: n.id, label: `${n.number} — ${n.titleAr} — ${recipientText(n.recipient)}` }));
  };

  protected readonly endTitle = computed(() => {
    const e = this.ending();
    return !e ? '' : e.kind === 'member' ? `إنهاء عضوية ${e.name}` : `إنهاء إسناد ${e.name}`;
  });
  protected readonly endDescription = computed(() => {
    const e = this.ending();
    return !e
      ? ''
      : e.kind === 'member'
        ? 'ما استحق عليه حتى التاريخ يبقى عليه، وما بعده ينتقل إلى رصيد الكفالة.'
        : 'يعود الاحتياج بلا كفيل من التاريخ المختار.';
  });

  constructor() {
    effect(() => {
      const id = this.sponsorshipId();
      if ((this.open() || this.inPage()) && id) untracked(() => void this.load());
    });
  }

  protected memberMoney(memberId: string) {
    return this.moneyView()?.members.find((m) => m.memberId === memberId) ?? null;
  }

  private memberFigure(memberId: string, figure: 'required' | 'paid' | 'late' | 'advance'): string {
    const m = this.memberMoney(memberId);
    return m ? money(m[figure]) : '—';
  }

  async load(): Promise<void> {
    const id = this.sponsorshipId();
    if (!id) return;
    this.loadError.set('');
    try {
      const [d, m, p] = await Promise.all([
        firstValueFrom(this.api.sponsorship(id)),
        firstValueFrom(this.api.sponsorshipMoney(id)),
        firstValueFrom(this.api.payments({ sponsorshipId: id, page: 0, pageSize: 100 })),
      ]);
      this.detail.set(d);
      this.moneyView.set(m);
      this.payments.set(p.items);
    } catch (e) {
      this.detail.set(null);
      const http = httpError(e);
      this.loadError.set(http?.status === 404 ? 'الكفالة غير موجودة.' : http ? this.errors.messageFor(http) : 'تعذّر تحميل الكفالة.');
    }
  }

  protected afterChange(): void {
    void this.load();
    this.changed.emit();
  }

  protected run(call: Observable<unknown>, done: string, after?: () => void): void {
    this.busy.set(true);
    this.dialogError.set('');
    firstValueFrom(call)
      .then(() => {
        this.toast.show(done, 'success');
        after?.();
        this.afterChange();
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        const text = http ? this.errors.messageFor(http) : 'تعذّر تنفيذ الإجراء.';
        if (this.assignOpen() || this.reassignOpen() || this.amountOpen()) this.dialogError.set(text);
        else this.toast.show(text, 'danger');
      })
      .finally(() => this.busy.set(false));
  }

  private readonly closing = inject(CLOSE_PROGRAM);
  protected closeSponsorship(sponsorshipId: string): void {
    this.closing.open({ sponsorshipId }, () => this.afterChange());
  }

  protected openMember(m: SpnMemberItem | null): void {
    this.memberEdit.set(m);
    this.memberOpen.set(true);
  }

  protected openPayment(memberId: string | null): void {
    this.paymentMember.set(memberId);
    this.paymentOpen.set(true);
  }

  protected openAssign(): void {
    this.dialogError.set('');
    this.assignNeed.set(null);
    this.assignNeedLabel.set(null);
    this.assignFrom.set(this.today);
    const opts = this.assignMemberOptions();
    this.assignMember.set(opts.length ? opts[0].value as string : null);
    this.assignOpen.set(true);
  }

  protected assign(): void {
    const id = this.detail()?.sponsorship.id;
    const need = this.assignNeed();
    const from = this.assignFrom();
    const direct = this.detail()?.sponsorship.type === 'Direct';
    this.dialogError.set(!need ? 'اختر الاحتياج.' : !from ? 'اختر التاريخ.' : direct && !this.assignMember() ? 'لا كفيل نشط في الكفالة.' : '');
    if (this.dialogError() || !id || !need || !from) return;
    this.run(this.api.assign(id, { needId: need, memberId: this.assignMember() || null, fromDate: from }), 'أُسند الاحتياج.', () => this.assignOpen.set(false));
  }

  protected openReassign(a: SpnAssignmentItem): void {
    this.dialogError.set('');
    this.reassigning.set(a);
    this.assignMember.set(a.memberId ?? '');
    this.reassignOpen.set(true);
  }

  protected reassign(): void {
    const a = this.reassigning();
    if (!a) return;
    const target = this.assignMember() || null;
    if (target === a.memberId) {
      this.dialogError.set('اختر عضوًا آخر.');
      return;
    }
    this.run(this.api.reassign(a.id, target), 'نُقل الاحتياج.', () => this.reassignOpen.set(false));
  }

  protected openAmount(m: SpnMemberItem): void {
    this.dialogError.set('');
    this.amountMember.set(m);
    this.newAmount.set(m.currentAmount);
    this.amountFrom.set(this.today);
    this.amountReason.set('');
    this.amountOpen.set(true);
  }

  protected changeAmount(): void {
    const m = this.amountMember();
    const amount = this.newAmount();
    const from = this.amountFrom();
    this.dialogError.set(
      amount === null || amount <= 0 || amount > 10_000_000 || !isMoney(amount) ? 'اكتب مبلغًا صحيحًا أكبر من صفر.' : !from ? 'اختر التاريخ.' : '',
    );
    if (this.dialogError() || !m || amount === null || !from) return;
    this.run(this.api.changeAmount(m.id, { amount, effectiveFrom: from, reason: (this.amountReason() ?? '').trim() || null }), 'تغيّر المبلغ.', () =>
      this.amountOpen.set(false),
    );
  }

  protected openStatement(m: SpnMemberItem): void {
    this.dialogError.set('');
    this.statementMember.set(m);
    this.statementFrom.set(null);
    this.statementTo.set(null);
    this.statement.set(null);
    this.statementOpen.set(true);
    this.loadStatement();
  }

  protected loadStatement(): void {
    const m = this.statementMember();
    if (!m) return;
    firstValueFrom(this.api.memberStatement(m.id, this.statementFrom(), this.statementTo()))
      .then((s) => {
        this.statement.set(s);
        this.statementFrom.set(s.from);
        this.statementTo.set(s.to);
      })
      .catch((e: unknown) => {
        const http = httpError(e);
        this.statement.set(null);
        this.dialogError.set(http ? this.errors.messageFor(http) : 'تعذّر تحميل الكشف.');
      });
  }

  protected end(input: SpnEndInput): void {
    const e = this.ending();
    if (!e) return;
    const call = e.kind === 'member' ? this.api.endMember(e.id, input.on, input.reason) : this.api.endAssignment(e.id, input.on, input.reason);
    this.run(call, 'تم الإنهاء.', () => this.ending.set(null));
  }

  protected cancelPayment(reason: string): void {
    const p = this.cancelling();
    this.cancelling.set(null);
    if (p) this.run(this.api.cancelPayment(p.id, reason), 'أُلغيت الدفعة.');
  }

  protected exportAs(format: (typeof EXPORT_FORMATS)[number]['id']): void {
    const id = this.detail()?.sponsorship.id;
    if (!id) return;
    this.exporting.set(true);
    this.api
      .export('sponsorship', format, {}, id)
      .catch((e: unknown) => {
        const http = httpError(e);
        this.toast.show(http ? this.errors.messageFor(http) : 'تعذّر التصدير.', 'danger');
      })
      .finally(() => this.exporting.set(false));
  }
}
