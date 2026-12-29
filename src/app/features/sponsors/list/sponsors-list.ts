import { keepListState } from '@util/list-state';
import { Component, DestroyRef, computed, inject, signal, WritableSignal } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, debounceTime, filter, forkJoin, map, of, switchMap, tap } from 'rxjs';
import { money } from '@core/format/format';
import { FacetQuery, PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions, KitchenPermissions, SuppliersPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { TERMS } from '@core/terms/terms';
import { SponsorsApiService, type SponsorListItem } from '@data/sponsors/sponsors-api.service';
import { formatDateOnly } from '@util/date';
import { enumLabel } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsContactLinks } from '@ui/contact-links/contact-links';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import { AmsFacetPanel } from '@ui/facet-panel/facet-panel';
import { facetCount, type FacetCounts, type FacetGroup, type FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { useOpenParam } from '../engine/spn-open-param';
import { SponsorDialog } from '../form/sponsor-dialog';
import { sponsorStates } from '../sponsor-record';
import { SPONSOR_TYPES } from '../sponsor-types';
import { SponsorWindow } from '../window/sponsor-window';
import { safeRxResource } from '@util/safe-resource';

/** A filter's key in the address → the parameter of the list and of its counts (`SpnEndpoints.MapSponsors`; each takes values with commas). */
const GROUP_PARAM: Readonly<Record<string, string>> = { supplierType: 'types', active: 'active', money: 'money', kitchen: 'kitchen' };

/** The ready lists after «الكل»: one press, no filters window. Each is a filter of its own in the address (`f.<group>=<value>`). */
const READY = [
  { key: 'late', label: 'متأخرات', group: 'money', value: 'late' },
  { key: 'dueThisMonth', label: 'مطلوب هذا الشهر', group: 'money', value: 'dueThisMonth' },
  { key: 'advance', label: 'لهم رصيد', group: 'money', value: 'advance' },
  { key: 'kitchen', label: 'يرعون المطبخ', group: 'kitchen', value: 'yes' },
  { key: 'inactive', label: 'غير نشط', group: 'active', value: 'inactive' },
] as const;
type Ready = (typeof READY)[number];
type ReadyKey = 'all' | Ready['key'];
const isOnly = (selection: FacetSelection, x: Ready): boolean => selection[x.group]?.length === 1 && selection[x.group][0] === x.value;

/**
 * «الكفلاء» (association_docs#270): every supplier who is no vendor, from one read (`GET /api/spn/sponsors`), who owes most first
 * (the server's order). Ready lists with their counts over one table; every other filter is in «تصفية», one state in the address.
 * What is about money or the kitchen exists only for who the server sends it to (`sees`). A row opens the sponsor beside the list (`?open=`).
 */
@Component({
  selector: 'app-sponsors-list-page',
  imports: [
    AmsButton,
    AmsContactLinks,
    AmsFacetChips,
    AmsDialog,
    AmsFacetPanel,
    AmsListFrame,
    AmsPageFrame,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
    SponsorDialog,
    SponsorWindow,
  ],
  templateUrl: './sponsors-list.html',
  styleUrl: './sponsors-list.scss',
})
export class SponsorsListPage {
  protected readonly T = TERMS;
  private readonly api = inject(SponsorsApiService);
  private readonly permissions = inject(PermissionService);
  /** Whether the server sends this person a group: the same permissions as `CanSeeMoney` and `CanSeeKitchen` of its list. The one rule for
   * the ready lists, the filters, the columns, and what an address may ask. */
  private readonly sees = (group: string): boolean => {
    if (group === 'money') return this.permissions.has(BeneficiariesPermissions.Sponsorships.View);
    return group !== 'kitchen' || this.permissions.hasAny([KitchenPermissions.Meals.View, KitchenPermissions.Production.View]);
  };

  protected readonly filtersOpen = signal(false);
  protected readonly canCreate = computed(() => this.permissions.has(SuppliersPermissions.Suppliers.Create));

  private readonly facetQuery = new FacetQuery();
  /** What the address chooses, of what this person may see. */
  protected readonly selection = computed<FacetSelection>(() => Object.fromEntries(Object.entries(this.facetQuery.selection()).filter(([group]) => this.sees(group))));
  protected setSelection(next: FacetSelection): void {
    this.facetQuery.set(next);
  }

  // ─── the ready lists ──────────────────────────────────────────────────────────────────────────────────────────────
  /** The address does not say which of its filters is the ready list, and which came from «تصفية»: the one pressed last says it. */
  private readonly pressed = signal<string | null>(null);
  /** The one on: of those whose filter the address holds, the one pressed, else the first; with none, «الكل». */
  protected readonly ready = computed<ReadyKey>(() => {
    const on = READY.filter((x) => isOnly(this.selection(), x)).map((x) => x.key);
    if (!on.length || this.pressed() === 'all') return 'all';
    return on.find((key) => key === this.pressed()) ?? on[0];
  });
  /** The chosen filters without the ready list's own. */
  protected readonly ownSelection = computed<FacetSelection>(() => {
    const own: Record<string, readonly string[]> = { ...this.selection() };
    const group = READY.find((x) => x.key === this.ready())?.group;
    if (group) delete own[group];
    return own;
  });
  protected readonly filtersCount = computed(() => facetCount(this.ownSelection()));
  protected readonly chosenCount = computed(() => facetCount(this.selection()));
  /** One at a time, over the same filters: a list shows as many as its count said. It takes the place of a filter of its own group. */
  protected pickReady(key: string): void {
    const own = this.ownSelection();
    const list = READY.find((x) => x.key === key);
    this.pressed.set(key);
    this.setSelection(list ? { ...own, [list.group]: [list.value] } : own);
  }
  /** The chips change the filters only: the ready list stays. */
  protected setOwn(next: FacetSelection): void {
    const list = READY.find((x) => x.key === this.ready());
    this.setSelection(list ? { ...next, [list.group]: [list.value] } : next);
  }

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

  private params(selection: FacetSelection): Record<string, string> {
    const p: Record<string, string> = {};
    if (this.appliedSearch()) p['search'] = this.appliedSearch();
    for (const [group, values] of Object.entries(selection)) {
      const key = GROUP_PARAM[group];
      if (key && values.length) p[key] = values.join(',');
    }
    return p;
  }
  private readonly filterParams = computed(() => this.params(this.selection()));
  protected readonly paging = new PagingQuery(() => this.filterParams(), { firstPage: 0, total: (): number => this.total(), fit: true });

  // M3: the list and the ready lists' counts together, 250 ms after the last change, a stale pair cancelled.
  private readonly reloadTick = signal(0);
  protected readonly loading = signal(true);
  private readonly request = computed(() => ({ filters: this.filterParams(), page: this.paging.params(), ready: this.paging.sizeReady(), base: this.params(this.ownSelection()), tick: this.reloadTick() }));
  private readonly result = toSignal(
    toObservable(this.request).pipe(
      filter((r) => r.ready),
      debounceTime(250),
      tap(() => this.loading.set(true)),
      switchMap((r) =>
        forkJoin({ list: this.api.page({ ...r.filters, ...r.page }), counts: this.api.facets(r.base) }).pipe(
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
  protected readonly emptyText = computed(() => {
    if (this.filtersCount() || this.searchText().trim()) return 'لا نتائج لهذه الفلاتر.';
    return this.ready() === 'all' ? 'لا يوجد كفلاء بعد.' : 'لا يوجد كفلاء في هذه القائمة.';
  });
  protected reload(): void {
    this.reloadTick.update((n) => n + 1);
  }
  /** «تصفية» counts with every filter, and only while it is open. */
  private readonly filterFacets = safeRxResource({ params: () => (this.filtersOpen() ? this.filterParams() : undefined), stream: ({ params }) => this.api.facets(params) });
  protected readonly counts = computed<FacetCounts>(() => (this.filterFacets.hasValue() ? this.filterFacets.value().facets : {}));

  protected readonly groups = computed<readonly FacetGroup[]>(() => [
    { key: 'supplierType', label: 'نوع الكفيل', options: SPONSOR_TYPES.map((t) => ({ value: t, label: enumLabel('supplierType', t) })) },
    { key: 'active', label: 'الحالة', options: [{ value: 'active', label: 'نشط' }, { value: 'inactive', label: 'غير نشط' }] },
    { key: 'money', label: 'المستحقات', options: [{ value: 'late', label: 'متأخرات' }, { value: 'dueThisMonth', label: 'مطلوب هذا الشهر' }, { value: 'advance', label: 'لهم رصيد' }] },
    { key: 'kitchen', label: 'رعاية المطبخ', options: [{ value: 'yes', label: 'يرعى المطبخ' }] },
  ].filter((g) => this.sees(g.key)));

  /** Each count is what the list would show: the other filters with it, the chosen ready list without it. */
  protected readonly readyLists = computed<readonly ReadyList[]>(() => {
    const counts = this.result()?.counts ?? null;
    const facets: FacetCounts = counts?.facets ?? {};
    return [
      { key: 'all', label: 'الكل', on: this.ready() === 'all', count: counts?.total ?? null },
      ...READY.filter((x) => this.sees(x.group)).map((x) => ({ key: x.key, label: x.label, on: this.ready() === x.key, count: facets[x.group] ? (facets[x.group][x.value] ?? 0) : null })),
    ];
  });

  protected readonly columns = computed<readonly TableColumn[]>(() => [
    { key: 'sponsor', label: 'الكفيل', stackRole: 'main' },
    { key: 'status', label: 'الحالة', stackRole: 'end' },
    ...(this.sees('money')
      ? ([
          { key: 'monthly', label: 'الالتزام الشهري', numeric: true, drops: 2 },
          { key: 'totalDue', label: 'المستحق الآن', numeric: true },
          { key: 'balance', label: 'الرصيد', numeric: true, drops: 1 },
          { key: 'lastPayment', label: 'آخر دفعة', drops: 3 },
        ] satisfies TableColumn[])
      : []),
    // A row's buttons stand in its last column.
    { key: 'contact', label: 'التواصل', stackRole: 'action' },
  ]);
  protected readonly rowId = (r: SponsorListItem) => r.id;
  protected readonly cellText = (r: SponsorListItem, key: string): string => {
    switch (key) {
      case 'sponsor':
        return r.nameAr;
      case 'status':
        return sponsorStates(r)[0].label;
      case 'contact':
        return r.phone ?? '—';
      case 'monthly':
        return money(r.monthlyCommitment);
      case 'totalDue':
        return money(r.totalDue);
      case 'balance':
        return money(r.advance);
      case 'lastPayment':
        return r.lastPaymentDate ? formatDateOnly(r.lastPaymentDate) : '—';
      default:
        return '';
    }
  };
  protected typeLabel(t: string): string {
    return enumLabel('supplierType', t);
  }

  /** The sponsor beside the list (`?open=`). */
  protected readonly open = useOpenParam();
  protected readonly openRow = computed(() => this.items().find((r) => r.id === this.open.id()) ?? null);
  /** One pill has the room: that they owe comes before that they are stopped, which the window says too. */
  protected readonly state = (s: SponsorListItem) => sponsorStates(s)[0];

  // ─── «كفيل جديد» ─────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly dialogOpen = signal(false);
  protected onSaved(id: string): void {
    this.reload();
    this.open.show(id);
  }

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
    openOnNewParam(() => this.canCreate(), () => true, () => this.dialogOpen.set(true));
  }
}
