import { Component, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, map, of, type Observable } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { SpnApiService, type SpnReportKind } from '@data/sponsors/spn-api.service';
import type {
  SpnExportFormat,
  SpnFamilyReport,
  SpnOverallReport,
  SpnParams,
  SpnSponsorReport,
  SpnSponsorStatement,
  SpnSponsorshipReport,
} from '@data/sponsors/models/spn.model';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPill } from '@ui/pill/pill';
import { AmsSegmented } from '@ui/segmented/segmented';
import { addDays, formatMonth, todayCairo } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { SpnLookupPicker, type SpnSearch } from '../spn-lookup-picker';
import { SpnSearches } from '../spn-searches';
import { EXPORT_FORMATS, httpError, needStatusVariant, paymentStatusVariant, spnLabel } from '../spn-shared';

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
  imports: [RouterLink, AmsButton, AmsDate, AmsEmpty, AmsField, AmsKpiRow, AmsPill, AmsSegmented, SpnLookupPicker],
  template: `
    <div class="toolbar">
      <ams-segmented label="التقرير" [options]="kindOptions" [value]="kind()" (valueChange)="setKind($event)" />
    </div>

    <div class="toolbar">
      @switch (kind()) {
        @case ('overall') {
          <ams-field kind="select" label="الصندوق" [options]="fundOptions()" [(value)]="fundId" />
          <ams-field kind="number" label="توقع (شهور)" [(value)]="months" />
        }
        @case ('sponsorship') {
          <app-spn-lookup-picker label="الكفالة" [search]="sponsorshipSearch" [(value)]="sponsorshipId" [(selectedLabel)]="sponsorshipLabel" />
        }
        @case ('sponsor') {
          <app-spn-lookup-picker label="الكفيل" [search]="searches.sponsor" [(value)]="supplierId" [(selectedLabel)]="supplierLabel" />
          <label class="check"><input type="checkbox" [checked]="hideNames()" (change)="hideNames.set($any($event.target).checked)" /> إخفاء أسماء الأسر</label>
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
          <label class="check"><input type="checkbox" [checked]="hideNames()" (change)="hideNames.set($any($event.target).checked)" /> إخفاء أسماء الأسر</label>
        }
      }
      <ams-field kind="date" label="من" [(value)]="from" />
      <ams-field kind="date" label="إلى" [minDate]="from() ?? null" [(value)]="to" />
      <ams-button variant="primary" [disabled]="!canRun()" (click)="load()" data-testid="spn-report-run">عرض</ams-button>
      <span class="spacer"></span>
      @if (canExport() && run(); as r) {
        @for (f of formats; track f.id) {
          <ams-button variant="ghost" size="sm" [disabled]="exporting()" (click)="exportAs(r, f.id)" [attr.data-testid]="'spn-report-export-' + f.id"><span dir="ltr">{{ f.label }}</span></ams-button>
        }
      }
    </div>

    @if (kind() === 'statement' && beneficiaries() === 'selected') {
      <div class="chips">
        @for (f of pickedFamilies(); track f.id) {
          <span class="chip">{{ f.label }} <button class="linkbtn" (click)="removeFamily(f.id)" [attr.aria-label]="'إزالة ' + f.label">✕</button></span>
        } @empty {
          <span class="muted">اختر الأسر التي يظهر بيانها.</span>
        }
      </div>
    }

    @if (!run()) {
      <ams-empty message="اختر التقرير ثم «عرض»." />
    } @else if (report.error()) {
      <p class="error" role="alert">{{ errorText() }} <button class="linkbtn" (click)="report.reload()">إعادة المحاولة</button></p>
    } @else if (report.value(); as v) {
      @switch (v.kind) {
        @case ('overall') {
          @if (v.overall; as o) {
            <ams-kpi-row [items]="overallKpis()" label="ملخص الكفالات" />
            <h3 class="sec">الصناديق</h3>
            @if (o.funds.length) {
              <div class="table-wrap">
                <table class="sp-table" data-testid="spn-report-funds">
                  <thead><tr><th>الصندوق</th><th>الكفالات</th><th>المطلوب</th><th>المحصّل</th><th>المتأخر</th><th>المصروف نقدًا</th><th>الرصيد</th></tr></thead>
                  <tbody>
                    @for (f of o.funds; track f.fundId) {
                      <tr>
                        <td>{{ f.fundNameAr ?? '—' }}</td>
                        <td class="num">{{ f.sponsorships }}</td>
                        <td class="num">{{ money(f.required) }}</td>
                        <td class="num">{{ money(f.collected) }}</td>
                        <td class="num">{{ money(f.late) }}</td>
                        <td class="num">{{ money(f.spentCash) }}</td>
                        <td class="num">{{ money(f.balance) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ams-empty message="لا صناديق في هذه الفترة." />
            }
            <h3 class="sec">أكثر الكفلاء دفعًا</h3>
            @if (o.topSponsors.length) {
              <div class="table-wrap">
                <table class="sp-table">
                  <thead><tr><th>الكفيل</th><th>المدفوع</th><th>المتأخر</th></tr></thead>
                  <tbody>
                    @for (s of o.topSponsors; track s.supplierId) {
                      <tr><td><button class="linkbtn" (click)="openSponsor(s.supplierId, s.nameAr)">{{ s.nameAr ?? '—' }}</button></td><td class="num">{{ money(s.paid) }}</td><td class="num">{{ money(s.late) }}</td></tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ams-empty message="لا دفعات في هذه الفترة." />
            }
            <h3 class="sec">المتوقع في الشهور القادمة</h3>
            <div class="table-wrap">
              <table class="sp-table">
                <thead><tr><th>الشهر</th><th>المستحق</th></tr></thead>
                <tbody>
                  @for (m of o.forecast; track m.month) {
                    <tr><td>{{ month(m.month) }}</td><td class="num">{{ money(m.due) }}</td></tr>
                  }
                </tbody>
              </table>
            </div>
            <h3 class="sec">احتياجات بلا كفيل</h3>
            @if (o.unsponsored.length) {
              <div class="table-wrap">
                <table class="sp-table">
                  <thead><tr><th>الرقم</th><th>الاحتياج</th><th>الأسرة</th><th>النوع</th><th>الحالة</th></tr></thead>
                  <tbody>
                    @for (n of o.unsponsored; track n.id) {
                      <tr>
                        <td><a routerLink="/sponsorships" [queryParams]="{ tab: 'needs', open: n.id }" dir="ltr">{{ n.number }}</a></td>
                        <td>{{ n.titleAr }}</td>
                        <td>{{ n.familyNameAr }}</td>
                        <td>{{ label('spnNature', n.nature) }}</td>
                        <td><ams-pill [variant]="needVariant(n.status)">{{ label('spnNeedStatus', n.status) }}</ams-pill></td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ams-empty message="كل الاحتياجات المعتمدة مكفولة." />
            }
          }
        }
        @case ('sponsorship') {
          @if (v.sponsorship; as s) {
            <p class="muted"><span dir="ltr">{{ s.number }}</span> {{ s.nameAr }} — {{ label('spnSponsorshipType', s.type) }} — {{ s.fundNameAr ?? '—' }}</p>
            <ams-kpi-row [items]="sponsorshipKpis()" label="ملخص الكفالة" />
            <h3 class="sec">الكفلاء</h3>
            @if (s.members.length) {
              <div class="table-wrap">
                <table class="sp-table" data-testid="spn-report-members">
                  <thead><tr><th>الكفيل</th><th>المساهمة</th><th>الحالة</th><th>المطلوب</th><th>المدفوع</th><th>المتأخر</th><th>مقدمًا</th><th>الرصيد</th></tr></thead>
                  <tbody>
                    @for (m of s.members; track m.memberId) {
                      <tr [class.late]="m.late > 0">
                        <td>{{ m.sponsorNameAr ?? '—' }}</td>
                        <td>{{ label('spnShare', m.share) }}</td>
                        <td>{{ label('spnMemberStatus', m.status) }}</td>
                        <td class="num">{{ money(m.required) }}</td>
                        <td class="num">{{ money(m.paid) }}</td>
                        <td class="num">{{ money(m.late) }}</td>
                        <td class="num">{{ money(m.advance) }}</td>
                        <td class="num">{{ money(m.balance) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ams-empty message="لا كفلاء." />
            }
            <h3 class="sec">الاحتياجات</h3>
            @if (s.needs.length) {
              <div class="table-wrap">
                <table class="sp-table">
                  <thead><tr><th>الأسرة</th><th>الاحتياج</th><th>النوع</th><th>المستحق</th><th>المصروف نقدًا</th><th>الكمية العينية</th><th>قيمة العيني</th></tr></thead>
                  <tbody>
                    @for (n of s.needs; track n.needId) {
                      <tr>
                        <td><a [routerLink]="['/beneficiaries', n.familyId]"><span dir="ltr">{{ n.familyNumber }}</span> {{ n.familyNameAr }}</a></td>
                        <td><span dir="ltr">{{ n.needNumber }}</span> {{ n.titleAr }}</td>
                        <td>{{ label('spnNature', n.nature) }}</td>
                        <td class="num">{{ money(n.due) }}</td>
                        <td class="num">{{ money(n.spentCash) }}</td>
                        <td class="num">{{ n.goodsQuantity }}</td>
                        <td class="num">{{ money(n.goodsValue) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ams-empty message="لا احتياجات في هذه الفترة." />
            }
          }
        }
        @case ('sponsor') {
          @if (v.sponsor; as s) {
            <p class="muted">{{ s.sponsorNameAr ?? '—' }}</p>
            <ams-kpi-row [items]="sponsorKpis()" label="ملخص الكفيل" />
            <h3 class="sec">الشهور</h3>
            <div class="table-wrap">
              <table class="sp-table" data-testid="spn-report-months">
                <thead><tr><th>الشهر</th><th>المطلوب</th><th>المدفوع</th><th>المتأخر</th></tr></thead>
                <tbody>
                  @for (m of s.months; track m.month) {
                    <tr [class.late]="m.late > 0"><td>{{ month(m.month) }}</td><td class="num">{{ money(m.required) }}</td><td class="num">{{ money(m.paid) }}</td><td class="num">{{ money(m.late) }}</td></tr>
                  } @empty {
                    <tr><td colspan="4" class="muted">لا مطالبات في هذه الفترة.</td></tr>
                  }
                </tbody>
              </table>
            </div>
            <h3 class="sec">الأسر المكفولة</h3>
            <div class="table-wrap">
              <table class="sp-table">
                <thead><tr><th>الأسرة</th><th>الكفالة</th><th>الاحتياجات</th><th>المستحق</th></tr></thead>
                <tbody>
                  @for (f of s.families; track $index) {
                    <tr>
                      <td>
                        @if (f.familyId) {
                          <a [routerLink]="['/beneficiaries', f.familyId]">@if (f.familyNumber) { <span dir="ltr">{{ f.familyNumber }}</span> }{{ f.label }}</a>
                        } @else {
                          {{ f.label }}
                        }
                      </td>
                      <td dir="ltr">{{ f.sponsorshipNumber }}</td>
                      <td class="num">{{ f.needs }}</td>
                      <td class="num">{{ money(f.due) }}</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="4" class="muted">لا أسر.</td></tr>
                  }
                </tbody>
              </table>
            </div>
            <h3 class="sec">الاستحقاقات</h3>
            <div class="table-wrap">
              <table class="sp-table">
                <thead><tr><th>التاريخ</th><th>الاحتياج</th><th>المبلغ</th><th>المغطّى</th><th></th></tr></thead>
                <tbody>
                  @for (d of s.dues; track $index) {
                    <tr [class.late]="d.isLate">
                      <td><ams-date [value]="d.day" /></td>
                      <td>@if (d.needNumber) { <span dir="ltr">{{ d.needNumber }}</span> }{{ d.titleAr }}</td>
                      <td class="num">{{ money(d.amount) }}</td>
                      <td class="num">{{ money(d.covered) }}</td>
                      <td>@if (d.isLate) { <ams-pill variant="danger">متأخر</ams-pill> }</td>
                    </tr>
                  } @empty {
                    <tr><td colspan="5" class="muted">لا استحقاقات.</td></tr>
                  }
                </tbody>
              </table>
            </div>
            <h3 class="sec">الدفعات</h3>
            <div class="table-wrap">
              <table class="sp-table">
                <thead><tr><th>الرقم</th><th>تاريخ الدفع</th><th>المبلغ</th><th>المرجع</th><th>الحالة</th></tr></thead>
                <tbody>
                  @for (p of s.payments; track p.id) {
                    <tr>
                      <td dir="ltr">{{ p.number }}</td>
                      <td><ams-date [value]="p.paidOn" /></td>
                      <td class="num">{{ money(p.amount) }}</td>
                      <td>{{ p.reference ?? '—' }}</td>
                      <td><ams-pill [variant]="paymentVariant(p.status)">{{ label('spnPaymentStatus', p.status) }}</ams-pill></td>
                    </tr>
                  } @empty {
                    <tr><td colspan="5" class="muted">لا دفعات.</td></tr>
                  }
                </tbody>
              </table>
            </div>
          }
        }
        @case ('family') {
          @if (v.family; as f) {
            <p class="muted"><a [routerLink]="['/beneficiaries', f.familyId]"><span dir="ltr">{{ f.familyNumber }}</span> {{ f.familyNameAr }}</a></p>
            <ams-kpi-row [items]="familyKpis()" label="ملخص الأسرة" />
            @if (f.needs.length) {
              <div class="table-wrap">
                <table class="sp-table" data-testid="spn-report-family">
                  <thead><tr><th>الاحتياج</th><th>النوع</th><th>الحالة</th><th>الفرد</th><th>الكفالة</th><th>الكفيل</th><th>المستحق</th><th>استُلم نقدًا</th><th>استُلم عينًا</th><th>غير مغطّى</th></tr></thead>
                  <tbody>
                    @for (n of f.needs; track n.needId) {
                      <tr>
                        <td><span dir="ltr">{{ n.needNumber }}</span> {{ n.titleAr }}</td>
                        <td>{{ label('spnNature', n.nature) }}</td>
                        <td><ams-pill [variant]="needVariant(n.status)">{{ label('spnNeedStatus', n.status) }}</ams-pill></td>
                        <td>{{ n.beneficiaryNameAr ?? '—' }}</td>
                        <td dir="ltr">{{ n.sponsorshipNumber ?? '—' }}</td>
                        <td>{{ n.sponsorNameAr ?? '—' }}</td>
                        <td class="num">{{ money(n.due) }}</td>
                        <td class="num">{{ money(n.receivedCash) }}</td>
                        <td class="num">{{ n.receivedGoodsQuantity }} · {{ money(n.receivedGoodsValue) }}</td>
                        <td class="num">{{ money(n.uncovered) }}</td>
                      </tr>
                    }
                  </tbody>
                </table>
              </div>
            } @else {
              <ams-empty message="لا احتياجات كفالة لهذه الأسرة." />
            }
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
              @if (m.lines.length) {
                <div class="table-wrap">
                  <table class="sp-table">
                    <thead><tr><th>الأسرة</th><th>الاحتياج</th><th>الكمية</th><th>سعر الوحدة</th><th>المرات</th><th>المبلغ</th></tr></thead>
                    <tbody>
                      @for (l of m.lines; track $index) {
                        <tr>
                          <td>{{ l.familyLabel }}</td>
                          <td>@if (l.needNumber) { <span dir="ltr">{{ l.needNumber }}</span> }{{ l.titleAr }}</td>
                          <td class="num">{{ l.quantity ?? '—' }}</td>
                          <td class="num">{{ l.unitPrice === null ? '—' : money(l.unitPrice) }}</td>
                          <td class="num">{{ l.occurrences }}</td>
                          <td class="num">{{ money(l.amount) }}</td>
                        </tr>
                      }
                    </tbody>
                    <tfoot><tr><td colspan="5">الإجمالي</td><td class="num">{{ money(m.total) }}</td></tr></tfoot>
                  </table>
                </div>
              } @else {
                <p class="muted">لا بنود في هذه الفترة — الإجمالي {{ money(m.total) }}</p>
              }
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
      <p class="muted">جارٍ التحميل…</p>
    }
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
  protected readonly month = formatMonth;
  protected readonly label = spnLabel;
  protected readonly needVariant = needStatusVariant;
  protected readonly paymentVariant = paymentStatusVariant;
  protected readonly formats = EXPORT_FORMATS;
  protected readonly canExport = computed(() => this.permissions.has(BeneficiariesPermissions.Sponsorships.Export));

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
  protected readonly from = signal<string | null>(addDays(todayCairo(), -90));
  protected readonly to = signal<string | null>(todayCairo());
  protected readonly fundId = signal<string | null>('');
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

  private readonly funds = safeRxResource({ params: () => ({}), stream: () => this.api.funds(true) });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الصناديق' },
    ...(this.funds.value() ?? []).map((f) => ({ value: f.id, label: f.nameAr })),
  ]);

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
      { key: 'balance', label: 'رصيد الصندوق', value: money(s.fundBalance) },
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
    const base = { from: this.from(), to: this.to() };
    const kind = this.kind();
    const run: Run =
      kind === 'overall' ? { kind, id: null, params: { ...base, fundId: this.fundId() || null, months: this.months() ?? 6 } }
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
