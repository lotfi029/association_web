import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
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
import { isMoney } from '@util/money';
import { todayCairo } from '@util/date';
import { ToastBus } from '@util/toast-bus';
import { SpnPaymentForm } from '../payments/spn-payment-form';
import { SpnEndDialog, type SpnEndInput } from '../spn-end-dialog';
import { SpnEvents } from '../spn-events';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { EXPORT_FORMATS, httpError, paymentStatusVariant, recipientLink, recipientText, spnLabel, sponsorshipStatusVariant } from '../spn-shared';
import { SpnMemberForm } from './spn-member-form';

type EndTarget = { kind: 'sponsorship' } | { kind: 'member'; id: string; name: string } | { kind: 'assignment'; id: string; name: string };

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
    AmsKpiRow,
    AmsPill,
    AmsReasonDialog,
    SpnEndDialog,
    SpnEvents,
    SpnLookupPicker,
    SpnMemberForm,
    SpnPaymentForm,
  ],
  template: `
    @if (inPage()) {
      <ng-container [ngTemplateOutlet]="body" />
    } @else {
      <ams-dialog [(open)]="open" [title]="heading()" size="lg" [showSave]="false" cancelLabel="إغلاق" [pageLink]="pageLink()" testId="spn-sponsorship-window">
        <ng-container [ngTemplateOutlet]="body" />
      </ams-dialog>
    }

    <ng-template #body>
      @if (detail(); as d) {
       <div class="sp-body" [class.sp-body--page]="inPage()" data-testid="spn-sponsorship-body">
        @if (inPage()) {
          <header class="sp-phead">
            <h1>{{ d.sponsorship.nameAr }}</h1>
            <p class="muted">كفالة رقم <span dir="ltr">{{ d.sponsorship.number }}</span>@if (d.sponsorship.sponsorsAr) { ، {{ d.sponsorship.sponsorsAr }} }</p>
          </header>
        }
        <div class="sec sp-head">
          <ams-pill [variant]="statusVariant(d.sponsorship.status)">{{ label('spnSponsorshipStatus', d.sponsorship.status) }}</ams-pill>
          <ams-pill variant="neutral">{{ label('spnSponsorshipType', d.sponsorship.type) }}</ams-pill>
          <span class="spacer"></span>
          <div class="btnrow">
            @if (canManage() && d.sponsorship.status !== 'Closed') {
              <ams-button variant="ghost" size="sm" (click)="edit.emit(d.sponsorship.id)" data-testid="spn-sp-edit">تعديل</ams-button>
            }
            @if (canManage() && d.sponsorship.status === 'Draft') {
              <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="run(api.activate(d.sponsorship.id), 'فُعّلت الكفالة.')" data-testid="spn-sp-activate">تفعيل</ams-button>
            }
            @if (canManage() && d.sponsorship.status === 'Active') {
              <ams-button variant="ghost" size="sm" [disabled]="busy()" (click)="run(api.suspend(d.sponsorship.id), 'أُوقفت الكفالة.')" data-testid="spn-sp-suspend">إيقاف مؤقت</ams-button>
            }
            @if (canManage() && d.sponsorship.status === 'Suspended') {
              <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="run(api.resume(d.sponsorship.id), 'استُؤنفت الكفالة.')" data-testid="spn-sp-resume">استئناف</ams-button>
            }
            @if (canManage() && d.sponsorship.status !== 'Closed') {
              <ams-button variant="danger" size="sm" (click)="ending.set({ kind: 'sponsorship' })" data-testid="spn-sp-close">إغلاق</ams-button>
            }
          </div>
        </div>

        <div class="sp-col sp-col--side">
        <section class="sp-sec sp-sec--summary">
        @if (inPage()) { <h2 class="sec">البيانات</h2> }
        <dl class="review">
          <dt>الصندوق</dt><dd>{{ d.sponsorship.fundNameAr ?? '—' }}</dd>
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
                <ams-button variant="ghost" size="sm" [disabled]="exporting()" (click)="exportAs(f.id)" [attr.data-testid]="'spn-sp-export-' + f.id"><span dir="ltr">{{ f.label }}</span></ams-button>
              }
            </div>
          }
          <p class="muted" data-testid="spn-money-as-of">حتى <ams-date [value]="m.asOf" />@if ((m.fund.realBalance ?? null) !== null) { — رصيد الصندوق {{ money(m.fund.realBalance) }}}</p>
          </section>
        }

        <section class="sp-sec sp-sec--members">
        <h3 class="sec">
          الأعضاء
          <span class="spacer"></span>
          @if (canManage() && d.sponsorship.type === 'Batch' && d.sponsorship.status !== 'Closed') {
            <ams-button variant="ghost" size="sm" (click)="openMember(null)" data-testid="spn-sp-member-add">إضافة عضو</ams-button>
          }
        </h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="الأعضاء">
          <table class="sp-table" data-testid="spn-sp-members">
            <thead><tr><th>الكفيل</th><th>المشاركة</th><th>يدفع</th><th>المبلغ</th><th>المطلوب</th><th>المدفوع</th><th>المتأخر</th><th>مقدمًا</th><th>الحالة</th><th></th></tr></thead>
            <tbody>
              @for (m of d.members; track m.id) {
                @let mm = memberMoney(m.id);
                <tr>
                  <td>{{ m.supplierNameAr ?? '—' }}@if (m.phone) { <span class="muted" dir="ltr">{{ m.phone }}</span> }</td>
                  <td>{{ label('spnShare', m.share) }}</td>
                  <td>{{ label('spnPaysIn', m.paysIn) }}</td>
                  <td class="num">@if (m.currentAmount !== null) { {{ money(m.currentAmount) }} / {{ m.durationNameAr }} } @else { — }</td>
                  <td class="num">{{ mm ? money(mm.required) : '—' }}</td>
                  <td class="num">{{ mm ? money(mm.paid) : '—' }}@if (mm && mm.pending > 0) { <span class="muted">(معلق {{ money(mm.pending) }})</span> }</td>
                  <td class="num" [class.warn]="!!mm && mm.late > 0">{{ mm ? money(mm.late) : '—' }}</td>
                  <td class="num">{{ mm ? money(mm.advance) : '—' }}</td>
                  <td><ams-pill [variant]="m.status === 'Active' ? 'success' : 'archived'">{{ label('spnMemberStatus', m.status) }}</ams-pill></td>
                  <td class="actions">
                    <ams-button variant="ghost" size="sm" (click)="openStatement(m)">كشف</ams-button>
                    @if (m.status === 'Active' && d.sponsorship.status !== 'Closed') {
                      @if (canRecord()) {
                        <ams-button variant="ghost" size="sm" (click)="openPayment(m.id)">دفعة</ams-button>
                      }
                      @if (canManage()) {
                        <ams-button variant="ghost" size="sm" (click)="openMember(m)">تعديل</ams-button>
                        @if (m.share === 'Fixed') {
                          <ams-button variant="ghost" size="sm" (click)="openAmount(m)">تغيير المبلغ</ams-button>
                        }
                        @if (d.sponsorship.type === 'Batch') {
                          <ams-button variant="ghost" size="sm" (click)="ending.set({ kind: 'member', id: m.id, name: m.supplierNameAr ?? '' })">إنهاء</ams-button>
                        }
                      }
                    }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="10" class="muted">لا أعضاء بعد.</td></tr>
              }
            </tbody>
          </table>
        </div>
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
            <ams-button variant="ghost" size="sm" (click)="openAssign()" data-testid="spn-sp-assign">إسناد احتياج</ams-button>
          }
        </h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="الاحتياجات">
          <table class="sp-table" data-testid="spn-sp-assignments">
            <thead><tr><th>الاحتياج</th><th>المستفيد</th><th>الفرد</th><th>الطبيعة</th><th>على</th><th>التكلفة</th><th>من</th><th>إلى</th><th></th></tr></thead>
            <tbody>
              @for (a of d.assignments; track a.id) {
                <tr [class.muted]="a.status === 'Ended'">
                  <td><a routerLink="/sponsorships" [queryParams]="{ tab: 'needs', open: a.needId }" dir="ltr">{{ a.needNumber }}</a> {{ a.titleAr }}</td>
                  <td><a [routerLink]="recipientLink(a.recipient)">{{ recipientText(a.recipient) }}</a></td>
                  <td>{{ a.beneficiaryNameAr ?? '—' }}</td>
                  <td>{{ label('spnNature', a.nature) }}</td>
                  <td>{{ a.memberNameAr ?? 'رصيد الكفالة' }}</td>
                  <td class="num">{{ a.currentAmount === null ? '—' : money(a.currentAmount) }}</td>
                  <td><ams-date [value]="a.fromDate" /></td>
                  <td>@if (a.toDate) { <ams-date [value]="a.toDate" /> } @else { — }</td>
                  <td class="actions">
                    @if (canManage() && a.status === 'Active' && d.sponsorship.status !== 'Closed') {
                      @if (d.sponsorship.type === 'Batch') {
                        <ams-button variant="ghost" size="sm" (click)="openReassign(a)">نقل</ams-button>
                      }
                      <ams-button variant="ghost" size="sm" (click)="ending.set({ kind: 'assignment', id: a.id, name: a.titleAr })">إنهاء</ams-button>
                    }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="9" class="muted">لم يُسند احتياج بعد.</td></tr>
              }
            </tbody>
          </table>
        </div>
        </section>

        <section class="sp-sec sp-sec--payments">
        <h3 class="sec">
          الدفعات
          <span class="spacer"></span>
          @if (canRecord() && d.sponsorship.status !== 'Closed' && d.members.length) {
            <ams-button variant="ghost" size="sm" (click)="openPayment(null)" data-testid="spn-sp-payment">تسجيل دفعة</ams-button>
          }
        </h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="الدفعات">
          <table class="sp-table" data-testid="spn-sp-payments">
            <thead><tr><th>الرقم</th><th>الكفيل</th><th>المبلغ</th><th>التاريخ</th><th>المرجع</th><th>الحالة</th><th></th></tr></thead>
            <tbody>
              @for (p of payments(); track p.id) {
                <tr>
                  <td dir="ltr">{{ p.number }}</td>
                  <td>{{ p.supplierNameAr ?? '—' }}</td>
                  <td class="num">{{ money(p.amount) }}</td>
                  <td><ams-date [value]="p.paidOn" /></td>
                  <td>{{ p.reference ?? '—' }}</td>
                  <td><ams-pill [variant]="paymentVariant(p.status)">{{ label('spnPaymentStatus', p.status) }}</ams-pill></td>
                  <td class="actions">
                    @if (p.status === 'Pending' && canRecord()) {
                      <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="run(api.confirmPayment(p.id), 'أُكّدت الدفعة.')">تأكيد</ams-button>
                    }
                    @if (p.status === 'Pending' && canRecord()) {
                      <ams-button variant="ghost" size="sm" (click)="cancelling.set(p)">إلغاء</ams-button>
                    }
                  </td>
                </tr>
              } @empty {
                <tr><td colspan="7" class="muted">لا دفعات.</td></tr>
              }
            </tbody>
          </table>
        </div>
        </section>
        </div>
       </div>
      } @else if (loadError()) {
        <p class="error" role="alert">{{ loadError() }} <button class="linkbtn" (click)="load()">إعادة المحاولة</button></p>
      } @else {
        <p class="muted">جارٍ التحميل…</p>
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
        <ams-button variant="ghost" (click)="loadStatement()">عرض</ams-button>
      </div>
      @if (statement(); as s) {
        <p>المطلوب {{ money(s.member.required) }} — المدفوع {{ money(s.member.paid) }} — المتأخر {{ money(s.member.late) }} — مقدمًا {{ money(s.member.advance) }}</p>
        <h3 class="sec">الاستحقاقات</h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="الاستحقاقات">
          <table class="sp-table">
            <thead><tr><th>اليوم</th><th>البند</th><th>المبلغ</th><th>المغطى</th><th></th></tr></thead>
            <tbody>
              @for (r of s.dues; track $index) {
                <tr>
                  <td><ams-date [value]="r.day" /></td>
                  <td>@if (r.needNumber) { <span dir="ltr">{{ r.needNumber }}</span> } {{ r.titleAr }}</td>
                  <td class="num">{{ money(r.amount) }}</td>
                  <td class="num">{{ money(r.covered) }}</td>
                  <td>@if (r.isLate) { <ams-pill variant="danger">متأخر</ams-pill> }</td>
                </tr>
              } @empty {
                <tr><td colspan="5" class="muted">لا استحقاقات في الفترة.</td></tr>
              }
            </tbody>
          </table>
        </div>
        <h3 class="sec">الدفعات</h3>
        <div class="table-wrap" tabindex="0" role="region" aria-label="دفعات العضو">
          <table class="sp-table">
            <thead><tr><th>الرقم</th><th>التاريخ</th><th>المبلغ</th><th>الحالة</th></tr></thead>
            <tbody>
              @for (p of s.payments; track p.id) {
                <tr>
                  <td dir="ltr">{{ p.number }}</td>
                  <td><ams-date [value]="p.paidOn" /></td>
                  <td class="num">{{ money(p.amount) }}</td>
                  <td><ams-pill [variant]="paymentVariant(p.status)">{{ label('spnPaymentStatus', p.status) }}</ams-pill></td>
                </tr>
              } @empty {
                <tr><td colspan="4" class="muted">لا دفعات في الفترة.</td></tr>
              }
            </tbody>
          </table>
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
      { key: 'spent', label: 'المصروف', value: money(m.spent) },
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
    return !e ? '' : e.kind === 'sponsorship' ? 'إغلاق الكفالة' : e.kind === 'member' ? `إنهاء عضوية ${e.name}` : `إنهاء إسناد ${e.name}`;
  });
  protected readonly endDescription = computed(() => {
    const e = this.ending();
    return !e
      ? ''
      : e.kind === 'sponsorship'
        ? 'تتوقف الاستحقاقات من التاريخ المختار، وتنتهي الإسنادات والعضويات.'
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
    const id = this.detail()?.sponsorship.id;
    if (!e || !id) return;
    const call =
      e.kind === 'sponsorship' ? this.api.close(id, input.on, input.reason)
      : e.kind === 'member' ? this.api.endMember(e.id, input.on, input.reason)
      : this.api.endAssignment(e.id, input.on, input.reason);
    this.run(call, e.kind === 'sponsorship' ? 'أُغلقت الكفالة.' : 'تم الإنهاء.', () => this.ending.set(null));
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
