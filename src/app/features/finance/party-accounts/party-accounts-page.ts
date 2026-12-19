import { Component, computed, effect, inject, signal } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { toSignal } from '@angular/core/rxjs-interop';
import { firstValueFrom, map } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { FacetQuery, PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import type { PartyAccountFacets, PartyAccountRow, PartyListParams, PartyType } from '@data/finance/models/party-account.model';
import { PartyAccountsApiService } from '@data/finance/party-accounts-api.service';
import { enumLabel } from '@util/enum-labels';
import { safeResource, safeRxResource } from '@util/safe-resource';
import { AmsSavedViews, normalizeViewQuery, viewFilters, type SavedView } from '@ui/saved-views/saved-views';
import { viewsKey } from '../shared/views-key';
import { AmsCard } from '@ui/card/card';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import { AmsFacetPanel } from '@ui/facet-panel/facet-panel';
import { facetCount, type FacetCounts, type FacetGroup, type FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsField } from '@ui/field/field';
import { AmsKpiRow, type KpiItem } from '@ui/kpi-row/kpi-row';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { forkJoin } from 'rxjs';
import { financeErrorMessage } from '../shared/finance-errors';
import { PartyAccountWindow } from './party-account-window';
import { PartyStatementWindow } from './party-statement-window';
import { partyStatusPill, partyTypePill } from './party-view';

const COLUMNS: readonly TableColumn[] = [
  { key: 'name', label: 'الطرف' },
  { key: 'type', label: 'النوع' },
  { key: 'balance', label: 'الرصيد', numeric: true },
  { key: 'waiting', label: 'بانتظار الترحيل', numeric: true },
  { key: 'last', label: 'آخر حركة' },
  { key: 'status', label: 'الحالة' },
  { key: 'next', label: '' },
];

/** FRD views: by type, and «لها حركات منتظرة». The query names the list's own params (`type`, `hasWaiting`). */
const VIEWS: readonly SavedView[] = [
  { id: 'all', label: 'كل الحسابات', query: '' },
  { id: 'sponsors', label: 'الكفلاء', query: 'type=Sponsor' },
  { id: 'families', label: 'الأسر', query: 'type=Family' },
  { id: 'association', label: 'الجمعية', query: 'type=Association' },
  { id: 'waiting', label: 'لها حركات منتظرة', query: 'hasWaiting=true' },
];

/**
 * PTY P6 «حسابات الكفلاء والمستفيدين» (tab `parties` of page `ftx`, guard Finance.Transactions.View OR
 * Beneficiaries.Sponsorships.View - the API's own gate, so never a 403). `GET /api/finance/party-accounts` (0-based
 * paging, `X-Total-Count`) + `/facets` (type, has waiting) in the «الفلاتر» window, `f.type` / `f.waiting` in the URL.
 * Every sponsor and family is listed (a party with no account yet shows at zero); the association row only with no
 * type or «الجمعية». Amounts are null for a reader without Finance.Transactions.View: shown as «—», never 0.
 * KPI tiles from the facets' `totals` (the API sums the list's own filtered set; null = «—» for a non-money reader).
 * `?open=<accountId>` opens the account window; `&view=statement` its statement (the sponsor and family cards link here).
 * FRD W5 (restyle): saved views by type and «لها حركات منتظرة» set the same facets; their counts are the `/facets`
 * `total` per view (never a second `GET /party-accounts`: the page makes exactly one list call). «كشف حساب» per row.
 */
@Component({
  selector: 'app-party-accounts-page',
  imports: [
    AmsCard, AmsDialog, AmsEmpty, AmsFacetChips, AmsFacetPanel, AmsField, AmsKpiRow, AmsPagedTable, AmsPill,
    AmsCellTemplateDirective, AmsSavedViews, PartyAccountWindow, PartyStatementWindow, RouterLink,
  ],
  templateUrl: './party-accounts-page.html',
  styleUrls: ['../shared/finance.scss', './party-accounts.scss'],
})
export class PartyAccountsPage {
  private readonly api = inject(PartyAccountsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly partyStatusPill = partyStatusPill;
  protected readonly partyTypePill = partyTypePill;
  protected readonly columns = COLUMNS;

  /** A money reader sees amounts (and the KPI tiles); anyone else gets nulls from the API. */
  protected readonly canMoney = computed(() => this.permissions.has(FinancePermissions.Transactions.View));

  // ─── the open account / statement (URL) ─────────────────────────────────────────────────────────────────────
  protected readonly drawer = drawerParam();
  private readonly view = toSignal(this.route.queryParamMap.pipe(map((q) => q.get('view'))), {
    initialValue: this.route.snapshot.queryParamMap.get('view'),
  });
  protected readonly accountId = computed(() => (this.view() === 'statement' ? null : this.drawer.id()));
  protected readonly statementId = computed(() => (this.view() === 'statement' ? this.drawer.id() : null));

  protected openStatement(id: string): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { open: id, view: 'statement' }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected closeWindows(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { open: null, view: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  // ─── filters (facets are single-choice: the API takes one type and one has-waiting value) ───────────────────
  protected readonly filtersOpen = signal(false);
  private readonly facetQuery = new FacetQuery();
  protected readonly selection = this.facetQuery.selection;
  protected readonly chosenCount = computed(() => facetCount(this.selection()));
  protected setSelection(next: FacetSelection): void {
    const out: Record<string, readonly string[]> = {};
    for (const [group, values] of Object.entries(next)) {
      const before = this.selection()[group] ?? [];
      const added = values.filter((v) => !before.includes(v));
      const pick = added.length ? added[added.length - 1] : values[values.length - 1];
      if (pick) out[group] = [pick];
    }
    this.facetQuery.set(out);
  }

  protected readonly groups: readonly FacetGroup[] = [
    { key: 'type', label: 'النوع', options: (['Sponsor', 'Family', 'Association'] as const).map((v) => ({ value: v, label: enumLabel('partyType', v) })) },
    { key: 'waiting', label: 'بانتظار الترحيل', options: [{ value: 'true', label: 'لها حركات بانتظار الترحيل' }, { value: 'false', label: 'بلا حركات منتظرة' }] },
  ];

  protected readonly searchText = signal('');
  private readonly search = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | null = null;
  protected onSearch(value: string): void {
    this.searchText.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.search.set(value.trim()), 300);
  }

  private readonly filter = computed<PartyListParams>(() => {
    const type = (this.selection()['type'] ?? [])[0] as PartyType | undefined;
    const waiting = (this.selection()['waiting'] ?? [])[0];
    return { type: type ?? null, search: this.search() || null, hasWaiting: waiting === undefined ? null : waiting === 'true' };
  });

  protected readonly paging = new PagingQuery(() => [this.filter()], { firstPage: 0, total: (): number => this.total() });

  protected readonly result = safeRxResource({
    params: () => ({ filter: this.filter(), page: this.paging.params() }),
    stream: ({ params }) =>
      forkJoin({
        list: this.api.list({ ...params.filter, page: Number(params.page['page']), pageSize: Number(params.page['pageSize']) }),
        facets: this.api.facets(params.filter),
      }),
  });
  protected readonly rows = computed<readonly PartyAccountRow[]>(() => this.result.value()?.list.items ?? []);
  protected readonly total = computed(() => this.result.value()?.list.totalCount ?? 0);
  private readonly facets = computed<PartyAccountFacets | null>(() => this.result.value()?.facets ?? null);
  protected readonly counts = computed<FacetCounts>(() => {
    const f = this.facets()?.facets ?? {};
    return { type: f['type'] ?? {}, waiting: f['hasWaiting'] ?? {} };
  });
  protected readonly listError = computed(() => {
    const e = this.result.error();
    return e ? financeErrorMessage(e, this.errorDisplay) : null;
  });

  // ─── KPI tiles: the API's totals for the same filters (close-out C), «—» when null ─────────────────────────
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const t = this.facets()?.totals ?? null;
    return [
      { key: 'sponsors', label: 'أرصدة الكفلاء', value: money(t?.sponsors ?? null) },
      { key: 'association', label: 'أموال الجمعية', value: money(t?.association ?? null) },
      { key: 'waiting', label: 'بانتظار الترحيل', value: money(t?.waiting ?? null) },
    ];
  });

  protected readonly rowId = (row: PartyAccountRow): string => `${row.partyType}:${row.partyId ?? 'association'}`;
  protected readonly cellText = (row: PartyAccountRow, key: string): string => {
    switch (key) {
      case 'number': return row.number ?? '—';
      case 'name': return row.nameAr;
      case 'balance': return money(row.balance);
      case 'waiting': return money(row.waiting);
      case 'last': return formatDateOnly(row.lastMovementOn);
      default: return '';
    }
  };

  /** A row with an account opens its window; a party with no account yet has nothing to open. */
  protected open(row: PartyAccountRow): void {
    if (row.id) this.drawer.open(row.id);
  }

  protected changed(): void {
    this.result.reload();
    this.viewCountsResource.reload();
  }

  // ─── FRD saved views ────────────────────────────────────────────────────────────────────────────────────────
  protected readonly views = VIEWS;
  protected readonly viewsStorage = computed(() => viewsKey(this.permissions.employeeId(), 'ftx', 'parties'));
  protected readonly currentQuery = computed(() => {
    const f = this.filter();
    return normalizeViewQuery(new URLSearchParams({ type: f.type ?? '', hasWaiting: f.hasWaiting === null || f.hasWaiting === undefined ? '' : String(f.hasWaiting) }).toString());
  });
  private readonly allViews = signal<readonly SavedView[]>(VIEWS);
  protected onViewsChanged(views: readonly SavedView[]): void {
    this.allViews.set(views);
  }
  protected pickView(query: string): void {
    const f = viewFilters(query);
    const out: Record<string, readonly string[]> = {};
    if (f['type']) out['type'] = [f['type']];
    if (f['hasWaiting']) out['waiting'] = [f['hasWaiting']];
    this.facetQuery.set(out);
  }
  /** One `/facets` call per view: its `total` is the list's count for that view (same scope, server-side). */
  private readonly viewCountsResource = safeResource({
    params: () => ({ views: this.allViews() }),
    loader: async ({ params }) => {
      const pairs = await Promise.all(
        params.views.map(async (v): Promise<readonly [string, number | null]> => {
          const f = viewFilters(v.query);
          const type = (['Sponsor', 'Family', 'Association'] as const).find((t) => t === f['type']) ?? null;
          const hasWaiting = f['hasWaiting'] === 'true' ? true : f['hasWaiting'] === 'false' ? false : null;
          try {
            return [v.id, (await firstValueFrom(this.api.facets({ type, hasWaiting, search: null }))).total];
          } catch {
            return [v.id, null];
          }
        }),
      );
      return Object.fromEntries(pairs) as Readonly<Record<string, number | null>>;
    },
  });
  protected readonly viewCounts = computed(() => this.viewCountsResource.value() ?? {});

  /** «تقارير الأطراف» → the party balances report (Finance.Reports.View, the report route's gate). */
  protected readonly canReports = computed(() => this.permissions.has(FinancePermissions.Reports.View));

  protected statementOf(row: PartyAccountRow, event: Event): void {
    event.stopPropagation();
    if (row.id) this.openStatement(row.id);
  }

  constructor() {
    effect(() => {
      // A stale `view=statement` without an account id leaves nothing to show.
      if (this.view() === 'statement' && !this.drawer.id()) this.closeWindows();
    });
  }

}
