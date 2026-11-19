import { PagingQuery } from '@core/paging/paging-query';
import { Component, computed, inject, signal } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { of } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { SponsorshipsApiService } from '@data/finance/sponsorships-api.service';
import type { SponsorshipPage, SponsorshipSummary } from '@data/finance/models/sponsorship.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumOptions } from '@util/enum-labels';
import { formatMonth } from '@util/date';
import { monthStatusLabel, monthStatusVariant, sponsorStatusLabel, sponsorStatusVariant } from '@util/sponsorship-month';
import { AddHouseholdPreset, AddHouseholdWizard } from './month/add-household-wizard';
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
import { sponsorshipErrorMessage } from './sponsorship-errors';
import { round2, sponsorshipStatusPill } from './sponsorship-view';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';

/** SPM (UI spec §6): the monthly columns; a legacy (model 1) row reads «سجل قديم». */
const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم', stackRole: 'main' },
  { key: 'sponsor', label: 'الكافل' },
  { key: 'beneficiary', label: 'المستفيد › الفرد' },
  { key: 'need', label: 'بند الاحتياج' },
  { key: 'amount', label: 'المبلغ الشهري', numeric: true },
  { key: 'start', label: 'من شهر' },
  { key: 'month', label: 'هذا الشهر', stackRole: 'end' },
  { key: 'status', label: 'الحالة', hideAt: 'tablet' },
];

/**
 * W10 (prototype v3.5 `vFSpn`) — «الكفالات»: `GET /api/finance/sponsorships?status&sponsorId&familyId&overdueOnly&page&size`
 * (`Finance.Sponsorships.View`; the API scopes the list to the caller's funds; RVF: the header fund narrows it further through `fundId`). FU-1:
 * the metric tiles read the list's `totals` (the whole filter, API CSV-1); an API without them leaves the page sums, and
 * every caption then says «في الصفحة المعروضة». «كفالة جديدة» (`…Manage`) opens
 * `SponsorshipForm`; the new Draft opens in the drawer (`?open=`).
 */
@Component({
  selector: 'app-sponsorships-page',
  imports: [AmsPhoneFilters, 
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
    AddHouseholdWizard,
  ],
  templateUrl: './sponsorships-page.html',
  styleUrls: ['../shared/finance.scss', './sponsorships.scss'],
})
export class SponsorshipsPage {
  /** «هذا الشهر»: a Monthly row's sponsor status (UI spec §1); a legacy row keeps its old words. */
  protected readonly monthLabel = (r: SponsorshipSummary) => (r.model === 2 ? sponsorStatusLabel(r.thisMonthStatus) : monthStatusLabel(r.thisMonthStatus));
  protected readonly monthVariant = (r: SponsorshipSummary) => (r.model === 2 ? sponsorStatusVariant(r.thisMonthStatus) : monthStatusVariant(r.thisMonthStatus));
  protected readonly formatMonth = formatMonth;
  /** D-18 (S2): `?model=1` - the dashboard's «كفالات بنظام قديم» link, passed to the list API as `model`. */
  protected readonly modelFilter = signal<1 | 2 | null>(null);
  private readonly api = inject(SponsorshipsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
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
  private readonly familySponsorships = safeRxResource({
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
  protected readonly paging = new PagingQuery(() => [this.statusFilter(), this.sponsorFilter(), this.beneficiaryFilter()?.id ?? null, this.memberFilter(), this.overdueOnly(), this.fundScope.fundIdParam()], { firstPage: 1, ready: () => this.fundScope.ready(), total: (): number => this.totalCount() });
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
    const needLineId = q.get('needLineId');
    const model = q.get('model');
    if (model === '1' || model === '2') this.modelFilter.set(Number(model) as 1 | 2);
    openOnNewParam(() => this.canManage(), () => true, () => this.openCreate({ familyId, sponsorId, needLineId }), ['familyId', 'sponsorId', 'needLineId']);
  }

  protected readonly list = safeHttpResource<SponsorshipPage>(() => {
    const params: Record<string, string | number | boolean> = { page: this.page(), size: this.pageSize() };
    if (this.statusFilter()) params['status'] = this.statusFilter();
    if (this.sponsorFilter()) params['sponsorId'] = this.sponsorFilter()!;
    if (this.beneficiaryFilter()) params['familyId'] = this.beneficiaryFilter()!.id;
    if (this.beneficiaryFilter() && this.memberFilter()) params['beneficiaryId'] = this.memberFilter();
    if (this.overdueOnly()) params['overdueOnly'] = true;
    const model = this.modelFilter();
    if (model) params['model'] = model;
    const fundId = this.fundScope.fundIdParam();
    if (fundId) params['fundId'] = fundId;
    return { url: '/api/finance/sponsorships', params };
  });
  protected readonly listError = computed(() => {
    const error = this.list.error();
    return error ? sponsorshipErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly rows = computed(() => {
    return safeValue(this.list)?.items ?? [];
  });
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
        return this.monthLabel(row);
      case 'need':
        return row.model === 2 ? (row.needCategoryNameAr ?? 'بدون بند') : 'سجل قديم';
      case 'start':
        return row.model === 2 ? formatMonth(row.startMonth) : '—';
      case 'beneficiary':
        return [
          row.familyNumber ? `مستفيد ${row.familyNumber}` : null,
          row.familyNameAr,
          row.member ? `${row.member.fullNameAr} (${row.member.relationAr})` : null,
        ]
          .filter(Boolean)
          .join(' — ');
      case 'amount':
        return money(row.monthlyAmount ?? row.amount);
      case 'status':
        return sponsorshipStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── new sponsorship (SPM: the Monthly model, plan §4.3) ──────────────────────────────────
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Sponsorships.Manage));
  protected readonly createOpen = signal(false);
  protected readonly createPreset = signal<AddHouseholdPreset | null>(null);

  protected openCreate(preset: AddHouseholdPreset | null = null): void {
    if (!this.canManage()) return;
    this.createPreset.set(preset);
    this.createOpen.set(true);
  }

  protected created(c: { readonly id: string }): void {
    this.list.reload();
    this.drawer.open(c.id);
  }

  protected onChanged(): void {
    this.list.reload();
  }
}

