import { HttpParams, httpResource } from '@angular/common/http';
import { Component, computed, DestroyRef, inject, signal } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { money } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { beneficiaryListParams } from '@data/beneficiaries/beneficiaries-api.service';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { FAMILY_STATUS_LABELS, type BeneficiaryListQuery, type BeneficiarySummary, type FamilyStatus } from '@data/beneficiaries/models/beneficiary.model';
import { RESEARCHER_OPINIONS } from '@data/beneficiaries/models/case-data.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { AmsStatCard } from '@ui/stat-card/stat-card';
import { ReferenceStore } from '@data/reference/reference-store';
import { totalCount } from '@util/server-paging';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { familyStatusLabel, familyStatusVariant } from '../family/family-status';
import { selectableUnder } from '../needs/need-view';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { FamilyCreate } from '../create/family-create';
import { FamilyExport } from '../export/family-export';
import { BeneficiaryDrawer } from '../drawer/beneficiary-drawer';
import { caseTypeNames } from '../family/case-type-names';

const COLUMNS: readonly TableColumn[] = [
  { key: 'familyNumber', label: 'الرقم' },
  { key: 'fullNameAr', label: 'اسم المستفيد' },
  { key: 'head', label: 'العائل' },
  { key: 'members', label: 'الأفراد (مسجَّل / معلن)' },
  { key: 'socialStatus', label: 'الحالة الاجتماعية' },
  { key: 'caseType', label: 'نوع الحالة' },
  { key: 'priority', label: 'الأولوية' },
  { key: 'income', label: 'حالة الدخل' },
  // FC W3: the stored totals (F8).
  { key: 'net', label: 'صافي الدخل', numeric: true },
  { key: 'openNeeds', label: 'احتياجات مفتوحة', numeric: true },
  { key: 'isActive', label: 'الحالة' },
];

type SortKey = '' | 'priorityRank' | 'membersCount' | 'netIncome' | 'openNeedsCost';

/**
 * M2 — `/families/list` (prototype `vBens`); FAM-W1 (plan §7): «الأسر». The family is the beneficiary row (same
 * id, `BEN_` number). Server-paged (`page` 0-based, `X-Total-Count`); the search also matches a member's name,
 * `BEN_FAM_` number or national id, and a member match shows «تطابق: …» under its row. The «إعاقة» filter and badge
 * exist only with `Members.Health` (the filter is a 403 without it — never sent).
 */
@Component({
  selector: 'app-beneficiaries-list-page',
  imports: [AmsButton, AmsCard, AmsEmpty, AmsField, AmsPill, AmsPagedTable, AmsStatCard, AmsCellTemplateDirective, BeneficiaryDrawer, FamilyCreate, FamilyExport],
  templateUrl: './beneficiaries-list.html',
  styleUrl: './beneficiaries-list.scss',
})
export class BeneficiariesListPage {
  private readonly lookupsApi = inject(BeneficiaryLookupsApiService);
  private readonly familyLookups = inject(FamilyLookupsApiService);
  private readonly caseApi = inject(CaseDataApiService);
  private readonly needsApi = inject(NeedsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  protected readonly permissions = inject(PermissionService);
  protected readonly BeneficiariesPermissions = BeneficiariesPermissions;
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly priorityVariant = priorityVariant;
  protected readonly statusVariant = familyStatusVariant;
  protected readonly statusLabel = familyStatusLabel;
  protected readonly canHealth = computed(() => this.permissions.has(BeneficiariesPermissions.Members.Health));
  protected readonly canCreate = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Create));

  /** D5: a row opens «ملف الأسرة»; `?open=<id>` deep links keep the drawer. */
  protected openProfile(id: string): void {
    void this.router.navigate(['/beneficiaries', id]);
  }

  protected readonly includeInactive = signal(false);
  protected readonly searchText = signal('');
  /** FC-FIX-2: the search the list asks with - 300 ms after the last keystroke (one request, one page reset). */
  private readonly appliedSearch = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  protected typed(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.appliedSearch.set(value), 300);
  }
  protected readonly caseTypeFilter = signal('');
  protected readonly priorityFilter = signal('');
  protected readonly incomeFilter = signal('');
  protected readonly educationFilter = signal('');
  protected readonly orphansOnly = signal(false);
  protected readonly disabledOnly = signal(false);
  protected readonly sort = signal<SortKey>('');
  // FC W3: the case-study filters.
  protected readonly statusFilter = signal('');
  protected readonly governorateFilter = signal('');
  protected readonly needRootFilter = signal('');
  protected readonly opinionFilter = signal('');
  protected readonly openNeedsOnly = signal(false);
  protected readonly waitingLinesOnly = signal(false);
  protected readonly missingIdentityOnly = signal(false);
  // FC-FIX-2 (W-H2, plan §4): the rest of the API's filters.
  protected readonly centerFilter = signal('');
  protected readonly villageFilter = signal('');
  protected readonly noStandardAddressOnly = signal(false);
  protected readonly netMin = signal<number | null>(null);
  protected readonly netMax = signal<number | null>(null);
  protected readonly perCapitaMin = signal<number | null>(null);
  protected readonly perCapitaMax = signal<number | null>(null);
  protected readonly needCategoryFilter = signal('');
  protected readonly openMarriageOnly = signal(false);

  private readonly query = computed<BeneficiaryListQuery>(() => ({
    // FC-FIX-1: «غير نشطة» needs the inactive rows - the API drops them first unless asked.
    includeInactive: this.includeInactive() || this.statusFilter() === 'Inactive',
    searchText: this.appliedSearch(),
    caseTypeId: this.caseTypeFilter() || undefined,
    priorityId: this.priorityFilter() || undefined,
    incomeStatusId: this.incomeFilter() || undefined,
    educationStatusId: this.educationFilter() || undefined,
    hasOrphans: this.orphansOnly() || undefined,
    // Health data (plan §6): only ever sent by a holder of Members.Health — a 403 otherwise.
    hasDisabledMember: (this.canHealth() && this.disabledOnly()) || undefined,
    sort: this.sort() || undefined,
    status: (this.statusFilter() || undefined) as FamilyStatus | undefined,
    governorateId: this.governorateFilter() || undefined,
    needRootId: this.needRootFilter() || undefined,
    researcherOpinion: this.opinionFilter() || undefined,
    hasOpenNeeds: this.openNeedsOnly() || undefined,
    hasWaitingLines: this.waitingLinesOnly() || undefined,
    missingIdentity: this.missingIdentityOnly() || undefined,
    centerId: (this.governorateFilter() && this.centerFilter()) || undefined,
    villageId: (this.centerFilter() && this.villageFilter()) || undefined,
    noStandardAddress: this.noStandardAddressOnly() || undefined,
    netIncomeMin: this.netMin() ?? undefined,
    netIncomeMax: this.netMax() ?? undefined,
    incomePerCapitaMin: this.perCapitaMin() ?? undefined,
    incomePerCapitaMax: this.perCapitaMax() ?? undefined,
    needCategoryId: (this.needRootFilter() && this.needCategoryFilter()) || undefined,
    hasOpenMarriageNeed: this.openMarriageOnly() || undefined,
  }));

  protected readonly paging = new PagingQuery(() => this.query(), { firstPage: 0, total: (): number => this.total() });
  protected readonly families = httpResource<readonly BeneficiarySummary[]>(() => ({
    url: '/api/families',
    params: new HttpParams({ fromObject: { ...beneficiaryListParams(this.query()), ...this.paging.params() } }),
  }));
  protected readonly items = computed(() => (this.families.hasValue() ? this.families.value() : undefined) ?? []);
  protected readonly total = computed(() => totalCount(this.families.headers(), this.items().length));

  /** The drawer's family (`?open=`) is read by id — never the whole list. */
  protected readonly openFamily = httpResource<BeneficiarySummary>(() => {
    const id = this.drawer.id();
    return id ? `/api/families/${id}` : undefined;
  });

  protected readonly socialStatuses = rxResource({ stream: () => this.lookupsApi.socialStatusLookups(true) });
  private readonly caseTypes = rxResource({ stream: () => this.lookupsApi.caseTypeLookups(true) });
  private readonly priorities = rxResource({ stream: () => this.lookupsApi.priorityLookups(true) });
  private readonly incomes = rxResource({ stream: () => this.familyLookups.picker('income', true) });
  private readonly educations = rxResource({ stream: () => this.familyLookups.picker('education', true) });

  private static filterOptions(all: string, items: readonly { id: string; nameAr: string; isActive: boolean }[]): readonly FieldOption[] {
    return [{ value: '', label: all }, ...items.map((i) => ({ value: i.id, label: i.isActive ? i.nameAr : `${i.nameAr} (غير مفعّل)` }))];
  }
  protected readonly caseTypeFilterOptions = computed(() => BeneficiariesListPage.filterOptions('كل الأنواع', (this.caseTypes.hasValue() ? this.caseTypes.value() : undefined) ?? []));
  protected readonly priorityFilterOptions = computed(() =>
    BeneficiariesListPage.filterOptions('كل الأولويات', [...((this.priorities.hasValue() ? this.priorities.value() : undefined) ?? [])].sort((a, b) => a.rank - b.rank)),
  );
  protected readonly incomeFilterOptions = computed(() => BeneficiariesListPage.filterOptions('كل حالات الدخل', (this.incomes.hasValue() ? this.incomes.value() : undefined) ?? []));
  protected readonly educationFilterOptions = computed(() => BeneficiariesListPage.filterOptions('كل حالات التعليم', (this.educations.hasValue() ? this.educations.value() : undefined) ?? []));
  private readonly governorates = rxResource({ stream: () => this.caseApi.picker('governorates') });
  private readonly needRoots = rxResource({ stream: () => this.needsApi.pickerTree() });
  private readonly waitingCounts = rxResource({ stream: () => this.needsApi.waitingCounts() });
  protected readonly waiting = computed(() => (this.waitingCounts.hasValue() ? this.waitingCounts.value() : undefined) ?? null);
  protected readonly statusFilterOptions: readonly FieldOption[] = [
    { value: '', label: 'كل الحالات' },
    ...(Object.entries(FAMILY_STATUS_LABELS) as [FamilyStatus, string][]).map(([value, label]) => ({ value, label })),
  ];
  protected readonly governorateFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المحافظات' },
    ...((this.governorates.hasValue() ? this.governorates.value() : undefined) ?? []).map((g) => ({ value: g.id, label: g.nameAr })),
  ]);
  protected readonly needRootFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الاحتياجات' },
    ...((this.needRoots.hasValue() ? this.needRoots.value() : undefined) ?? []).map((r) => ({ value: r.id, label: r.nameAr })),
  ]);
  protected readonly opinionFilterOptions: readonly FieldOption[] = [
    { value: '', label: 'كل آراء الباحث' },
    ...RESEARCHER_OPINIONS.map(([value, label]) => ({ value, label })),
  ];
  protected readonly sortOptions: readonly FieldOption[] = [
    { value: '', label: 'الترتيب: الرقم' },
    { value: 'priorityRank', label: 'الترتيب: الأولوية' },
    { value: 'membersCount', label: 'الترتيب: عدد الأفراد' },
    { value: 'netIncome', label: 'الترتيب: صافي الدخل' },
    { value: 'openNeedsCost', label: 'الترتيب: تكلفة الاحتياجات المفتوحة' },
  ];

  // FC-FIX-2 (W-H2): the centre and village pickers follow the chosen governorate / centre; the item picker the chosen root.
  private readonly centers = rxResource({
    params: () => this.governorateFilter() || undefined,
    stream: ({ params }) => this.caseApi.picker('centers', params),
  });
  private readonly villages = rxResource({
    params: () => this.centerFilter() || undefined,
    stream: ({ params }) => this.caseApi.picker('villages', params),
  });
  protected readonly centerFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المراكز' },
    ...(this.centers.hasValue() ? this.centers.value() : []).map((c) => ({ value: c.id, label: c.nameAr })),
  ]);
  protected readonly villageFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل القرى' },
    ...(this.villages.hasValue() ? this.villages.value() : []).map((v) => ({ value: v.id, label: v.nameAr })),
  ]);
  protected readonly needCategoryFilterOptions = computed<readonly FieldOption[]>(() => {
    const roots = this.needRoots.hasValue() ? this.needRoots.value() : [];
    const root = roots.find((r) => r.id === this.needRootFilter());
    return [{ value: '', label: 'كل البنود' }, ...(root ? selectableUnder(root) : []).map((f) => ({ value: f.node.id, label: f.path }))];
  });
  protected setGovernorate(id: string): void {
    this.governorateFilter.set(id);
    this.centerFilter.set('');
    this.villageFilter.set('');
  }
  protected setCenter(id: string): void {
    this.centerFilter.set(id);
    this.villageFilter.set('');
  }
  protected setNeedRoot(id: string): void {
    this.needRootFilter.set(id);
    this.needCategoryFilter.set('');
  }
  protected numberOrNull(v: unknown): number | null {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }

  protected socialStatusName(id: string): string {
    return (this.socialStatuses.hasValue() ? this.socialStatuses.value() : undefined)?.find((s) => s.id === id)?.nameAr ?? '—';
  }

  protected readonly rowId = (row: BeneficiarySummary) => row.id;
  protected readonly cellText = (row: BeneficiarySummary, key: string): string => {
    switch (key) {
      case 'familyNumber':
        return row.familyNumber;
      case 'fullNameAr':
        return row.nameAr;
      case 'head':
        return row.head ? row.head.fullNameAr : '—';
      case 'members':
        return `${row.membersCount} / ${row.declaredHouseholdSize ?? '—'}`;
      case 'socialStatus':
        return row.head?.socialStatusAr ?? '—';
      case 'caseType':
        return caseTypeNames(row);
      case 'priority':
        return row.priority?.nameAr ?? '—';
      case 'income':
        return row.incomeStatus?.nameAr ?? '—';
      case 'net':
        return row.totals ? money(row.totals.netIncome) : '—';
      case 'openNeeds':
        return row.totals ? String(row.totals.openNeedsCount) : '—';
      case 'isActive':
        return row.statusAr;
      default:
        return '';
    }
  };

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly createOpen = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
    openOnNewParam(() => this.canCreate(), () => true, () => this.createOpen.set(true));
  }

  protected onCreated(id: string): void {
    this.createOpen.set(false);
    this.toast.show('تم تسجيل المستفيد والعائل.', 'success');
    this.families.reload();
    this.referenceStore.invalidateAll();
    void this.router.navigate(['/beneficiaries', id]);
  }

  protected onFamilySaved(): void {
    this.families.reload();
    this.openFamily.reload();
  }
}

export { caseTypeNames };
