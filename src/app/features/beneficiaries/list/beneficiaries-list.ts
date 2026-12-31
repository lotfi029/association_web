import { TERMS, householdStatusLabel } from '@core/terms/terms';
import { keepListState } from '@util/list-state';
import { Component, computed, DestroyRef, inject, linkedSignal, signal, WritableSignal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { Router } from '@angular/router';
import { catchError, debounceTime, filter, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { FacetQuery, PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { BeneficiariesApiService, beneficiaryListParams, type FamilyFacets } from '@data/beneficiaries/beneficiaries-api.service';
import { BeneficiaryLookupsApiService } from '@data/beneficiaries/beneficiary-lookups-api.service';
import { FamilyLookupsApiService } from '@data/beneficiaries/family-lookups-api.service';
import { CaseDataApiService } from '@data/beneficiaries/case-data-api.service';
import { FAMILY_STATUS_LABELS, type BeneficiaryListQuery, type FamilyStatus } from '@data/beneficiaries/models/beneficiary.model';
import { RESEARCHER_OPINIONS } from '@data/beneficiaries/models/case-data.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { ReferenceStore } from '@data/reference/reference-store';
import { ToastBus } from '@util/toast-bus';
import { NARROW_QUERY, mediaSignal } from '@util/media';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import { AmsFacetPanel } from '@ui/facet-panel/facet-panel';
import { facetCount, type FacetCounts, type FacetGroup, type FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsSelectionBar } from '@ui/selection-bar/selection-bar';
import { familyPlace, familyWaits } from '../family/family-now';
import { selectableUnder } from '../needs/need-rules';
import { FamilyCreate } from '../create/family-create';
import type { CreatedFamily } from '../create/family-create-store';
import { createdText } from '../create/family-create-text';
import { FamilyExport } from '../export/family-export';
import { FamilyQuickView } from './family-quick-view';
import { countAr, daysAgo } from '@util/date';
import { checkedOf } from '@util/dom';
import { safeRxResource } from '@util/safe-resource';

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

/** BRD: the ready lists - one press, no filters window. Each is a facet of its own in the URL (`f.<group>=<value>`). */
const READY = [
  { key: 'all', label: 'كل الأسر', group: null, value: null },
  { key: 'followUp', label: 'تحتاج متابعة', group: 'followUp', value: 'yes' },
  { key: 'waiting', label: 'قائمة الانتظار', group: 'onWaitingList', value: 'yes' },
  { key: 'suspended', label: 'موقوفة', group: 'status', value: 'Suspended' },
] as const;
type ReadyKey = (typeof READY)[number]['key'];

/**
 * BRD «الأسر»: one search (a name, a national id or a phone), four ready lists with their counts, and a table that says
 * what each family waits for now and when it last got something. A row opens the family beside the list (`?open=`), whose
 * full-page icon opens its file. Every other filter and the order are in the «تصفية» window; ONE state in the URL
 * (`f.<group>=a,b`, page back to 1 on change). The list and the ready lists' counts are asked together, 250 ms after the
 * last change, a stale pair cancelled; the filters' own counts only while their window is open.
 */
@Component({
  selector: 'app-beneficiaries-list-page',
  imports: [
    AmsButton,
    AmsDialog,
    AmsField,
    AmsListFrame,
    AmsMenuButton,
    AmsOpener,
    AmsPageFrame,
    AmsPager,
    AmsPill,
    AmsSelectionBar,
    AmsFacetChips,
    AmsFacetPanel,
    FamilyCreate,
    FamilyExport,
    FamilyQuickView,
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
  protected readonly permissions = inject(PermissionService);
  protected readonly BeneficiariesPermissions = BeneficiariesPermissions;
  protected readonly canHealth = computed(() => this.permissions.has(BeneficiariesPermissions.Members.Health));
  protected readonly canCreate = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Create));

  protected readonly narrow = mediaSignal(NARROW_QUERY);
  /** The «تصفية» side window. */
  protected readonly filtersOpen = signal(false);

  /** The family beside the list. */
  protected readonly drawer = drawerParam();
  protected readonly openRow = computed(() => this.items().find((r) => r.id === this.drawer.id()) ?? null);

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

  // ─── the ready lists ──────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly ready = computed<ReadyKey | null>(() => {
    const s = this.selection();
    if (s['followUp']?.length) return 'followUp';
    if (s['onWaitingList']?.length) return 'waiting';
    const status = s['status'] ?? [];
    return status.length === 0 ? 'all' : status.length === 1 && status[0] === 'Suspended' ? 'suspended' : null;
  });
  /** The chosen filters without the ready list's own. */
  private readonly ownSelection = computed<FacetSelection>(() => {
    const own: Record<string, readonly string[]> = { ...this.selection() };
    delete own['followUp'];
    delete own['onWaitingList'];
    if (this.ready() === 'suspended') delete own['status'];
    return own;
  });
  protected pickReady(key: ReadyKey): void {
    const list = READY.find((x) => x.key === key)!;
    const next: Record<string, readonly string[]> = { ...this.ownSelection() };
    delete next['status'];
    if (list.group) next[list.group] = [list.value];
    this.setSelection(next);
  }
  protected readonly checkedOf = checkedOf;
  protected readonly readyLists = computed(() => {
    const f = this.readyCounts();
    return READY.map((x) => ({ key: x.key, label: x.label, on: this.ready() === x.key, count: !f ? null : x.group ? (f.facets[x.group]?.[x.value] ?? 0) : f.total }));
  });
  protected readonly filtersCount = computed(() => facetCount(this.ownSelection()) + this.moreCount());
  protected readonly chipSelection = this.ownSelection;
  /** The chips change the filters only: the ready list stays. */
  protected setOwn(next: FacetSelection): void {
    const kept = Object.fromEntries(Object.entries(this.selection()).filter(([k]) => !(k in this.ownSelection())));
    this.setSelection({ ...next, ...kept });
  }
  protected clearFilters(): void {
    this.setOwn({});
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
    // The waiting list is by turn: the priority first.
    sort: this.sort() || (this.ready() === 'waiting' ? 'priorityRank' : undefined),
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

  /** The query's params + every facet group as a comma list. The facets route takes exactly the list's. */
  private params(selection: FacetSelection): Record<string, string | number | boolean> {
    const params = beneficiaryListParams(this.query());
    for (const [group, values] of Object.entries(selection)) {
      const key = GROUP_PARAM[group];
      if (key && values.length) params[key] = values.join(',');
    }
    if (selection['followUp']?.length) params['followUp'] = true;
    if (selection['onWaitingList']?.length) params['onWaitingList'] = true;
    return params;
  }
  private readonly filterParams = computed(() => this.params(this.selection()));

  protected readonly paging = new PagingQuery(() => this.filterParams(), {
    firstPage: 0,
    total: (): number => this.total(),
    fit: true,
  });

  // ─── M3: one stream - debounce 250 ms, list + facets together, a stale pair cancelled ───────────────────────────
  private readonly reloadTick = signal(0);
  protected readonly loading = signal(true);
  private readonly request = computed(() => ({
    ready: this.paging.sizeReady(),
    filters: this.filterParams(),
    page: this.paging.params(),
    base: this.params(this.ownSelection()),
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
          list: this.api.pageWith({ ...r.filters, ...r.page, withNow: true }),
          counts: this.api.facets(r.base),
        }).pipe(
          map((x) => ({ ...x, error: false })),
          catchError(() => of({ list: null, counts: null, error: true })),
        ),
      ),
      tap(() => this.loading.set(false)),
    ),
    { initialValue: null },
  );
  protected readonly items = computed(() => this.result()?.list?.items ?? []);
  protected readonly total = computed(() => this.result()?.list?.totalCount ?? 0);
  protected readonly failed = computed(() => this.result()?.error === true);
  protected reload(): void {
    this.reloadTick.update((n) => n + 1);
  }
  /** What an empty list says: why it is empty, and what to do about it. */
  protected readonly empty = computed(() => {
    if (this.searchText().trim()) return { title: 'لا توجد أسرة بهذا الاسم.', hint: 'جرّب جزءًا أقصر منه، أو أضفها كأسرة جديدة.' };
    if (this.filtersCount() > 0) return { title: 'لا توجد أسرة بهذه التصفية.', hint: 'غيّر التصفية أو امسحها.' };
    return { title: this.ready() === 'all' ? 'لا توجد أسر بعد.' : 'لا توجد أسر في هذه القائمة.', hint: '' };
  });
  /** Each ready list's count: the other filters applied, no ready list. */
  private readonly readyCounts = computed<FamilyFacets | null>(() => this.result()?.counts ?? null);
  private readonly facets = safeRxResource({
    params: () => (this.filtersOpen() ? this.filterParams() : undefined),
    stream: ({ params }) => this.api.facets(params),
  });
  protected readonly counts = computed<FacetCounts>(() => (this.facets.hasValue() ? this.facets.value().facets : {}));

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
  /** The first thing each family waits for, and how many more. */
  protected readonly rows = computed(() =>
    this.items().map((f) => {
      const waits = familyWaits(f);
      return { f, wait: waits[0] ?? null, more: Math.max(0, waits.length - 1), place: familyPlace(f), people: countAr(f.membersCount, 'فرد واحد', 'فردان', 'أفراد', 'فردًا'), last: f.lastAidOn ? daysAgo(f.lastAidOn) : null };
    }),
  );

  // ─── EXP-B: the files of the ticked families; another page or filter starts the choice again ───────────────────────
  protected readonly canExport = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Export));
  protected readonly exporting = injectDocumentsExport('families');
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.filterParams(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly allTicked = computed(() => this.items().length > 0 && this.items().every((f) => this.selected().has(f.id)));
  protected tick(id: string, on: boolean): void {
    this.selected.update((now) => new Set(on ? [...now, id] : [...now].filter((x) => x !== id)));
  }
  /** A press anywhere on a row opens the family, but not one on its tick box. */
  protected pressed(event: Event, id: string): void {
    if (!(event.target as Element | null)?.closest('.tick')) this.drawer.open(id);
  }
  protected tickAll(on: boolean): void {
    this.selected.set(new Set(on ? this.items().map((f) => f.id) : []));
  }

  // ─── create ──────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly createOpen = signal(false);

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
    openOnNewParam(() => this.canCreate(), () => true, () => this.createOpen.set(true));
  }

  /** After register: the new household's page, «البيانات العامة», and the toast (owner revision). */
  protected onCreated(made: CreatedFamily): void {
    this.createOpen.set(false);
    const said = createdText(made);
    this.toast.show(said.text, said.tone);
    this.reload();
    this.referenceStore.invalidateAll();
    void this.router.navigate(['/beneficiaries', made.id, 'general']);
  }
}
