// D1 (design v2, D-1) — every URL of the pre-v2 app → its page in the new IA, as one pure table.
//
// Import-free on purpose: `legacy-routes.ts` builds the Angular redirect routes from it, `legacy-routes.spec.ts` checks
// it against the old router config of `origin/master` (`legacy-routes.fixture.ts`), and the live proofs
// (`e2e/cloud/*.mjs`, through Node's type stripping) read it to follow an old URL to where it now lives.
//
// Query parameters are always carried over (`open`, `fromRequestId`, report filters, …); a rule adds the tab that
// hosts the old screen. Old paths that are also new paths (`/employees`, `/inventory/items`, `/kitchen/production`, …)
// need no rule: the new page opens on the same screen as its first tab.

export interface LegacyRule {
  /** The old path; `:name` segments match any one segment. */
  readonly from: string;
  /** The new path; `:name` segments are filled from `from`, `?name` segments from the incoming query. */
  readonly to: string;
  /** Query parameters the new page needs (a tab, a report module); `:name` values are filled from `from`. */
  readonly query?: Readonly<Record<string, string>>;
  /** Applies only when this predicate on the incoming query holds (the one shared path, `/kitchen/meals`). */
  readonly when?: (query: Readonly<Record<string, string>>) => boolean;
  /** The `tab` of `query` is only the first choice: a person who may not open it lands on the page's first tab they may
   * (`legacy-routes.ts`; without it the page would refuse them the tab the redirect named). */
  readonly orFirstAllowedTab?: true;
  /** Two screens shared the old bare address and the person got the first that was theirs: one who holds none of `lacks`
   * gets this query over `query` (`legacy-routes.ts`). */
  readonly otherwise?: { readonly lacks: readonly string[]; readonly query: Readonly<Record<string, string>> };
  /** Incoming query parameters that named the old screen and mean nothing on the new one (RD2: the old `s` section). */
  readonly drop?: readonly string[];
}

/** The tabs of the «الإنتاج» page, the old ids it still takes among them (the KV1 page at the same path used other tab ids). */
const KITCHEN_PRODUCTION_TABS: readonly string[] = ['lines', 'meals', 'requests', 'runs', 'extras'];

/** association_docs#88: the setup page's tabs that are «الوجبات والوصفات» of «الإنتاج» now (KLF: the destinations landed there). */
const MEALS_SETUP_TABS: readonly string[] = ['meals', 'destinations'];

/** The tabs of the older items pages that meant the item groups, and the ones that meant the units. */
const GROUPS_TABS: readonly string[] = ['groups', 'categories', 'categories-units'];
const UNITS_TABS: readonly string[] = ['uoms', 'units'];

/** INV3-W5 (WD6): INV2 report key → V3 report key (+ a pre-set filter). `supplier-catalogue` → the items. */
const OLD_INVENTORY_REPORTS: readonly (readonly [
  string,
  string,
  Readonly<Record<string, string>>?,
])[] = [
  ['current-stock', 'stock-balance'],
  ['expiring-stock', 'stock-balance'],
  ['stock-movement', 'stock-ledger'],
  ['batch-traceability', 'stock-ledger'],
  ['adjustments', 'stock-ledger', { 'f.voucherType': 'StockAdjustment' }],
  ['transfers', 'stock-ledger', { 'f.voucherType': 'StockTransfer' }],
  ['distributions', 'issues-by-family'],
  ['beneficiary-assistance', 'issues-by-family'],
  ['supplier-history', 'receipts-by-supplier'],
  ['aid-value', 'receipts-by-supplier'],
];

const LENDING_HISTORY_REPORT_PARAMS = [
  'm',
  'r',
  'f.productId',
  'f.from',
  'f.to',
  'page',
  'pageSize',
];

export const LEGACY_RULES: readonly LegacyRule[] = [
  // HR
  // association_docs#162: the tab «صلاحيات الموظف» is gone; an employee's «الصلاحيات الخاصة» is in their profile, opened
  // from the list.
  { from: '/permissions', to: '/employees' },
  // HR-REDESIGN, then KST: kitchen staff are gone (every kitchen permission covers every kitchen) - the old links land on
  // the kitchen's «اليوم».
  { from: '/kitchen-staff', to: '/kitchen' },
  {
    from: '/employees',
    to: '/kitchen',
    when: (q) => q['tab'] === 'kitchen-staff',
    drop: ['tab'],
  },
  // HR-REDESIGN (D1): leaves, job titles / contract types and the password-policy page are removed; their old links land
  // on Home (every signed-in user can open it), never on a missing page.
  { from: '/leaves', to: '/home', drop: ['open', 'new', 'tab', 'status', 'page', 'pageSize'] },
  { from: '/lookups', to: '/home', drop: ['open', 'new', 'tab'] },
  {
    from: '/settings',
    to: '/home',
    when: (q) => q['s'] === 'password' || q['s'] === 'hr-lookups' || q['s'] === 'leave-policy',
    drop: ['s', 'open', 'new'],
  },

  // Inventory
  { from: '/inventory/dashboard', to: '/inventory' },
  // INV3-W2 (WD4): the INV2 documents are gone with their data (API P1), so every old document URL lands on the V3
  // «المستندات» list - on the tab of the matching type. A kitchen issue or return lands on the issue / receipt tab (the
  // kitchen link is deferred, WD3). `open` is carried over but finds nothing (old ids no longer exist).
  { from: '/inventory/receipts', to: '/inventory/documents', query: { tab: 'pr' } },
  { from: '/inventory/distributions', to: '/inventory/documents', query: { tab: 'si' } },
  { from: '/inventory/transfers', to: '/inventory/documents', query: { tab: 'st' } },
  { from: '/inventory/adjustments', to: '/inventory/documents', query: { tab: 'sa' } },
  { from: '/inventory/returns', to: '/inventory/documents', query: { tab: 'pr' } },
  {
    from: '/inventory/kitchen-stores',
    to: '/inventory/purchase-orders',
    query: { tab: 'purchase-orders' },
  },
  { from: '/inventory/kitchen-issues', to: '/inventory/documents', query: { tab: 'si' } },
  { from: '/inventory/kitchen-returns', to: '/inventory/documents', query: { tab: 'pr' } },
  {
    from: '/inventory/kitchen-requests',
    to: '/inventory/documents',
    drop: ['tab'],
    query: { tab: 'si' },
  },
  // The INV2 stock entries and counts lists (design v2 pages) and their type filter.
  {
    from: '/inventory/stock-entries',
    to: '/inventory/documents',
    when: (q) => q['type'] === 'Receipt',
    drop: ['type', 'purpose'],
    query: { tab: 'pr' },
  },
  {
    from: '/inventory/stock-entries',
    to: '/inventory/documents',
    when: (q) => q['type'] === 'Issue',
    drop: ['type', 'purpose'],
    query: { tab: 'si' },
  },
  {
    from: '/inventory/stock-entries',
    to: '/inventory/documents',
    when: (q) => q['type'] === 'Transfer',
    drop: ['type', 'purpose'],
    query: { tab: 'st' },
  },
  { from: '/inventory/stock-entries', to: '/inventory/documents', drop: ['type', 'purpose'] },
  { from: '/inventory/stock-counts', to: '/inventory/documents', query: { tab: 'sa' } },
  // The design-v2 «المستندات» page's old tab ids (the V3 page reuses the path with its own tabs: all/ob/pr/si/st/sa).
  {
    from: '/inventory/documents',
    to: '/inventory/documents',
    when: (q) => q['tab'] === 'receipts' || q['tab'] === 'returns',
    query: { tab: 'pr' },
  },
  {
    from: '/inventory/documents',
    to: '/inventory/documents',
    when: (q) => q['tab'] === 'distributions' || q['tab'] === 'kitchen-issues',
    query: { tab: 'si' },
  },
  {
    from: '/inventory/documents',
    to: '/inventory/documents',
    when: (q) => q['tab'] === 'transfers',
    query: { tab: 'st' },
  },
  {
    from: '/inventory/documents',
    to: '/inventory/documents',
    when: (q) => q['tab'] === 'adjustments',
    query: { tab: 'sa' },
  },
  {
    from: '/inventory/documents',
    to: '/inventory/purchase-orders',
    when: (q) => q['tab'] === 'kitchen-stores' || q['tab'] === 'purchase-orders',
  },
  // association_docs#234: «الأرصدة والحركات» left the menu: it was two reports, and each address opens the one it showed, with
  // its filters. INV3-W0: the old batches page means the balances.
  { from: '/inventory/stock', to: '/reports', query: { m: 'inventory', r: 'stock-ledger' }, when: (q) => q['tab'] === 'ledger' || q['tab'] === 'transactions', drop: ['tab', 'part'] },
  { from: '/inventory/stock', to: '/reports', query: { m: 'inventory', r: 'stock-balance' }, when: (q) => !!q['tab'], drop: ['tab', 'part'] },
  {
    from: '/inventory/stock',
    to: '/reports',
    query: { m: 'inventory', r: 'stock-balance' },
    otherwise: { lacks: ['Inventory.Reports.View', 'Inventory.Stock.View'], query: { r: 'stock-ledger' } },
  },
  { from: '/inventory/batches', to: '/reports', query: { m: 'inventory', r: 'stock-balance' } },
  { from: '/inventory/transactions', to: '/reports', query: { m: 'inventory', r: 'stock-ledger' } },
  { from: '/inventory/categories-units', to: '/inventory/setup', query: { tab: 'groups' } },
  // INV3-W3: the INV2 products page is «الأصناف» V3; its tab ids map through the page's aliases. An old `?open=` was an
  // INV2 product id, gone with the INV3 reset (WD4) - the list opens, never a record.
  { from: '/inventory/products', to: '/inventory/setup', query: { tab: 'uoms' }, when: (q) => UNITS_TABS.includes(q['tab']), drop: ['tab', 'open'] },
  { from: '/inventory/products', to: '/inventory/setup', query: { tab: 'groups' }, when: (q) => GROUPS_TABS.includes(q['tab']), drop: ['tab', 'open'] },
  { from: '/inventory/products', to: '/inventory/items', drop: ['open'] },
  // association_docs#234: «الأصناف» is the list only; its other tabs are sections of the inventory's «الإعدادات».
  { from: '/inventory/items', to: '/inventory/setup', query: { tab: 'attributes' }, when: (q) => q['tab'] === 'attributes' },
  { from: '/inventory/items', to: '/inventory/setup', query: { tab: 'groups' }, when: (q) => GROUPS_TABS.includes(q['tab']) },
  { from: '/inventory/items', to: '/inventory/setup', query: { tab: 'uoms' }, when: (q) => UNITS_TABS.includes(q['tab']) },
  // INV3-W5: an old INV2 report path straight to its V3 report (a second remap in the same navigation never runs).
  ...OLD_INVENTORY_REPORTS.map(([oldKey, newKey, extra]): LegacyRule => ({
    from: `/inventory/reports/${oldKey}`,
    to: '/reports',
    query: { m: 'inventory', r: newKey, ...extra },
  })),
  { from: '/inventory/reports/supplier-catalogue', to: '/inventory/items' },
  { from: '/inventory/reports/:key', to: '/reports', query: { m: 'inventory', r: ':key' } },
  // INV3-W4: «سجل إعارات الصنف» left the reports hub - it is the «العُهدة» section of the item page now. A link that named
  // the item lands on that item's section (a `?name` segment is filled from the query); without one, on the items list.
  {
    from: '/reports',
    to: '/inventory/items/?f.productId',
    when: (q) => q['r'] === 'product-lending-history' && !!q['f.productId'],
    drop: LENDING_HISTORY_REPORT_PARAMS,
    query: { section: 'lending' },
  },
  {
    from: '/reports',
    to: '/inventory/items',
    when: (q) => q['r'] === 'product-lending-history',
    drop: LENDING_HISTORY_REPORT_PARAMS,
  },
  // INV3-W5 (WD6): the INV2 inventory reports land on the nearest V3 report (a movement type pre-filtered on the ledger).
  ...OLD_INVENTORY_REPORTS.map(([oldKey, newKey, extra]): LegacyRule => ({
    from: '/reports',
    to: '/reports',
    when: (q) => q['r'] === oldKey,
    query: { m: 'inventory', r: newKey, ...extra },
  })),
  {
    from: '/reports',
    to: '/inventory/items',
    when: (q) => q['r'] === 'supplier-catalogue',
    drop: ['m', 'r', 'page', 'pageSize'],
  },
  // J5 (D-5): inventory setup moved out of the Settings hub into the inventory's own setup page.
  { from: '/inventory/warehouses', to: '/inventory/setup', query: { tab: 'warehouses' } },
  { from: '/inventory/contribution-kinds', to: '/inventory/setup', query: { tab: 'settings' } },
  { from: '/inventory/settings', to: '/inventory/setup', query: { tab: 'settings' } },
  { from: '/settings', to: '/inventory/setup', query: { tab: 'warehouses' }, when: (q) => q['s'] === 'warehouses', drop: ['s'] },
  { from: '/settings', to: '/inventory/setup', query: { tab: 'settings' }, when: (q) => q['s'] === 'inventory' || q['s'] === 'contribution-kinds', drop: ['s'] },

  // Suppliers & beneficiaries
  { from: '/suppliers/list', to: '/suppliers' },
  // association_docs#234: «حسب الصنف» is gone, its address opens the items; the types are inventory setup.
  { from: '/suppliers/catalogue', to: '/inventory/items' },
  { from: '/suppliers', to: '/inventory/items', when: (q) => q['tab'] === 'catalogue', drop: ['tab'] },
  { from: '/suppliers', to: '/inventory/setup', query: { tab: 'supplier-types' }, when: (q) => q['tab'] === 'types' },
  // RD2 (P10): the FC-era /families URLs land on the families list. BRD: the waiting list is one of its ready lists.
  // Query parameters are kept.
  { from: '/families', to: '/beneficiaries', query: { 'f.onWaitingList': 'yes' }, when: (q) => q['tab'] === 'waiting', drop: ['tab'] },
  { from: '/beneficiaries/waiting', to: '/beneficiaries', query: { 'f.onWaitingList': 'yes' }, drop: ['tab'] },
  // association_docs#270: the sponsors were a tab of «الكفالات»; they are a page again.
  { from: '/sponsorships', to: '/sponsors', when: (q) => q['tab'] === 'people', drop: ['tab'] },
  { from: '/families', to: '/beneficiaries' },
  { from: '/families/list', to: '/beneficiaries' },
  { from: '/beneficiaries/list', to: '/beneficiaries' },
  // RD2 (A4): the beneficiaries' settings moved out of the main Settings hub into the module («إعدادات الوحدة»).
  { from: '/beneficiaries/lookups', to: '/beneficiaries/settings/gov' },
  {
    from: '/settings',
    to: '/beneficiaries/settings/gov',
    when: (q) => q['s'] === 'ben-lookups',
    drop: ['s'],
  },

  // Kitchen (KW0: KITCHEN-V2-WEB-PLAN §1, the prototype's IA). Production orders, plans and deliveries are gone with their
  // records (KV2), so an old order / plan / delivery link lands on its new list.
  { from: '/kitchen/dashboard', to: '/kitchen' },
  // association_docs#102: the insights were the tab `home` of «المطبخ» and are a report now. An address with a line's window
  // open is about the line, so it stays on the page that opens it.
  { from: '/kitchen', to: '/reports', query: { m: 'kitchen', r: 'overview' }, when: (q) => q['tab'] === 'home' && !q['open'], drop: ['tab'] },
  { from: '/kitchen', to: '/kitchen', when: (q) => q['tab'] === 'home', drop: ['tab'] },
  // association_docs#103: the production board is gone; the lines open on their list «اليوم».
  { from: '/kitchen', to: '/kitchen/production', query: { tab: 'lines' }, when: (q) => q['tab'] === 'board' || q['tab'] === 'today' },
  { from: '/kitchen/staff', to: '/kitchen' },
  { from: '/kitchen/deliveries', to: '/kitchen/supply', query: { tab: 'transfers' } },
  { from: '/kitchen/stock', to: '/kitchen/supply', query: { tab: 'store' } },
  { from: '/kitchen/write-offs', to: '/kitchen/supply', query: { tab: 'write-offs' } },
  // association_docs#98: returns and write-offs are one list, and `part` is the kind it opens on.
  { from: '/kitchen/returns', to: '/kitchen/supply', query: { tab: 'returns', part: 'returns' } },
  { from: '/kitchen/meal-batches', to: '/kitchen/meals', query: { tab: 'batches' } },
  { from: '/kitchen/distributions', to: '/kitchen/meals', query: { tab: 'distributions' } },
  { from: '/kitchen/waste', to: '/kitchen/meals', query: { tab: 'waste' } },
  // KPW-1: planning is gone - every planning URL lands on the production requests.
  { from: '/kitchen/plans', to: '/kitchen/production', query: { tab: 'lines' }, drop: ['open'] },
  { from: '/kitchen/plans/:id', to: '/kitchen/production', query: { tab: 'lines' } },
  { from: '/kitchen/planning', to: '/kitchen/production', query: { tab: 'lines' }, drop: ['tab', 'open'] },
  { from: '/kitchen/operational-plans/:id', to: '/kitchen/production', query: { tab: 'lines' } },
  { from: '/kitchen/meal-plans/:id', to: '/kitchen/production', query: { tab: 'lines' } },
  { from: '/kitchen/production/:id', to: '/kitchen/production', query: { tab: 'lines' } },
  { from: '/kitchen/extras/:id', to: '/kitchen/production', query: { tab: 'lines' } },
  { from: '/kitchen/purchase-orders', to: '/kitchen/supply', query: { tab: 'purchase-orders' } },
  { from: '/kitchen/kitchens', to: '/kitchen/setup', query: { tab: 'production-settings' } },
  { from: '/kitchen/seasons', to: '/kitchen/production', query: { tab: 'lines' } },
  { from: '/kitchen/recipes', to: '/kitchen/production', query: { tab: 'meals' } },
  { from: '/kitchen/reports/:key', to: '/reports', query: { m: 'kitchen', r: ':key' } },
  // K-R1 (navigation B): every rule points straight at its final page (a conditional rule fires only on the URL the
  // user asked for, never on one another rule produced).
  // The KV1 «الإنتاج» (orders / plans / extras) used the path the new «الإنتاج» page owns: only an old tab (or none)
  // is redirected; a K-R1 tab id is the new page.
  { from: '/kitchen/production', to: '/kitchen/production', query: { tab: 'lines' }, when: (q) => q['tab'] === 'plans', drop: ['open'] },
  {
    from: '/kitchen/production',
    to: '/kitchen/production',
    query: { tab: 'lines' },
    when: (q) => q['tab'] !== 'plans' && !KITCHEN_PRODUCTION_TABS.includes(q['tab'] ?? ''),
    drop: ['open', 'new'],
  },
  // KV2's «بنود الإنتاج» and «طلبات الإنتاج» pages → «الإنتاج» (a tab carries).
  { from: '/kitchen/lines', to: '/kitchen/production', query: { tab: 'lines' }, when: (q) => !q['tab'] },
  { from: '/kitchen/lines', to: '/kitchen/production' },
  { from: '/kitchen/requests', to: '/kitchen/production', query: { tab: 'lines' }, drop: ['open', 'new'] },
  // KV1's «المواد» → today's «المواد».
  { from: '/kitchen/materials', to: '/kitchen/supply', query: { tab: 'material-requests' }, when: (q) => !q['tab'] || q['tab'] === 'requests', drop: ['new'] },
  { from: '/kitchen/materials', to: '/kitchen/supply', query: { tab: 'transfers' }, when: (q) => q['tab'] === 'deliveries', drop: ['open'] },
  { from: '/kitchen/materials', to: '/kitchen/supply', query: { tab: 'store' }, when: (q) => q['tab'] === 'stock' },
  { from: '/kitchen/materials', to: '/kitchen/supply', query: { part: 'returns' }, when: (q) => q['tab'] === 'returns' },
  { from: '/kitchen/materials', to: '/kitchen/supply', when: (q) => q['tab'] === 'write-offs' },
  // KV2's «مواد المطبخ حسب البند» → «المواد» (a tab carries).
  { from: '/kitchen/store', to: '/kitchen/supply', query: { tab: 'store' }, when: (q) => !q['tab'] },
  { from: '/kitchen/store', to: '/kitchen/supply', query: { part: 'returns' }, when: (q) => q['tab'] === 'returns' },
  { from: '/kitchen/store', to: '/kitchen/supply' },
  // association_docs#88: «الوجبات والوصفات» moved from the setup page to «الإنتاج». KV2's page of that name lands there too; its
  // other tabs and «سجل الحذف» are on «الإعدادات».
  { from: '/kitchen/setup', to: '/kitchen/production', query: { tab: 'meals' }, when: (q) => MEALS_SETUP_TABS.includes(q['tab'] ?? '') },
  { from: '/kitchen/masters', to: '/kitchen/production', query: { tab: 'meals' }, when: (q) => !q['tab'] || MEALS_SETUP_TABS.includes(q['tab']) },
  { from: '/kitchen/masters', to: '/kitchen/setup' },
  { from: '/kitchen/deletion-log', to: '/kitchen/setup', query: { tab: 'log' } },
  // The one path both IAs use: the old recipes list was /kitchen/meals (bare or `?open=<meal>`); the new page is always
  // linked with its tab (`IaPage.requiresTab`), so an old URL (never a `tab`) keeps meaning the recipes list.
  { from: '/kitchen/meals', to: '/kitchen/production', query: { tab: 'meals' }, when: (q) => !('tab' in q) },

  // Finance
  { from: '/finance/dashboard', to: '/finance' },
  // NOAPP: the approvals queue is gone - an old link lands on the register.
  { from: '/finance/approvals', to: '/finance/transactions', query: { tab: 'register' } },
  { from: '/finance/reconciliations', to: '/finance/accounts', query: { tab: 'reconciliations' } },
  { from: '/finance/reports', to: '/reports', query: { m: 'finance' } },
  // FRD W7: the Finance settings are a page again (`fset`, /finance/settings); the old /settings sections land there. The
  // funds have a page of their own, /finance/funds.
  { from: '/finance/categories', to: '/finance/settings', query: { tab: 'categories' } },
  { from: '/settings', to: '/finance/funds', when: (q) => q['s'] === 'funds', drop: ['s'] },
  { from: '/settings', to: '/finance/settings', query: { tab: 'categories' }, when: (q) => q['s'] === 'categories', drop: ['s'] },
  { from: '/settings', to: '/finance/settings', query: { tab: 'settings' }, when: (q) => q['s'] === 'finance', drop: ['s'] },
  // association_docs#156: the loan setup left the loans page for `fset`; its one page began with the types.
  { from: '/finance/loans', to: '/finance/settings', query: { tab: 'loan-types' }, when: (q) => q['tab'] === 'setup' },
  // The funds were the first tab of `fset`: an address with no tab that opens a record or a form is one of theirs. The bare
  // address names its tab, so that a category opened from there never reads as a fund's link.
  { from: '/finance/settings', to: '/finance/funds', when: (q) => q['tab'] === 'funds', drop: ['tab'] },
  { from: '/finance/settings', to: '/finance/funds', when: (q) => !q['tab'] && (!!q['open'] || !!q['new']), drop: ['tab'] },
  { from: '/finance/settings', to: '/finance/settings', query: { tab: 'categories' }, when: (q) => !q['tab'], orFirstAllowedTab: true },
  // association_docs#224, #225: the simple entries, the open amounts and the party accounts are gone; «الحركات» holds the documents.
  // A tab's address opened a record or a form of its own, which means nothing on the register.
  { from: '/finance/transactions', to: '/finance/transactions', query: { tab: 'register' }, when: (q) => ['entries', 'open', 'parties'].includes(q['tab'] ?? ''), drop: ['open', 'new', 'view', 'page', 'pageSize', 'search', 'status', 'type'] },
  { from: '/finance/entries/:id', to: '/finance/transactions', query: { tab: 'register' }, drop: ['open'] },
  // SPN: the old Finance sponsorships and programs are gone (their records too) - land on the engine's list.
  { from: '/finance/sponsorships', to: '/sponsorships', query: { tab: 'sponsorships' }, drop: ['tab', 'open'] },
  { from: '/finance/sponsorships/:id', to: '/sponsorships', query: { tab: 'sponsorships' }, drop: ['tab', 'open'] },
  // RAP (2026-12): fixed assets and payroll posting are gone - their pages (and a payroll month's page) land on the
  // finance overview; the old tab and record id mean nothing there.
  { from: '/finance/assets', to: '/finance', drop: ['tab', 'open'] },
  { from: '/finance/payroll', to: '/finance', drop: ['tab', 'open'] },
  { from: '/finance/payroll/:id', to: '/finance', drop: ['tab', 'open'] },
];

export interface LegacyTarget {
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
}

function match(pattern: string, path: string): Record<string, string> | null {
  const p = pattern.split('/');
  const s = path.split('/');
  if (p.length !== s.length) return null;
  const params: Record<string, string> = {};
  for (let i = 0; i < p.length; i++) {
    if (p[i].startsWith(':')) {
      if (!s[i]) return null;
      params[p[i].slice(1)] = s[i];
    } else if (p[i] !== s[i]) return null;
  }
  return params;
}

/** `:name` is a captured path segment; `?name` (a `to` segment only) is read from the incoming query. */
const fill = (
  value: string,
  params: Record<string, string>,
  query: Readonly<Record<string, string>> = {},
) =>
  value.startsWith(':')
    ? (params[value.slice(1)] ?? '')
    : value.startsWith('?')
      ? (query[value.slice(1)] ?? '')
      : value;

/** The rule an old path matches, with its captured `:params`, or null (the path is current). */
export function legacyRuleFor(
  path: string,
  query: Readonly<Record<string, string>> = {},
): { rule: LegacyRule; params: Record<string, string> } | null {
  const clean = path.length > 1 ? path.replace(/\/+$/, '') : path;
  for (const rule of LEGACY_RULES) {
    const params = match(rule.from, clean);
    if (params && (!rule.when || rule.when(query))) return { rule, params };
  }
  return null;
}

/** An old path + query → the new path + query (old query kept, the rule's tab added), or null when already current. */
export function legacyTarget(
  path: string,
  query: Readonly<Record<string, string>> = {},
): LegacyTarget | null {
  const hit = legacyRuleFor(path, query);
  if (!hit) return null;
  const { rule, params } = hit;
  const added: Record<string, string> = {};
  for (const [k, v] of Object.entries(rule.query ?? {})) added[k] = fill(v, params);
  const to = rule.to
    .split('/')
    .map((seg) => fill(seg, params, query))
    .join('/');
  const kept = Object.fromEntries(
    Object.entries(query).filter(([k]) => !(rule.drop ?? []).includes(k)),
  );
  return { path: to, query: { ...kept, ...added } };
}

/** Same as `legacyTarget` for a full URL string (`/a/b?x=1`); returns the URL itself when it is already current. */
export function legacyUrl(url: string): string {
  const [path, search = ''] = url.split('?');
  const query = Object.fromEntries(new URLSearchParams(search));
  const target = legacyTarget(path, query);
  if (!target) return url;
  const qs = new URLSearchParams(target.query).toString();
  return qs ? `${target.path}?${qs}` : target.path;
}
