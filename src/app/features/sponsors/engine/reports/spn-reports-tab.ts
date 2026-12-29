import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, inject, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, map, of, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService, type SpnReportKind } from '@data/sponsors/spn-api.service';
import type {
  SpnExportFormat,
  SpnFamilyNeedRow,
  SpnFamilyReport,
  SpnNeedSummary,
  SpnOverallFund,
  SpnReportMember,
  SpnReportNeedRow,
  SpnSponsorFamily,
  SpnSponsorMonth,
  SpnStatementDue,
  SpnStatementLine,
  SpnStatementPayment,
  SpnOverallReport,
  SpnParams,
  SpnSponsorReport,
  SpnSponsorStatement,
  SpnSponsorshipReport,
  SpnRecipient,
} from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsCellTemplateDirective, AmsTable } from '@ui/table/table';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsSegmented } from '@ui/segmented/segmented';
import { addDays, formatDateOnly, formatMonth, todayCairo } from '@util/date';
import { checkedOf } from '@util/dom';
import { mediaSignal, PHONE_QUERY } from '@util/media';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { SpnSearches } from '../spn-searches';
import { spnTable } from '../spn-table';
import { EXPORT_FORMATS, httpError, needStatusVariant, paymentStatusVariant, recipientLink, recipientText, spnLabel } from '../spn-shared';
import { SpnRecipientName } from '../spn-recipient-name';

type ReportKind = 'overall' | 'sponsorship' | 'sponsor' | 'family' | 'statement';

interface Run {
  readonly kind: ReportKind;
  readonly id: string | null;
  readonly params: SpnParams;
}

/**
 * SPN «التقارير» (`/api/spn/reports/*`, `/api/spn/sponsor-statement`): the overall, sponsorship, sponsor and family reports and the
 * sponsor statement. Each is read on «عرض» and exports in the four formats (`Beneficiaries.Sponsorships.Export`).
 */
@Component({
  selector: 'app-spn-reports-tab',
  imports: [NgTemplateOutlet, RouterLink, AmsIcon, AmsLoadError, AmsLoading, AmsPageFrame, AmsButton, AmsCard, AmsCellTemplateDirective, AmsDate, AmsDateRange, AmsEmpty, AmsTable, AmsField, AmsKpiRow, AmsPill, AmsSegmented, SpnLookupPicker, SpnRecipientName],
  template: `
    <ng-template #choices>
    <div class="choices">
    <ams-segmented label="التقرير" [options]="kindOptions" [value]="kind()" (valueChange)="setKind($event)" />
    <div class="toolbar">
      @switch (kind()) {
        @case ('overall') {
          <ams-field kind="number" label="توقع (شهور)" [(value)]="months" />
        }
        @case ('sponsorship') {
          <app-spn-lookup-picker label="الكفالة" [search]="sponsorshipSearch" [(value)]="sponsorshipId" [(selectedLabel)]="sponsorshipLabel" />
        }
        @case ('sponsor') {
          <app-spn-lookup-picker label="الكفيل" [search]="searches.sponsor" [(value)]="supplierId" [(selectedLabel)]="supplierLabel" />
          <label class="check"><input type="checkbox" [checked]="hideNames()" (change)="hideNames.set(checkedOf($event))" /> إخفاء أسماء الأسر</label>
        }
        @case ('family') {
          <app-spn-lookup-picker label="الأسرة" [search]="searches.family" [(value)]="familyId" [(selectedLabel)]="familyLabel" />
        }
        @case ('statement') {
          <app-spn-lookup-picker label="الكفالة" [search]="sponsorshipSearch" [value]="sponsorshipId()" (valueChange)="setStatementSponsorship($event)" [(selectedLabel)]="sponsorshipLabel" />
          <ams-field kind="select" label="الكفيل" [options]="memberOptions()" [(value)]="memberId" />
          <ams-field kind="select" label="المستفيدون" [options]="beneficiaryOptions" [(value)]="beneficiaries" />
          @if (beneficiaries() === 'selected') {
            <app-spn-lookup-picker label="إضافة أسرة" [search]="searches.family" [value]="null" (valueChange)="addFamily($event)" [(selectedLabel)]="pickedFamilyLabel" />
          }
          <label class="check"><input type="checkbox" [checked]="hideNames()" (change)="hideNames.set(checkedOf($event))" /> إخفاء أسماء الأسر</label>
        }
      }
      <ams-date-range fromLabel="من تاريخ" toLabel="إلى تاريخ" [(from)]="from" [(to)]="to" />
    </div>

    @if (kind() === 'statement' && beneficiaries() === 'selected') {
      <div class="chips">
        @for (f of pickedFamilies(); track f.id) {
          <span class="chip">{{ f.label }} <ams-button variant="ghost" [icon]="true" (click)="removeFamily(f.id)" [aria-label]="'إزالة ' + f.label"><ams-icon name="x" [size]="16" /></ams-button></span>
        } @empty {
          <span class="muted">اختر الأسر التي يظهر بيانها.</span>
        }
      </div>
    }

    </div>
    </ng-template>

    <ams-page-frame>
    @if (canExport() && run(); as r) {
      <span frameActions class="btnrow">
        @for (f of formats; track f.id) {
          <ams-button variant="ghost" [disabled]="exporting()" (click)="exportAs(r, f.id)" [attr.data-testid]="'spn-report-export-' + f.id"><span dir="ltr">{{ f.label }}</span></ams-button>
        }
      </span>
    }
    <ams-button frameMain variant="primary" [disabled]="!canRun()" (click)="load()" data-testid="spn-report-run">عرض</ams-button>
    @if (!rolls()) {
      <ng-container frameFind [ngTemplateOutlet]="choices" />
    } @else {
      <ng-container [ngTemplateOutlet]="choices" />
    }

    <div class="ams-table-list even results">
    @if (!run()) {
      <ams-empty message="اختر التقرير ثم «عرض»." />
    } @else if (report.error()) {
      <ams-load-error [message]="errorText()" hint="" (retried)="report.reload()" />
    } @else if (report.value(); as v) {
      @switch (v.kind) {
        @case ('overall') {
          @if (v.overall; as o) {
            <ams-kpi-row [items]="overallKpis()" label="ملخص الكفالات" />
            <h3 class="sec">جيوب البرامج</h3>
            <ams-card [flush]="true">
              <ams-table data-testid="spn-report-funds" label="جيوب البرامج" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="t.funds.columns" [cellText]="t.funds.cellText" [rows]="o.funds" [rowId]="byFund" />
            </ams-card>
            <h3 class="sec">أكثر الكفلاء دفعًا</h3>
            <ams-card [flush]="true">
              <ams-table label="أكثر الكفلاء دفعًا" [stack]="true" [customizable]="false" [columns]="t.top.columns" [cellText]="t.top.cellText" [rows]="o.topSponsors" [rowId]="bySupplier" (rowClicked)="openSponsor($event.supplierId, $event.nameAr)">
                <ng-template amsCellTemplate="late" let-row><span [class.late-value]="row.late > 0">{{ money(row.late) }}</span></ng-template>
              </ams-table>
            </ams-card>
            <h3 class="sec">المتوقع في الشهور القادمة</h3>
            <ams-card [flush]="true">
              <ams-table label="المتوقع" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="t.forecast.columns" [cellText]="t.forecast.cellText" [rows]="o.forecast" [rowId]="byMonth" />
            </ams-card>
            <h3 class="sec">احتياجات بلا كفيل</h3>
            <ams-card [flush]="true">
              <ams-table label="احتياجات بلا كفيل" [stack]="true" [customizable]="false" [columns]="t.unsponsored.columns" [cellText]="t.unsponsored.cellText" [rows]="o.unsponsored" [rowId]="byId" (rowClicked)="openNeed($event.id)">
                <ng-template amsCellTemplate="number" let-row><span dir="ltr">{{ row.number }}</span></ng-template>
                <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="needVariant(row.status)">{{ label('spnNeedStatus', row.status) }}</ams-pill></ng-template>
              </ams-table>
            </ams-card>
          }
        }
        @case ('sponsorship') {
          @if (v.sponsorship; as s) {
            <p class="muted"><span dir="ltr">{{ s.number }}</span> {{ s.nameAr }} — {{ label('spnSponsorshipType', s.type) }} — {{ s.fundNameAr ?? '—' }}</p>
            <ams-kpi-row [items]="sponsorshipKpis()" label="ملخص الكفالة" />
            <h3 class="sec">الكفلاء</h3>
            <ams-card [flush]="true">
              <ams-table data-testid="spn-report-members" label="الكفلاء" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="t.members.columns" [cellText]="t.members.cellText" [rows]="s.members" [rowId]="byMember">
                <ng-template amsCellTemplate="late" let-row><span [class.late-value]="row.late > 0">{{ money(row.late) }}</span></ng-template>
              </ams-table>
            </ams-card>
            <h3 class="sec">الاحتياجات</h3>
            <ams-card [flush]="true">
              <ams-table label="الاحتياجات" [stack]="true" [customizable]="false" [columns]="t.spNeeds.columns" [cellText]="t.spNeeds.cellText" [rows]="s.needs" [rowId]="byNeed" (rowClicked)="openRecipient($event.recipient)">
                <ng-template amsCellTemplate="family" let-row><app-spn-recipient-name [of]="row.recipient" /></ng-template>
                <ng-template amsCellTemplate="need" let-row><span dir="ltr">{{ row.needNumber }}</span> {{ row.titleAr }}</ng-template>
              </ams-table>
            </ams-card>
          }
        }
        @case ('sponsor') {
          @if (v.sponsor; as s) {
            <p class="muted">{{ s.sponsorNameAr ?? '—' }}</p>
            <ams-kpi-row [items]="sponsorKpis()" label="ملخص الكفيل" />
            <h3 class="sec">الشهور</h3>
            <ams-card [flush]="true">
              <ams-table data-testid="spn-report-months" label="الشهور" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="t.months.columns" [cellText]="t.months.cellText" [rows]="s.months" [rowId]="byMonth">
                <ng-template amsCellTemplate="late" let-row><span [class.late-value]="row.late > 0">{{ money(row.late) }}</span></ng-template>
              </ams-table>
            </ams-card>
            <h3 class="sec">الأسر المكفولة</h3>
            <ams-card [flush]="true">
              <ams-table label="الأسر المكفولة" [stack]="true" [customizable]="false" [columns]="t.families.columns" [cellText]="t.families.cellText" [rows]="s.families" [rowId]="byRef" (rowClicked)="openFamily($event.familyId)">
                <ng-template amsCellTemplate="family" let-row>@if (row.familyNumber) { <span dir="ltr">{{ row.familyNumber }}</span> }{{ row.label }}</ng-template>
                <ng-template amsCellTemplate="sponsorship" let-row><span dir="ltr">{{ row.sponsorshipNumber }}</span></ng-template>
              </ams-table>
            </ams-card>
            <h3 class="sec">الاستحقاقات</h3>
            <ams-card [flush]="true">
              <ams-table label="الاستحقاقات" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="t.dues.columns" [cellText]="t.dues.cellText" [rows]="s.dues" [rowId]="byRef">
                <ng-template amsCellTemplate="need" let-row>@if (row.needNumber) { <span dir="ltr">{{ row.needNumber }}</span> }{{ row.titleAr }}</ng-template>
                <ng-template amsCellTemplate="late" let-row>@if (row.isLate) { <ams-pill variant="danger">متأخر</ams-pill> }</ng-template>
              </ams-table>
            </ams-card>
            <h3 class="sec">الدفعات</h3>
            <ams-card [flush]="true">
              <ams-table label="الدفعات" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="t.payments.columns" [cellText]="t.payments.cellText" [rows]="s.payments" [rowId]="byId">
                <ng-template amsCellTemplate="number" let-row><span dir="ltr">{{ row.number }}</span></ng-template>
                <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="paymentVariant(row.status)">{{ label('spnPaymentStatus', row.status) }}</ams-pill></ng-template>
              </ams-table>
            </ams-card>
          }
        }
        @case ('family') {
          @if (v.family; as f) {
            <p class="muted"><a [routerLink]="['/beneficiaries', f.familyId]"><span dir="ltr">{{ f.familyNumber }}</span> {{ f.familyNameAr }}</a></p>
            <ams-kpi-row [items]="familyKpis()" label="ملخص الأسرة" />
            <ams-card [flush]="true">
              <ams-table data-testid="spn-report-family" label="احتياجات الأسرة" [stack]="true" [customizable]="false" [columns]="t.familyNeeds.columns" [cellText]="t.familyNeeds.cellText" [rows]="f.needs" [rowId]="byNeed" (rowClicked)="openNeed($event.needId)">
                <ng-template amsCellTemplate="need" let-row><span dir="ltr">{{ row.needNumber }}</span> {{ row.titleAr }}</ng-template>
                <ng-template amsCellTemplate="status" let-row><ams-pill [variant]="needVariant(row.status)">{{ label('spnNeedStatus', row.status) }}</ams-pill></ng-template>
                <ng-template amsCellTemplate="sponsorship" let-row><span dir="ltr">{{ row.sponsorshipNumber ?? '—' }}</span></ng-template>
              </ams-table>
            </ams-card>
          }
        }
        @case ('statement') {
          @if (v.statement; as st) {
            <p class="muted">الفترة <ams-date [value]="st.from" /> — <ams-date [value]="st.to" /> · الإجمالي {{ money(st.total) }}</p>
            @for (m of st.members; track m.memberId) {
              <h3 class="sec">{{ m.sponsorNameAr ?? '—' }} — <span dir="ltr">{{ m.sponsorshipNumber }}</span> {{ m.sponsorshipNameAr }} ({{ label('spnShare', m.share) }})</h3>
              @if (m.fixedAmount !== null) {
                <p class="muted">مبلغ ثابت: {{ money(m.fixedAmount) }}</p>
              }
              <ams-card [flush]="true">
                <ams-table label="بنود البيان" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="t.statement.columns" [cellText]="t.statement.cellText" [rows]="m.lines" [rowId]="byRef" [footer]="{ family: 'الإجمالي', amount: money(m.total) }">
                  <ng-template amsCellTemplate="need" let-row>@if (row.needNumber) { <span dir="ltr">{{ row.needNumber }}</span> }{{ row.titleAr }}</ng-template>
                </ams-table>
              </ams-card>
            } @empty {
              <ams-empty message="لا كفلاء في هذا البيان." />
            }
            <h3 class="sec">التغييرات منذ <ams-date [value]="st.previousFrom" /></h3>
            @if (st.changes.length) {
              <ul class="events">
                @for (c of st.changes; track $index) {
                  <li><ams-date [value]="c.on" /> — {{ c.textAr }}@if (c.old !== null || c.new !== null) { ({{ c.old === null ? '—' : money(c.old) }} ← {{ c.new === null ? '—' : money(c.new) }}) }@if (c.reason) { <span class="muted"> — {{ c.reason }}</span> }</li>
                }
              </ul>
            } @else {
              <p class="muted">لا تغييرات.</p>
            }
          }
        }
      }
    } @else {
      <ams-loading />
    }
    </div>
    </ams-page-frame>
  `,
  styleUrl: '../spn.scss',
})
export class SpnReportsTab {
  private readonly api = inject(SpnApiService);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly searches = inject(SpnSearches);
  protected readonly money = money;
  protected readonly checkedOf = checkedOf;
  /** What the report is about moves with its rows on a phone. */
  protected readonly rolls = mediaSignal(PHONE_QUERY);
  protected readonly month = formatMonth;
  protected readonly label = spnLabel;
  protected readonly needVariant = needStatusVariant;
  protected readonly paymentVariant = paymentStatusVariant;
  protected readonly formats = EXPORT_FORMATS;
  protected readonly canExport = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Export));

  private readonly router = inject(Router);
  private readonly refIds = new WeakMap<object, string>();
  private refSeq = 0;
  /** A stable id for a row that has none of its own (a statement line, a due, a sponsored family). */
  protected readonly byRef = (row: object): string => {
    let id = this.refIds.get(row);
    if (!id) {
      id = `r${++this.refSeq}`;
      this.refIds.set(row, id);
    }
    return id;
  };
  protected readonly byId = (r: { id: string }): string => r.id;
  protected readonly byFund = (r: SpnOverallFund): string => r.fundId;
  protected readonly bySupplier = (r: { supplierId: string }): string => r.supplierId;
  protected readonly byMonth = (r: { month: string }): string => r.month;
  protected readonly byMember = (r: SpnReportMember): string => r.memberId;
  protected readonly byNeed = (r: { needId: string }): string => r.needId;

  /** The report tables (`ams-table`): columns and cell text in one place each. */
  protected readonly t = {
    funds: spnTable<SpnOverallFund>([
      { key: 'fund', label: 'البرنامج', stackRole: 'main', text: (r) => r.fundNameAr ?? '—' },
      { key: 'sponsorships', label: 'الكفالات', numeric: true, text: (r) => String(r.sponsorships) },
      { key: 'required', label: 'المطلوب', numeric: true, text: (r) => money(r.required) },
      { key: 'collected', label: 'المحصّل', numeric: true, text: (r) => money(r.collected) },
      { key: 'late', label: 'المتأخر', numeric: true, text: (r) => money(r.late) },
      { key: 'spent', label: 'المصروف نقدًا', numeric: true, text: (r) => money(r.spentCash) },
      { key: 'balance', label: 'الرصيد', numeric: true, stackRole: 'end', text: (r) => money(r.balance) },
    ]),
    top: spnTable<SpnOverallReport['topSponsors'][number]>([
      { key: 'sponsor', label: 'الكفيل', stackRole: 'main', text: (r) => r.nameAr ?? '—' },
      { key: 'paid', label: 'المدفوع', numeric: true, stackRole: 'end', text: (r) => money(r.paid) },
      { key: 'late', label: 'المتأخر', numeric: true, text: (r) => money(r.late) },
    ]),
    forecast: spnTable<SpnOverallReport['forecast'][number]>([
      { key: 'month', label: 'الشهر', stackRole: 'main', text: (r) => formatMonth(r.month) },
      { key: 'due', label: 'المستحق', numeric: true, stackRole: 'end', text: (r) => money(r.due) },
    ]),
    unsponsored: spnTable<SpnNeedSummary>([
      { key: 'number', label: 'الرقم', text: (r) => r.number },
      { key: 'title', label: 'الاحتياج', stackRole: 'main', text: (r) => r.titleAr },
      { key: 'family', label: 'المستفيد', text: (r) => recipientText(r.recipient) },
      { key: 'nature', label: 'النوع', hideAt: 'tablet', text: (r) => spnLabel('spnNature', r.nature) },
      { key: 'status', label: 'الحالة', stackRole: 'end', text: (r) => spnLabel('spnNeedStatus', r.status) },
    ]),
    members: spnTable<SpnReportMember>([
      { key: 'sponsor', label: 'الكفيل', stackRole: 'main', text: (r) => r.sponsorNameAr ?? '—' },
      { key: 'share', label: 'المساهمة', text: (r) => spnLabel('spnShare', r.share) },
      { key: 'status', label: 'الحالة', hideAt: 'tablet', text: (r) => spnLabel('spnMemberStatus', r.status) },
      { key: 'required', label: 'المطلوب', numeric: true, text: (r) => money(r.required) },
      { key: 'paid', label: 'المدفوع', numeric: true, stackRole: 'end', text: (r) => money(r.paid) },
      { key: 'late', label: 'المتأخر', numeric: true, text: (r) => money(r.late) },
      { key: 'advance', label: 'مقدمًا', numeric: true, hideAt: 'tablet', text: (r) => money(r.advance) },
      { key: 'balance', label: 'الرصيد', numeric: true, text: (r) => money(r.balance) },
    ]),
    spNeeds: spnTable<SpnReportNeedRow>([
      { key: 'family', label: 'المستفيد', text: (r) => recipientText(r.recipient) },
      { key: 'need', label: 'الاحتياج', stackRole: 'main', text: (r) => `${r.needNumber ?? ''} ${r.titleAr}`.trim() },
      { key: 'nature', label: 'النوع', hideAt: 'tablet', text: (r) => spnLabel('spnNature', r.nature) },
      { key: 'due', label: 'المستحق', numeric: true, stackRole: 'end', text: (r) => money(r.due) },
      { key: 'spent', label: 'المصروف نقدًا', numeric: true, text: (r) => money(r.spentCash) },
      { key: 'qty', label: 'الكمية العينية', numeric: true, hideAt: 'tablet', text: (r) => String(r.goodsQuantity) },
      { key: 'value', label: 'قيمة العيني', numeric: true, text: (r) => money(r.goodsValue) },
    ]),
    months: spnTable<SpnSponsorMonth>([
      { key: 'month', label: 'الشهر', stackRole: 'main', text: (r) => formatMonth(r.month) },
      { key: 'required', label: 'المطلوب', numeric: true, text: (r) => money(r.required) },
      { key: 'paid', label: 'المدفوع', numeric: true, stackRole: 'end', text: (r) => money(r.paid) },
      { key: 'late', label: 'المتأخر', numeric: true, text: (r) => money(r.late) },
    ]),
    families: spnTable<SpnSponsorFamily>([
      { key: 'family', label: 'الأسرة', stackRole: 'main', text: (r) => `${r.familyNumber ?? ''} ${r.label}`.trim() },
      { key: 'sponsorship', label: 'الكفالة', text: (r) => r.sponsorshipNumber },
      { key: 'needs', label: 'الاحتياجات', numeric: true, text: (r) => String(r.needs) },
      { key: 'due', label: 'المستحق', numeric: true, stackRole: 'end', text: (r) => money(r.due) },
    ]),
    dues: spnTable<SpnStatementDue>([
      { key: 'day', label: 'التاريخ', text: (r) => formatDateOnly(r.day) },
      { key: 'need', label: 'الاحتياج', stackRole: 'main', text: (r) => `${r.needNumber ?? ''} ${r.titleAr}`.trim() },
      { key: 'amount', label: 'المبلغ', numeric: true, stackRole: 'end', text: (r) => money(r.amount) },
      { key: 'covered', label: 'المغطّى', numeric: true, text: (r) => money(r.covered) },
      { key: 'late', label: 'التأخر', text: (r) => (r.isLate ? 'متأخر' : '') },
    ]),
    payments: spnTable<SpnStatementPayment>([
      { key: 'number', label: 'الرقم', text: (r) => r.number },
      { key: 'paidOn', label: 'تاريخ الدفع', text: (r) => formatDateOnly(r.paidOn) },
      { key: 'amount', label: 'المبلغ', numeric: true, stackRole: 'end', text: (r) => money(r.amount) },
      { key: 'reference', label: 'المرجع', hideAt: 'tablet', text: (r) => r.reference ?? '—' },
      { key: 'status', label: 'الحالة', text: (r) => spnLabel('spnPaymentStatus', r.status) },
    ]),
    familyNeeds: spnTable<SpnFamilyNeedRow>([
      { key: 'need', label: 'الاحتياج', stackRole: 'main', text: (r) => `${r.needNumber} ${r.titleAr}` },
      { key: 'nature', label: 'النوع', hideAt: 'tablet', text: (r) => spnLabel('spnNature', r.nature) },
      { key: 'status', label: 'الحالة', text: (r) => spnLabel('spnNeedStatus', r.status) },
      { key: 'person', label: 'الفرد', hideAt: 'tablet', text: (r) => r.beneficiaryNameAr ?? '—' },
      { key: 'sponsorship', label: 'الكفالة', hideAt: 'tablet', text: (r) => r.sponsorshipNumber ?? '—' },
      { key: 'sponsor', label: 'الكفيل', text: (r) => r.sponsorNameAr ?? '—' },
      { key: 'due', label: 'المستحق', numeric: true, stackRole: 'end', text: (r) => money(r.due) },
      { key: 'cash', label: 'استُلم نقدًا', numeric: true, text: (r) => money(r.receivedCash) },
      { key: 'goods', label: 'استُلم عينًا', numeric: true, hideAt: 'tablet', text: (r) => `${r.receivedGoodsQuantity} · ${money(r.receivedGoodsValue)}` },
      { key: 'uncovered', label: 'غير مغطّى', numeric: true, text: (r) => money(r.uncovered) },
    ]),
    statement: spnTable<SpnStatementLine>([
      { key: 'family', label: 'الأسرة', text: (r) => r.familyLabel },
      { key: 'need', label: 'الاحتياج', stackRole: 'main', text: (r) => `${r.needNumber ?? ''} ${r.titleAr}`.trim() },
      { key: 'qty', label: 'الكمية', numeric: true, text: (r) => (r.quantity === null ? '—' : String(r.quantity)) },
      { key: 'price', label: 'سعر الوحدة', numeric: true, hideAt: 'tablet', text: (r) => (r.unitPrice === null ? '—' : money(r.unitPrice)) },
      { key: 'times', label: 'المرات', numeric: true, text: (r) => String(r.occurrences) },
      { key: 'amount', label: 'المبلغ', numeric: true, stackRole: 'end', text: (r) => money(r.amount) },
    ]),
  };

  protected openNeed(id: string): void {
    void this.router.navigate(['/sponsorships'], { queryParams: { tab: 'needs', open: id } });
  }

  protected openFamily(id: string | null): void {
    if (id) void this.router.navigate(['/beneficiaries', id]);
  }


  /** SPN-R: a need row opens its family's page, or its sponsor's when the sponsor is the recipient. */
  protected openRecipient(r: SpnRecipient | null | undefined): void {
    const link = recipientLink(r);
    if (link) void this.router.navigate(link);
  }

  protected readonly kindOptions = [
    { value: 'overall', label: 'عام' },
    { value: 'sponsorship', label: 'كفالة' },
    { value: 'sponsor', label: 'كفيل' },
    { value: 'family', label: 'أسرة' },
    { value: 'statement', label: 'بيان الكفيل' },
  ];
  protected readonly beneficiaryOptions: readonly FieldOption[] = [
    { value: 'current', label: 'الحاليون' },
    { value: 'selected', label: 'أسر مختارة' },
    { value: 'all', label: 'الكل' },
  ];

  protected readonly kind = signal<ReportKind>('overall');
  protected readonly from = signal(addDays(todayCairo(), -90));
  protected readonly to = signal(todayCairo());
  protected readonly months = signal<number | null>(6);
  protected readonly sponsorshipId = signal<string | null>(null);
  protected readonly sponsorshipLabel = signal<string | null>(null);
  protected readonly supplierId = signal<string | null>(null);
  protected readonly supplierLabel = signal<string | null>(null);
  protected readonly familyId = signal<string | null>(null);
  protected readonly familyLabel = signal<string | null>(null);
  protected readonly memberId = signal<string | null>('');
  protected readonly beneficiaries = signal<string | null>('current');
  protected readonly pickedFamilies = signal<readonly { id: string; label: string }[]>([]);
  protected readonly pickedFamilyLabel = signal<string | null>(null);
  protected readonly hideNames = signal(false);
  protected readonly exporting = signal(false);
  protected readonly run = signal<Run | null>(null);


  private readonly statementSponsorship = safeRxResource({
    params: () => (this.kind() === 'statement' ? this.sponsorshipId() : null),
    stream: ({ params }) => (params ? this.api.sponsorship(params) : of(null)),
  });
  protected readonly memberOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الكفلاء' },
    ...(this.statementSponsorship.value()?.members ?? []).map((m) => ({ value: m.id, label: m.supplierNameAr ?? '—' })),
  ]);

  protected readonly sponsorshipSearch: SpnSearch = async (text) => {
    const page = await firstValueFrom(this.api.sponsorships({ search: text || null, page: 0, pageSize: 20 }));
    return page.items.map((s) => ({ id: s.id, label: `${s.number} — ${s.nameAr}` }));
  };

  protected readonly canRun = computed(() => {
    if (!this.from() || !this.to()) return false;
    switch (this.kind()) {
      case 'sponsorship':
      case 'statement':
        return !!this.sponsorshipId() && (this.kind() !== 'statement' || this.beneficiaries() !== 'selected' || this.pickedFamilies().length > 0);
      case 'sponsor':
        return !!this.supplierId();
      case 'family':
        return !!this.familyId();
      default:
        return true;
    }
  });

  protected readonly report = safeRxResource({
    params: () => this.run(),
    stream: ({ params }): Observable<Loaded> => this.read(params),
  });

  protected readonly errorText = computed(() => {
    const http = httpError(this.report.error());
    return http ? this.errors.messageFor(http) : 'تعذّر تحميل التقرير.';
  });

  protected readonly overallKpis = computed<readonly KpiItem[]>(() => {
    const o = this.report.value()?.overall;
    if (!o) return [];
    return [
      { key: 'required', label: 'المطلوب', value: money(o.required) },
      { key: 'collected', label: 'المحصّل', value: money(o.collected), detail: `${o.collectionRate.toFixed(1)}٪ تحصيل` },
      { key: 'late', label: 'المتأخر', value: money(o.late), tone: o.late > 0 ? 'danger' : null },
      { key: 'cash', label: 'المصروف نقدًا', value: money(o.spentCash) },
      { key: 'goods', label: 'قيمة العيني', value: money(o.spentGoodsValue) },
      { key: 'active', label: 'كفالات نشطة', value: String(o.activeSponsorships) },
      { key: 'families', label: 'أسر مكفولة', value: String(o.sponsoredFamilies) },
      { key: 'unsponsored', label: 'احتياجات بلا كفيل', value: String(o.unsponsoredNeeds), tone: o.unsponsoredNeeds ? 'accent' : null },
    ];
  });

  protected readonly sponsorshipKpis = computed<readonly KpiItem[]>(() => {
    const s = this.report.value()?.sponsorship;
    if (!s) return [];
    return [
      { key: 'required', label: 'المطلوب', value: money(s.required) },
      { key: 'collected', label: 'المحصّل', value: money(s.collected) },
      { key: 'cash', label: 'المصروف نقدًا', value: money(s.spentCash) },
      { key: 'goods', label: 'قيمة العيني', value: money(s.spentGoodsValue) },
      { key: 'balance', label: 'المتبقي من المحصّل', value: money(s.fundBalance) },
      ...(s.realBalance != null ? [{ key: 'real', label: 'رصيد جيب البرنامج', value: money(s.realBalance) }] : []),
      { key: 'deficit', label: 'العجز', value: money(s.deficit), tone: s.deficit > 0 ? 'danger' : null },
    ];
  });

  protected readonly sponsorKpis = computed<readonly KpiItem[]>(() => {
    const s = this.report.value()?.sponsor;
    if (!s) return [];
    return [
      { key: 'required', label: 'المطلوب', value: money(s.required) },
      { key: 'paid', label: 'المدفوع', value: money(s.paid) },
      { key: 'late', label: 'المتأخر', value: money(s.late), tone: s.late > 0 ? 'danger' : null },
      { key: 'advance', label: 'مدفوع مقدمًا', value: money(s.advance) },
    ];
  });

  protected readonly familyKpis = computed<readonly KpiItem[]>(() => {
    const f = this.report.value()?.family;
    if (!f) return [];
    return [
      { key: 'due', label: 'المستحق', value: money(f.due) },
      { key: 'received', label: 'المستلم', value: money(f.received) },
      { key: 'uncovered', label: 'غير مغطّى', value: money(f.uncovered), tone: f.uncovered > 0 ? 'warn' : null },
    ];
  });

  protected setKind(value: string | null): void {
    this.kind.set((value ?? 'overall') as ReportKind);
    this.run.set(null);
  }

  protected setStatementSponsorship(id: string | null): void {
    this.sponsorshipId.set(id);
    this.memberId.set('');
  }

  protected addFamily(id: string | null): void {
    const label = this.pickedFamilyLabel();
    if (id && !this.pickedFamilies().some((f) => f.id === id)) this.pickedFamilies.update((l) => [...l, { id, label: label ?? '—' }]);
    this.pickedFamilyLabel.set(null);
  }

  protected removeFamily(id: string): void {
    this.pickedFamilies.update((l) => l.filter((f) => f.id !== id));
  }

  /** Only a sponsor link in the overall report: it opens that sponsor's report. */
  protected openSponsor(id: string, name: string | null): void {
    this.supplierId.set(id);
    this.supplierLabel.set(name);
    this.kind.set('sponsor');
    this.load();
  }

  protected load(): void {
    const base = { from: this.from() || null, to: this.to() || null };
    const kind = this.kind();
    const run: Run =
      kind === 'overall' ? { kind, id: null, params: { ...base, months: this.months() ?? 6 } }
      : kind === 'sponsorship' ? { kind, id: this.sponsorshipId(), params: base }
      : kind === 'sponsor' ? { kind, id: this.supplierId(), params: { ...base, hideNames: this.hideNames() } }
      : kind === 'family' ? { kind, id: this.familyId(), params: base }
      : {
          kind,
          id: null,
          params: {
            ...base,
            ...(this.memberId() ? { memberId: this.memberId() } : { sponsorshipId: this.sponsorshipId() }),
            beneficiaries: this.beneficiaries(),
            familyIds: this.beneficiaries() === 'selected' ? this.pickedFamilies().map((f) => f.id).join(',') : null,
            hideNames: this.hideNames(),
          },
        };
    this.run.set(run);
  }

  protected exportAs(run: Run, format: SpnExportFormat): void {
    this.exporting.set(true);
    this.api
      .export(run.kind as SpnReportKind, format, run.params, run.id)
      .catch((e: unknown) => {
        const http = httpError(e);
        this.toast.show(http ? this.errors.messageFor(http) : 'تعذّر التصدير.', 'danger');
      })
      .finally(() => this.exporting.set(false));
  }

  private read(run: Run | null | undefined): Observable<Loaded> {
    if (!run) return of({ kind: 'overall' });
    const wrap = <K extends keyof Loaded>(key: K, source: Observable<NonNullable<Loaded[K]>>): Observable<Loaded> =>
      source.pipe(map((v) => ({ kind: run.kind, [key]: v }) as Loaded));
    switch (run.kind) {
      case 'overall':
        return wrap('overall', this.api.overallReport(run.params));
      case 'sponsorship':
        return wrap('sponsorship', this.api.sponsorshipReport(run.id ?? '', run.params));
      case 'sponsor':
        return wrap('sponsor', this.api.sponsorReport(run.id ?? '', run.params));
      case 'family':
        return wrap('family', this.api.familyReport(run.id ?? '', run.params));
      default:
        return wrap('statement', this.api.statement(run.params));
    }
  }
}

interface Loaded {
  readonly kind: ReportKind;
  readonly overall?: SpnOverallReport;
  readonly sponsorship?: SpnSponsorshipReport;
  readonly sponsor?: SpnSponsorReport;
  readonly family?: SpnFamilyReport;
  readonly statement?: SpnSponsorStatement;
}
