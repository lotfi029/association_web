import { keepListState } from '@util/list-state';
import { Component, DestroyRef, computed, inject, signal, WritableSignal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { catchError, debounceTime, filter, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { money } from '@core/format/format';
import { FacetQuery, PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { SuppliersPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { TERMS } from '@core/terms/terms';
import { SponsorsApiService, type SponsorFacets, type SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { formatDateOnly } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { NARROW_QUERY, mediaSignal } from '@util/media';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import { AmsFacetPanel } from '@ui/facet-panel/facet-panel';
import { facetCount, type FacetCounts, type FacetGroup, type FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFitRows } from '@ui/fit-rows/fit-rows';
import { AmsIcon } from '@ui/icon/icon';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { SponsorDialog } from '../form/sponsor-dialog';
import { SPONSOR_TYPES } from '../sponsor-types';
import { safeRxResource } from '@util/safe-resource';

/** The facet group key → the list endpoint's parameter (RD2-R1 `SponsorQuery`). */
const GROUP_PARAM: Readonly<Record<string, string>> = { supplierType: 'supplierType', active: 'active', money: 'money', kitchen: 'kitchen' };

/**
 * RD2 (redesign v2, R6.1; v1 §4.2): «الكفلاء والمتبرعون» - every non-vendor supplier, from ONE read (`GET
 * /api/spn/sponsors`, M2). KPIs; the facet filters (A2: نوع الكافل · الحالة · المستحقات · رعاية المطبخ) on the left at
 * desktop width, the filter bar below it, one URL state; contact links (tel / WhatsApp); sorted by the total due (the
 * server's order); 20 a page. The money columns and the «المستحقات» group exist only when the server sends them
 * (`Beneficiaries.Sponsorships.View`). A row opens the sponsor's page with the list to come back to (S3).
 */
@Component({
  selector: 'app-sponsors-list-page',
  imports: [
    AmsButton,
    AmsCard,
    AmsContactLinks,
    AmsEmpty,
    AmsFacetChips,
    AmsDialog,
    AmsFacetPanel,
    AmsFitRows,
    AmsIcon,
    AmsKpiRow,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
    SponsorDialog,
  ],
  templateUrl: './sponsors-list.html',
  styleUrl: './sponsors-list.scss',
})
export class SponsorsListPage {
  protected readonly T = TERMS;
  private readonly api = inject(SponsorsApiService);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);

  /** BRD: hosted as the «الكفلاء» tab of «الكفالات» - the page's own header names it, so this title is for screen readers only. */
  protected readonly inTab = inject(ActivatedRoute).snapshot.data['pageId'] === 'spn';
  protected readonly narrow = mediaSignal(NARROW_QUERY);
  protected readonly filtersOpen = signal(false);
  /** Design A: how many rows fit the screen (`amsFitRows`) - the default page size. */
  protected readonly fitSize = signal<number | null>(null);
  protected readonly canCreate = computed(() => this.permissions.has(SuppliersPermissions.Suppliers.Create));

  private readonly facetQuery = new FacetQuery();
  protected readonly selection = this.facetQuery.selection;
  protected setSelection(next: FacetSelection): void {
    this.facetQuery.set(next);
  }
  protected readonly chosenCount = computed(() => facetCount(this.selection()));

  protected readonly searchText = signal('');
  private readonly appliedSearch = signal('');
  // RVF: the filters come back after «رجوع» (util/list-state).
  private readonly keptState = keepListState('sponsors', {
    searchText: this.searchText as WritableSignal<unknown>,
    appliedSearch: this.appliedSearch as WritableSignal<unknown>,
  });
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected typed(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.appliedSearch.set(value.trim()), 300);
  }

  private readonly filterParams = computed<Record<string, string>>(() => {
    const p: Record<string, string> = {};
    if (this.appliedSearch()) p['search'] = this.appliedSearch();
    for (const [group, values] of Object.entries(this.selection())) {
      const key = GROUP_PARAM[group];
      if (key && values.length) p[key] = values.join(',');
    }
    return p;
  });
  protected readonly paging = new PagingQuery(() => this.filterParams(), { firstPage: 0, total: (): number => this.total(), fit: () => this.fitSize() });

  // M3: list + facets together, 250 ms after the last change, a stale pair cancelled; counts below the drawer width only
  // once the sheet opens.
  private readonly reloadTick = signal(0);
  protected readonly loading = signal(true);
  private lastFacets: SponsorFacets | null = null;
  private readonly request = computed(() => ({ filters: this.filterParams(), page: this.paging.params(), ready: this.paging.sizeReady(), facets: true, tick: this.reloadTick() }));
  private readonly result = toSignal(
    toObservable(this.request).pipe(
      filter((r) => r.ready),
      debounceTime(250),
      tap(() => this.loading.set(true)),
      switchMap((r) =>
        forkJoin({ list: this.api.page({ ...r.filters, ...r.page }), facets: r.facets ? this.api.facets(r.filters) : of(this.lastFacets) }).pipe(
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

  /** The server decides: money exists only when it sent the `money` facet group (or a money field). */
  private readonly allFacets = safeRxResource({ params: () => this.reloadTick(), stream: () => this.api.facets({}) });
  protected readonly hasMoney = computed(() => !!(this.allFacets.hasValue() && this.allFacets.value().facets['money']) || this.items().some((r) => r.totalDue !== null));
  protected readonly hasKitchen = computed(() => !!(this.allFacets.hasValue() && this.allFacets.value().facets['kitchen']));

  protected readonly groups = computed<readonly FacetGroup[]>(() => [
    { key: 'supplierType', label: 'نوع الكافل', options: SPONSOR_TYPES.map((t) => ({ value: t, label: enumLabel('supplierType', t) })) },
    { key: 'active', label: 'الحالة', options: [{ value: 'active', label: 'نشط' }, { value: 'inactive', label: 'غير نشط' }] },
    ...(this.hasMoney()
      ? [{ key: 'money', label: 'المستحقات', options: [{ value: 'late', label: 'متأخرات' }, { value: 'dueThisMonth', label: 'مطلوب هذا الشهر' }, { value: 'advance', label: 'لهم رصيد' }] }]
      : []),
    ...(this.hasKitchen() ? [{ key: 'kitchen', label: 'رعاية المطبخ', options: [{ value: 'yes', label: 'يرعى المطبخ' }] }] : []),
  ]);

  /**
   * Design A: the quick chips above the table - «الكل», the status (نشط / غير نشط) and, with money, «متأخرات». A chip
   * replaces its own group's pick; «الكل» clears the status and «متأخرات». The other filters stay in «الفلاتر».
   */
  protected readonly quickChips = computed(() => {
    const sel = this.selection();
    const c = this.counts();
    const active = sel['active'] ?? [];
    const money = sel['money'] ?? [];
    const lateOnly = money.length === 1 && money[0] === 'late';
    const chips = [
      { key: 'all', label: 'الكل', on: !active.length && !lateOnly, count: this.allFacets.hasValue() ? this.allFacets.value().total : null },
      { key: 'active', label: 'نشط', on: active.length === 1 && active[0] === 'active' && !lateOnly, count: c['active']?.['active'] ?? null },
      { key: 'inactive', label: 'غير نشط', on: active.length === 1 && active[0] === 'inactive' && !lateOnly, count: c['active']?.['inactive'] ?? null },
    ];
    if (this.hasMoney()) chips.push({ key: 'late', label: 'متأخرات', on: lateOnly, count: c['money']?.['late'] ?? null });
    return chips;
  });
  protected pickChip(key: string): void {
    const next: Record<string, readonly string[]> = { ...this.selection() };
    delete next['active'];
    if (key === 'late') next['money'] = ['late'];
    else {
      if ((next['money'] ?? []).length === 1 && next['money']?.[0] === 'late') delete next['money'];
      if (key === 'active' || key === 'inactive') next['active'] = [key];
    }
    this.setSelection(next);
  }
  /** What the chips already show is left out of «الفلاتر»'s count and the chosen row. */
  private readonly shownByChips = computed(() => {
    const sel = this.selection();
    const active = sel['active'] ?? [];
    const money = sel['money'] ?? [];
    return { active: active.length === 1, late: money.length === 1 && money[0] === 'late' };
  });
  protected readonly otherChosen = computed(() => {
    const shown = this.shownByChips();
    return this.chosenCount() - (shown.active ? 1 : 0) - (shown.late ? 1 : 0);
  });
  protected readonly chipGroups = computed(() => {
    const shown = this.shownByChips();
    return this.groups().filter((g) => !(g.key === 'active' && shown.active) && !(g.key === 'money' && shown.late));
  });

  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const f = this.allFacets.hasValue() ? this.allFacets.value() : null;
    const n = (v: number | undefined) => (v === undefined ? '—' : String(v));
    const items: KpiItem[] = [
      { key: 'total', label: 'إجمالي الكفلاء والمتبرعين', value: n(f?.total) },
      { key: 'active', label: 'نشطون', value: n(f?.facets['active']?.['active']) },
    ];
    if (f?.facets['money']) {
      items.push(
        { key: 'late', label: 'لديهم متأخرات', value: n(f.facets['money']['late']), tone: 'danger' },
        { key: 'due', label: 'مطلوب منهم هذا الشهر', value: n(f.facets['money']['dueThisMonth']), tone: 'warn' },
        { key: 'advance', label: 'لهم رصيد', value: n(f.facets['money']['advance']), tone: 'accent' },
      );
    }
    if (f?.facets['kitchen']) items.push({ key: 'kitchen', label: 'يرعون المطبخ', value: n(f.facets['kitchen']['yes']) });
    return items;
  });

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'sponsor', label: 'الكافل', stackRole: 'main' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
    { key: 'contact', label: 'التواصل', hideAt: 'tablet' },
    ...(this.hasMoney()
      ? ([
          { key: 'active', label: 'كفالات نشطة', numeric: true },
          { key: 'monthly', label: 'الالتزام الشهري', numeric: true, hideAt: 'drawer' },
          { key: 'thisMonth', label: 'متبقٍ هذا الشهر', numeric: true },
          { key: 'late', label: 'متأخرات سابقة', numeric: true, hideAt: 'drawer' },
          { key: 'totalDue', label: 'إجمالي المستحق', numeric: true },
          { key: 'balance', label: 'الرصيد', numeric: true, hideAt: 'tablet' },
          { key: 'lastPayment', label: 'آخر دفعة', hideAt: 'tablet' },
        ] as TableColumn[])
      : []),
  ]);
  protected readonly rowId = (r: SponsorListItem) => r.id;
  protected readonly cellText = (r: SponsorListItem, key: string): string => {
    const m = (v: number | null) => (v === null ? '—' : money(v));
    switch (key) {
      case 'sponsor':
        return r.nameAr;
      case 'status':
        return r.isLate ? 'متأخر' : r.isActive ? 'نشط' : 'غير نشط';
      case 'contact':
        return r.phone ?? '—';
      case 'active':
        return r.activeSponsorships === null ? '—' : String(r.activeSponsorships);
      case 'monthly':
        return m(r.monthlyCommitment);
      case 'thisMonth':
        return m(r.remainingThisMonth);
      case 'late':
        return m(r.lateEarlierMonths);
      case 'totalDue':
        return m(r.totalDue);
      case 'balance':
        return m(r.advance);
      case 'lastPayment':
        return r.lastPaymentDate ? formatDateOnly(r.lastPaymentDate) : '—';
      default:
        return '';
    }
  };
  protected typeLabel(t: string): string {
    return enumLabel('supplierType', t);
  }
  protected initials(name: string): string {
    return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w.charAt(0)).join(' ');
  }

  protected open(id: string): void {
    void this.router.navigate(['/sponsors', id], { queryParams: { returnUrl: this.router.url } });
  }

  // ─── «إضافة كافل» (M1 md, S4) ─────────────────────────────────────────────────────────────────────────────────────
  protected readonly dialogOpen = signal(false);
  protected onSaved(id: string): void {
    this.reloadTick.update((n) => n + 1);
    void this.router.navigate(['/sponsors', id]);
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
    openOnNewParam(() => this.canCreate(), () => true, () => this.dialogOpen.set(true));
  }
}
