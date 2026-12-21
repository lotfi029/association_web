import { TERMS, householdStatusLabel } from '@core/terms/terms';
import { keepListState } from '@util/list-state';
import { Component, computed, DestroyRef, inject, signal, WritableSignal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, debounceTime, filter, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { money } from '@core/format/format';
import { FacetQuery, PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { BeneficiariesApiService, beneficiaryListParams, type FamilyFacets } from '@data/beneficiaries/beneficiaries-api.service';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { FAMILY_STATUS_LABELS, type BeneficiaryListQuery, type BeneficiarySummary, type FamilyStatus } from '@data/beneficiaries/models/beneficiary.model';
import { RESEARCHER_OPINIONS } from '@data/beneficiaries/models/case-data.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { NARROW_QUERY, mediaSignal } from '@util/media';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import { AmsFacetPanel } from '@ui/facet-panel/facet-panel';
import { facetCount, type FacetCounts, type FacetGroup, type FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsIcon } from '@ui/icon/icon';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill, priorityVariant } from '@ui/pill/pill';
import { familyStatusLabel, familyStatusVariant } from '../family/family-status';
import { selectableUnder } from '../needs/need-rules';
import { FamilyCreate } from '../create/family-create';
import { FamilyExport } from '../export/family-export';
import { caseTypeNames } from '../family/case-type-names';
import { safeRxResource } from '@util/safe-resource';

const OPEN_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type SortKey = '' | 'priorityRank' | 'membersCount' | 'netIncome' | 'openNeedsCost';

/** The facet group key → the list endpoint's parameter (RD2-R1 `FamilyQueryBinder`). */
const GROUP_PARAM: Readonly<Record<string, string>> = {
  status: 'status',
  priority: 'priorityId',
  governorate: 'governorateId',
  center: 'centerId',
  village: 'villageId',
  caseType: 'caseTypeId',
  sponsored: 'sponsored',
  needs: 'needs',
  income: 'income',
  lending: 'lending',
};

/**
 * RD2 (redesign v2, R5.1; v1 §4.1 + prototype `families`): «المستفيدون». KPIs; search + sort; the facet filters (A2) -
 * the panel on the left at desktop width, the filter bar (3 inline selects + «فلاتر» sheet) below it, ONE state in the
 * URL (`f.<group>=a,b`, page back to 1 on change); chips; the result count; the paged table (20). The list and its
 * facet counts are asked together, 250 ms after the last change, a stale pair cancelled (M3); below the drawer width
 * the counts are only asked once the «فلاتر» sheet opens. The less common filters stay under «فلاتر إضافية» (no filter
 * removed). A row opens the household's page (a real page, P10) with the list URL as `returnUrl` (S3); an old
 * `?open=<id>` link lands there too.
 */
@Component({
  selector: 'app-beneficiaries-list-page',
  imports: [
    AmsButton,
    AmsCard,
    AmsDialog,
    AmsEmpty,
    AmsField,
    AmsFitRows,
    AmsIcon,
    AmsPager,
    AmsPill,
    AmsFacetChips,
    AmsFacetPanel,
    AmsKpiRow,
    FamilyCreate,
    FamilyExport,
  ],
  templateUrl: './beneficiaries-list.html',
  styleUrl: './beneficiaries-list.scss',
})
export class BeneficiariesListPage {
  protected readonly T = TERMS;
  private readonly api = inject(BeneficiariesApiService);
  private readonly lookupsApi = inject(BeneficiaryLookupsApiService);
  private readonly familyLookups = inject(FamilyLookupsApiService);
  private readonly caseApi = inject(CaseDataApiService);
  private readonly needsApi = inject(NeedsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly toast = inject(ToastBus);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly BeneficiariesPermissions = BeneficiariesPermissions;
  protected readonly priorityVariant = priorityVariant;
  protected readonly statusVariant = familyStatusVariant;
  protected readonly statusLabel = familyStatusLabel;
  protected readonly canHealth = computed(() => this.permissions.has(BeneficiariesPermissions.Members.Health));
  protected readonly canCreate = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Create));
  protected readonly userId = this.permissions.employeeId;

  protected readonly narrow = mediaSignal(NARROW_QUERY);
  /** BEN-A: «الفلاتر» is a floating window (dialog style 2), not a side panel. */
  protected readonly filtersOpen = signal(false);
  /** BEN-A: how many rows fit the screen (`amsFitRows`); the page size until the user picks 20 / 50 / 100. */
  protected readonly fitSize = signal<number | null>(null);

  /** S3: the household page, with this list (its filters and page) to come back to. */
  protected openProfile(id: string): void {
    void this.router.navigate(['/beneficiaries', id], { queryParams: { returnUrl: this.router.url } });
  }

  // ─── the facet state (URL) ───────────────────────────────────────────────────────────────────────────────────────
  private readonly facetQuery = new FacetQuery();
  protected readonly selection = this.facetQuery.selection;
  protected setSelection(next: FacetSelection): void {
    // A dependent group goes with its parent: no centre without exactly one governorate, no village without one centre.
    const out: Record<string, readonly string[]> = { ...next };
    if ((out['governorate']?.length ?? 0) !== 1) {
      delete out['center'];
      delete out['village'];
    }
    if ((out['center']?.length ?? 0) !== 1) delete out['village'];
    this.facetQuery.set(out);
  }
  protected readonly chosenCount = computed(() => facetCount(this.selection()));

  // ─── BEN-A: the status chips (one status, or all) ─────────────────────────────────────────────────────────────────
  protected readonly statuses = (Object.keys(FAMILY_STATUS_LABELS) as FamilyStatus[]).map((value) => ({ value, label: householdStatusLabel(value) }));
  private readonly chosenStatus = computed(() => this.selection()['status'] ?? []);
  protected statusIs(value: string | null): boolean {
    const chosen = this.chosenStatus();
    return value === null ? chosen.length === 0 : chosen.length === 1 && chosen[0] === value;
  }
  protected pickStatus(value: string | null): void {
    const next: Record<string, readonly string[]> = { ...this.selection() };
    if (value === null) delete next['status'];
    else next['status'] = [value];
    this.setSelection(next);
  }
  protected statusCount(value: string): number | string {
    return this.counts()['status']?.[value] ?? '—';
  }
  protected readonly statusTotal = computed(() => {
    const c = this.counts()['status'];
    return c ? Object.values(c).reduce((a, b) => a + b, 0) : '—';
  });
  /** The chosen filters other than one status (two or more statuses show as chips too). */
  protected readonly chipGroups = computed(() => this.groups().filter((g) => g.key !== 'status' || this.chosenStatus().length > 1));
  protected readonly otherChosen = computed(() => this.chosenCount() - (this.chosenStatus().length === 1 ? 1 : 0) + this.moreCount());
  /** The badge on «الفلاتر»: every chosen filter except a single status chip. */
  protected readonly filtersCount = computed(() => this.otherChosen());
  protected clearFilters(): void {
    const status = this.chosenStatus();
    this.facetQuery.set(status.length === 1 ? { status } : {});
    for (const s of [this.incomeFilter, this.educationFilter, this.needRootFilter, this.needCategoryFilter, this.opinionFilter]) s.set('');
    for (const s of [this.orphansOnly, this.disabledOnly, this.missingIdentityOnly, this.noStandardAddressOnly, this.openMarriageOnly, this.includeInactive]) s.set(false);
    for (const s of [this.netMin, this.netMax, this.perCapitaMin, this.perCapitaMax]) s.set(null);
  }

  // ─── the other filters (unchanged from FC-FIX-2, now under «فلاتر إضافية») ────────────────────────────────────────
  protected readonly includeInactive = signal(false);
  protected readonly searchText = signal('');
  private readonly appliedSearch = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected typed(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.appliedSearch.set(value), 300);
  }
  protected readonly incomeFilter = signal('');
  protected readonly educationFilter = signal('');
  protected readonly orphansOnly = signal(false);
  protected readonly disabledOnly = signal(false);
  protected readonly sort = signal<SortKey>('');
  protected readonly needRootFilter = signal('');
  protected readonly opinionFilter = signal('');
  protected readonly missingIdentityOnly = signal(false);
  protected readonly noStandardAddressOnly = signal(false);
  protected readonly netMin = signal<number | null>(null);
  protected readonly netMax = signal<number | null>(null);
  protected readonly perCapitaMin = signal<number | null>(null);
  protected readonly perCapitaMax = signal<number | null>(null);
  protected readonly needCategoryFilter = signal('');
  protected readonly openMarriageOnly = signal(false);
  // RVF: the filters come back after «رجوع» (util/list-state).
  private readonly keptState = keepListState('families', {
    includeInactive: this.includeInactive as WritableSignal<unknown>,
    searchText: this.searchText as WritableSignal<unknown>,
    appliedSearch: this.appliedSearch as WritableSignal<unknown>,
    incomeFilter: this.incomeFilter as WritableSignal<unknown>,
    educationFilter: this.educationFilter as WritableSignal<unknown>,
    orphansOnly: this.orphansOnly as WritableSignal<unknown>,
    disabledOnly: this.disabledOnly as WritableSignal<unknown>,
    sort: this.sort as WritableSignal<unknown>,
    needRootFilter: this.needRootFilter as WritableSignal<unknown>,
    opinionFilter: this.opinionFilter as WritableSignal<unknown>,
    missingIdentityOnly: this.missingIdentityOnly as WritableSignal<unknown>,
    noStandardAddressOnly: this.noStandardAddressOnly as WritableSignal<unknown>,
    netMin: this.netMin as WritableSignal<unknown>,
    netMax: this.netMax as WritableSignal<unknown>,
    perCapitaMin: this.perCapitaMin as WritableSignal<unknown>,
    perCapitaMax: this.perCapitaMax as WritableSignal<unknown>,
    needCategoryFilter: this.needCategoryFilter as WritableSignal<unknown>,
    openMarriageOnly: this.openMarriageOnly as WritableSignal<unknown>,
  });
  protected readonly moreCount = computed(
    () =>
      [this.incomeFilter(), this.educationFilter(), this.needRootFilter(), this.opinionFilter()].filter(Boolean).length +
      [this.orphansOnly(), this.disabledOnly(), this.missingIdentityOnly(), this.noStandardAddressOnly(), this.openMarriageOnly(), this.includeInactive()].filter(Boolean).length +
      [this.netMin(), this.netMax(), this.perCapitaMin(), this.perCapitaMax()].filter((v) => v !== null).length,
  );

  private readonly query = computed<BeneficiaryListQuery>(() => ({
    includeInactive: this.includeInactive() || (this.selection()['status'] ?? []).includes('Inactive'),
    searchText: this.appliedSearch(),
    incomeStatusId: this.incomeFilter() || undefined,
    educationStatusId: this.educationFilter() || undefined,
    hasOrphans: this.orphansOnly() || undefined,
    // Health data (plan §6): only ever sent by a holder of Members.Health — a 403 otherwise.
    hasDisabledMember: (this.canHealth() && this.disabledOnly()) || undefined,
    sort: this.sort() || undefined,
    needRootId: this.needRootFilter() || undefined,
    researcherOpinion: this.opinionFilter() || undefined,
    missingIdentity: this.missingIdentityOnly() || undefined,
    noStandardAddress: this.noStandardAddressOnly() || undefined,
    netIncomeMin: this.netMin() ?? undefined,
    netIncomeMax: this.netMax() ?? undefined,
    incomePerCapitaMin: this.perCapitaMin() ?? undefined,
    incomePerCapitaMax: this.perCapitaMax() ?? undefined,
    needCategoryId: (this.needRootFilter() && this.needCategoryFilter()) || undefined,
    hasOpenMarriageNeed: this.openMarriageOnly() || undefined,
  }));

  /** The list's filter params: the query + every facet group as a comma list. The facets route takes exactly these. */
  private readonly filterParams = computed<Record<string, string | number | boolean>>(() => {
    const params = beneficiaryListParams(this.query());
    for (const [group, values] of Object.entries(this.selection())) {
      const key = GROUP_PARAM[group];
      if (key && values.length) params[key] = values.join(',');
    }
    return params;
  });

  protected readonly paging = new PagingQuery(() => this.filterParams(), {
    firstPage: 0,
    total: (): number => this.total(),
    fit: () => this.fitSize(),
  });

  // ─── M3: one stream - debounce 250 ms, list + facets together, a stale pair cancelled ───────────────────────────
  private readonly reloadTick = signal(0);
  protected readonly loading = signal(true);
  private lastFacets: FamilyFacets | null = null;
  // The status chips show their counts at every width, so the facets are always asked with the list.
  private readonly request = computed(() => ({
    ready: this.paging.sizeReady(),
    filters: this.filterParams(),
    page: this.paging.params(),
    facets: true,
    tick: this.reloadTick(),
  }));
  private readonly result = toSignal(
    toObservable(this.request).pipe(
      // Fit mode: nothing is asked until the rows that fit the screen are measured.
      filter((r) => r.ready),
      debounceTime(250),
      tap(() => this.loading.set(true)),
      switchMap((r) =>
        forkJoin({
          list: this.api.pageWith({ ...r.filters, ...r.page }),
          facets: r.facets ? this.api.facets(r.filters) : of(this.lastFacets),
        }).pipe(
          map((x) => ({ ...x, error: false })),
          catchError(() => of({ list: null, facets: this.lastFacets, error: true })),
        ),
      ),
      tap((x) => {
        this.loading.set(false);
        if (x.facets) this.lastFacets = x.facets;
      }),
    ),
    { initialValue: null },
  );
  protected readonly items = computed(() => this.result()?.list?.items ?? []);
  protected readonly total = computed(() => this.result()?.list?.totalCount ?? 0);
  protected readonly failed = computed(() => this.result()?.error === true);
  protected readonly counts = computed<FacetCounts>(() => this.result()?.facets?.facets ?? {});

  // ─── the facet groups ────────────────────────────────────────────────────────────────────────────────────────────
  private readonly caseTypes = safeRxResource({ stream: () => this.lookupsApi.caseTypeLookups(true) });
  private readonly priorities = safeRxResource({ stream: () => this.lookupsApi.priorityLookups(true) });
  private readonly governorates = safeRxResource({ stream: () => this.caseApi.picker('governorates') });
  private readonly oneGovernorate = computed(() => {
    const g = this.selection()['governorate'] ?? [];
    return g.length === 1 ? g[0] : null;
  });
  private readonly oneCenter = computed(() => {
    const c = this.selection()['center'] ?? [];
    return this.oneGovernorate() && c.length === 1 ? c[0] : null;
  });
  private readonly centers = safeRxResource({
    params: () => this.oneGovernorate() ?? undefined,
    stream: ({ params }) => this.caseApi.picker('centers', params),
  });
  private readonly villages = safeRxResource({
    params: () => this.oneCenter() ?? undefined,
    stream: ({ params }) => this.caseApi.picker('villages', params),
  });
  private static active(items: readonly { id: string; nameAr: string; isActive?: boolean }[] | undefined): { value: string; label: string }[] {
    return (items ?? []).filter((i) => i.isActive !== false).map((i) => ({ value: i.id, label: i.nameAr }));
  }
  protected readonly groups = computed<readonly FacetGroup[]>(() => {
    const groups: FacetGroup[] = [
      { key: 'status', label: 'الحالة', options: (Object.keys(FAMILY_STATUS_LABELS) as FamilyStatus[]).map((value) => ({ value, label: householdStatusLabel(value) })) },
      {
        key: 'priority',
        label: 'الأولوية',
        options: [...(this.priorities.hasValue() ? this.priorities.value() : [])].sort((a, b) => a.rank - b.rank).filter((p) => p.isActive).map((p) => ({ value: p.id, label: p.nameAr })),
      },
      { key: 'governorate', label: 'المحافظة', options: BeneficiariesListPage.active(this.governorates.hasValue() ? this.governorates.value() : []) },
    ];
    if (this.oneGovernorate()) groups.push({ key: 'center', label: 'المركز', options: BeneficiariesListPage.active(this.centers.hasValue() ? this.centers.value() : []) });
    if (this.oneCenter()) groups.push({ key: 'village', label: 'القرية', options: BeneficiariesListPage.active(this.villages.hasValue() ? this.villages.value() : []) });
    groups.push(
      { key: 'caseType', label: 'نوع الحالة', options: BeneficiariesListPage.active(this.caseTypes.hasValue() ? this.caseTypes.value() : []), collapsed: true },
      { key: 'sponsored', label: 'الكفالة', options: [{ value: 'yes', label: 'مكفول' }, { value: 'no', label: 'غير مكفول' }] },
      // NWF: «بها انتظار» went with the need lines; the waiting needs are the waiting list's «احتياجات غير متاحة».
      { key: 'needs', label: 'الاحتياجات', options: [{ value: 'open', label: 'مفتوحة' }] },
      { key: 'income', label: 'الدخل', options: [{ value: 'negativeNet', label: 'صافي سالب' }, { value: 'noIncome', label: 'بلا دخل' }], collapsed: true },
      {
        key: 'lending',
        label: 'عهد معارة',
        options: [
          { value: 'has', label: 'لديه عهدة' },
          { value: 'overdue', label: 'متأخرة' },
          { value: 'open-ended', label: 'مفتوحة المدة' },
          { value: 'none', label: 'بلا عهدة' },
        ],
        collapsed: true,
      },
    );
    return groups;
  });

  // ─── KPIs (unfiltered) ───────────────────────────────────────────────────────────────────────────────────────────
  private readonly allFacets = safeRxResource({ params: () => this.reloadTick(), stream: () => this.api.facets({ includeInactive: true }) });
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const f = this.allFacets.hasValue() ? this.allFacets.value() : null;
    const n = (v: number | undefined | null) => (v === undefined || v === null ? '—' : String(v));
    return [
      { key: 'total', label: 'إجمالي المستفيدين', value: n(f?.total) },
      { key: 'active', label: 'نشطون', value: n(f?.facets['status']?.['Active']) },
      { key: 'waiting', label: 'قائمة انتظار', value: n(f?.facets['status']?.['Waiting']), tone: 'warn' },
      { key: 'openNeeds', label: 'لديهم احتياج مفتوح', value: n(f?.facets['needs']?.['open']) },
      { key: 'sponsored', label: 'مكفولون', value: n(f?.facets['sponsored']?.['yes']), tone: 'accent' },
    ];
  });

  // ─── «فلاتر إضافية» options ───────────────────────────────────────────────────────────────────────────────────────
  private readonly incomes = safeRxResource({ stream: () => this.familyLookups.picker('income', true) });
  private readonly educations = safeRxResource({ stream: () => this.familyLookups.picker('education', true) });
  private readonly needRoots = safeRxResource({ stream: () => this.needsApi.pickerTree() });
  private static filterOptions(all: string, items: readonly { id: string; nameAr: string; isActive: boolean }[]): readonly FieldOption[] {
    return [{ value: '', label: all }, ...items.map((i) => ({ value: i.id, label: i.isActive ? i.nameAr : `${i.nameAr} (غير مفعّل)` }))];
  }
  protected readonly incomeFilterOptions = computed(() => BeneficiariesListPage.filterOptions('كل حالات الدخل', this.incomes.hasValue() ? this.incomes.value() : []));
  protected readonly educationFilterOptions = computed(() => BeneficiariesListPage.filterOptions('كل حالات التعليم', this.educations.hasValue() ? this.educations.value() : []));
  protected readonly needRootFilterOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل الاحتياجات' },
    ...(this.needRoots.hasValue() ? this.needRoots.value() : []).map((r) => ({ value: r.id, label: r.nameAr })),
  ]);
  protected readonly needCategoryFilterOptions = computed<readonly FieldOption[]>(() => {
    const roots = this.needRoots.hasValue() ? this.needRoots.value() : [];
    const root = roots.find((r) => r.id === this.needRootFilter());
    return [{ value: '', label: 'كل البنود' }, ...(root ? selectableUnder(root) : []).map((f) => ({ value: f.node.id, label: f.path }))];
  });
  protected readonly opinionFilterOptions: readonly FieldOption[] = [
    { value: '', label: 'كل آراء الباحث' },
    ...RESEARCHER_OPINIONS.map(([value, label]) => ({ value, label })),
  ];
  /** NWF (Q3): the open finance amount is a money figure - its sort only for `Finance.Transactions.View` (the API
   *  ignores it otherwise). */
  protected readonly sortOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'الترتيب: الرقم' },
    { value: 'priorityRank', label: 'الترتيب: الأولوية' },
    { value: 'membersCount', label: 'الترتيب: عدد الأفراد' },
    { value: 'netIncome', label: 'الترتيب: صافي الدخل' },
    ...(this.permissions.has(FinancePermissions.Transactions.View) ? [{ value: 'openNeedsCost', label: 'الترتيب: مبالغ مالية مفتوحة' }] : []),
  ]);
  protected setNeedRoot(id: string): void {
    this.needRootFilter.set(id);
    this.needCategoryFilter.set('');
  }
  protected numberOrNull(v: unknown): number | null {
    return typeof v === 'number' && Number.isFinite(v) ? v : null;
  }

  // ─── the table ───────────────────────────────────────────────────────────────────────────────────────────────────
  protected initials(name: string): string {
    return name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w.charAt(0))
      .join(' ');
  }
  protected addressText(row: BeneficiarySummary): string {
    const a = row.standardAddress;
    return [a?.governorateAr, a?.centerAr, a?.villageAr].filter(Boolean).join(' · ') || row.address || '—';
  }
  protected readonly rowId = (row: BeneficiarySummary) => row.id;
  protected readonly cellText = (row: BeneficiarySummary, key: string): string => {
    switch (key) {
      case 'beneficiary':
        return `${row.nameAr} ${row.familyNumber}`;
      case 'status':
        return familyStatusLabel(row.status);
      case 'priority':
        return row.priority?.nameAr ?? '—';
      case 'address':
        return this.addressText(row);
      case 'caseType':
        return caseTypeNames(row);
      case 'members':
        return `${row.membersCount} / ${row.declaredHouseholdSize ?? '—'}`;
      case 'net':
        return row.totals ? money(row.totals.netIncome) : '—';
      case 'openNeeds':
        return row.totals ? String(row.totals.openNeedsCount) : '—';
      case 'sponsorships':
        return String(row.activeSponsorships ?? 0);
      case 'lending':
        return (row.overdueLendingUnits ?? 0) > 0 ? `${row.openLendingUnits ?? 0} (متأخر ${row.overdueLendingUnits})` : String(row.openLendingUnits ?? 0);
      default:
        return '';
    }
  };

  // ─── create ──────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly createOpen = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
    openOnNewParam(() => this.canCreate(), () => true, () => this.createOpen.set(true));
    // P10: an old `?open=<id>` link (the list's drawer) lands on the household's page. Only an id: anything else would
    // fall through the household route's GUID matcher to the home page, so it stays on the list.
    const open = this.route.snapshot.queryParamMap.get('open');
    if (open && OPEN_ID.test(open)) void this.router.navigate(['/beneficiaries', open], { replaceUrl: true });
  }

  /** After register: the new household's page, «البيانات العامة», and the toast (owner revision). */
  protected onCreated(id: string): void {
    this.createOpen.set(false);
    this.toast.show('تم تسجيل المستفيد والعائل', 'success');
    this.reloadTick.update((n) => n + 1);
    this.referenceStore.invalidateAll();
    void this.router.navigate(['/beneficiaries', id, 'general']);
  }
}

export { caseTypeNames };
