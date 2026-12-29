import { inject, Type } from '@angular/core';
import { CanMatchFn, Route, Router, UrlMatcher } from '@angular/router';
import { permissionGuard } from '@core/permissions/permission.guard';
import { PermissionService } from '@core/permissions/permission.service';
import { leaveGuard } from '@core/router/leave-guard';
import type { Permission } from '@core/permissions/permissions';
import { DetailPage, DetailRouteData } from '@layout/detail/detail-page';
import { HubPage, HubRouteData, HubSideEntry, HubSideLink } from '@layout/hub/hub-page';
import { IA_GROUPS, IA_PAGES, IaPage, pageAllowed, tabAnyOf } from '@core/nav/ia';
import { RECORD_PAGES, recordPageAnyOf, RecordPageKind } from '@core/nav/record-pages';
import { AMS_WINDOW_PLACEMENT } from '@ui/overlay/window-placement';
import { runInItsLine } from '@features/kitchen/lines/run-address';
import type { KitchenReportGroup } from '@features/kitchen/reports/report-registry';
import { KITCHEN_PO_PAGE_READ } from '@features/kitchen-store/po-page';

type Loader = () => Promise<Type<unknown>>;

/** R2W0: a rev. 2 tab not built yet. */

/**
 * D1 (design v2): which of today's screens each tab of the new IA hosts (docs/DESIGN-V2-PLAN.md §1.2). App-root, so it
 * may reach every feature (the boundary rule); `layout/hub/hub-page.ts` stays feature-agnostic and only receives
 * these loaders through route data. Every screen of the old router appears here once — nothing is dropped (D-4).
 */
const BEN_SETTINGS = () =>
  import('@features/beneficiaries/settings/beneficiary-settings-page').then(
    (m) => m.BeneficiarySettingsPage,
  );

/** BRD: the settings page's search - by a list's name, or by a value inside it (read when the box is first used). */
const BEN_SETTINGS_SEARCH: HubRouteData['sideSearch'] = {
  placeholder: 'ابحث في الإعدادات',
  keywords: () => import('@features/beneficiaries/settings/settings-keywords').then((m) => m.settingsKeywords),
};
/** The same search over the inventory's setup (association_docs#247). */
const INV_SETUP_SEARCH: HubRouteData['sideSearch'] = {
  placeholder: 'ابحث في الإعدادات',
  keywords: () => import('@features/inventory/settings/setup-keywords').then((m) => m.setupKeywords),
};

/** INV3-W2: the five documents' tabs share one list (it reads the tab). */
const DOCUMENTS_LIST: Loader = () =>
  import('@features/inventory/documents/list/documents-list').then((m) => m.DocumentsListPage);

/** «الصلاحيات الخاصة» of an employee: what was given to or denied them alone, a tab of their window and of their page. */
const EMPLOYEE_OVERRIDES: Loader = () =>
  import('@features/permissions/exceptions/employee-exceptions').then((m) => m.EmployeeExceptions);

/** «كل ما يستطيع فعله» of an employee, which opens from that tab and from «الدخول والأدوار». */
const EMPLOYEE_EVERYTHING: Loader = () =>
  import('@features/permissions/everything/employee-everything').then((m) => m.EmployeeEverything);

/** The line of «الدخول والأدوار» that opens it. */
const EMPLOYEE_REACH: Loader = () =>
  import('@features/permissions/everything/employee-reach').then((m) => m.EmployeeReach);

/** The notice of the exceptions that end soon, above «الموظفون». */
const EXPIRING_EXCEPTIONS: Loader = () =>
  import('@features/permissions/exceptions/expiring-exceptions').then((m) => m.ExpiringExceptions);

const LOADERS: Readonly<Record<string, Readonly<Record<string, Loader>>>> = {
  // HR
  emps: {
    list: () => import('@features/employees/list/employees-list').then((m) => m.EmployeesListPage),
  },
  org: {
    departments: () =>
      import('@features/departments/page/departments-page').then((m) => m.DepartmentsPage),
  },
  roles: { roles: () => import('@features/roles/list/roles-list').then((m) => m.RolesListPage) },

  // Inventory
  invov: {
    overview: () =>
      import('@features/inventory/dashboard/inventory-dashboard-page').then(
        (m) => m.InventoryDashboardPage,
      ),
  },
  // INV3-W2: the five documents - one list, the tab picks the type (a document is its own page, `detailRoutes()`).
  docs: {
    all: DOCUMENTS_LIST,
    ob: DOCUMENTS_LIST,
    pr: DOCUMENTS_LIST,
    si: DOCUMENTS_LIST,
    st: DOCUMENTS_LIST,
    sa: DOCUMENTS_LIST,
  },
  invpo: {
    'purchase-orders': () =>
      import('@features/kitchen-store/purchase-orders-page').then((m) => m.PurchaseOrdersPage),
  },
  lend: {
    dash: () =>
      import('@features/inventory/lending/now-tab').then((m) => m.LendingNowTab),
    lendings: () =>
      import('@features/inventory/lending/lendings-tab').then((m) => m.LendingLendingsTab),
    units: () => import('@features/inventory/lending/units-tab').then((m) => m.LendingUnitsTab),
    retirement: () =>
      import('@features/inventory/lending/retirement-tab').then((m) => m.LendingRetirementTab),
  },
  items: {
    items: () => import('@features/inventory/items/list/items-list').then((m) => m.ItemsListPage),
  },
  // «الإعدادات» of the inventory: the existing setup screens, a section each.
  invsetup: {
    warehouses: () =>
      import('@features/inventory/warehouses/list/warehouses-list').then((m) => m.WarehousesListPage),
    categories: () =>
      import('@features/inventory/warehouses/categories/warehouse-categories-tab').then((m) => m.WarehouseCategoriesTab),
    groups: () => import('@features/inventory/items/groups/groups-tab').then((m) => m.ItemGroupsTab),
    attributes: () =>
      import('@features/inventory/items/attributes/attributes-tab').then((m) => m.ItemAttributesTab),
    uoms: () => import('@features/inventory/items/uoms/uoms-tab').then((m) => m.UomsTab),
    'supplier-types': () => import('@features/suppliers/types/supplier-types-tab').then((m) => m.SupplierTypesTab),
    settings: () =>
      import('@features/inventory/settings/inventory-settings-page').then((m) => m.InventorySettingsPage),
  },

  // Beneficiaries & suppliers
  bens: {
    list: () =>
      import('@features/beneficiaries/list/beneficiaries-list').then(
        (m) => m.BeneficiariesListPage,
      ),
  },
  bneeds: {
    board: () => import('@features/beneficiaries/needs/needs-board').then((m) => m.NeedsBoardPage),
  },
  // SPN: the sponsorship engine - one body per tab, every record in a floating window.
  // Three tabs («المطلوب الآن», «كل الكفالات», «التقارير»); the rest are their sub-screens (`IaTab.under`).
  spn: {
    now: () => import('@features/sponsors/engine/spn-now-tab').then((m) => m.SpnNowTab),
    dashboard: () => import('@features/sponsors/engine/spn-dashboard').then((m) => m.SpnDashboardTab),
    needs: () => import('@features/sponsors/engine/needs/spn-needs-tab').then((m) => m.SpnNeedsTab),
    sponsorships: () =>
      import('@features/sponsors/engine/sponsorships/spn-sponsorships-tab').then((m) => m.SpnSponsorshipsTab),
    due: () => import('@features/sponsors/engine/orders/spn-due-tab').then((m) => m.SpnDueTab),
    orders: () => import('@features/sponsors/engine/orders/spn-orders-tab').then((m) => m.SpnOrdersTab),
    payments: () => import('@features/sponsors/engine/payments/spn-payments-tab').then((m) => m.SpnPaymentsTab),
    reports: () => import('@features/sponsors/engine/reports/spn-reports-tab').then((m) => m.SpnReportsTab),
    settings: () => import('@features/sponsors/engine/settings/spn-settings-tab').then((m) => m.SpnSettingsTab),
  },
  sponsors: {
    list: () => import('@features/sponsors/list/sponsors-list').then((m) => m.SponsorsListPage),
  },
  // RD2 (A4): one body for every list section - it reads the section from the path. «فترات الكفالة» is the engine's.
  bset: {
    periods: () => import('@features/sponsors/engine/settings/spn-duration-types').then((m) => m.SpnDurationTypes),
    ...Object.fromEntries(
    [
      'gov',
      'centers',
      'villages',
      'ct',
      'prio',
      'is',
      'social',
      'edu',
      'work',
      'health',
      'inc',
      'exp',
      'tree',
      'doc',
    ].map((id) => [id, BEN_SETTINGS]),
    ),
  },
  sups: {
    list: () => import('@features/suppliers/list/suppliers-list').then((m) => m.SuppliersListPage),
  },

  // Kitchen (association_docs#88): five pages holding the screens from before; the redesign replaces them one at a time.
  ktoday: {
    now: () => import('@features/kitchen/home/kitchen-home-page').then((m) => m.KitchenHomePage),
  },
  kprod: {
    lines: () => import('@features/kitchen/lines/production-lines-list').then((m) => m.ProductionLinesList),
    meals: () => import('@features/kitchen/masters/meals-list').then((m) => m.MealsList),
  },
  ksupply: {
    store: () => import('@features/kitchen/store/kitchen-store-tab').then((m) => m.KitchenStoreTab),
    'material-requests': () => import('@features/kitchen/supply/requests-and-transfers-tab').then((m) => m.RequestsAndTransfersTab),
    'purchase-orders': () => import('@features/kitchen-store/kitchen-orders-page').then((m) => m.KitchenOrdersPage),
    returns: () => import('@features/kitchen/store/material-out-list').then((m) => m.MaterialOutList),
  },
  kmeals: {
    batches: () => import('@features/kitchen/meals-out/meal-batches-list').then((m) => m.MealBatchesList),
    distributions: () => import('@features/kitchen/meals-out/meal-distributions-list').then((m) => m.MealDistributionsList),
    waste: () => import('@features/kitchen/meals-out/meal-waste-list').then((m) => m.MealWasteList),
  },
  ksetup: {
    categories: () => import('@features/kitchen/masters/meal-categories-tab').then((m) => m.MealCategoriesTab),
    'production-settings': () =>
      import('@features/kitchen/settings/warehouses-and-defaults').then((m) => m.WarehousesAndDefaults),
    log: () => import('@features/kitchen/deletion/deletion-log-page').then((m) => m.DeletionLogPage),
  },

  // Finance
  fov: {
    overview: () =>
      import('@features/finance/dashboard/finance-dashboard-page').then(
        (m) => m.FinanceDashboardPage,
      ),
  },
  ftx: {
    register: () =>
      import('@features/finance/transactions/transactions-page').then((m) => m.TransactionsPage),
  },
  // Finance rev. 2 (R2W0–R2W8, R2W-FU)
  floan: {
    dashboard: () =>
      import('@features/finance/loans/now/loans-now-page').then((m) => m.LoansNowPage),
    loans: () => import('@features/finance/loans/list/loans-list').then((m) => m.LoansListPage),
    collections: () =>
      import('@features/finance/loans/collections/loan-collections').then(
        (m) => m.LoanCollectionsPage,
      ),
  },
  // RAP (2026-12): the fasset and fpay loaders left with fixed assets and payroll posting.
  facc: {
    accounts: () =>
      import('@features/finance/accounts/accounts-list').then((m) => m.AccountsListPage),
    reconciliations: () =>
      import('@features/finance/reconciliations/reconciliations-page').then(
        (m) => m.ReconciliationsPage,
      ),
  },

  // The funds: a page of their own (/finance/funds).
  ffund: {
    funds: () => import('@features/finance/funds/funds-list').then((m) => m.FundsListPage),
  },
  // «إعدادات الحسابات» (/finance/settings): the categories, the loan setup and the finance settings.
  fset: {
    categories: () =>
      import('@features/finance/categories/categories-list').then((m) => m.CategoriesListPage),
    'loan-types': () => import('@features/finance/loans/setup/loan-types-section').then((m) => m.LoanTypesSection),
    projects: () => import('@features/finance/loans/setup/loan-projects-section').then((m) => m.LoanProjectsSection),
    centers: () => import('@features/finance/loans/setup/loan-places-section').then((m) => m.LoanPlacesSection),
    settings: () =>
      import('@features/finance/settings/finance-settings-page').then((m) => m.FinanceSettingsPage),
  },

  // Reports & settings hubs
  reports: {
    inventory: () =>
      import('@features/inventory/reports/reports-page').then((m) => m.InventoryReportsPage),
    kitchen: () =>
      import('@features/kitchen/reports/kitchen-reports-page').then((m) => m.KitchenReportsPage),
    finance: () =>
      import('@features/finance/reports/finance-reports-page').then((m) => m.FinanceReportsPage),
  },
  settings: {
    letterhead: () =>
      import('@features/organization/letterhead-settings-page').then((m) => m.LetterheadSettingsPage),
    'password-policy': () =>
      import('@features/identity/password-policy/password-policy-page').then((m) => m.PasswordPolicyPage),
    audit: () => import('@features/identity/audit-log/audit-log-page').then((m) => m.AuditLogPage),
    modules: () => import('@features/settings/module-settings-page').then((m) => m.ModuleSettingsPage),
  },
};

/** A registry as the hub lists it: by its groups, in their declared order (a stable sort keeps the registry order inside
 * one). */
const entries = <G extends string>(
  list: readonly {
    key: string;
    label: string;
    description: string;
    permission?: string | readonly string[];
    group: G;
  }[],
  groups: readonly G[],
): readonly HubSideEntry[] =>
  [...list]
    .sort((a, b) => groups.indexOf(a.group) - groups.indexOf(b.group))
    .map((r) => ({
      key: r.key,
      label: r.label,
      description: r.description,
      group: r.group,
      ...(r.permission ? { anyOf: [r.permission].flat() } : {}),
    }));

/** D2 (artboard Reports): the hub's report list reads the three registries unchanged (lazily — only when the hub opens);
 * UIA-R: with each report's description and group for the catalog's cards. */
const REPORT_ENTRIES: Readonly<Record<string, () => Promise<readonly HubSideEntry[]>>> = {
  inventory: () =>
    import('@features/inventory/reports/report-registry').then((m) =>
      entries(m.INVENTORY_REPORTS.map((r) => ({ ...r, permission: m.inventoryReportReaders(r) })), m.INVENTORY_REPORT_GROUPS),
    ),
  kitchen: () =>
    import('@features/kitchen/reports/report-registry').then((m) => entries(m.KITCHEN_REPORTS, m.KITCHEN_REPORT_GROUPS)),
  finance: () =>
    import('@features/finance/reports/finance-report-registry').then((m) => entries(m.FINANCE_REPORTS, m.FINANCE_REPORT_GROUPS)),
};

/**
 * D-4 (R1 / R2): the per-document report pages are listed under «المطبخ» and open the list their report is launched
 * from (each report needs its order / plan / season) — shown with `Kitchen.Reports.View` (their route guard) and the
 * list's own permission.
 */
const REPORT_LINKS: Readonly<Record<string, readonly HubSideLink[]>> = {
  kitchen: [
    {
      id: 'line-card',
      label: 'بطاقة بند الإنتاج',
      hint: 'من «الإنتاج»: افتح البند لترى بطاقته',
      group: 'الإنتاج' satisfies KitchenReportGroup,
      path: '/kitchen/production',
      query: { tab: 'lines' },
      anyOf: tabAnyOf('kprod', 'lines'),
      allOf: ['Kitchen.Reports.View'],
    },
  ],
};

/** One Shell child route per IA page (Home excluded): the page shell is guarded by the union of its tabs (N3). */
/** The pages whose forms, confirmations and reasons open in the side window, never centred: BRD, then the kitchen
 * (association_docs#88), then the finance pages, then «الموظفون» and «الأدوار والصلاحيات» («الأقسام» stays centred, the
 * owner's word), then the inventory with its suppliers (association_docs#234). */
const SIDE_WINDOW_PAGES: ReadonlySet<string> = new Set([
  ...['bens', 'bneeds', 'spn', 'sponsors', 'bset'],
  ...['ktoday', 'kprod', 'ksupply', 'kmeals', 'ksetup'],
  ...['fov', 'ftx', 'facc', 'ffund', 'floan', 'fset'],
  ...['emps', 'roles'],
  ...['invov', 'docs', 'invpo', 'lend', 'items', 'sups', 'invsetup'],
]);
const SIDE_WINDOWS = [{ provide: AMS_WINDOW_PLACEMENT, useValue: 'side' as const }];
/** The pages whose sections hold typed values: another section (the query) or another page asks first (`HubPage.mayLeave`).
 * «الموظفون» asks when one's own new password is on screen. */
const ASKS_BEFORE_LEAVING: ReadonlySet<string> = new Set(['settings', 'ksetup', 'fset', 'emps', 'invsetup']);

export function hubRoutes(): Route[] {
  const routes: Route[] = [];
  for (const group of IA_GROUPS) {
    for (const page of group.pages) {
      routes.push(hubRoute(page));
      if (page.tabFromPath) routes.push(hubRouteAt(page, `${page.path.slice(1)}/:section`));
    }
  }
  return routes;
}

function hubRoute(page: IaPage): Route {
  return hubRouteAt(page, page.path.slice(1));
}

/** A page opens for who may open one of its tabs. Its bare address, which names no tab and no record, leads who may open none to the page
 * that left it (`IaPage.leftFor`), with its filters. */
function pageGuard(page: IaPage, union: readonly Permission[]): CanMatchFn {
  const guard = permissionGuard(union);
  const left = IA_PAGES.find((p) => p.id === page.leftFor);
  if (!left) return guard;
  return (...args) => {
    const router = inject(Router);
    const permissions = inject(PermissionService);
    const query = router.currentNavigation()?.extractedUrl.queryParams ?? {};
    const moved = !(page.tabParam in query) && !('open' in query) && !permissions.hasAny(union) && pageAllowed(left, (p) => permissions.has(p));
    return moved ? router.createUrlTree([left.path], { queryParams: query }) : guard(...args);
  };
}

/** RD2 (A4): a `tabFromPath` page also answers at `<path>/:section`. */
function hubRouteAt(page: IaPage, path: string): Route {
  const loaders = LOADERS[page.id];
  const union = [...new Set(page.tabs.flatMap((t) => t.anyOf))] as Permission[];
  const context = page.tabs.find((t) => t.context)?.context;
  const side =
    page.id === 'reports'
      ? { sideEntries: REPORT_ENTRIES, sideParam: 'r', sideLinks: REPORT_LINKS }
      : page.id === 'bset'
        ? { sideSearch: BEN_SETTINGS_SEARCH }
        : page.id === 'invsetup'
          ? { sideSearch: INV_SETUP_SEARCH }
          : page.id === 'emps'
            ? { overrides: EMPLOYEE_OVERRIDES, everything: EMPLOYEE_EVERYTHING, reach: EMPLOYEE_REACH, expiring: EXPIRING_EXCEPTIONS }
            : {};
  const data: HubRouteData & { context?: string } = {
    pageId: page.id,
    loaders,
    ...side,
    ...(context ? { context } : {}),
  };
  return {
    path,
    pathMatch: 'full',
    canMatch: [pageGuard(page, union)],
    component: HubPage,
    ...(SIDE_WINDOW_PAGES.has(page.id) ? { providers: SIDE_WINDOWS } : {}),
    ...(ASKS_BEFORE_LEAVING.has(page.id) ? { canDeactivate: [leaveGuard], runGuardsAndResolvers: 'paramsOrQueryParamsChange' as const } : {}),
    data,
  };
}

/** The IA tab ids that have no screen here — must stay empty (checked by `legacy-routes.spec.ts`). */
export function missingLoaders(): string[] {
  const missing: string[] = [];
  for (const group of IA_GROUPS) {
    for (const page of group.pages) {
      for (const t of page.tabs) if (!LOADERS[page.id]?.[t.id]) missing.push(`${page.id}.${t.id}`);
    }
  }
  return missing;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** `<prefix>/<guid>` only — so an old `<prefix>/<word>` URL never lands on a detail page (the redirects own those).
 * RD2: with `withTab`, `<prefix>/<guid>/<tab>` too (the household page's tabs are path segments). */
function idMatcher(prefix: string, withTab = false): UrlMatcher {
  const parts = prefix.split('/');
  return (segments) => {
    const extra = segments.length - parts.length;
    if (
      !(extra === 1 || (withTab && extra === 2)) ||
      !parts.every((p, i) => segments[i].path === p) ||
      !GUID.test(segments[parts.length].path)
    ) {
      return null;
    }
    const posParams: Record<string, (typeof segments)[number]> = { id: segments[parts.length] };
    if (extra === 2) posParams['tab'] = segments[parts.length + 1];
    return { consumed: segments, posParams };
  };
}

/** INV3-W2: who may open a document (any type's View - the page answers «غير موجود أو خارج صلاحياتك» for a type the
 * caller can't view, AF-1) and start one (any type's Create - the page checks the asked type). */
const DOCUMENT_READ: readonly Permission[] = [
  'Inventory.StockEntries.View',
  'Inventory.StockCounts.View',
  'Inventory.OpeningBalances.View',
];
const DOCUMENT_WRITE: readonly Permission[] = [
  'Inventory.StockEntries.Create',
  'Inventory.StockCounts.Create',
  'Inventory.OpeningBalances.Create',
];
const PO_DRAWER = () =>
  import('@features/kitchen-store/drawers/purchase-order-drawer').then((m) => m.PurchaseOrderDrawer);
const FUND_MISSING = 'غير موجود أو خارج صناديقك.';
const ITEM_PAGE = () => import('@features/inventory/items/page/item-page').then((m) => m.ItemPage);
const DOCUMENT_PAGE = () =>
  import('@features/inventory/documents/page/document-page').then((m) => m.DocumentPage);
const DOCUMENT_DRAFT = () =>
  import('@features/inventory/documents/draft/draft-page').then((m) => m.DraftPage);

/** A `<prefix>/<guid>` detail page over `layout/detail/detail-page.ts`, guarded by its list tab's permissions — or by
 * `data.anyOf` when the page needs a narrower guard than its list (SFW: the kitchen PO page). */
function detail(prefix: string, data: DetailRouteData): Route {
  const [pageId, tabId] = [data.pageId, data.tabId];
  const guard = data.anyOf ?? tabAnyOf(pageId, tabId);
  return {
    matcher: idMatcher(prefix),
    canMatch: [permissionGuard(guard)],
    component: DetailPage,
    data,
  };
}

/** SFW-FIX-4: a record's page from `RECORD_PAGES` - its prefix and its list tab (the guard) come from the same entry
 * its window's «فتح كصفحة» reads (`recordPageLink`), so the two never drift. */
function record(kind: RecordPageKind, data: Omit<DetailRouteData, 'pageId' | 'tabId'>): Route {
  const page = RECORD_PAGES[kind];
  return detail(page.prefix, { ...data, pageId: page.pageId, tabId: page.tabId });
}

/**
 * D3–D7 (design v2): the detail pages — each renders one of today's drawers as a page (`AMS_DRAWER_PAGE`), guarded like
 * that drawer's list. The list's `?open=` deep links keep opening the drawer itself.
 */
export function detailRoutes(): Route[] {
  return [
    {
      matcher: idMatcher('employees'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard('HR.Employees.View')],
      canDeactivate: [leaveGuard],
      loadComponent: () =>
        import('@features/employees/profile/employee-profile-page').then(
          (m) => m.EmployeeProfilePage,
        ),
      data: { overrides: EMPLOYEE_OVERRIDES, everything: EMPLOYEE_EVERYTHING, reach: EMPLOYEE_REACH },
    },
    {
      matcher: idMatcher('roles'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard('Identity.Roles.View')],
      canDeactivate: [leaveGuard],
      loadComponent: () => import('@features/roles/page/role-page').then((m) => m.RolePage),
    },
    // RD2 (redesign v2, P10): the household's page is /beneficiaries/<guid>[/<tab>]; an old /families/<guid> link lands
    // there (the query - `section`, `returnUrl` - is kept).
    { path: 'families/:id', redirectTo: 'beneficiaries/:id', pathMatch: 'full' },
    // BRD: the confirmation of many needs as a page (its window's «فتح كصفحة»), /beneficiaries/needs/execute?ids=….
    {
      path: 'beneficiaries/needs/execute',
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard(['Inventory.Beneficiaries.View', 'Beneficiaries.Needs.ViewMoney'])],
      loadComponent: () => import('@features/beneficiaries/needs/need-press-page').then((m) => m.NeedPressPage),
    },
    // BRD: a new family as a page (its short window's «فتح كصفحة»), /beneficiaries/new, guarded like the button.
    {
      path: 'beneficiaries/new',
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard('Inventory.Beneficiaries.Create')],
      canDeactivate: [leaveGuard],
      loadComponent: () => import('@features/beneficiaries/create/family-create-page').then((m) => m.FamilyCreatePage),
    },
    // NWF N5: a need's full page (the window's «فتح كصفحة كاملة»), /beneficiaries/needs/<guid>.
    {
      matcher: idMatcher('beneficiaries/needs'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard(['Inventory.Beneficiaries.View', 'Beneficiaries.Needs.ViewMoney'])],
      loadComponent: () => import('@features/beneficiaries/needs/need-page').then((m) => m.NeedPage),
    },
    {
      matcher: idMatcher('beneficiaries', true),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard('Inventory.Beneficiaries.View')],
      loadComponent: () =>
        import('@features/beneficiaries/profile/beneficiary-profile-page').then(
          (m) => m.BeneficiaryProfilePage,
        ),
    },
    // RD2 (R6.2): a sponsor's page, /sponsors/<guid>[/<tab>].
    {
      matcher: idMatcher('sponsors', true),
      providers: SIDE_WINDOWS,
      // SPN: the API's own gate - Suppliers.View OR Beneficiaries.Sponsorships.View.
      canMatch: [permissionGuard(['Inventory.Suppliers.View', 'Beneficiaries.Sponsorships.View'])],
      loadComponent: () =>
        import('@features/sponsors/profile/sponsor-profile-page').then((m) => m.SponsorProfilePage),
    },
    // BRD: a sponsorship's page (its window's «فتح كصفحة»), /sponsorships/<guid>, guarded like the sponsorships list.
    {
      matcher: idMatcher('sponsorships'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard(['Beneficiaries.Sponsorships.View'])],
      loadComponent: () =>
        import('@features/sponsors/engine/sponsorships/spn-sponsorship-page').then((m) => m.SpnSponsorshipPage),
    },
    // KW0 (KITCHEN-V2-WEB-PLAN §1): the kitchen detail pages - each a page component reading `paramMap 'id'`.
    {
      matcher: idMatcher('kitchen/lines'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard(['Kitchen.Production.View'])],
      loadComponent: () => import('@features/kitchen/lines/production-line-page').then((m) => m.ProductionLinePage),
    },
    { matcher: idMatcher('kitchen/runs'), canMatch: [permissionGuard(['Kitchen.Production.View'])], canActivate: [runInItsLine], children: [] },
    {
      matcher: idMatcher('kitchen/masters/meals'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard(['Kitchen.Meals.View'])],
      canDeactivate: [leaveGuard],
      loadComponent: () => import('@features/kitchen/masters/meal-page').then((m) => m.MealPage),
    },
    {
      matcher: idMatcher('kitchen/recipe-versions'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard(['Kitchen.Meals.View'])],
      loadComponent: () => import('@features/kitchen/masters/recipe-version-page').then((m) => m.RecipeVersionPage),
    },
    {
      matcher: idMatcher('kitchen/meal-batches'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard(['Kitchen.Stock.View'])],
      loadComponent: () => import('@features/kitchen/meals-out/meal-batch-page').then((m) => m.MealBatchPage),
    },
    {
      matcher: idMatcher('kitchen/meal-distributions'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard(['Kitchen.MealDistributions.View'])],
      loadComponent: () => import('@features/kitchen/meals-out/meal-distribution-page').then((m) => m.MealDistributionPage),
    },
    // R2W2 (G5-B): the loan page — `LoanDrawer` inline (R3: the loan fund is FundAccess-scoped, a 404 reads «… صناديقك»).
    {
      ...detail('finance/loans', {
        title: 'قرض حسن',
        frame: true,
        pageId: 'floan',
        tabId: 'loans',
        read: (id) => `/api/finance/loans/${id}`,
        numberKey: 'loan.number',
        idInput: 'loanId',
        missingText: 'غير موجود أو خارج صناديقك.',
        drawer: () => import('@features/finance/loans/drawer/loan-drawer').then((m) => m.LoanDrawer),
      }),
      providers: SIDE_WINDOWS,
    },
    // SFW (side floating window): full size is the record's page — the pages «فتح كصفحة» opens, each under its list's
    // module path and guarded like that list (R2). The PO has one page per side (each side's drawer opens its own).
    {
      ...record('poInventory', {
        title: 'أمر شراء',
        frame: true,
        read: (id) => `/api/inventory/purchase-orders/${id}`,
        numberKey: 'number',
        idInput: 'poId',
        inputs: { open: true, side: 'inventory' },
        drawer: PO_DRAWER,
      }),
      providers: SIDE_WINDOWS,
    },
    {
      ...detail('kitchen/supply/purchase-orders', {
        title: 'أمر شراء',
        frame: true,
        pageId: 'ksupply',
        tabId: 'purchase-orders',
        // The kitchen tab also opens with Kitchen.Store.View, which the PO read refuses - so the page has its own guard.
        anyOf: KITCHEN_PO_PAGE_READ,
        read: (id) => `/api/inventory/purchase-orders/${id}`,
        numberKey: 'number',
        idInput: 'poId',
        inputs: { open: true, side: 'kitchen' },
        drawer: PO_DRAWER,
      }),
      providers: SIDE_WINDOWS,
    },
    // association_docs#246: a supplier's page, /suppliers/<guid>, guarded like the suppliers list.
    {
      matcher: idMatcher(RECORD_PAGES.supplier.prefix),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard([...recordPageAnyOf('supplier')])],
      loadComponent: () => import('@features/suppliers/drawer/supplier-page').then((m) => m.SupplierPage),
      data: { pageId: RECORD_PAGES.supplier.pageId, tabId: RECORD_PAGES.supplier.tabId },
    },
    // No `GET /api/inventory/warehouses/{id}`: the page reads the whole list (no `page` → every row) and picks the record, which
    // the drawer takes as its row input.
    {
      ...record('warehouse', {
        title: 'مخزن',
        frame: true,
        // Without `kind` the API leaves out the kitchen stores and the warehouses outside the main stock.
        read: () => '/api/inventory/warehouses?includeInactive=true&kind=All',
        pick: { rowInput: 'warehouse' },
        numberKey: 'nameAr',
        idInput: 'warehouseId',
        drawer: () => import('@features/inventory/warehouses/drawer/warehouse-drawer').then((m) => m.WarehouseDrawer),
      }),
      canDeactivate: [leaveGuard],
      providers: SIDE_WINDOWS,
    },
    {
      ...record('transaction', {
        title: 'مستند مالي',
        frame: true,
        read: (id) => `/api/finance/transactions/${id}`,
        numberKey: 'number',
        idInput: 'transactionId',
        missingText: FUND_MISSING,
        drawer: () => import('@features/finance/transactions/transaction-drawer').then((m) => m.TransactionDrawer),
      }),
      providers: SIDE_WINDOWS,
      canDeactivate: [leaveGuard],
    },
    {
      ...record('account', {
        title: 'خزينة أو حساب',
        frame: true,
        read: (id) => `/api/finance/accounts/${id}`,
        numberKey: 'nameAr',
        idInput: 'accountId',
        missingText: FUND_MISSING,
        drawer: () => import('@features/finance/accounts/account-drawer').then((m) => m.AccountDrawer),
      }),
      providers: SIDE_WINDOWS,
    },
    {
      ...record('fund', {
        title: 'صندوق',
        frame: true,
        read: (id) => `/api/finance/funds/${id}`,
        numberKey: 'nameAr',
        idInput: 'fundId',
        missingText: FUND_MISSING,
        drawer: () => import('@features/finance/funds/fund-drawer').then((m) => m.FundDrawer),
      }),
      canDeactivate: [leaveGuard],
      providers: SIDE_WINDOWS,
    },
    {
      ...record('reconciliation', {
        title: 'جرد أو مطابقة',
        frame: true,
        read: (id) => `/api/finance/reconciliations/${id}`,
        numberKey: 'number',
        idInput: 'reconciliationId',
        missingText: FUND_MISSING,
        drawer: () => import('@features/finance/reconciliations/reconciliation-drawer').then((m) => m.ReconciliationDrawer),
      }),
      providers: SIDE_WINDOWS,
    },
    // RAP (2026-12): the payroll month's page is gone; legacy-map.ts sends /finance/payroll/:id to /finance.
    // INV3-W2: one page for every V3 document - a new one (`?type=` + the create window's prefills) and a document by id.
    // WD4: the INV2 entry and count pages' ids are gone with the data (P1), so their URLs land on the list.
    { path: 'inventory/items/new', redirectTo: '/inventory/items?new=1' },
    {
      matcher: idMatcher('inventory/items'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard(['Inventory.Products.View'])],
      loadComponent: ITEM_PAGE,
    },
    {
      path: 'inventory/documents/new',
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard([...DOCUMENT_WRITE])],
      canDeactivate: [leaveGuard],
      loadComponent: DOCUMENT_DRAFT,
    },
    {
      matcher: idMatcher('inventory/documents'),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard([...DOCUMENT_READ])],
      // `?edit=1` is its form: leaving it asks, also when only the address behind the «?» changes.
      canDeactivate: [leaveGuard],
      runGuardsAndResolvers: 'paramsOrQueryParamsChange',
      loadComponent: DOCUMENT_PAGE,
    },
    // association_docs#243: a loan's page, /inventory/lending/<guid>, guarded like the loans list.
    {
      matcher: idMatcher(RECORD_PAGES.lending.prefix),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard([...recordPageAnyOf('lending')])],
      loadComponent: () => import('@features/inventory/lending/lending-page').then((m) => m.LendingPage),
      data: { pageId: RECORD_PAGES.lending.pageId, tabId: RECORD_PAGES.lending.tabId },
    },
    // association_docs#245: a device's page and a retirement request's, guarded like their lists.
    {
      matcher: idMatcher(RECORD_PAGES.device.prefix),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard([...recordPageAnyOf('device')])],
      loadComponent: () => import('@features/inventory/lending/device-page').then((m) => m.DevicePage),
      data: { pageId: RECORD_PAGES.device.pageId, tabId: RECORD_PAGES.device.tabId },
    },
    {
      matcher: idMatcher(RECORD_PAGES.retirement.prefix),
      providers: SIDE_WINDOWS,
      canMatch: [permissionGuard([...recordPageAnyOf('retirement')])],
      loadComponent: () => import('@features/inventory/lending/retirement-page').then((m) => m.RetirementPage),
      data: { pageId: RECORD_PAGES.retirement.pageId, tabId: RECORD_PAGES.retirement.tabId },
    },
    { path: 'inventory/stock-entries/new', redirectTo: '/inventory/documents' },
    { path: 'inventory/stock-entries/:id/edit', redirectTo: '/inventory/documents' },
    { path: 'inventory/stock-entries/:id', redirectTo: '/inventory/documents' },
    { path: 'inventory/stock-counts/new', redirectTo: '/inventory/documents?tab=sa' },
    { path: 'inventory/stock-counts/:id', redirectTo: '/inventory/documents?tab=sa' },
    { path: 'inventory/documents/adjustment/:id', redirectTo: '/inventory/documents?tab=sa' },
    { path: 'inventory/documents/:type/:id', redirectTo: '/inventory/documents' },
  ];
}
