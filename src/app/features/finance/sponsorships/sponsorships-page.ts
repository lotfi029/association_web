import { PagingQuery } from '@core/paging/paging-query';
import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import { ReferenceLookupsApiService } from '@data/reference/services/reference-lookups-api.service';
import { SponsorshipsApiService } from '@data/finance/sponsorships-api.service';
import type { SponsorshipPage, SponsorshipRequest, SponsorshipSummary } from '@data/finance/models/sponsorship.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumOptions } from '@util/enum-labels';
import { monthStatusLabel, monthStatusVariant } from '@util/sponsorship-month';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsMetric } from '@ui/metric/metric';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { safeValue } from '../shared/finance-errors';
import { FinanceBeneficiaryPicker } from './finance-beneficiary-picker';
import { SponsorshipDrawer } from './sponsorship-drawer';
import { errorCode, sponsorshipErrorMessage } from './sponsorship-errors';
import { SponsorshipForm, SponsorshipFormValue } from './sponsorship-form';
import { periodText, periodicityLabel, round2, sponsorshipStatusPill } from './sponsorship-view';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'sponsor', label: 'الكافل' },
  { key: 'beneficiary', label: 'المستفيد › الفرد' },
  { key: 'amount', label: 'المبلغ / الفترة', numeric: true },
  { key: 'preset', label: 'الدورية' },
  { key: 'period', label: 'الفترة' },
  { key: 'received', label: 'المحصَّل', numeric: true },
  { key: 'overdue', label: 'المتأخر', numeric: true },
  { key: 'month', label: 'هذا الشهر' },
  { key: 'status', label: 'الحالة' },
];

/**
 * W10 (prototype v3.5 `vFSpn`) — «الكفالات»: `GET /api/finance/sponsorships?status&sponsorId&familyId&overdueOnly&page&size`
 * (`Finance.Sponsorships.View`; the API scopes the list to the caller's funds by itself — the list takes no `fundId`). FU-1:
 * the metric tiles read the list's `totals` (the whole filter, API CSV-1); an API without them leaves the page sums, and
 * every caption then says «في الصفحة المعروضة». «كفالة جديدة» (`…Manage`) opens
 * `SponsorshipForm`; the new Draft opens in the drawer (`?open=`).
 */
@Component({
  selector: 'app-sponsorships-page',
  imports: [
    AmsButton,
    AmsCard,
    AmsEmpty,
    AmsField,
    AmsMetric,
    AmsPagedTable,
    AmsPill,
    AmsSupplierLookupPicker,
    AmsCellTemplateDirective,
    FinanceBeneficiaryPicker,
    SponsorshipDrawer,
    SponsorshipForm,
  ],
  templateUrl: './sponsorships-page.html',
  styleUrls: ['../shared/finance.scss', './sponsorships.scss'],
})
export class SponsorshipsPage {
  protected readonly monthLabel = monthStatusLabel;
  protected readonly monthVariant = monthStatusVariant;
  private readonly api = inject(SponsorshipsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly fundScope = inject(FundScopeStore);
  private readonly router = inject(Router);

  /** D7 (artboard FinSponsorships → FinSponsorship): a row opens the sponsorship page; `?open=` keeps the drawer. */
  protected openPage(id: string): void {
    void this.router.navigate(['/finance/sponsorships', id]);
  }

  protected readonly permissions = inject(PermissionService);
  protected readonly columns = COLUMNS;
  protected readonly money = money;
  protected readonly statusPill = sponsorshipStatusPill;
  protected readonly drawer = drawerParam();
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...enumOptions('sponsorshipStatus')];

  // ─── filters ──────────────────────────────────────────────────────────────────────────────
  protected readonly statusFilter = signal('');
  protected readonly sponsorFilter = signal<string | null>(null);
  protected readonly beneficiaryFilter = signal<{ readonly id: string; readonly label: string } | null>(null);
  /** FAM-W3: one member's sponsorships (`?beneficiaryId=`), offered once a family is chosen. */
  protected readonly memberFilter = signal('');
  protected readonly overdueOnly = signal(false);
  /** The members named by the chosen family's own sponsorships (`GET /finance/beneficiaries/{id}/sponsorships`, a Finance
   * read) — never the family's member list, which needs `Inventory.Beneficiaries.View` (V1). */
  private readonly familySponsorships = rxResource({
    params: () => this.beneficiaryFilter()?.id ?? null,
    stream: ({ params }) => (params ? this.api.byBeneficiary(params) : of([] as readonly SponsorshipSummary[])),
  });
  protected readonly memberOptions = computed<readonly FieldOption[]>(() => {
    const seen = new Map<string, string>();
    for (const r of this.familySponsorships.hasValue() ? this.familySponsorships.value() : []) {
      if (r.member && !seen.has(r.member.id)) seen.set(r.member.id, `${r.member.fullNameAr} (${r.member.relationAr})${r.member.isOrphan ? ' — يتيم' : ''}`);
    }
    return [{ value: '', label: 'كل الأفراد' }, ...[...seen].map(([value, label]) => ({ value, label }))];
  });
  /** UIA-P: page and size in the URL (1-based on the wire, `size`); a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.statusFilter(), this.sponsorFilter(), this.beneficiaryFilter()?.id ?? null, this.memberFilter(), this.overdueOnly()], { firstPage: 1, total: (): number => this.totalCount() });
  protected readonly page = this.paging.page;
  protected readonly pageSize = this.paging.pageSize;

  protected readonly sponsorFilterLabel = computed(() => {
    const id = this.sponsorFilter();
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? 'جارٍ التحميل…') : null;
  });

  constructor() {
    this.fundScope.ensureLoaded();
    // RD2 (R5.2): «كفالة جديدة» on a household's page lands here with `?new=1&familyId=` - the same form, the household
    // preset (its name from Finance's own lookup, `Finance.Sponsorships.Manage`).
    const q = inject(ActivatedRoute).snapshot.queryParamMap;
    const familyId = q.get('familyId');
    const sponsorId = q.get('sponsorId');
    openOnNewParam(() => this.canManage(), () => true, () => void this.openCreateFor(familyId, sponsorId), ['familyId', 'sponsorId']);
  }

  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly referenceLookups = inject(ReferenceLookupsApiService);

  private async openCreateFor(familyId: string | null, sponsorId: string | null = null): Promise<void> {
    let form = emptyForm();
    if (sponsorId) {
      const rows = await firstValueFrom(this.referenceLookups.supplierLookup({ ids: [sponsorId], activeOnly: false })).catch(() => []);
      const row = rows.find((r) => r.id === sponsorId);
      if (row) form = { ...form, sponsorId: row.id, sponsorLabel: row.nameAr };
    }
    if (familyId) {
      const rows = await firstValueFrom(this.lookups.beneficiaries({ ids: [familyId] })).catch(() => []);
      const row = rows.find((r) => r.id === familyId);
      if (row) form = { ...form, familyId: row.id, beneficiaryLabel: row.fullNameAr };
    }
    this.createInitial.set(form);
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected readonly list = httpResource<SponsorshipPage>(() => {
    const params: Record<string, string | number | boolean> = { page: this.page(), size: this.pageSize() };
    if (this.statusFilter()) params['status'] = this.statusFilter();
    if (this.sponsorFilter()) params['sponsorId'] = this.sponsorFilter()!;
    if (this.beneficiaryFilter()) params['familyId'] = this.beneficiaryFilter()!.id;
    if (this.beneficiaryFilter() && this.memberFilter()) params['beneficiaryId'] = this.memberFilter();
    if (this.overdueOnly()) params['overdueOnly'] = true;
    return { url: '/api/finance/sponsorships', params };
  });
  protected readonly listError = computed(() => {
    const error = this.list.error();
    return error ? sponsorshipErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly rows = computed(() => safeValue(this.list)?.items ?? []);
  protected readonly totalCount = computed(() => safeValue(this.list)?.totalCount ?? 0);

  protected readonly metrics = computed(() => {
    const totals = safeValue(this.list)?.totals;
    if (totals) return { ...totals, pageOnly: false };
    const rows = this.rows();
    const sum = (pick: (r: SponsorshipSummary) => number) => round2(rows.reduce((a, r) => a + pick(r), 0));
    return {
      active: rows.filter((r) => r.status === 'Active').length,
      count: rows.length,
      received: sum((r) => r.totals.received),
      remaining: sum((r) => r.totals.remaining),
      overdue: sum((r) => r.totals.overdue),
      overdueCount: rows.filter((r) => r.totals.overdueCount > 0).length,
      pageOnly: true,
    };
  });

  /** A tile's caption; without the list's totals it says the figure covers only the page shown. */
  protected caption(text: string): string {
    return this.metrics().pageOnly ? `${text} — في الصفحة المعروضة` : text;
  }

  protected setStatus(value: string): void {
    this.statusFilter.set(value);
  }

  protected setSponsor(id: string | null): void {
    this.sponsorFilter.set(id);
    if (id) this.referenceStore.resolveSuppliers([id]);
  }

  protected setBeneficiary(row: { readonly id: string; readonly fullNameAr: string } | null): void {
    this.beneficiaryFilter.set(row ? { id: row.id, label: row.fullNameAr } : null);
    this.memberFilter.set('');
  }

  protected setOverdueOnly(event: Event): void {
    this.overdueOnly.set((event.target as HTMLInputElement).checked);
  }

  protected onPage(e: { readonly page: number; readonly pageSize: number }): void {
    this.paging.changed(e);
  }

  protected readonly rowId = (row: SponsorshipSummary) => row.id;
  protected readonly cellText = (row: SponsorshipSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'sponsor':
        return row.sponsorNameAr;
      case 'month':
        return monthStatusLabel(row.thisMonthStatus);
      case 'beneficiary':
        return [
          row.familyNumber ? `مستفيد ${row.familyNumber}` : null,
          row.familyNameAr,
          row.member ? `${row.member.fullNameAr} (${row.member.relationAr})` : null,
        ]
          .filter(Boolean)
          .join(' — ');
      case 'amount':
        return money(row.amount);
      case 'preset':
        return periodicityLabel(row);
      case 'period':
        return periodText(row);
      case 'received':
        return money(row.totals.received);
      case 'overdue':
        return row.totals.overdue > 0 ? money(row.totals.overdue) : '—';
      case 'status':
        return sponsorshipStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── new sponsorship ──────────────────────────────────────────────────────────────────────
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Sponsorships.Manage));
  protected readonly showCreate = signal(false);
  protected readonly createInitial = signal<SponsorshipFormValue>(emptyForm());
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);
  protected readonly createErrorCode = signal<string | null>(null);

  protected toggleCreate(): void {
    if (this.showCreate()) {
      this.showCreate.set(false);
      return;
    }
    this.createInitial.set(emptyForm());
    this.createError.set(null);
    this.showCreate.set(true);
  }

  protected async create(request: SponsorshipRequest): Promise<void> {
    if (!this.canManage()) return;
    this.creating.set(true);
    this.createError.set(null);
    this.createErrorCode.set(null);
    try {
      const { id } = await firstValueFrom(this.api.create(request));
      this.toast.show('أُنشئت الكفالة مسودة. فعّلها لتوليد جدول الشهور.', 'success');
      this.showCreate.set(false);
      this.list.reload();
      this.drawer.open(id);
    } catch (error: unknown) {
      this.createError.set(sponsorshipErrorMessage(error, this.errorDisplay));
      this.createErrorCode.set(errorCode(error));
    } finally {
      this.creating.set(false);
    }
  }

  protected onChanged(): void {
    this.list.reload();
  }
}

function emptyForm(): SponsorshipFormValue {
  // BS-A5: open-ended by default — no end date; the schedule grows a year ahead.
  return {
    sponsorId: null,
    sponsorLabel: null,
    familyId: null,
    beneficiaryLabel: null,
    fundId: '',
    categoryId: '',
    amount: null,
    preset: 'Monthly',
    intervalUnit: 'Month',
    intervalCount: 1,
    startDate: todayCairo(),
    endDate: '',
    purpose: '',
    notes: '',
    beneficiaryId: null,
    memberLabel: null,
  };
}
