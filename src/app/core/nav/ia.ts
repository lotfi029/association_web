// D1 (design v2) — the new information architecture as plain data: the nav items (Home, five module groups, Reports,
// Settings) and, per page, the tabs that host today's screens (docs/DESIGN-V2-PLAN.md §1.2, D-4).
//
// This file is deliberately import-free at runtime (`import type` only): the app reads it through `nav.config.ts` /
// `app.routes.ts`, and the live proofs (`e2e/cloud/*.mjs`, Node's type stripping) read the very same object to know
// which nav a role must see and which tab an old URL lands on — one source, no copy.
//
// Permission rule (N3): a TAB keeps its old route's guard exactly (`anyOf`, or `allOf` where the old route stacked two
// guards); a PAGE (nav item, page shell) is the union of its tabs — shown when any tab is.
import type { Permission } from '@core/permissions/permissions';

/** The nav icons (a subset of `ui/icon`'s names — `core` may not import `ui`; the sidebar checks the assignment). */
export type IaIcon =
  | 'house'
  | 'clock'
  | 'users'
  | 'calendar'
  | 'building'
  | 'shield'
  | 'package'
  | 'dashboard'
  | 'file'
  | 'clipboard'
  | 'layers'
  | 'box'
  | 'heart'
  | 'truck'
  | 'chef'
  | 'flame'
  | 'utensils'
  | 'settings'
  | 'wallet'
  | 'repeat'
  | 'landmark'
  | 'chartColumn'
  | 'handCoins'
  // UIA-S (plan §S.4): one icon per page inside a module.
  | 'user'
  | 'handHeart'
  | 'salad'
  | 'store'
  | 'bookOpen'
  | 'monitor'
  | 'banknote'
  // INV2-S7: «حركات المخزون».
  | 'list'
  // INV2-S8: «الجرد».
  | 'scale'
  // KW0: «سجل الحذف» (kitchen).
  | 'trash';

/** The header scope a tab filters by (the old URL-prefix rule, now per tab). */
export type IaScope = 'warehouse' | 'fund' | null;

export interface IaTab {
  readonly id: string;
  readonly label: string;
  /** The old route's guard: any one of these. */
  readonly anyOf: readonly Permission[];
  /** A second, stacked guard of the old route: all of these as well. */
  readonly allOf?: readonly Permission[];
  readonly badgeKeys?: readonly string[];
  readonly scope: IaScope;
  /** Route `data.context` the hosted component reads (the shared kitchen-store / staff screens). */
  readonly context?: 'inventory' | 'kitchen' | 'hr';
  /** D2: the side-list group a section sits under (a `layout: 'side'` page — Settings). */
  readonly group?: string;
  /** BRD: a sub-screen of another tab of the page (that tab's id). It keeps its own address and guard, but the tab strip
   * does not list it: the strip shows its parent as active, and the parent tab links to it. */
  readonly under?: string;
  /** association_docs#88: old records that left the menu. The tab keeps its address and guard, but it brings no page to the
   * menu, and the tab strip lists it only while it is on screen or work waits in it. It comes last on its page, so the bare
   * address opens a listed tab first. */
  readonly unlisted?: true;
}

/** D4: a page header action — opens a tab's create form (`?<tabParam>=<tab>&new=1`), shown with its permission. */
export interface IaAction {
  readonly id: string;
  readonly label: string;
  readonly detail?: string;
  readonly tab: string;
  readonly permission: Permission;
  /** Extra query the form reads (e.g. the finance document kind). */
  readonly query?: Readonly<Record<string, string>>;
}

export interface IaPage {
  /** The nav id (`data-nav-id`), the artboard's Sidebar `active` key. */
  readonly id: string;
  readonly label: string;
  /** The page header title (the artboard's h1) when it differs from the nav label. */
  readonly title?: string;
  readonly subtitle?: string;
  readonly icon: IaIcon;
  readonly path: string;
  /** Other path prefixes this page owns for the sidebar's active item (its records' pages outside `path`). */
  readonly ownsPaths?: readonly string[];
  /** The query param that selects a tab (`tab`; `s` for Settings, `m` for Reports). */
  readonly tabParam: 'tab' | 's' | 'm';
  /** Always linked with its tab param (the bare path is an old URL of another screen — see `legacy-map.ts`). */
  readonly requiresTab?: boolean;
  /** D2 (artboards Reports / Settings): the tabs as a two-pane side list instead of a tab strip; UIA-R: `catalog` — the
   * Reports catalog with no `r`, the report full width with it. */
  readonly layout?: 'side' | 'catalog';
  /** D4: «جديد» actions of the page header (several → a menu). */
  readonly actionsLabel?: string;
  readonly actions?: readonly IaAction[];
  /** BS-W6: the tab a URL with no tab but `?open=` / `?new=` lands on (the tab that hosts the drawer) — so a link from
   * before a dashboard tab was put first keeps opening its record. */
  readonly drawerTab?: string;
  /** RD2 (redesign v2, A4): the section is the path segment after `path` (`/beneficiaries/settings/:section`), not a
   * query parameter - a side-list page whose links are real paths. */
  readonly tabFromPath?: boolean;
  /** CAT: old tab ids that now mean another tab (a tab that was split or renamed), so stored links keep working. */
  readonly tabAliases?: Readonly<Record<string, string>>;
  /** The module's own settings, off its menu: «إعدادات الوحدات» links to the page, and so does every page of the module
   * (`HubPage`) for who may open one of its tabs. It keeps its address and guards. */
  readonly unlisted?: true;
  readonly tabs: readonly IaTab[];
}

export interface IaGroup {
  /** `data-mod-id` of the collapsible group; `null` for the root items (Home, Reports, Settings). */
  readonly id: string | null;
  readonly label: string;
  readonly icon: IaIcon;
  readonly pages: readonly IaPage[];
}

const tab = (
  id: string,
  label: string,
  anyOf: readonly Permission[],
  scope: IaScope,
  extra: Partial<IaTab> = {},
): IaTab => ({
  id,
  label,
  anyOf,
  scope,
  ...extra,
});

export const IA_HOME: IaPage = {
  id: 'home',
  label: 'الرئيسية',
  icon: 'house',
  path: '/home',
  tabParam: 'tab',
  // Home is for every signed-in user (N2); its blocks gate themselves.
  tabs: [],
};

/** The page of each module's own settings, in the order «إعدادات الوحدات» lists them. */
export const MODULE_SETTINGS_PAGES: readonly string[] = ['bset', 'invsetup', 'ksetup', 'fset'];

export const IA_GROUPS: readonly IaGroup[] = [
  {
    id: 'hr',
    label: 'الموارد البشرية',
    icon: 'users',
    pages: [
      {
        id: 'emps',
        label: 'الموظفون',
        icon: 'user',
        path: '/employees',
        tabParam: 'tab',
        tabs: [tab('list', 'الموظفون', ['HR.Employees.View'], null)],
      },
      {
        id: 'org',
        label: 'الأقسام',
        icon: 'building',
        path: '/departments',
        tabParam: 'tab',
        tabs: [tab('departments', 'الأقسام', ['HR.Departments.View'], null)],
      },
      {
        id: 'roles',
        label: 'الأدوار والصلاحيات',
        icon: 'shield',
        path: '/roles',
        tabParam: 'tab',
        tabs: [tab('roles', 'الأدوار والصلاحيات', ['Identity.Roles.View'], null)],
      },
    ],
  },
  {
    id: 'inv',
    label: 'المخزون',
    icon: 'package',
    pages: [
      {
        id: 'invov',
        label: 'نظرة عامة',
        title: 'المخزون — نظرة عامة',
        icon: 'dashboard',
        path: '/inventory',
        tabParam: 'tab',
        tabs: [tab('overview', 'نظرة عامة', ['Inventory.Dashboard.View'], null)],
      },
      {
        // INV3-W2 (web V3 plan WD1, prototype nav «المستندات»): the five V3 documents. One list per tab - «الكل» (every type the
        // caller may view, `/api/inventory/documents`) or one type (its own route); a document is its own page
        // (`/inventory/documents/<id>`, `/inventory/documents/new?type=`). Each tab is gated by its type's View permission
        // (OB `OpeningBalances.View`; PR / SI / ST `StockEntries.View`; SA `StockCounts.View`). V3 accepts no
        // `Kitchen.Store.*` here (C3). A header action lands on the type's tab with `?new=1&type=…` (the create window).
        id: 'docs',
        label: 'المستندات',
        title: 'المستندات',
        // FIX-V1: a V3 document is submitted («إرسال», J), never «اعتماد» - the status words are Draft → Submitted → Cancelled.
        subtitle: 'خمسة أنواع فقط — لكل نوع عمل واحد واضح. الحالة: مسودة ← مُرسل ← ملغى.',
        icon: 'list',
        path: '/inventory/documents',
        tabParam: 'tab',
        actionsLabel: 'مستند جديد',
        actions: [
          {
            id: 'ob',
            label: 'رصيد أول المدة',
            detail: 'إدخال الأرصدة القائمة',
            tab: 'ob',
            permission: 'Inventory.OpeningBalances.Create',
            query: { type: 'OpeningBalance' },
          },
          {
            id: 'pr',
            label: 'استلام',
            detail: 'شراء أو تبرع عيني',
            tab: 'pr',
            permission: 'Inventory.StockEntries.Create',
            query: { type: 'PurchaseReceipt' },
          },
          {
            id: 'si',
            label: 'صرف',
            detail: 'لأسرة أو استخدام داخلي',
            tab: 'si',
            permission: 'Inventory.StockEntries.Create',
            query: { type: 'StockIssue' },
          },
          {
            id: 'st',
            label: 'تحويل',
            detail: 'نقل بين مخزنين',
            tab: 'st',
            permission: 'Inventory.StockEntries.Create',
            query: { type: 'StockTransfer' },
          },
          {
            id: 'sa',
            label: 'تسوية',
            detail: 'تصحيح بعد جرد فعلي',
            tab: 'sa',
            permission: 'Inventory.StockCounts.Create',
            query: { type: 'StockAdjustment' },
          },
        ],
        tabs: [
          tab(
            'all',
            'الكل',
            [
              'Inventory.StockEntries.View',
              'Inventory.StockCounts.View',
              'Inventory.OpeningBalances.View',
            ],
            'warehouse',
            { badgeKeys: ['dDoc'] },
          ),
          tab('ob', 'رصيد أول المدة', ['Inventory.OpeningBalances.View'], 'warehouse'),
          tab('pr', 'الاستلام', ['Inventory.StockEntries.View'], 'warehouse'),
          tab('si', 'الصرف', ['Inventory.StockEntries.View'], 'warehouse'),
          tab('st', 'التحويل', ['Inventory.StockEntries.View'], 'warehouse', {
            badgeKeys: ['trDoc'],
          }),
          tab('sa', 'التسوية', ['Inventory.StockCounts.View'], 'warehouse', { badgeKeys: ['dSa'] }),
        ],
      },
      {
        // INV2-S8 (prototype nav «أوامر الشراء»): the purchase orders and the Inventory kitchen-store view, the two tabs
        // the retired «المستندات» page used to carry (D-4: prototype `ipos`, `ikstore`).
        id: 'invpo',
        label: 'أوامر الشراء',
        title: 'أوامر الشراء',
        icon: 'store',
        path: '/inventory/purchase-orders',
        tabParam: 'tab',
        // PNK: the kitchen-stores tab is gone (warehouse categories replace kitchen stores).
        tabAliases: { 'kitchen-stores': 'purchase-orders' },
        tabs: [
          // INV3-W5 (WD3, G4): V3 purchase orders are `Inventory.PurchaseOrders.*` only - no Kitchen.Store alternative.
          tab('purchase-orders', 'أوامر الشراء', ['Inventory.PurchaseOrders.View'], 'warehouse', {
            context: 'inventory',
            badgeKeys: ['openPo'],
          }),
        ],
      },
      {
        // LR (plan §11): lending & retirement «الإعارة والتكهين».
        id: 'lend',
        label: 'الإعارة',
        title: 'الإعارة والتكهين',
        icon: 'repeat',
        path: '/inventory/lending',
        tabParam: 'tab',
        actions: [
          {
            id: 'lending',
            label: 'إعارة جديدة',
            detail: 'أجهزة تُسلَّم لمستفيد وتعود',
            tab: 'lendings',
            permission: 'Inventory.Lending.Manage',
          },
        ],
        tabs: [
          tab('dash', 'لوحة الإعارة', ['Inventory.Lending.View'], 'warehouse'),
          tab('lendings', 'الإعارات', ['Inventory.Lending.View'], 'warehouse'),
          tab('units', 'الأجهزة', ['Inventory.Lending.View'], 'warehouse'),
          tab(
            'retirement',
            'طلبات التكهين',
            ['Inventory.Retirement.Request'],
            'warehouse',
          ),
        ],
      },
      {
        id: 'stock',
        label: 'الأرصدة والحركات',
        icon: 'layers',
        path: '/inventory/stock',
        tabParam: 'tab',
        // INV3-W5: the two V3 reports embedded (AF-7 gates); the INV2 tab ids land on them.
        tabAliases: { stock: 'balance', transactions: 'ledger', batches: 'balance' },
        tabs: [
          tab(
            'balance',
            'الأرصدة',
            ['Inventory.Reports.View', 'Inventory.Stock.View'],
            'warehouse',
          ),
          tab(
            'ledger',
            'دفتر الحركة',
            ['Inventory.Reports.View', 'Inventory.Transactions.View'],
            'warehouse',
          ),
        ],
      },
      {
        // INV3-W3: the V3 masters - items (plain / template / variant), attributes, the item-group tree and the units
        // with their global conversions. The INV2 tab ids land on their V3 tabs.
        id: 'items',
        label: 'الأصناف',
        icon: 'box',
        path: '/inventory/items',
        tabParam: 'tab',
        // ITEM-ATTR (owner, 2026-11-18): attributes, groups and units are back here from «إعداد المخزون».
        tabAliases: { products: 'items', categories: 'groups', 'categories-units': 'groups', units: 'uoms' },
        tabs: [
          tab('items', 'الأصناف', ['Inventory.Products.View'], null),
          tab('attributes', 'السمات', ['Inventory.ItemAttributes.View', 'Inventory.Products.View'], null),
          tab('groups', 'الأقسام', ['Inventory.Categories.View'], null),
          tab('uoms', 'الوحدات والتحويل', ['Inventory.Units.View'], null),
        ],
      },
      {
        // J5 (design J, D-5): «إعداد المخزون» - the setup that lived in the Settings hub (warehouses, inventory settings).
        // ITEM-ATTR: groups, units and attributes went back to «الأصناف»; their old setup tabs redirect (legacy-map.ts).
        id: 'invsetup',
        label: 'إعداد المخزون',
        icon: 'settings',
        path: '/inventory/setup',
        tabParam: 'tab',
        tabs: [
          tab('warehouses', 'المخازن وأمناؤها', ['Inventory.Warehouses.View'], null),
          tab('categories', 'الفئات', ['Inventory.Warehouses.View'], null),
          tab('settings', 'الإعدادات', ['Inventory.Settings.Manage'], null),
        ],
      },
      {
        // RD2 (A1): the vendor Suppliers page (outside the beneficiaries module) moved here from «الأسر والموردون».
        id: 'sups',
        // FIX-S2: vendors only — donors and sponsors are «الكفلاء والمتبرعون» (`/sponsors`).
        label: 'الموردون',
        icon: 'truck',
        path: '/suppliers',
        tabParam: 'tab',
        tabs: [
          tab('list', 'الموردون', ['Inventory.Suppliers.View'], null),
          tab('catalogue', 'حسب الصنف', ['Inventory.Suppliers.View'], null, {
            allOf: ['Inventory.SupplierProducts.View'],
          }),
          tab('types', 'أنواع الموردين', ['Inventory.Suppliers.View'], null),
        ],
      },
    ],
  },
  {
    // BRD (the owner's design): four pages - الأسر · الاحتياجات · الكفالات · الإعدادات. The waiting list is one of the families
    // list's ready lists, the sponsors a tab of «الكفالات». The group id stays `bensup` (pins, proofs).
    id: 'bensup',
    label: 'الأسر والكفالات',
    icon: 'handHeart',
    pages: [
      {
        id: 'bens',
        label: 'الأسر',
        icon: 'handHeart',
        path: '/beneficiaries',
        tabParam: 'tab',
        tabs: [tab('list', 'الأسر', ['Inventory.Beneficiaries.View'], null)],
      },
      {
        // NWF N5 (05 `needs-board`): every family's needs on one page - tiles, «أصبح متاحًا», filters, one-press actions.
        // Finance staff (`Beneficiaries.Needs.ViewMoney`) see money needs only.
        // The badge counts what the user can execute now (`GET /api/needs/facets`, `byTurn.Now`).
        id: 'bneeds',
        label: 'الاحتياجات',
        title: 'الاحتياجات',
        icon: 'package',
        path: '/beneficiaries/needs',
        tabParam: 'tab',
        tabs: [tab('board', 'الاحتياجات', ['Inventory.Beneficiaries.View', 'Beneficiaries.Needs.ViewMoney'], null, { badgeKeys: ['needsNow'] })],
      },
      {
        // SPN: the sponsorship engine. BRD: four tabs - what to do now, every sponsorship, the sponsors, the reports.
        // The engine's other screens keep their addresses as sub-screens (`under`) of the tab they belong to.
        // A record opens in its window (`?open=`); a sponsorship also has a page (`/sponsorships/<id>`).
        id: 'spn',
        label: 'الكفالات',
        icon: 'heart',
        path: '/sponsorships',
        ownsPaths: ['/sponsors'],
        tabParam: 'tab',
        drawerTab: 'sponsorships',
        // The header's «جديد»: each opens the create window of the screen that owns it (`?new=1`).
        actions: [
          { id: 'sponsorship', label: 'كفالة جديدة', tab: 'sponsorships', permission: 'Beneficiaries.Sponsorships.Manage' },
          { id: 'sponsor', label: 'كفيل جديد', tab: 'people', permission: 'Inventory.Suppliers.Create' },
          { id: 'payment', label: 'تسجيل دفعة', detail: 'مبلغ دفعه كفيل', tab: 'payments', permission: 'Beneficiaries.SponsorPayments.Record' },
        ],
        tabs: [
          tab('now', 'المطلوب الآن', ['Beneficiaries.Sponsorships.View'], null),
          tab('sponsorships', 'كل الكفالات', ['Beneficiaries.Sponsorships.View'], null),
          // The sponsors list's own gate (`GET /api/spn/sponsors`): Suppliers.View OR Beneficiaries.Sponsorships.View.
          tab('people', 'الكفلاء', ['Inventory.Suppliers.View', 'Beneficiaries.Sponsorships.View'], null),
          tab('reports', 'التقارير', ['Beneficiaries.Sponsorships.View'], null),
          tab('due', 'المستحقات القادمة', ['Beneficiaries.Sponsorships.View'], null, { under: 'now' }),
          tab('orders', 'أوامر الصرف', ['Beneficiaries.Sponsorships.View'], null, { under: 'now' }),
          tab('payments', 'الدفعات', ['Beneficiaries.Sponsorships.View'], null, { under: 'now' }),
          tab('dashboard', 'لوحة الكفالات', ['Beneficiaries.Sponsorships.View'], null, { under: 'now' }),
          tab('needs', 'احتياجات الكفالات', ['Beneficiaries.Sponsorships.View'], null, { under: 'sponsorships' }),
          tab('settings', 'إعدادات الكفالات', ['Beneficiaries.Sponsorships.Settings'], null, { under: 'sponsorships' }),
        ],
      },
      {
        // RD2 (A4, plan §3): the module's own settings - moved from Settings → «البيانات الأساسية للمستفيدين» (that tab
        // is gone; its URLs redirect here). Each section is a path segment (`/beneficiaries/settings/<id>`).
        // BRD (owner 2026-12-23): one flat list with a search - the fourteen lists and the sponsorship period types.
        id: 'bset',
        label: 'الإعدادات',
        title: 'الإعدادات',
        subtitle: 'القوائم التي تظهر عند تسجيل الأسر والاحتياجات. التعطيل لا يحذف شيئًا.',
        icon: 'settings',
        path: '/beneficiaries/settings',
        tabParam: 's',
        layout: 'side',
        tabFromPath: true,
        tabs: [
          tab('gov', 'المحافظات', ['Beneficiaries.Settings.Manage'], null),
          tab('centers', 'المراكز والأقسام', ['Beneficiaries.Settings.Manage'], null),
          tab('villages', 'القرى والشياخات', ['Beneficiaries.Settings.Manage'], null),
          tab('ct', 'أنواع الحالة', ['Beneficiaries.Settings.Manage'], null),
          tab('prio', 'الأولويات', ['Beneficiaries.Settings.Manage'], null),
          tab('is', 'حالات الدخل', ['Beneficiaries.Settings.Manage'], null),
          tab('social', 'الحالة الاجتماعية', ['Beneficiaries.Settings.Manage'], null),
          tab('edu', 'التعليم', ['Beneficiaries.Settings.Manage'], null),
          tab('work', 'العمل', ['Beneficiaries.Settings.Manage'], null),
          tab('health', 'الحالة الصحية', ['Beneficiaries.Settings.Manage'], null),
          tab('inc', 'أنواع الدخل', ['Beneficiaries.Settings.Manage'], null),
          tab('exp', 'أنواع المصروفات', ['Beneficiaries.Settings.Manage'], null),
          tab('tree', 'شجرة الاحتياجات', ['Beneficiaries.Settings.Manage'], null),
          tab('doc', 'أنواع المستندات', ['Beneficiaries.Settings.Manage'], null),
          // The sponsorship period types: the engine's own list and gate, moved here from the sponsorships settings tab.
          tab('periods', 'فترات الكفالة', ['Beneficiaries.Sponsorships.Settings'], null),
        ],
      },
    ],
  },
  {
    id: 'kit',
    label: 'المطبخ',
    icon: 'chef',
    // association_docs#88 (spec #109): five pages named after the work - المطبخ · الإنتاج · المواد · الوجبات · الإعدادات. The page
    // ids, paths and tab ids are the ones from before (pins and stored links hold them); only «الوجبات والوصفات» moved, from
    // the setup page to «الإنتاج». Every old kitchen URL is a redirect (legacy-map.ts).
    pages: [
      {
        id: 'ktoday',
        label: 'المطبخ',
        icon: 'dashboard',
        path: '/kitchen',
        tabParam: 'tab',
        // One page (association_docs#103): quick buttons, what waits for a decision, four figures. The board's `tab=board` and
        // `tab=today` open the lines, and `tab=home`, the old insights, a report (legacy-map.ts).
        tabs: [tab('now', 'نظرة عامة', ['Kitchen.Dashboard.View', 'Kitchen.Production.View'], null)],
      },
      {
        // The lines, and the meals with their recipes. Always linked with its tab: the old KV1 «الإنتاج» page used this path
        // too (legacy-map.ts).
        id: 'kprod',
        label: 'الإنتاج',
        icon: 'flame',
        path: '/kitchen/production',
        ownsPaths: [
          '/kitchen/lines',
          '/kitchen/runs',
          '/kitchen/extras',
          '/kitchen/operational-plans',
          '/kitchen/meal-plans',
          '/kitchen/masters',
          '/kitchen/recipe-versions',
        ],
        tabParam: 'tab',
        requiresTab: true,
        // The runs have no list any more (association_docs#94), nor have the requests and the extras: their old links open the lines.
        tabAliases: { runs: 'lines', requests: 'lines', extras: 'lines' },
        // No header action: each list has its own button for a new line and a new meal.
        tabs: [
          tab('lines', 'بنود الإنتاج', ['Kitchen.Production.View'], null, { badgeKeys: ['readyLn'] }),
          tab('meals', 'الوجبات والوصفات', ['Kitchen.Meals.View'], null),
        ],
      },
      {
        id: 'ksupply',
        label: 'المواد',
        icon: 'truck',
        path: '/kitchen/supply',
        ownsPaths: ['/kitchen/store'],
        tabParam: 'tab',
        // K-R5: requests hold the transfers behind a switch (`part=`); returns and write-offs are one list, and `part` is its ready list.
        tabAliases: { transfers: 'material-requests', 'write-offs': 'returns' },
        tabs: [
          tab('store', 'المخزن', ['Kitchen.Stock.View'], null),
          tab('purchase-orders', 'أوامر الشراء', ['Kitchen.Store.View', 'Kitchen.Purchases.Receive'], null, {
            context: 'kitchen',
            badgeKeys: ['openPo'],
          }),
          tab('returns', 'الصادر', ['Kitchen.MaterialReturns.View', 'Kitchen.MaterialWriteOffs.View'], null),
          // Nothing creates a request or a transfer any more: the old ones open by their addresses.
          tab('material-requests', 'طلبات المواد والاستلام', ['Kitchen.MaterialRequests.View', 'Kitchen.Deliveries.View'], null, {
            badgeKeys: ['pendTrf'],
            unlisted: true,
          }),
        ],
      },
      {
        id: 'kmeals',
        label: 'الوجبات',
        icon: 'salad',
        path: '/kitchen/meals',
        ownsPaths: ['/kitchen/meal-distributions', '/kitchen/meal-batches'],
        tabParam: 'tab',
        requiresTab: true,
        // K-R5: runs live behind the lines tab's switch (`part=runs`); an old `tab=runs` link lands there.
        tabAliases: { runs: 'lines' },
        actionsLabel: 'جديد',
        actions: [
          {
            id: 'distribution',
            label: 'صرف وجبات',
            detail: 'لمستفيدين أو كفلاء أو عام',
            tab: 'distributions',
            permission: 'Kitchen.MealDistributions.Create',
          },
          {
            id: 'waste',
            label: 'هدر وجبات',
            detail: 'من دفعة جاهزة',
            tab: 'waste',
            permission: 'Kitchen.MealWaste.Create',
          },
        ],
        tabs: [
          tab('batches', 'الوجبات الجاهزة', ['Kitchen.Stock.View'], null, {
            badgeKeys: ['expMeals'],
          }),
          tab('distributions', 'الصرف', ['Kitchen.MealDistributions.View'], null, {
            badgeKeys: ['draftKmd'],
          }),
          tab('waste', 'الهدر', ['Kitchen.MealWaste.View'], null),
        ],
      },
      {
        id: 'ksetup',
        label: 'الإعدادات',
        title: 'إعدادات المطبخ',
        icon: 'settings',
        path: '/kitchen/setup',
        // association_docs#101: three sections in a side list. The warehouses joined the defaults, so the default warehouse is
        // set in one place. PNK: kitchens and seasons are gone; every old tab id lands there.
        tabAliases: { 'kitchen-warehouses': 'production-settings', kitchens: 'production-settings', seasons: 'production-settings' },
        ownsPaths: ['/kitchen/deletion-log'],
        tabParam: 'tab',
        layout: 'side',
        tabs: [
          tab('categories', 'تصنيفات الوجبات', ['Kitchen.Meals.View'], null),
          tab('production-settings', 'المخازن والقيم الافتراضية', ['Kitchen.Settings.View'], null),
          // The gate of `GET /api/kitchen/deletion-log`.
          tab('log', 'سجل الحذف', ['Kitchen.Settings.View'], null),
        ],
      },
    ],
  },
  {
    id: 'fin',
    label: 'الحسابات',
    icon: 'wallet',
    pages: [
      {
        id: 'fov',
        label: 'الحسابات',
        icon: 'dashboard',
        path: '/finance',
        tabParam: 'tab',
        tabs: [tab('overview', 'نظرة عامة', ['Finance.Dashboard.View'], null)],
      },
      {
        id: 'ftx',
        label: 'الحركات',
        icon: 'repeat',
        path: '/finance/transactions',
        tabParam: 'tab',
        // NOAPP: the approvals queue is gone; an old `?tab=approvals` link lands on the register.
        tabAliases: { approvals: 'register' },
        // D7 (FinOverview «تسجيل حركة»): the register's three «جديد» buttons.
        actionsLabel: 'تسجيل حركة',
        actions: [
          {
            id: 'income',
            label: 'قبض',
            detail: 'تبرع أو إيراد يدخل حسابًا',
            tab: 'register',
            permission: 'Finance.Transactions.Create',
            query: { kind: 'Income' },
          },
          {
            id: 'expense',
            label: 'صرف',
            detail: 'مصروف يُدفع من حساب',
            tab: 'register',
            permission: 'Finance.Transactions.Create',
            query: { kind: 'Expense' },
          },
          {
            id: 'transfer',
            label: 'تحويل',
            detail: 'بين حسابين أو صندوقين',
            tab: 'register',
            permission: 'Finance.Transactions.Create',
            query: { kind: 'Transfer' },
          },
          // R2W6 (G6-A): an entry moves no money — its form opens with the question «هل دخلت أو خرجت فلوس…؟».
          {
            id: 'entry',
            label: 'تسوية بسيطة',
            detail: 'بلا حركة فلوس (فاتورة لم تُدفع، مستحق لنا…)',
            tab: 'entries',
            permission: 'Finance.Entries.Create',
          },
        ],
        tabs: [
          tab('register', 'الحركات', ['Finance.Transactions.View'], 'fund', {
            badgeKeys: ['fRev'],
          }),
          // R2W6 (G6-A): simple entries and open amounts. Label «التسويات البسيطة», not «التسويات» (C17: the difference of a
          // count or a bank match on `facc` is a «تسوية فرق»).
          tab('entries', 'التسويات البسيطة', ['Finance.Entries.View'], 'fund'),
          tab('open', 'المستحقات المفتوحة', ['Finance.Entries.View'], 'fund'),
          // PTY P6: every sponsor, family and the association's money. The API's own any-of gate (amounts null without
          // Finance.Transactions.View); org-wide list, so no fund scope here. A sponsorship-only reader opens `ftx` through it.
          tab('parties', 'حسابات الكفلاء والمستفيدين', ['Finance.Transactions.View', 'Beneficiaries.Sponsorships.View'], null),
        ],
      },
      {
        id: 'facc',
        label: 'الخزائن والبنوك',
        icon: 'landmark',
        path: '/finance/accounts',
        tabParam: 'tab',
        tabs: [
          tab('accounts', 'الخزائن والحسابات', ['Finance.Accounts.View'], 'fund'),
          tab('reconciliations', 'الجرد والمطابقة', ['Finance.Reconciliation.View'], 'fund'),
        ],
      },
      {
        // The funds left `fset` for a page of their own (legacy-map.ts sends the old addresses here).
        id: 'ffund',
        label: 'الصناديق',
        icon: 'banknote',
        path: '/finance/funds',
        tabParam: 'tab',
        tabs: [tab('funds', 'الصناديق', ['Finance.Funds.View'], null)],
      },
      {
        // R2W2–R2W5 (G1-B): one workspace with tabs. `scope: null` — loans are always the loan fund, scoped by FundAccess
        // on the API (R3); a caller without the loan fund reads «ليس لديك وصول إلى صندوق القرض الحسن».
        id: 'floan',
        label: 'القرض الحسن',
        icon: 'handCoins',
        path: '/finance/loans',
        tabParam: 'tab',
        // NOAPP: «تنتظر اعتمادك» is gone; an old `?tab=pending` link lands on the loans list.
        tabAliases: { pending: 'loans' },
        actionsLabel: 'جديد',
        actions: [
          {
            id: 'collect',
            label: 'تحصيل قسط',
            detail: 'تحصيل من مستفيد',
            tab: 'loans',
            permission: 'Finance.Loans.Collect',
            query: { kind: 'collect' },
          },
          {
            id: 'loan',
            label: 'قرض جديد',
            detail: 'تسجيل مستفيد وقرض',
            tab: 'loans',
            permission: 'Finance.Loans.Manage',
          },
          // R2W-FU4 (I-1): an existing loan entered with what was collected before the system (`POST /loans/opening`).
          {
            id: 'existing',
            label: 'قرض قائم',
            detail: 'قرض بدأ قبل النظام',
            tab: 'loans',
            permission: 'Finance.Loans.Setup',
            query: { mode: 'opening' },
          },
        ],
        tabs: [
          // The officer's day; it keeps the id of the board it replaced, so every old link and the badge still land here.
          tab('dashboard', 'المطلوب الآن', ['Finance.Loans.View'], null, { badgeKeys: ['lnLate'] }),
          tab('loans', 'القروض', ['Finance.Loans.View'], null),
          // R2W-FU2 (A-3): the collections register, `GET /loans/collections` (Loans.View).
          tab('collections', 'التحصيلات', ['Finance.Loans.View'], null),
          // The loan setup is on `fset` (legacy-map.ts sends the old `tab=setup` there).
        ],
      },
      // RAP (2026-12): the «الأصول الثابتة» and «الرواتب» pages left with fixed assets and payroll posting
      // (legacy-map.ts sends their old links to /finance).
      // FRD W7 (SettingsC): the Finance settings left `/settings` for a page of their own, with the same guards
      // (legacy-map.ts sends `/settings?s=categories|finance` here). Its bare address meant the funds, its first tab until they
      // left for `ffund`, so a link always names the tab (`requiresTab`).
      // association_docs#156: sections in a side list, with the loan setup among them, and off the menu.
      {
        id: 'fset',
        label: 'إعدادات الحسابات',
        icon: 'settings',
        path: '/finance/settings',
        tabParam: 'tab',
        requiresTab: true,
        layout: 'side',
        unlisted: true,
        tabs: [
          tab('categories', 'بنود الإيرادات والمصروفات', ['Finance.Categories.View'], null),
          // The loan setup's own gate. The loan days are set on the types, and nowhere else.
          tab('loan-types', 'أنواع التمويل', ['Finance.Loans.View'], null),
          tab('projects', 'المشروعات', ['Finance.Loans.View'], null),
          tab('centers', 'المراكز والقرى', ['Finance.Loans.View'], null),
          tab('settings', 'إعدادات الحسابات', ['Finance.Settings.Manage'], null),
        ],
      },
    ],
  },
  {
    id: null,
    label: '',
    icon: 'chartColumn',
    pages: [
      {
        id: 'reports',
        label: 'التقارير',
        icon: 'chartColumn',
        path: '/reports',
        subtitle: 'كل تقارير المخزون والمطبخ والحسابات في مكان واحد.',
        tabParam: 'm',
        layout: 'catalog',
        tabs: [
          tab('inventory', 'المخزون', ['Inventory.Reports.View'], 'warehouse'),
          // «ملخص المطبخ» takes the last two, the other kitchen reports the first: each report has its own guard (report-registry.ts).
          tab('kitchen', 'المطبخ', ['Kitchen.Reports.View', 'Kitchen.Dashboard.View', 'Kitchen.Production.View'], null),
          tab('finance', 'الحسابات', ['Finance.Reports.View'], 'fund'),
        ],
      },
      {
        id: 'settings',
        label: 'الإعدادات',
        icon: 'settings',
        path: '/settings',
        tabParam: 's',
        layout: 'side',
        // J5: the inventory tabs moved to «إعداد المخزون» (legacy-map.ts redirects s=warehouses / inventory / contribution-kinds).
        // HR-REDESIGN: the password-policy, HR lookups and leave-policy sections are gone (legacy-map.ts sends their
        // old links to Home).
        tabs: [
          // FRD W7: «بنود الإيرادات والمصروفات» and «إعدادات الحسابات» are on `fset` (/finance/settings), «الصناديق» on `ffund`.
          // LH: the official letterhead printed on every export and printed page.
          tab('letterhead', 'بيانات الجمعية', ['Settings.View'], null),
          // FIX-I4: the Security.Password* settings (the HR-REDESIGN page's routes and permissions are not restored).
          tab('password-policy', 'كلمة المرور', ['Settings.View'], null),
          // FIX-I3: the read-only audit log (Identity.Audit.View, Admin only).
          tab('audit', 'سجل التغييرات', ['Identity.Audit.View'], null),
          // association_docs#67: links to the modules' own settings (`MODULE_SETTINGS_PAGES`). Settings.View only (owner,
          // 2026-12-24): who may open just one module's settings reaches them from that module.
          tab('modules', 'إعدادات الوحدات', ['Settings.View'], null),
        ],
      },
    ],
  },
];

/** Every page in nav order (Home first). */
export const IA_PAGES: readonly IaPage[] = [IA_HOME, ...IA_GROUPS.flatMap((g) => g.pages)];

/** UIA-R: each report category's icon — the sidebar's icon for the same module, keyed by the Reports tab id. */
export const REPORT_CATEGORY_ICON: Readonly<Record<string, IaIcon>> = {
  inventory: 'package',
  kitchen: 'chef',
  finance: 'wallet',
};

/** UIA-R: a report category's name (its Reports tab label) and icon — the report view's breadcrumb and header. */
export function reportCategory(tabId: string): {
  readonly id: string;
  readonly label: string;
  readonly icon: IaIcon;
} {
  const tab = IA_PAGES.find((p) => p.id === 'reports')?.tabs.find((t) => t.id === tabId);
  return { id: tabId, label: tab?.label ?? '', icon: REPORT_CATEGORY_ICON[tabId] ?? 'chartColumn' };
}

/** The link to a page for this caller: its path, plus the first visible tab when the page `requiresTab`. */
export function pageLink(
  page: IaPage,
  has: (p: string) => boolean,
): { path: string; query: Record<string, string> | null } {
  if (!page.requiresTab) return { path: page.path, query: null };
  const first = page.tabs.find((t) => tabAllowed(t, has));
  return { path: page.path, query: first ? { [page.tabParam]: first.id } : null };
}

/** An IA tab's `anyOf`, or `[]` when there is no such tab (so whatever gates on it fails closed). The one lookup behind a
 * detail page's route guard and its window's «فتح كصفحة» (SFW-FIX-4, `record-pages.ts`). */
export function tabAnyOf(pageId: string, tabId: string): readonly Permission[] {
  return IA_PAGES.find((p) => p.id === pageId)?.tabs.find((t) => t.id === tabId)?.anyOf ?? [];
}

/** A tab is visible when the caller holds one of `anyOf` and all of `allOf` (the old route's guards, N3). */
export function tabAllowed(t: IaTab, has: (p: string) => boolean): boolean {
  return t.anyOf.some(has) && (t.allOf ?? []).every(has);
}

/** A page is the person's when any of its tabs is, an `unlisted` one aside; Home always is. */
export function pageAllowed(page: IaPage, has: (p: string) => boolean): boolean {
  return page.tabs.length === 0 || page.tabs.some((t) => !t.unlisted && tabAllowed(t, has));
}

/** A page is in the person's menu when it is theirs and its module lists it. */
export function pageInMenu(page: IaPage, has: (p: string) => boolean): boolean {
  return !page.unlisted && pageAllowed(page, has);
}

/** The page owning a path (longest prefix wins, over `path` and `ownsPaths`), or null. */
export function pageForPath(path: string): IaPage | null {
  let best: IaPage | null = null;
  let bestLength = -1;
  for (const page of IA_PAGES) {
    for (const prefix of [page.path, ...(page.ownsPaths ?? [])]) {
      if ((path === prefix || path.startsWith(`${prefix}/`)) && prefix.length > bestLength) {
        best = page;
        bestLength = prefix.length;
      }
    }
  }
  return best;
}

/** The tab a page shows for a requested tab id: that tab if allowed, else the first allowed one. */
export function resolveTab(
  page: IaPage,
  requested: string | null,
  has: (p: string) => boolean,
  opensRecord = false,
): IaTab | null {
  const allowed = page.tabs.filter((t) => tabAllowed(t, has));
  const asked = requested ?? (opensRecord ? (page.drawerTab ?? null) : null);
  const wanted = asked ? (page.tabAliases?.[asked] ?? asked) : null;
  return allowed.find((t) => t.id === wanted) ?? allowed[0] ?? null;
}

/**
 * FAM-W1 (review V3): the one rule for a link into another screen or module — shown only when the caller can open its
 * target page (and, with `tab`, that tab). Otherwise the caller renders the same words as plain text. Never decided
 * case by case.
 */
export function canOpen(
  path: string,
  has: (p: string) => boolean,
  tab: string | null = null,
): boolean {
  const page = pageForPath(path.split('?')[0]);
  if (!page) return false;
  if (tab === null) return page.tabs.length === 0 || page.tabs.some((t) => tabAllowed(t, has));
  const id = page.tabAliases?.[tab] ?? tab;
  const t = page.tabs.find((x) => x.id === id);
  return !!t && tabAllowed(t, has);
}
