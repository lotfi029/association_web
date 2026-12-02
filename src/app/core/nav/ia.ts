// D1 (design v2) — the new information architecture as plain data: 25 nav items (Home, five module groups, Reports,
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
export type IaScope = 'warehouse' | 'kitchen' | 'fund' | null;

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
  /** RD2 (A4): a line under the page header pointing at a section that moved to a module's own page - shown only to a
   * caller holding one of `anyOf`. */
  readonly notice?: {
    readonly text: string;
    readonly linkLabel: string;
    readonly link: string;
    readonly anyOf: readonly Permission[];
  };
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
        tabs: [
          tab('list', 'الموظفون', ['HR.Employees.View'], null),
          tab('permissions', 'صلاحيات الموظف', ['HR.Employees.AssignPermissions'], null),
        ],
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
        title: 'أوامر الشراء ومخازن المطابخ',
        icon: 'store',
        path: '/inventory/purchase-orders',
        tabParam: 'tab',
        tabs: [
          // INV3-W5 (WD3, G4): V3 purchase orders are `Inventory.PurchaseOrders.*` only - no Kitchen.Store alternative.
          // KD-3: the finance approver of kitchen POs reads them too.
          tab('purchase-orders', 'أوامر الشراء', ['Inventory.PurchaseOrders.View', 'Inventory.PurchaseOrders.FinanceApprove'], 'warehouse', {
            context: 'inventory',
            badgeKeys: ['openPo'],
          }),
          tab(
            'kitchen-stores',
            'مخازن المطابخ',
            ['Inventory.Stock.View', 'Kitchen.Store.View'],
            'warehouse',
            { context: 'inventory' },
          ),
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
            ['Inventory.Retirement.Request', 'Inventory.Retirement.Approve'],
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
          tab('settings', 'الإعدادات', ['Settings.View'], null),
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
        ],
      },
    ],
  },
  {
    // RD2 (redesign v2, A1/A5): the module group «المستفيدون والكفلاء» - المستفيدون · قائمة الانتظار · الكفلاء والمتبرعون ·
    // إعدادات الوحدة (the last two land in R6 / R4). The group id stays `bensup` (pins, proofs). The vendor Suppliers page
    // moved to «المخزون»; Finance keeps «الكفالات» and «لوحة الكفالات».
    id: 'bensup',
    label: 'المستفيدون والكفلاء',
    icon: 'handHeart',
    pages: [
      {
        id: 'bens',
        label: 'المستفيدون',
        title: 'المستفيدون',
        icon: 'handHeart',
        path: '/beneficiaries',
        tabParam: 'tab',
        tabs: [tab('list', 'المستفيدون', ['Inventory.Beneficiaries.View'], null)],
      },
      {
        id: 'bwait',
        label: 'قائمة الانتظار',
        icon: 'clock',
        path: '/beneficiaries/waiting',
        tabParam: 'tab',
        // FC W3: persons, households and need lines waiting (one list, three kinds).
        tabs: [
          tab('waiting', 'قائمة الانتظار', ['Inventory.Beneficiaries.View'], null, {
            badgeKeys: ['waiting'],
          }),
        ],
      },
      {
        // RD2 (R6, v2 §1): sponsors and donors - every non-vendor supplier with its sponsorship money (Finance's read, M2).
        id: 'spons',
        label: 'الكفلاء والمتبرعون',
        icon: 'handCoins',
        path: '/sponsors',
        tabParam: 'tab',
        // SPN: the list's API gate is Suppliers.View OR Beneficiaries.Sponsorships.View.
        tabs: [
          tab(
            'list',
            'الكفلاء والمتبرعون',
            ['Inventory.Suppliers.View', 'Beneficiaries.Sponsorships.View'],
            null,
          ),
        ],
      },
      {
        // SPN: the sponsorship engine (needs, sponsorships, due list, orders, payments, reports, settings).
        // Every record opens in a floating window (`?open=`), never a side panel.
        id: 'spn',
        label: 'الكفالات',
        icon: 'heart',
        path: '/sponsorships',
        tabParam: 'tab',
        drawerTab: 'sponsorships',
        tabs: [
          tab('dashboard', 'لوحة الكفالات', ['Beneficiaries.Sponsorships.View'], null),
          tab('needs', 'الاحتياجات', ['Beneficiaries.Sponsorships.View'], null),
          tab('sponsorships', 'الكفالات', ['Beneficiaries.Sponsorships.View'], null),
          tab('due', 'المستحقات', ['Beneficiaries.Sponsorships.View'], null),
          tab('orders', 'أوامر الصرف', ['Beneficiaries.Sponsorships.View'], null),
          tab('payments', 'الدفعات', ['Beneficiaries.Sponsorships.View'], null),
          tab('reports', 'التقارير', ['Beneficiaries.Sponsorships.View'], null),
          tab('settings', 'الإعدادات', ['Beneficiaries.Sponsorships.Settings'], null),
        ],
      },
      {
        // RD2 (A4, plan §3): the module's own settings - moved from Settings → «البيانات الأساسية للمستفيدين» (that tab
        // is gone; its URLs redirect here). Each section is a path segment (`/beneficiaries/settings/<id>`).
        id: 'bset',
        label: 'إعدادات الوحدة',
        title: 'إعدادات المستفيدين والكفلاء',
        subtitle: 'القوائم التي تُختار منها بيانات المستفيدين. التعطيل لا يحذف شيئًا.',
        icon: 'settings',
        path: '/beneficiaries/settings',
        tabParam: 's',
        layout: 'side',
        tabFromPath: true,
        tabs: [
          tab('gov', 'المحافظات', ['Settings.View'], null, { group: 'العنوان الموحّد' }),
          tab('centers', 'المراكز والأقسام', ['Settings.View'], null, { group: 'العنوان الموحّد' }),
          tab('villages', 'القرى والشياخات', ['Settings.View'], null, { group: 'العنوان الموحّد' }),
          tab('ct', 'أنواع الحالة', ['Settings.View'], null, { group: 'بيانات المستفيد' }),
          tab('prio', 'الأولويات', ['Settings.View'], null, { group: 'بيانات المستفيد' }),
          tab('is', 'حالات الدخل', ['Settings.View'], null, { group: 'بيانات المستفيد' }),
          tab('social', 'الحالة الاجتماعية', ['Settings.View'], null, { group: 'بيانات الأفراد' }),
          tab('edu', 'التعليم', ['Settings.View'], null, { group: 'بيانات الأفراد' }),
          tab('work', 'العمل', ['Settings.View'], null, { group: 'بيانات الأفراد' }),
          tab('health', 'الحالة الصحية', ['Settings.View'], null, { group: 'بيانات الأفراد' }),
          tab('inc', 'أنواع الدخل', ['Settings.View'], null, { group: 'الدخل والمصروفات' }),
          tab('exp', 'أنواع المصروفات', ['Settings.View'], null, { group: 'الدخل والمصروفات' }),
          tab('tree', 'شجرة الاحتياجات', ['Settings.View'], null, { group: 'الاحتياجات' }),
          tab('doc', 'أنواع المستندات', ['Settings.View'], null, { group: 'الاحتياجات' }),
        ],
      },
    ],
  },
  {
    id: 'kit',
    label: 'المطبخ',
    icon: 'chef',
    // KW0 (KITCHEN-V2-WEB-PLAN §1): the prototype's IA. Every old kitchen URL is a redirect (legacy-map.ts).
    pages: [
      {
        id: 'ktoday',
        label: 'اليوم',
        title: 'لوحة المطبخ',
        icon: 'dashboard',
        path: '/kitchen',
        tabParam: 'tab',
        tabs: [
          // K-R4 (dashboard B): «اليوم» opens on the production board; the dashboard tiles sit under it.
          tab('today', 'لوحة الإنتاج', ['Kitchen.Production.View', 'Kitchen.Dashboard.View'], 'kitchen'),
          tab('staff', 'الطاقم', ['Kitchen.Kitchens.View'], 'kitchen', {
            context: 'kitchen',
          }),
        ],
      },
      {
        id: 'kplan',
        label: 'التخطيط',
        title: 'تخطيط الموسم',
        icon: 'calendar',
        path: '/kitchen/planning',
        ownsPaths: ['/kitchen/meal-plans', '/kitchen/operational-plans'],
        tabParam: 'tab',
        actionsLabel: 'جديد',
        actions: [
          {
            id: 'operational',
            label: 'خطة تشغيلية',
            detail: 'كمية وجبة في فترة',
            tab: 'operational',
            permission: 'Kitchen.Plans.Create',
          },
        ],
        tabs: [
          tab('schedule', 'الأسبوع', ['Kitchen.Plans.View'], 'kitchen'),
          tab('season', 'خطة الموسم', ['Kitchen.Plans.View'], 'kitchen'),
          tab('operational', 'الخطط التشغيلية', ['Kitchen.Plans.View'], 'kitchen'),
        ],
      },
      {
        // K-R1 (navigation B): requests, lines, runs and extras on one page. Always linked with its tab: the old KV1
        // «الإنتاج» page used this path too (legacy-map.ts).
        id: 'kprod',
        label: 'الإنتاج',
        title: 'الإنتاج',
        icon: 'flame',
        path: '/kitchen/production',
        ownsPaths: ['/kitchen/lines', '/kitchen/requests', '/kitchen/runs', '/kitchen/extras'],
        tabParam: 'tab',
        requiresTab: true,
        // K-R5: runs live behind the lines tab's switch (`part=runs`); an old `tab=runs` link lands there.
        tabAliases: { runs: 'lines' },
        actionsLabel: 'جديد',
        actions: [
          {
            id: 'request',
            label: 'طلب إنتاج',
            detail: 'وجبات بعدد حصص وتاريخ',
            tab: 'requests',
            permission: 'Kitchen.Production.Create',
          },
          {
            id: 'extra',
            label: 'مادة إضافية',
            detail: 'على بند إنتاج مفتوح',
            tab: 'extras',
            permission: 'Kitchen.Extras.Create',
          },
        ],
        tabs: [
          tab('lines', 'بنود الإنتاج', ['Kitchen.Production.View'], 'kitchen', { badgeKeys: ['readyLn'] }),
          tab('requests', 'طلبات الإنتاج', ['Kitchen.Production.View'], 'kitchen'),
          // KXW-3: no header kitchen (scope null) — the FinanceManager approves org-wide.
          tab('extras', 'المواد الإضافية', ['Kitchen.Extras.View'], null, {
            badgeKeys: ['xtrPend'],
          }),
        ],
      },
      {
        id: 'ksupply',
        label: 'التوريد والمخزن',
        title: 'التوريد ومخزن المطبخ',
        icon: 'truck',
        path: '/kitchen/supply',
        ownsPaths: ['/kitchen/store'],
        tabParam: 'tab',
        // K-R5: four tabs - requests hold the transfers, returns hold the write-offs (each behind a switch, `part=`).
        tabAliases: { transfers: 'material-requests', 'write-offs': 'returns' },
        tabs: [
          tab('store', 'مخزن المطبخ', ['Kitchen.Stock.View'], 'kitchen'),
          tab('material-requests', 'طلبات المواد والاستلام', ['Kitchen.MaterialRequests.View', 'Kitchen.Deliveries.View'], 'kitchen', {
            badgeKeys: ['pendTrf'],
          }),
          tab('purchase-orders', 'أوامر الشراء', ['Kitchen.Store.View', 'Kitchen.Purchases.Approve', 'Kitchen.Purchases.Receive'], 'kitchen', {
            context: 'kitchen',
            badgeKeys: ['openPo'],
          }),
          tab('returns', 'المرتجعات والإتلاف', ['Kitchen.MaterialReturns.View', 'Kitchen.MaterialWriteOffs.View'], 'kitchen'),
        ],
      },
      {
        id: 'kmeals',
        label: 'الوجبات والصرف',
        title: 'الوجبات الجاهزة والصرف',
        icon: 'salad',
        path: '/kitchen/meals',
        ownsPaths: ['/kitchen/meal-distributions'],
        tabParam: 'tab',
        requiresTab: true,
        // K-R5: runs live behind the lines tab's switch (`part=runs`); an old `tab=runs` link lands there.
        tabAliases: { runs: 'lines' },
        actionsLabel: 'جديد',
        actions: [
          {
            id: 'distribution',
            label: 'صرف وجبات',
            detail: 'لمستفيدين أو جهة أو صرف عام',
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
          tab('batches', 'الوجبات الجاهزة', ['Kitchen.Stock.View'], 'kitchen', {
            badgeKeys: ['expMeals'],
          }),
          tab('distributions', 'صرف الوجبات', ['Kitchen.MealDistributions.View'], 'kitchen', {
            badgeKeys: ['draftKmd'],
          }),
          tab('waste', 'هدر الوجبات', ['Kitchen.MealWaste.View'], 'kitchen'),
        ],
      },
      {
        // K-R1: kitchens, seasons, meals and recipes, categories, destinations and the deletion log.
        id: 'ksetup',
        label: 'الإعداد والسجلات',
        title: 'إعداد المطبخ',
        icon: 'bookOpen',
        path: '/kitchen/setup',
        ownsPaths: ['/kitchen/seasons', '/kitchen/masters', '/kitchen/recipe-versions', '/kitchen/deletion-log'],
        tabParam: 'tab',
        actionsLabel: 'جديد',
        actions: [
          { id: 'meal', label: 'وجبة', tab: 'meals', permission: 'Kitchen.Meals.Create' },
          { id: 'destination', label: 'جهة صرف', tab: 'destinations', permission: 'Kitchen.Destinations.Manage' },
        ],
        tabs: [
          tab('kitchens', 'المطابخ والطاقم', ['Kitchen.Kitchens.View'], 'kitchen'),
          tab('seasons', 'المواسم', ['Kitchen.Seasons.View'], 'kitchen'),
          tab('meals', 'الوجبات والوصفات', ['Kitchen.Meals.View'], null),
          tab('categories', 'تصنيفات الوجبات', ['Kitchen.Meals.View'], null),
          tab('destinations', 'جهات الصرف', ['Kitchen.Destinations.View'], null),
          tab('log', 'سجل الحذف', ['Kitchen.Kitchens.View'], 'kitchen'),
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
        label: 'نظرة عامة',
        title: 'الحسابات — نظرة عامة',
        icon: 'dashboard',
        path: '/finance',
        tabParam: 'tab',
        tabs: [tab('overview', 'نظرة عامة', ['Finance.Dashboard.View'], null)],
      },
      {
        id: 'ftx',
        label: 'الحركات والاعتمادات',
        icon: 'repeat',
        path: '/finance/transactions',
        tabParam: 'tab',
        // D7 (FinOverview «تسجيل حركة»): the register's three «جديد» buttons.
        actionsLabel: 'تسجيل حركة',
        actions: [
          {
            id: 'income',
            label: 'إيراد',
            detail: 'تبرع أو إيراد يدخل حسابًا',
            tab: 'register',
            permission: 'Finance.Transactions.Create',
            query: { kind: 'Income' },
          },
          {
            id: 'expense',
            label: 'مصروف',
            detail: 'صرف من حساب',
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
            label: 'تسوية جديدة',
            detail: 'بلا حركة فلوس (فاتورة لم تُدفع، مستحق لنا…)',
            tab: 'entries',
            permission: 'Finance.Entries.Create',
          },
        ],
        tabs: [
          tab('register', 'الحركات المالية', ['Finance.Transactions.View'], 'fund', {
            badgeKeys: ['fRev'],
          }),
          tab('approvals', 'الاعتمادات', ['Finance.Transactions.Approve'], 'fund', {
            badgeKeys: ['fAppr'],
          }),
          // R2W6 (G6-A): simple entries and open amounts. Label «التسويات البسيطة», not «التسويات» (C17: `facc` already
          // has «التسويات والجرد»).
          tab('entries', 'التسويات البسيطة', ['Finance.Entries.View'], 'fund'),
          tab('open', 'المستحقات المفتوحة', ['Finance.Entries.View'], 'fund'),
        ],
      },
      {
        // R2W2–R2W5 (G1-B): one workspace with tabs. `scope: null` — loans are always the loan fund, scoped by FundAccess
        // on the API (R3); a caller without the loan fund reads «ليس لديك وصول إلى صندوق القرض الحسن».
        id: 'floan',
        label: 'القرض الحسن',
        icon: 'handCoins',
        path: '/finance/loans',
        tabParam: 'tab',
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
          tab('dashboard', 'اللوحة', ['Finance.Loans.View'], null, { badgeKeys: ['lnLate'] }),
          tab('loans', 'المستفيدون والقروض', ['Finance.Loans.View'], null),
          // R2W-FU2 (A-3): the collections register, `GET /loans/collections` (Loans.View).
          tab('collections', 'التحصيلات', ['Finance.Loans.View'], null),
          // G9-B / R2W-FU1: `GET /loans/pending` takes any of the three approve permissions; Loans.View for the workspace.
          tab(
            'pending',
            'تنتظر اعتمادك',
            ['Finance.Loans.Approve', 'Finance.Transactions.Approve', 'Finance.Entries.Approve'],
            null,
            {
              allOf: ['Finance.Loans.View'],
              badgeKeys: ['lnAppr'],
            },
          ),
          tab('setup', 'أنواع التمويل والإعدادات', ['Finance.Loans.View'], null),
        ],
      },
      {
        // R2W7 (G7-B): cards per category + drawer, the register, and the monthly depreciation.
        id: 'fasset',
        label: 'الأصول الثابتة',
        icon: 'monitor',
        path: '/finance/assets',
        tabParam: 'tab',
        actions: [
          {
            id: 'asset',
            label: 'أصل',
            detail: 'تسجيل أصل ثابت',
            tab: 'assets',
            permission: 'Finance.Assets.Manage',
          },
        ],
        tabs: [
          tab('assets', 'الأصول', ['Finance.Assets.View'], 'fund'),
          tab('register', 'السجل', ['Finance.Assets.View'], 'fund'),
          tab('depreciation', 'نقص القيمة الشهري', ['Finance.Assets.View'], 'fund'),
        ],
      },
      {
        // R2W8 (G8-B): the months timeline + the month page. `scope: null` (C3): `GET /payroll` takes no fund — a sheet
        // spans funds and the API scopes it by FundAccess.
        id: 'fpay',
        label: 'الرواتب',
        icon: 'banknote',
        path: '/finance/payroll',
        tabParam: 'tab',
        actions: [
          {
            id: 'payroll',
            label: 'مسير جديد',
            detail: 'مسير شهر',
            tab: 'months',
            permission: 'Finance.Payroll.Post',
          },
        ],
        tabs: [tab('months', 'الشهور', ['Finance.Payroll.View'], null)],
      },
      {
        id: 'facc',
        label: 'الخزائن والبنوك',
        icon: 'landmark',
        path: '/finance/accounts',
        tabParam: 'tab',
        tabs: [
          tab('accounts', 'الخزائن والحسابات', ['Finance.Accounts.View'], 'fund'),
          tab('reconciliations', 'التسويات والجرد', ['Finance.Reconciliation.View'], 'fund'),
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
          tab('kitchen', 'المطبخ', ['Kitchen.Reports.View'], 'kitchen'),
          tab('finance', 'الحسابات', ['Finance.Reports.View'], 'fund'),
        ],
      },
      {
        id: 'settings',
        label: 'الإعدادات',
        icon: 'settings',
        path: '/settings',
        subtitle: 'سياسات وقوائم النظام. التغيير يسري على المستندات الجديدة.',
        tabParam: 's',
        layout: 'side',
        // J5: the inventory tabs moved to «إعداد المخزون» (legacy-map.ts redirects s=warehouses / inventory / contribution-kinds).
        notice: {
          text: 'إعدادات المستفيدين والكفلاء انتقلت إلى وحدتها، وإعدادات المخزون إلى «إعداد المخزون».',
          linkLabel: 'فتح إعدادات الوحدة',
          link: '/beneficiaries/settings/gov',
          anyOf: ['Settings.View'],
        },
        // HR-REDESIGN: the password-policy, HR lookups and leave-policy sections are gone (legacy-map.ts sends their
        // old links to Home).
        tabs: [
          tab('funds', 'الصناديق', ['Finance.Funds.View'], null, { group: 'الحسابات' }),
          tab('categories', 'بنود الإيرادات والمصروفات', ['Finance.Categories.View'], null, {
            group: 'الحسابات',
          }),
          tab('asset-categories', 'فئات الأصول', ['Finance.Assets.View'], null, {
            group: 'الحسابات',
          }),
          tab('finance', 'إعدادات الحسابات', ['Settings.View'], null, { group: 'الحسابات' }),
          // LH: the official letterhead printed on every export and printed page.
          tab('letterhead', 'بيانات الجمعية والترويسة', ['Settings.View'], null, { group: 'الجمعية' }),
          // FIX-I4: the Security.Password* settings (the HR-REDESIGN page's routes and permissions are not restored).
          tab('password-policy', 'سياسة كلمة المرور', ['Settings.View'], null, { group: 'الأمان' }),
          // FIX-I3: the read-only audit log (Identity.Audit.View, Admin only).
          tab('audit', 'سجل التغييرات', ['Identity.Audit.View'], null, { group: 'الأمان' }),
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

/** A tab is visible when the caller holds one of `anyOf` and all of `allOf` (the old route's guards, N3). */
export function tabAllowed(t: IaTab, has: (p: string) => boolean): boolean {
  return t.anyOf.some(has) && (t.allOf ?? []).every(has);
}

/** A page (nav item, page shell) is visible when any of its tabs is; Home always is. */
export function pageAllowed(page: IaPage, has: (p: string) => boolean): boolean {
  return page.tabs.length === 0 || page.tabs.some((t) => tabAllowed(t, has));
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
  if (tab === null) return pageAllowed(page, has);
  const id = page.tabAliases?.[tab] ?? tab;
  const t = page.tabs.find((x) => x.id === id);
  return !!t && tabAllowed(t, has);
}
