import { inject, Type } from '@angular/core';
import { Route, Router, UrlMatcher } from '@angular/router';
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
const BEN_SETTINGS = () => import('@features/beneficiaries/settings/beneficiary-settings-page').then((m) => m.BeneficiarySettingsPage);

const LOADERS: Readonly<Record<string, Readonly<Record<string, Loader>>>> = {
  // HR
  emps: {
    list: () => import('@features/employees/list/employees-list').then((m) => m.EmployeesListPage),
    'kitchen-staff': () => import('@features/kitchen-staff-dashboard/kitchen-staff-dashboard-page').then((m) => m.KitchenStaffDashboardPage),
    permissions: () => import('@features/permissions/page/permissions-page').then((m) => m.PermissionsPage),
  },
  leave: { leaves: () => import('@features/leaves/page/leaves-page').then((m) => m.LeavesPage) },
  org: { departments: () => import('@features/departments/page/departments-page').then((m) => m.DepartmentsPage) },
  roles: { roles: () => import('@features/roles/list/roles-list').then((m) => m.RolesListPage) },

  // Inventory
  invov: { overview: () => import('@features/inventory/dashboard/inventory-dashboard-page').then((m) => m.InventoryDashboardPage) },
  // INV2-S7: the stock entries list (the form and the entry are pages — `detailRoutes()`).
  stockentries: {
    entries: () => import('@features/inventory/stock-entries/list/stock-entries-list').then((m) => m.StockEntriesListPage),
  },
  // INV2-S8: counts (a count is its own page — `detailRoutes()`) and the purchase orders + kitchen-store view.
  counts: {
    counts: () => import('@features/inventory/stock-counts/list/stock-counts-list').then((m) => m.StockCountsListPage),
  },
  invpo: {
    'purchase-orders': () => import('@features/kitchen-store/purchase-orders-page').then((m) => m.PurchaseOrdersPage),
    'kitchen-stores': () => import('@features/kitchen-store/kitchen-store-page').then((m) => m.KitchenStorePage),
  },
  kreqs: {
    requests: () => import('@features/inventory/kitchen-requests/kitchen-requests-list').then((m) => m.KitchenRequestsListPage),
    returns: () => import('@features/inventory/stock-entries/kitchen-returns/kitchen-returns-waiting').then((m) => m.KitchenReturnsWaitingPage),
  },
  lend: {
    dash: () => import('@features/inventory/lending/lending-dashboard').then((m) => m.LendingDashboardTab),
    lendings: () => import('@features/inventory/lending/lendings-tab').then((m) => m.LendingLendingsTab),
    units: () => import('@features/inventory/lending/units-tab').then((m) => m.LendingUnitsTab),
    retirement: () => import('@features/inventory/lending/retirement-tab').then((m) => m.LendingRetirementTab),
  },
  stock: {
    stock: () => import('@features/inventory/stock/stock-list').then((m) => m.StockPage),
    batches: () => import('@features/inventory/batches/batches-list').then((m) => m.BatchesListPage),
    transactions: () => import('@features/inventory/transactions/transactions-list').then((m) => m.TransactionsListPage),
  },
  products: {
    products: () => import('@features/inventory/products/list/products-list').then((m) => m.ProductsListPage),
    categories: () => import('@features/inventory/categories/categories-page').then((m) => m.CategoriesPage),
    units: () => import('@features/inventory/units/units-page').then((m) => m.UnitsPage),
  },

  // Beneficiaries & suppliers
  bens: {
    list: () => import('@features/beneficiaries/list/beneficiaries-list').then((m) => m.BeneficiariesListPage),
  },
  bwait: {
    waiting: () => import('@features/beneficiaries/waiting/waiting-list-page').then((m) => m.WaitingListPage),
  },
  spons: {
    list: () => import('@features/sponsors/list/sponsors-list').then((m) => m.SponsorsListPage),
  },
  // RD2 (A4): one body for every section - it reads the section from the path.
  bset: Object.fromEntries(
    ['gov', 'centers', 'villages', 'ct', 'prio', 'is', 'social', 'edu', 'work', 'health', 'inc', 'exp', 'tree', 'doc'].map((id) => [id, BEN_SETTINGS]),
  ),
  sups: {
    list: () => import('@features/suppliers/list/suppliers-list').then((m) => m.SuppliersListPage),
    catalogue: () => import('@features/suppliers/catalogue/supplier-catalogue-page').then((m) => m.SupplierCataloguePage),
  },

  // Kitchen
  ktoday: {
    today: () => import('@features/kitchen/dashboard/kitchen-dashboard-page').then((m) => m.KitchenDashboardPage),
    staff: () => import('@features/kitchen-staff-dashboard/kitchen-staff-dashboard-page').then((m) => m.KitchenStaffDashboardPage),
  },
  kprod: {
    orders: () => import('@features/kitchen/production/list/production-list').then((m) => m.ProductionListPage),
    plans: () => import('@features/kitchen/plans/list/plans-list').then((m) => m.PlansListPage),
    extras: () => import('@features/kitchen/extras/list/extras-list').then((m) => m.ExtrasListPage),
  },
  kmeals: {
    batches: () => import('@features/kitchen/meal-batches/list/meal-batches-list').then((m) => m.MealBatchesListPage),
    distributions: () => import('@features/kitchen/distributions/list/distributions-list').then((m) => m.DistributionsListPage),
    waste: () => import('@features/kitchen/waste/list/waste-list').then((m) => m.WasteListPage),
  },
  kmat: {
    requests: () => import('@features/kitchen/requests/list/requests-list').then((m) => m.RequestsListPage),
    deliveries: () => import('@features/kitchen/deliveries/list/deliveries-list').then((m) => m.DeliveriesListPage),
    stock: () => import('@features/kitchen/stock/kitchen-stock-list').then((m) => m.KitchenStockListPage),
    'write-offs': () => import('@features/kitchen/write-offs/list/write-offs-list').then((m) => m.WriteOffsListPage),
    returns: () => import('@features/kitchen/returns/list/returns-list').then((m) => m.MaterialReturnsListPage),
  },
  kstore: {
    store: () => import('@features/kitchen-store/kitchen-store-page').then((m) => m.KitchenStorePage),
    'purchase-orders': () => import('@features/kitchen-store/purchase-orders-page').then((m) => m.PurchaseOrdersPage),
  },
  krecipes: { meals: () => import('@features/kitchen/meals/list/meals-list').then((m) => m.MealsListPage) },
  ksetup: {
    kitchens: () => import('@features/kitchen/kitchens/list/kitchens-list').then((m) => m.KitchensListPage),
    seasons: () => import('@features/kitchen/seasons/seasons-list').then((m) => m.SeasonsListPage),
  },

  // Finance
  fov: { overview: () => import('@features/finance/dashboard/finance-dashboard-page').then((m) => m.FinanceDashboardPage) },
  ftx: {
    register: () => import('@features/finance/transactions/transactions-page').then((m) => m.TransactionsPage),
    approvals: () => import('@features/finance/approvals/approvals-page').then((m) => m.ApprovalsPage),
    entries: () => import('@features/finance/entries/entries-tab').then((m) => m.EntriesTab),
    open: () => import('@features/finance/entries/open-amounts-tab').then((m) => m.OpenAmountsTab),
  },
  // Finance rev. 2 (R2W0–R2W8, R2W-FU)
  floan: {
    dashboard: () => import('@features/finance/loans/dashboard/loan-dashboard').then((m) => m.LoanDashboardPage),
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
    register: () => import('@features/finance/assets/asset-register').then((m) => m.AssetRegisterTab),
    depreciation: () => import('@features/finance/assets/depreciation-tab').then((m) => m.DepreciationTab),
  },
  fpay: { months: () => import('@features/finance/payroll/payroll-months').then((m) => m.PayrollMonthsPage) },
  fspn: {
    dashboard: () => import('@features/finance/sponsorships/dashboard/sponsorship-dashboard').then((m) => m.SponsorshipDashboardPage),
    sponsorships: () => import('@features/finance/sponsorships/sponsorships-page').then((m) => m.SponsorshipsPage),
  },
  facc: {
    accounts: () => import('@features/finance/accounts/accounts-list').then((m) => m.AccountsListPage),
    reconciliations: () => import('@features/finance/reconciliations/reconciliations-page').then((m) => m.ReconciliationsPage),
  },

  // Reports & settings hubs
  reports: {
    inventory: () => import('@features/inventory/reports/reports-page').then((m) => m.InventoryReportsPage),
    kitchen: () => import('@features/kitchen/reports/reports-page').then((m) => m.KitchenReportsPage),
    finance: () => import('@features/finance/reports/finance-reports-page').then((m) => m.FinanceReportsPage),
  },
  settings: {
    password: () => import('@features/settings/page/settings-page').then((m) => m.SettingsPage),
    'hr-lookups': () => import('@features/lookups/page/lookups-page').then((m) => m.LookupsPage),
    'leave-policy': () => import('@features/leaves/policy/leave-policy-page').then((m) => m.LeavePolicyPage),
    warehouses: () => import('@features/inventory/warehouses/list/warehouses-list').then((m) => m.WarehousesListPage),
    'contribution-kinds': () => import('@features/inventory/contribution-kinds/contribution-kinds-page').then((m) => m.ContributionKindsPage),
    inventory: () => import('@features/inventory/settings/inventory-settings-page').then((m) => m.InventorySettingsPage),
    funds: () => import('@features/finance/funds/funds-list').then((m) => m.FundsListPage),
    categories: () => import('@features/finance/categories/categories-list').then((m) => m.CategoriesListPage),
    'asset-categories': () => import('@features/finance/settings/asset-categories-list').then((m) => m.AssetCategoriesList),
    finance: () => import('@features/finance/settings/finance-settings-page').then((m) => m.FinanceSettingsPage),
  },
};

const entries = (
  list: readonly { key: string; label: string; description: string; requires: readonly string[]; permission?: string }[],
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
  inventory: () => import('@features/inventory/reports/report-registry').then((m) => entries(m.INVENTORY_REPORTS)),
  kitchen: () => import('@features/kitchen/reports/report-registry').then((m) => entries(m.KITCHEN_REPORTS)),
  finance: () => import('@features/finance/reports/finance-report-registry').then((m) => entries(m.FINANCE_REPORTS)),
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
      id: 'r1-production',
      label: 'تقرير الإنتاج',
      hint: 'من «أوامر الإنتاج»: افتح الأمر ثم «تقرير الإنتاج»',
      path: '/kitchen/production',
      query: { tab: 'orders' },
      anyOf: tabGuard('kprod', 'orders'),
      allOf: ['Kitchen.Reports.View'],
    },
    {
      id: 'r1-plan',
      label: 'تقرير خطة الإنتاج',
      hint: 'من «خطط الإنتاج»: افتح الخطة ثم «تقرير الخطة»',
      path: '/kitchen/production',
      query: { tab: 'plans' },
      anyOf: tabGuard('kprod', 'plans'),
      allOf: ['Kitchen.Reports.View'],
    },
    {
      id: 'r2-season',
      label: 'تقرير الموسم للرعاة',
      hint: 'من «المواسم»: افتح الموسم ثم «تقرير الموسم للرعاة»',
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
  const side = page.id === 'reports' ? { sideEntries: REPORT_ENTRIES, sideParam: 'r', sideLinks: REPORT_LINKS } : {};
  const data: HubRouteData & { context?: string } = { pageId: page.id, loaders, ...side, ...(context ? { context } : {}) };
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
    if (!(extra === 1 || (withTab && extra === 2)) || !parts.every((p, i) => segments[i].path === p) || !GUID.test(segments[parts.length].path)) {
      return null;
    }
    const posParams: Record<string, (typeof segments)[number]> = { id: segments[parts.length] };
    if (extra === 2) posParams['tab'] = segments[parts.length + 1];
    return { consumed: segments, posParams };
  };
}

/** INV2-S7: `<prefix>/<guid>/<segment>` only (the stock entry's `/edit`). */
function idSegmentMatcher(prefix: string, segment: string): UrlMatcher {
  const parts = prefix.split('/');
  return (segments) => {
    if (segments.length !== parts.length + 2 || !parts.every((p, i) => segments[i].path === p)) return null;
    if (!GUID.test(segments[parts.length].path) || segments[parts.length + 1].path !== segment) return null;
    return { consumed: segments, posParams: { id: segments[parts.length] } };
  };
}

/** INV2-S7: who may open the stock entry form (the API's create gate) and an entry (its read gate). */
const STOCK_ENTRY_WRITE: readonly Permission[] = ['Inventory.StockEntries.Create', 'Kitchen.Store.Operate'];
const STOCK_ENTRY_READ: readonly Permission[] = ['Inventory.StockEntries.View', 'Kitchen.Store.View'];
const STOCK_ENTRY_FORM = () => import('@features/inventory/stock-entries/form/stock-entry-form-page').then((m) => m.StockEntryFormPage);
/** INV2-S8: who may start a count (the API's create gate) and open one (its read gate). */
const STOCK_COUNT_WRITE: readonly Permission[] = ['Inventory.StockCounts.Create', 'Kitchen.Store.Operate'];
const STOCK_COUNT_READ: readonly Permission[] = ['Inventory.StockCounts.View', 'Kitchen.Store.View'];
const STOCK_COUNT_PAGE = () => import('@features/inventory/stock-counts/page/stock-count-page').then((m) => m.StockCountPage);
/** INV2-S8: an old «مستند جديد» kind (`/inventory/documents/new?type=`) → the stock entry form's prefill. */
const OLD_DOC_NEW: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  receipt: { type: 'Receipt' },
  distribution: { type: 'Issue', purpose: 'Family' },
  transfer: { type: 'Transfer' },
  return: { type: 'Receipt', purpose: 'FamilyReturn' },
};

/** A `<prefix>/<guid>` detail page over `layout/detail/detail-page.ts`, guarded by its list tab's permissions. */
function detail(prefix: string, data: DetailRouteData): Route {
  const [pageId, tabId] = [data.pageId, data.tabId];
  const guard = IA_PAGES.find((p) => p.id === pageId)?.tabs.find((t) => t.id === tabId)?.anyOf ?? [];
  return { matcher: idMatcher(prefix), canMatch: [permissionGuard(guard)], component: DetailPage, data };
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
      loadComponent: () => import('@features/employees/profile/employee-profile-page').then((m) => m.EmployeeProfilePage),
      data: { overrides: LOADERS['emps']['permissions'] },
    },
    // RD2 (redesign v2, P10): the household's page is /beneficiaries/<guid>[/<tab>]; an old /families/<guid> link lands
    // there (the query - `section`, `returnUrl` - is kept).
    { path: 'families/:id', redirectTo: 'beneficiaries/:id', pathMatch: 'full' },
    {
      matcher: idMatcher('beneficiaries', true),
      canMatch: [permissionGuard('Inventory.Beneficiaries.View')],
      loadComponent: () => import('@features/beneficiaries/profile/beneficiary-profile-page').then((m) => m.BeneficiaryProfilePage),
    },
    // RD2 (R6.2): a sponsor's page, /sponsors/<guid>[/<tab>].
    {
      matcher: idMatcher('sponsors', true),
      // RVF (H7): the API's own gate - Suppliers.View OR Finance.Sponsorships.View (the finance roles hold only the second).
      canMatch: [permissionGuard(['Inventory.Suppliers.View', 'Finance.Sponsorships.View'])],
      loadComponent: () => import('@features/sponsors/profile/sponsor-profile-page').then((m) => m.SponsorProfilePage),
    },
    // D6 (the order page with its meal-cost tab; KitPlan): today's drawers as pages.
    detail('kitchen/production', {
      title: 'أمر إنتاج',
      pageId: 'kprod',
      tabId: 'orders',
      read: (id) => `/api/production-orders/${id}`,
      numberKey: 'number',
      idInput: 'orderId',
      drawer: () => import('@features/kitchen/production/drawer/production-drawer').then((m) => m.ProductionDrawer),
    }),
    detail('kitchen/plans', {
      title: 'خطة إنتاج',
      pageId: 'kprod',
      tabId: 'plans',
      read: (id) => `/api/production-plans/${id}`,
      numberKey: 'number',
      idInput: 'planId',
      drawer: () => import('@features/kitchen/plans/drawer/plan-drawer').then((m) => m.PlanDrawer),
    }),
    // KXW-3 (FR-017, W-D3): the extra as a page — its drawer inline
    detail('kitchen/extras', {
      title: 'مادة إضافية',
      pageId: 'kprod',
      tabId: 'extras',
      read: (id) => `/api/kitchen/extras/${id}`,
      numberKey: 'extra.number',
      idInput: 'extraId',
      drawer: () => import('@features/kitchen/extras/drawer/kit-extra-drawer').then((m) => m.KitExtraDrawer),
    }),
    // D7 (FinSponsorship): the sponsorship as a page (fund-scoped — R3's 404 text).
    detail('finance/sponsorships', {
      title: 'كفالة',
      pageId: 'fspn',
      tabId: 'sponsorships',
      read: (id) => `/api/finance/sponsorships/${id}`,
      numberKey: 'number',
      idInput: 'sponsorshipId',
      missingText: 'غير موجود أو خارج صناديقك.',
      drawer: () => import('@features/finance/sponsorships/sponsorship-drawer').then((m) => m.SponsorshipDrawer),
    }),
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
    // INV2-S7: the stock entry form (a full page, `?type=&purpose=&familyId=&kitchenId=&requestId=&sourceEntryId=
    // &purchaseOrderId=&warehouseId=` prefill it), a Draft's edit, and the entry itself.
    { path: 'inventory/stock-entries/new', canMatch: [permissionGuard([...STOCK_ENTRY_WRITE])], loadComponent: STOCK_ENTRY_FORM },
    { matcher: idSegmentMatcher('inventory/stock-entries', 'edit'), canMatch: [permissionGuard([...STOCK_ENTRY_WRITE])], loadComponent: STOCK_ENTRY_FORM },
    {
      matcher: idMatcher('inventory/stock-entries'),
      canMatch: [permissionGuard([...STOCK_ENTRY_READ])],
      loadComponent: () => import('@features/inventory/stock-entries/view/stock-entry-view-page').then((m) => m.StockEntryViewPage),
    },
    // INV2-S8: the stock count — a new count (`?opening=1` for an opening balance) and a count's page.
    { path: 'inventory/stock-counts/new', canMatch: [permissionGuard([...STOCK_COUNT_WRITE])], loadComponent: STOCK_COUNT_PAGE },
    { matcher: idMatcher('inventory/stock-counts'), canMatch: [permissionGuard([...STOCK_COUNT_READ])], loadComponent: STOCK_COUNT_PAGE },
    // INV2-S8: the retired «المستندات» pages (D4/D8) — an old document keeps its id (D5), so it opens as a stock entry,
    // an old adjustment as a count. `/inventory/documents[?tab=]` itself is a legacy rule (`legacy-map.ts`).
    {
      path: 'inventory/documents/new',
      pathMatch: 'full',
      redirectTo: ({ queryParams }) => {
        const type = String(queryParams['type'] ?? '');
        if (type === 'adjustment') return inject(Router).createUrlTree(['/inventory/stock-counts/new']);
        return inject(Router).createUrlTree(['/inventory/stock-entries/new'], { queryParams: OLD_DOC_NEW[type] ?? {} });
      },
    },
    { path: 'inventory/documents/adjustment/:id', redirectTo: 'inventory/stock-counts/:id' },
    { path: 'inventory/documents/:type/:id', redirectTo: 'inventory/stock-entries/:id' },
  ];
}
