import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, input, linkedSignal, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@util/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, InventoryPermissions } from '@core/permissions/permissions';
import { LendingApiService, openBlob } from '@data/inventory/lending-api.service';
import type { FamilyLendingEvent, FamilyLendingItem, FamilyLendingSummary, FamilyPledge } from '@data/inventory/models/lending.model';
import { totalCount } from '@util/server-paging';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import { AmsButton } from '@ui/button/button';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsKpiRow, KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill, PillVariant } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { safeHttpResource } from '@util/safe-resource';

const HISTORY_COLUMNS: readonly TableColumn[] = [
  { key: 'lending', label: 'رقم الإعارة', stackRole: 'end' },
  { key: 'unit', label: 'الجهاز' },
  { key: 'product', label: 'الصنف', stackRole: 'main' },
  { key: 'member', label: 'الفرد', hideAt: 'tablet' },
  { key: 'from', label: 'من' },
  { key: 'to', label: 'إلى' },
  { key: 'days', label: 'المدة', hideAt: 'tablet' },
  { key: 'condition', label: 'الحالة تسليمًا ← إرجاعًا', hideAt: 'phone' },
  { key: 'outcome', label: 'النتيجة' },
];

const STATE_OPTIONS: readonly FieldOption[] = [
  { value: 'all', label: 'الكل' },
  { value: 'open', label: 'لديه الآن' },
  { value: 'closed', label: 'أُعيدت أو أُغلقت' },
];

/** The due badge of one open item (plan §7.3; Open loans are never overdue - D8). */
function due(i: FamilyLendingItem): { readonly label: string; readonly variant: PillVariant } {
  if (i.isOverdue) return { label: 'متأخرة', variant: 'danger' };
  if (i.isDueSoon) return { label: 'قرب الموعد', variant: 'warning' };
  if (i.isOpenFollowUp) return { label: 'مفتوحة منذ مدة طويلة', variant: 'warning' };
  return i.periodType === 'Open' ? { label: 'مفتوحة', variant: 'accent' } : { label: 'في الموعد', variant: 'success' };
}

/**
 * LR W4 «العهد المعارة» (plan §7.3): what the household holds now and everything it ever borrowed - KPIs from
 * `/lendings/summary`, «لديه الآن» cards (open items, with the lending's actions for whoever may manage it), «السجل»
 * (closed items, paged; CSV with the export permission, R11), «الأحداث», «الإقرارات» and «طباعة كشف العهد». Reads only
 * `/api/families/{id}/lendings*` (Beneficiaries.View) - no unit values reach this page.
 */
@Component({
  selector: 'app-family-lendings-tab',
  imports: [AmsButton, AmsDateRange, AmsField, AmsKpiRow, AmsLoadError, AmsLoading, AmsOpener, AmsPagedTable, AmsPill, AmsCellTemplateDirective, RouterLink],
  template: `
    <div class="tab-lnd" data-testid="family-lendings">
      <div class="lnd-actions">
        @if (canLend()) {
          <ams-button variant="secondary" (click)="newLending()" data-testid="family-lending-new">إعارة جديدة</ams-button>
        }
        <ams-button variant="secondary" [disabled]="printing()" (click)="printStatement()" data-testid="family-lending-statement">طباعة كشف العهد</ams-button>
        @if (canExport()) {
          <ams-button variant="ghost" (click)="exportCsv()" data-testid="family-lending-csv">تصدير السجل</ams-button>
        }
      </div>

      @if (summary.hasValue()) {
        <ams-kpi-row [items]="kpis()" label="مؤشرات العهد" />
      }

      <h3 class="lnd-h">لديه الآن</h3>
      @if (open.isLoading() && !open.hasValue()) {
        <ams-loading />
      } @else if (failure(open.error(), 'تعذّر تحميل العهد.'); as msg) {
        <ams-load-error [message]="msg" hint="" (retried)="open.reload()" />
      } @else {
        <div class="lnd-cards" data-testid="family-lending-open">
          @for (i of openItems(); track i.lendingItemId) {
            <article class="lnd-card">
              <div class="lnd-card__head">
                <b>{{ i.productNameAr }}</b>
                <ams-pill [variant]="badge(i).variant">{{ badge(i).label }}</ams-pill>
              </div>
              <div class="lnd-card__meta">
                <span dir="ltr">{{ i.unitNumber }}</span>
                @if (i.serialNumber) {
                  · <span dir="ltr">{{ i.serialNumber }}</span>
                }
              </div>
              <div class="lnd-card__meta">
                منذ {{ date(i.lentOn) }} · {{ i.periodType === 'Open' ? 'مفتوحة حتى الإرجاع' : 'حتى ' + date(i.expectedReturnDate) }} ·
                {{ i.daysWithFamily }} يومًا
              </div>
              @if (i.beneficiaryId) {
                <div class="lnd-card__meta" data-testid="family-lending-card-member">الفرد: {{ memberName(i.beneficiaryId) }}</div>
              }
              <div class="lnd-card__meta">الغرض: {{ i.purpose }} · الحالة عند التسليم: {{ i.conditionOutAr }}</div>
              @if (pledgeOf(i.lendingId); as p) {
                <div class="lnd-card__actions">
                  <ams-opener (click)="download(p)" testId="family-lending-card-pledge">طباعة الإقرار</ams-opener>
                </div>
              }
              @if (canOpenLending()) {
                <div class="lnd-card__actions">
                  <a [routerLink]="['/inventory/lending']" [queryParams]="{ tab: 'lendings', open: i.lendingId }" dir="ltr">{{ i.lendingNumber }}</a>
                  @if (i.canManage) {
                    <a [routerLink]="['/inventory/lending']" [queryParams]="{ tab: 'lendings', open: i.lendingId }">استلام مرتجع أو تعديل المدة</a>
                  }
                </div>
              } @else {
                <div class="lnd-card__meta" dir="ltr">{{ i.lendingNumber }}</div>
              }
            </article>
          } @empty {
            <p class="empty-note">لا يحمل المستفيد أي جهاز معار الآن.</p>
          }
        </div>
      }

      <h3 class="lnd-h">السجل</h3>
      <div class="lnd-filters" data-testid="family-lending-filters">
        <ams-field label="الحالة" kind="select" [options]="stateOptions" [value]="state()" (valueChange)="setFilter(() => state.set($event ?? 'all'))" />
        <ams-field label="الفرد" kind="select" emptyLabel="كل الأفراد" [optional]="true" [options]="memberOptions()" [value]="memberId()" (valueChange)="setFilter(() => memberId.set($event ?? ''))" />
        <ams-date-range fromLabel="أُعيرت من" toLabel="إلى" [(from)]="from" [(to)]="to" (fromChange)="page.set(1)" (toChange)="page.set(1)" />
      </div>
      @if (historyLoading()) {
        <ams-loading />
      } @else if (failure(history.error(), 'تعذّر تحميل سجل العهد.'); as msg) {
        <ams-load-error [message]="msg" hint="" (retried)="history.reload()" />
      } @else if (history.hasValue() && historyRows().length === 0) {
        <p class="empty-note">لا بنود بهذه التصفية.</p>
      } @else {
        <ams-paged-table
          class="ams-table-list even"
          label="سجل العهد"
          [stack]="true"
          [columns]="columns"
          [rows]="historyRows()"
          [rowId]="rowId"
          [cellText]="cellText"
          [interactiveRows]="false"
          [customizable]="false"
          [page]="page()"
          [pageSize]="pageSize()"
          [totalCount]="historyTotal()"
          (pageChanged)="page.set($event.page); pageSize.set($event.pageSize)"
        >
          <ng-template amsCellTemplate="lending" let-row><span dir="ltr">{{ row.lendingNumber }}</span></ng-template>
          <ng-template amsCellTemplate="unit" let-row><span dir="ltr">{{ row.unitNumber }}</span></ng-template>
        </ams-paged-table>
      }

      <h3 class="lnd-h">الأحداث</h3>
      @if (eventsRes.isLoading() && !eventsRes.hasValue()) {
        <ams-loading />
      } @else if (failure(eventsRes.error(), 'تعذّر تحميل أحداث العهد.'); as msg) {
        <ams-load-error [message]="msg" hint="" (retried)="eventsRes.reload()" />
      } @else {
        <ol class="lnd-events" data-testid="family-lending-events">
          @for (e of events(); track e.id) {
            <li>
              <b>{{ e.eventTypeAr }}</b> · {{ e.productNameAr }} <span dir="ltr">{{ e.unitNumber }}</span>
              @if (e.documentNumber) {
                · <span dir="ltr">{{ e.documentNumber }}</span>
              }
              <span class="empty-note"> — {{ instant(e.atUtc) }}</span>
            </li>
          } @empty {
            <li class="empty-note">لا أحداث.</li>
          }
        </ol>
      }

      <h3 class="lnd-h">الإقرارات</h3>
      @if (pledges.isLoading() && !pledges.hasValue()) {
        <ams-loading />
      } @else if (failure(pledges.error(), 'تعذّر تحميل الإقرارات.'); as msg) {
        <ams-load-error [message]="msg" hint="" (retried)="pledges.reload()" />
      } @else {
        <ul class="lnd-events">
          @for (p of pledges.value() ?? []; track p.attachmentId) {
            <li>
              <ams-opener [ltr]="true" (click)="download(p)">{{ p.originalName }}</ams-opener>
              <span class="empty-note"> · <span dir="ltr">{{ p.lendingNumber }}</span> · {{ instant(p.uploadedAtUtc) }}</span>
            </li>
          } @empty {
            <li class="empty-note">لا إقرارات مرفوعة.</li>
          }
        </ul>
      }
    </div>
  `,
  styleUrl: './profile-tabs.scss',
})
export class FamilyLendingsTab {
  private readonly api = inject(LendingApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly membersApi = inject(FamilyMembersApiService);

  readonly familyId = input.required<string>();
  readonly familyNumber = input<string>('');
  readonly readOnly = input(false);

  protected readonly columns = HISTORY_COLUMNS;
  protected readonly badge = due;
  protected readonly date = formatDateOnly;
  protected readonly instant = formatInstantCairo;
  protected readonly canLend = computed(() => !this.readOnly() && this.permissions.has(InventoryPermissions.Lending.Manage));
  protected readonly canOpenLending = computed(() => this.permissions.has(InventoryPermissions.Lending.View));
  protected readonly canExport = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Export));

  protected readonly summary = safeHttpResource<FamilyLendingSummary>(() => `/api/families/${this.familyId()}/lendings/summary`);
  protected readonly open = safeHttpResource<readonly FamilyLendingItem[]>(() => ({
    url: `/api/families/${this.familyId()}/lendings`,
    params: { state: 'open', page: 0, pageSize: 200 },
  }));
  protected readonly openItems = computed(() => (this.open.hasValue() ? this.open.value() : []));

  // LR-FIX-1 (S-M6): «السجل» lists every item - open and closed - with state, person and date filters. `?member=` (the
  // members tab's «عهدة» badge) presets the person.
  protected readonly stateOptions = STATE_OPTIONS;
  protected readonly state = signal('all');
  protected readonly memberId = signal(this.route.snapshot.queryParamMap.get('member') ?? '');
  protected readonly from = signal('');
  protected readonly to = signal('');
  protected readonly page = signal(1);
  protected readonly pageSize = signal(20);
  protected readonly history = safeHttpResource<readonly FamilyLendingItem[]>(() => ({
    url: `/api/families/${this.familyId()}/lendings`,
    params: {
      state: this.state(),
      ...(this.memberId() ? { memberId: this.memberId() } : {}),
      ...(this.from() ? { from: this.from() } : {}),
      ...(this.to() ? { to: this.to() } : {}),
      page: this.page() - 1,
      pageSize: this.pageSize(),
    },
  }));
  private readonly membersRes = safeHttpResource<readonly FamilyMemberDto[]>(() => `/api/families/${this.familyId()}/beneficiaries`);
  protected readonly memberOptions = computed<readonly FieldOption[]>(() =>
    (this.membersRes.hasValue() ? this.membersRes.value() : []).map((m) => ({ value: m.id, label: m.fullNameAr })),
  );
  protected memberName(id: string | null): string {
    if (!id) return 'المستفيد كله';
    return (this.membersRes.hasValue() ? this.membersRes.value() : []).find((m) => m.id === id)?.fullNameAr ?? '—';
  }
  protected setFilter(change: () => void): void {
    change();
    this.page.set(1);
  }
  protected pledgeOf(lendingId: string): FamilyPledge | null {
    return (this.pledges.hasValue() ? this.pledges.value() : []).find((p) => p.lendingId === lendingId) ?? null;
  }
  /** «السجل» has answered once for this family. */
  private readonly historySeen = linkedSignal<{ id: string; got: boolean }, boolean>({
    source: () => ({ id: this.familyId(), got: this.history.hasValue() }),
    computation: (now, before) => now.got || (before?.source.id === now.id && before.value),
  });
  /** The loading look: until the first answer, and on a retry. After that a page change keeps the table and its pager. */
  protected readonly historyLoading = computed(() => {
    const seen = this.historySeen(); // read every time: it has to notice the first answer
    return this.history.isLoading() && !this.history.hasValue() && (!seen || !!this.history.error());
  });
  /** What a failed list says: the server's own sentence, or `fallback` when no answer came from it. */
  protected failure(error: unknown, fallback: string): string | null {
    if (!error) return null;
    return error instanceof HttpErrorResponse ? this.errors.messageFor(error) : fallback;
  }
  protected readonly historyRows = computed(() => (this.history.hasValue() ? this.history.value() : []));
  protected readonly historyTotal = computed<number>(() => totalCount(this.history.headers(), this.historyRows().length));
  protected readonly rowId = (r: FamilyLendingItem) => r.lendingItemId;
  protected readonly cellText = (r: FamilyLendingItem, key: string): string => {
    switch (key) {
      case 'lending':
        return r.lendingNumber;
      case 'unit':
        return r.unitNumber;
      case 'product':
        return r.productNameAr;
      case 'from':
        return formatDateOnly(r.lentOn);
      case 'to':
        return r.state === 'open' ? 'لديه الآن' : formatDateOnly(r.actualEndDate);
      case 'member':
        return this.memberName(r.beneficiaryId);
      case 'condition':
        return r.conditionInAr ? `${r.conditionOutAr} ← ${r.conditionInAr}` : r.conditionOutAr;
      case 'days':
        return `${r.daysWithFamily} يومًا`;
      case 'outcome':
        return (r.outcomeAr ?? '—') + (r.returnedLate ? ' · متأخرة' : '');
      default:
        return '';
    }
  };

  protected readonly eventsRes = safeHttpResource<readonly FamilyLendingEvent[]>(() => ({
    url: `/api/families/${this.familyId()}/lendings/events`,
    params: { page: 0, pageSize: 50 },
  }));
  protected readonly events = computed(() => (this.eventsRes.hasValue() ? this.eventsRes.value() : []));
  protected readonly pledges = safeHttpResource<readonly FamilyPledge[]>(() => `/api/families/${this.familyId()}/lendings/attachments`);

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const s = this.summary.hasValue() ? this.summary.value() : null;
    if (!s) return [];
    return [
      { key: 'open', label: 'لديه الآن', value: String(s.openUnits), tone: 'accent' },
      { key: 'overdue', label: 'متأخرة', value: String(s.overdueUnits), tone: s.overdueUnits > 0 ? 'danger' : null },
      { key: 'openEnded', label: 'مفتوحة المدة', value: String(s.openEndedUnits) },
      { key: 'ever', label: 'إجمالي ما استعاره', value: String(s.totalUnitsEverLent) },
      { key: 'onTime', label: 'أُعيدت في موعدها', value: String(s.returnedOnTime) },
      { key: 'late', label: 'أُعيدت متأخرة', value: String(s.returnedLate), tone: s.returnedLate > 0 ? 'warn' : null },
      { key: 'lost', label: 'مفقودة أو تالفة', value: String(s.lost + s.returnedDamaged), tone: s.lost + s.returnedDamaged > 0 ? 'warn' : null },
    ];
  });

  protected newLending(): void {
    void this.router.navigate(['/inventory/lending'], { queryParams: { tab: 'lendings', new: '1', familyId: this.familyId() } });
  }

  protected readonly printing = signal(false);
  protected async printStatement(): Promise<void> {
    this.printing.set(true);
    try {
      openBlob(await firstValueFrom(this.api.file(`/api/families/${this.familyId()}/lendings/statement`)), `كشف-عهد-${this.familyNumber() || 'المستفيد'}.pdf`);
    } catch (e) {
      this.errors.toastFor(e as HttpErrorResponse);
    } finally {
      this.printing.set(false);
    }
  }

  protected async exportCsv(): Promise<void> {
    try {
      openBlob(await firstValueFrom(this.api.file(`/api/families/${this.familyId()}/lendings/export.csv`)), `عهد-${this.familyNumber() || 'المستفيد'}.csv`);
    } catch (e) {
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  protected async download(p: FamilyPledge): Promise<void> {
    try {
      // LR-FIX-1: through the household route (Beneficiaries.View) - a Beneficiaries-only reader can print it too.
      openBlob(await firstValueFrom(this.api.file(`/api/families/${this.familyId()}/lendings/attachments/${p.attachmentId}`)), p.originalName);
    } catch (e) {
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }
}
