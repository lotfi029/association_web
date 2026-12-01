import { Type } from '@angular/core';
import { Route, UrlMatcher } from '@angular/router';
import { permissionGuard } from '@core/permissions/permission.guard';
import type { Permission } from '@core/permissions/permissions';
import { DetailPage, DetailRouteData } from '@layout/detail/detail-page';
import { HubPage, HubRouteData, HubSideEntry, HubSideLink } from '@layout/hub/hub-page';
import { IA_GROUPS, IA_PAGES, IaPage } from '@core/nav/ia';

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

/** INV3-W2: the five documents' tabs share one list (it reads the tab). */
const DOCUMENTS_LIST: Loader = () =>
  import('@features/inventory/documents/list/documents-list').then((m) => m.DocumentsListPage);

const LOADERS: Readonly<Record<string, Readonly<Record<string, Loader>>>> = {
  // HR
  emps: {
    list: () => import('@features/employees/list/employees-list').then((m) => m.EmployeesListPage),
    permissions: () =>
      import('@features/permissions/page/permissions-page').then((m) => m.PermissionsPage),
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
    'kitchen-stores': () =>
      import('@features/kitchen-store/kitchen-store-page').then((m) => m.KitchenStorePage),
  },
  lend: {
    dash: () =>
      import('@features/inventory/lending/lending-dashboard').then((m) => m.LendingDashboardTab),
    lendings: () =>
      import('@features/inventory/lending/lendings-tab').then((m) => m.LendingLendingsTab),
    units: () => import('@features/inventory/lending/units-tab').then((m) => m.LendingUnitsTab),
    retirement: () =>
      import('@features/inventory/lending/retirement-tab').then((m) => m.LendingRetirementTab),
  },
  stock: {
    balance: () => import('@features/inventory/stock/stock-tabs').then((m) => m.StockBalanceTab),
    ledger: () => import('@features/inventory/stock/stock-tabs').then((m) => m.StockLedgerTab),
  },
  items: {
    items: () => import('@features/inventory/items/list/items-list').then((m) => m.ItemsListPage),
    attributes: () =>
      import('@features/inventory/items/attributes/attributes-tab').then(
        (m) => m.ItemAttributesTab,
      ),
    groups: () =>
      import('@features/inventory/items/groups/groups-tab').then((m) => m.ItemGroupsTab),
    uoms: () => import('@features/inventory/items/uoms/uoms-tab').then((m) => m.UomsTab),
  },
  // J5 «إعداد المخزون»: the existing setup screens, one tab each.
  invsetup: {
    warehouses: () =>
      import('@features/inventory/warehouses/list/warehouses-list').then((m) => m.WarehousesListPage),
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
  bwait: {
    waiting: () =>
      import('@features/beneficiaries/waiting/waiting-list-page').then((m) => m.WaitingListPage),
  },
  spons: {
    list: () => import('@features/sponsors/list/sponsors-list').then((m) => m.SponsorsListPage),
  },
  // SPN: the sponsorship engine - one body per tab, every record in a floating window.
  spn: {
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
  // RD2 (A4): one body for every section - it reads the section from the path.
  bset: Object.fromEntries(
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
  sups: {
    list: () => import('@features/suppliers/list/suppliers-list').then((m) => m.SuppliersListPage),
    catalogue: () =>
      import('@features/suppliers/catalogue/supplier-catalogue-page').then(
        (m) => m.SupplierCataloguePage,
      ),
  },

  // Kitchen (KW0, KITCHEN-V2-WEB-PLAN §1: the prototype's IA)
  ktoday: {
    today: () => import('@features/kitchen/dashboard/kitchen-dashboard-page').then((m) => m.KitchenDashboardPage),
    staff: () =>
      import('@features/kitchen-staff-dashboard/kitchen-staff-dashboard-page').then(
        (m) => m.KitchenStaffDashboardPage,
      ),
  },
  kplan: {
    season: () => import('@features/kitchen/planning/season-planning-tab').then((m) => m.SeasonPlanningTab),
    operational: () => import('@features/kitchen/planning/operational-plans-list').then((m) => m.OperationalPlansList),
    schedule: () => import('@features/kitchen/planning/schedule-tab').then((m) => m.ScheduleTab),
  },
  // K-R1 (navigation B): «الإنتاج» = the old request and line pages; «التوريد والمخزن» = supply + the store; «الإعداد والسجلات»
  // = setup + masters + the deletion log.
  kprod: {
    lines: () => import('@features/kitchen/lines/production-lines-list').then((m) => m.ProductionLinesList),
    requests: () => import('@features/kitchen/requests/production-requests-list').then((m) => m.ProductionRequestsList),
    runs: () => import('@features/kitchen/lines/production-runs-list').then((m) => m.ProductionRunsList),
    extras: () => import('@features/kitchen/extras/extras-list').then((m) => m.ExtrasList),
  },
  ksupply: {
    store: () => import('@features/kitchen/store/kitchen-store-tab').then((m) => m.KitchenStoreTab),
    'material-requests': () => import('@features/kitchen/supply/material-requests-list').then((m) => m.MaterialRequestsList),
    transfers: () => import('@features/kitchen/supply/kitchen-transfers-list').then((m) => m.KitchenTransfersList),
    'purchase-orders': () =>
      import('@features/kitchen-store/purchase-orders-page').then((m) => m.PurchaseOrdersPage),
    returns: () => import('@features/kitchen/store/kitchen-returns-list').then((m) => m.KitchenReturnsList),
    'write-offs': () => import('@features/kitchen/store/write-offs-list').then((m) => m.WriteOffsList),
  },
  kmeals: {
    batches: () => import('@features/kitchen/meals-out/meal-batches-list').then((m) => m.MealBatchesList),
    distributions: () => import('@features/kitchen/meals-out/meal-distributions-list').then((m) => m.MealDistributionsList),
    waste: () => import('@features/kitchen/meals-out/meal-waste-list').then((m) => m.MealWasteList),
  },
  ksetup: {
    kitchens: () =>
      import('@features/kitchen/kitchens/list/kitchens-list').then((m) => m.KitchensListPage),
    seasons: () => import('@features/kitchen/seasons/seasons-list').then((m) => m.SeasonsListPage),
    meals: () => import('@features/kitchen/masters/meals-list').then((m) => m.MealsList),
    categories: () => import('@features/kitchen/masters/meal-categories-tab').then((m) => m.MealCategoriesTab),
    destinations: () => import('@features/kitchen/masters/destinations-tab').then((m) => m.DestinationsTab),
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
    approvals: () =>
      import('@features/finance/approvals/approvals-page').then((m) => m.ApprovalsPage),
    entries: () => import('@features/finance/entries/entries-tab').then((m) => m.EntriesTab),
    open: () => import('@features/finance/entries/open-amounts-tab').then((m) => m.OpenAmountsTab),
  },
  // Finance rev. 2 (R2W0–R2W8, R2W-FU)
  floan: {
    dashboard: () =>
      import('@features/finance/loans/dashboard/loan-dashboard').then((m) => m.LoanDashboardPage),
    loans: () => import('@features/finance/loans/list/loans-list').then((m) => m.LoansListPage),
    collections: () =>
      import('@features/finance/loans/collections/loan-collections').then(
        (m) => m.LoanCollectionsPage,
      ),
    pending: () =>
      import('@features/finance/loans/pending/loans-pending').then((m) => m.LoansPendingPage),
    setup: () =>
      import('@features/finance/loans/setup/loan-setup-page').then((m) => m.LoanSetupPage),
  },
  fasset: {
    assets: () => import('@features/finance/assets/assets-cards').then((m) => m.AssetsCards),
    register: () =>
      import('@features/finance/assets/asset-register').then((m) => m.AssetRegisterTab),
    depreciation: () =>
      import('@features/finance/assets/depreciation-tab').then((m) => m.DepreciationTab),
  },
  fpay: {
    months: () =>
      import('@features/finance/payroll/payroll-months').then((m) => m.PayrollMonthsPage),
  },
  facc: {
    accounts: () =>
      import('@features/finance/accounts/accounts-list').then((m) => m.AccountsListPage),
    reconciliations: () =>
      import('@features/finance/reconciliations/reconciliations-page').then(
        (m) => m.ReconciliationsPage,
      ),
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
    funds: () => import('@features/finance/funds/funds-list').then((m) => m.FundsListPage),
    categories: () =>
      import('@features/finance/categories/categories-list').then((m) => m.CategoriesListPage),
    'asset-categories': () =>
      import('@features/finance/settings/asset-categories-list').then((m) => m.AssetCategoriesList),
    finance: () =>
      import('@features/finance/settings/finance-settings-page').then((m) => m.FinanceSettingsPage),
    letterhead: () =>
      import('@features/organization/letterhead-settings-page').then((m) => m.LetterheadSettingsPage),
    'password-policy': () =>
      import('@features/identity/password-policy/password-policy-page').then((m) => m.PasswordPolicyPage),
    audit: () => import('@features/identity/audit-log/audit-log-page').then((m) => m.AuditLogPage),
  },
};

const entries = (
  list: readonly {
    key: string;
    label: string;
    description: string;
    requires: readonly string[];
    permission?: string;
  }[],
): readonly HubSideEntry[] =>
  list.map((r) => ({
    key: r.key,
    label: r.label,
    description: r.description,
    requires: r.requires,
    ...(r.permission ? { anyOf: [r.permission] } : {}),
  }));

/** D2 (artboard Reports): the hub's report list reads the three registries unchanged (lazily — only when the hub opens);
 * UIA-R: with each report's description and static `requires` for the catalog's cards. */
const REPORT_ENTRIES: Readonly<Record<string, () => Promise<readonly HubSideEntry[]>>> = {
  inventory: () =>
    import('@features/inventory/reports/report-registry').then((m) => entries(m.INVENTORY_REPORTS)),
  kitchen: () =>
    import('@features/kitchen/reports/report-registry').then((m) => entries(m.KITCHEN_REPORTS)),
  finance: () =>
    import('@features/finance/reports/finance-report-registry').then((m) =>
      entries(m.FINANCE_REPORTS),
    ),
};

/** The permissions of an IA tab (the page a link opens must be one the caller may open). */
function tabGuard(pageId: string, tabId: string): readonly string[] {
  return IA_PAGES.find((p) => p.id === pageId)?.tabs.find((t) => t.id === tabId)?.anyOf ?? [];
}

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
      path: '/kitchen/production',
      query: { tab: 'lines' },
      anyOf: tabGuard('kprod', 'lines'),
    },
    {
      id: 'season-report',
      label: 'تقرير الموسم',
      hint: 'من «المواسم»: افتح الموسم ثم «تقرير الموسم»',
      path: '/kitchen/setup',
      query: { tab: 'seasons' },
      anyOf: tabGuard('ksetup', 'seasons'),
      allOf: ['Kitchen.Reports.View'],
    },
  ],
};

/** One Shell child route per IA page (Home excluded): the page shell is guarded by the union of its tabs (N3). */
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

/** RD2 (A4): a `tabFromPath` page also answers at `<path>/:section`. */
function hubRouteAt(page: IaPage, path: string): Route {
  const loaders = LOADERS[page.id];
  const union = [...new Set(page.tabs.flatMap((t) => t.anyOf))] as Permission[];
  const context = page.tabs.find((t) => t.context)?.context;
  const side =
    page.id === 'reports'
      ? { sideEntries: REPORT_ENTRIES, sideParam: 'r', sideLinks: REPORT_LINKS }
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
    canMatch: [permissionGuard(union)],
    component: HubPage,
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
const ITEM_PAGE = () => import('@features/inventory/items/page/item-page').then((m) => m.ItemPage);
const DOCUMENT_PAGE = () =>
  import('@features/inventory/documents/page/document-page').then((m) => m.DocumentPage);

/** A `<prefix>/<guid>` detail page over `layout/detail/detail-page.ts`, guarded by its list tab's permissions. */
function detail(prefix: string, data: DetailRouteData): Route {
  const [pageId, tabId] = [data.pageId, data.tabId];
  const guard =
    IA_PAGES.find((p) => p.id === pageId)?.tabs.find((t) => t.id === tabId)?.anyOf ?? [];
  return {
    matcher: idMatcher(prefix),
    canMatch: [permissionGuard(guard)],
    component: DetailPage,
    data,
  };
}

/**
 * D3–D7 (design v2): the detail pages — each renders one of today's drawers as a page (`AMS_DRAWER_PAGE`), guarded like
 * that drawer's list. The list's `?open=` deep links keep opening the drawer itself.
 */
export function detailRoutes(): Route[] {
  return [
    {
      matcher: idMatcher('employees'),
      canMatch: [permissionGuard('HR.Employees.View')],
      loadComponent: () =>
        import('@features/employees/profile/employee-profile-page').then(
          (m) => m.EmployeeProfilePage,
        ),
      data: { overrides: LOADERS['emps']['permissions'] },
    },
    // RD2 (redesign v2, P10): the household's page is /beneficiaries/<guid>[/<tab>]; an old /families/<guid> link lands
    // there (the query - `section`, `returnUrl` - is kept).
    { path: 'families/:id', redirectTo: 'beneficiaries/:id', pathMatch: 'full' },
    {
      matcher: idMatcher('beneficiaries', true),
      canMatch: [permissionGuard('Inventory.Beneficiaries.View')],
      loadComponent: () =>
        import('@features/beneficiaries/profile/beneficiary-profile-page').then(
          (m) => m.BeneficiaryProfilePage,
        ),
    },
    // RD2 (R6.2): a sponsor's page, /sponsors/<guid>[/<tab>].
    {
      matcher: idMatcher('sponsors', true),
      // SPN: the API's own gate - Suppliers.View OR Beneficiaries.Sponsorships.View.
      canMatch: [permissionGuard(['Inventory.Suppliers.View', 'Beneficiaries.Sponsorships.View'])],
      loadComponent: () =>
        import('@features/sponsors/profile/sponsor-profile-page').then((m) => m.SponsorProfilePage),
    },
    // KW0 (KITCHEN-V2-WEB-PLAN §1): the kitchen detail pages - each a page component reading `paramMap 'id'`.
    {
      matcher: idMatcher('kitchen/requests'),
      canMatch: [permissionGuard(['Kitchen.Production.View'])],
      loadComponent: () => import('@features/kitchen/requests/production-request-page').then((m) => m.ProductionRequestPage),
    },
    {
      matcher: idMatcher('kitchen/lines'),
      canMatch: [permissionGuard(['Kitchen.Production.View'])],
      loadComponent: () => import('@features/kitchen/lines/production-line-page').then((m) => m.ProductionLinePage),
    },
    {
      matcher: idMatcher('kitchen/runs'),
      canMatch: [permissionGuard(['Kitchen.Production.View'])],
      loadComponent: () => import('@features/kitchen/lines/production-run-page').then((m) => m.ProductionRunPage),
    },
    {
      matcher: idMatcher('kitchen/operational-plans'),
      canMatch: [permissionGuard(['Kitchen.Plans.View'])],
      loadComponent: () => import('@features/kitchen/planning/operational-plan-page').then((m) => m.OperationalPlanPage),
    },
    {
      matcher: idMatcher('kitchen/meal-plans'),
      canMatch: [permissionGuard(['Kitchen.Plans.View'])],
      loadComponent: () => import('@features/kitchen/planning/meal-plan-page').then((m) => m.MealPlanPage),
    },
    {
      matcher: idMatcher('kitchen/masters/meals'),
      canMatch: [permissionGuard(['Kitchen.Meals.View'])],
      loadComponent: () => import('@features/kitchen/masters/meal-page').then((m) => m.MealPage),
    },
    {
      matcher: idMatcher('kitchen/recipe-versions'),
      canMatch: [permissionGuard(['Kitchen.Meals.View'])],
      loadComponent: () => import('@features/kitchen/masters/recipe-version-page').then((m) => m.RecipeVersionPage),
    },
    {
      matcher: idMatcher('kitchen/meal-distributions'),
      canMatch: [permissionGuard(['Kitchen.MealDistributions.View'])],
      loadComponent: () => import('@features/kitchen/meals-out/meal-distribution-page').then((m) => m.MealDistributionPage),
    },
    // R2W2 (G5-B): the loan page — `LoanDrawer` inline (R3: the loan fund is FundAccess-scoped, a 404 reads «… صناديقك»).
    detail('finance/loans', {
      title: 'قرض حسن',
      pageId: 'floan',
      tabId: 'loans',
      read: (id) => `/api/finance/loans/${id}`,
      numberKey: 'loan.number',
      idInput: 'loanId',
      missingText: 'غير موجود أو خارج صناديقك.',
      drawer: () => import('@features/finance/loans/drawer/loan-drawer').then((m) => m.LoanDrawer),
    }),
    // R2W8 (G8-B): the payroll month's page — `PayrollDrawer` inline (C3: `scope: null`; a 404 reads «… صناديقك»).
    detail('finance/payroll', {
      title: 'مسير رواتب',
      pageId: 'fpay',
      tabId: 'months',
      read: (id) => `/api/finance/payroll/${id}`,
      numberKey: 'number',
      idInput: 'payrollId',
      missingText: 'غير موجود أو خارج صناديقك.',
      drawer: () => import('@features/finance/payroll/payroll-drawer').then((m) => m.PayrollDrawer),
    }),
    // INV3-W2: one page for every V3 document - a new one (`?type=` + the create window's prefills) and a document by id.
    // WD4: the INV2 entry and count pages' ids are gone with the data (P1), so their URLs land on the list.
    { path: 'inventory/items/new', redirectTo: '/inventory/items?new=1' },
    {
      matcher: idMatcher('inventory/items'),
      canMatch: [permissionGuard(['Inventory.Products.View'])],
      loadComponent: ITEM_PAGE,
    },
    {
      path: 'inventory/documents/new',
      canMatch: [permissionGuard([...DOCUMENT_WRITE])],
      loadComponent: DOCUMENT_PAGE,
    },
    {
      matcher: idMatcher('inventory/documents'),
      canMatch: [permissionGuard([...DOCUMENT_READ])],
      loadComponent: DOCUMENT_PAGE,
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
