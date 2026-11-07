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
  | 'list';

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
  /** RD2 (A4): a line under the page header pointing at a section that moved to a module's own page - shown only to a
   * caller holding one of `anyOf`. */
  readonly notice?: { readonly text: string; readonly linkLabel: string; readonly link: string; readonly anyOf: readonly Permission[] };
  readonly tabs: readonly IaTab[];
}

export interface IaGroup {
  /** `data-mod-id` of the collapsible group; `null` for the root items (Home, Reports, Settings). */
  readonly id: string | null;
  readonly label: string;
  readonly icon: IaIcon;
  readonly pages: readonly IaPage[];
}

const tab = (id: string, label: string, anyOf: readonly Permission[], scope: IaScope, extra: Partial<IaTab> = {}): IaTab => ({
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
          tab('kitchen-staff', 'موظفو المطبخ', ['HR.Employees.View'], null, { context: 'hr' }),
          tab('permissions', 'صلاحيات الموظف', ['HR.Employees.AssignPermissions'], null),
        ],
      },
      {
        id: 'leave',
        label: 'الإجازات والأذونات',
        icon: 'calendar',
        path: '/leaves',
        tabParam: 'tab',
        tabs: [tab('leaves', 'الإجازات والأذونات', ['HR.Leaves.View', 'HR.Leaves.ViewOwn'], null, { badgeKeys: ['leave'] })],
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
        id: 'invdocs',
        label: 'المستندات',
        title: 'مستندات المخزون',
        subtitle: 'كل الاستلامات والصرف والتحويلات والتسويات والمرتجعات في مكان واحد.',
        icon: 'file',
        path: '/inventory/documents',
        tabParam: 'tab',
        // D4 (artboard InvDocs «مستند جديد»; InvDocNew): each opens its tab's create form, gated like the tab's «جديد».
        actionsLabel: 'مستند جديد',
        actions: [
          { id: 'receipt', label: 'إذن استلام', detail: 'تبرع أو توريد يدخل المخزن', tab: 'receipts', permission: 'Inventory.Receipts.Create' },
          { id: 'distribution', label: 'صرف لمستفيد', detail: 'أصناف تخرج لمستفيد', tab: 'distributions', permission: 'Inventory.Distributions.Create' },
          { id: 'transfer', label: 'تحويل', detail: 'نقل أصناف بين مخزنين', tab: 'transfers', permission: 'Inventory.Transfers.Create' },
          { id: 'adjustment', label: 'تسوية', detail: 'تصحيح الرصيد بعد الجرد', tab: 'adjustments', permission: 'Inventory.Adjustments.Create' },
          { id: 'return', label: 'مرتجع', detail: 'أصناف تعود من مستفيد أو إلى مورد', tab: 'returns', permission: 'Inventory.Returns.Create' },
        ],
        tabs: [
          // D8 (DA-1): «الكل» — the union list, every kind the caller may read (its own list's permission each).
          tab(
            'all',
            'الكل',
            ['Inventory.Receipts.View', 'Inventory.Distributions.View', 'Inventory.Transfers.View', 'Inventory.Adjustments.View', 'Inventory.Returns.View', 'Inventory.KitchenIssues.View', 'Kitchen.Store.View'],
            'warehouse',
          ),
          tab('receipts', 'الاستلام', ['Inventory.Receipts.View'], 'warehouse', { badgeKeys: ['dRcv'] }),
          tab('distributions', 'الصرف للمستفيدين', ['Inventory.Distributions.View'], 'warehouse', { badgeKeys: ['dDst'] }),
          tab('transfers', 'التحويلات', ['Inventory.Transfers.View'], 'warehouse', { badgeKeys: ['dTrf'] }),
          tab('adjustments', 'التسويات', ['Inventory.Adjustments.View'], 'warehouse', { badgeKeys: ['dAdj'] }),
          tab('returns', 'المرتجعات', ['Inventory.Returns.View'], 'warehouse'),
          // D-4: the Inventory kitchen-store view and its purchase orders (prototype `ikstore`, `ipos`).
          tab('kitchen-stores', 'مخازن المطابخ', ['Inventory.Stock.View', 'Kitchen.Store.View'], 'warehouse', { context: 'inventory' }),
          tab('purchase-orders', 'أوامر الشراء', ['Inventory.PurchaseOrders.View', 'Kitchen.Store.View'], 'warehouse', {
            context: 'inventory',
            badgeKeys: ['openPo'],
          }),
        ],
      },
      {
        // INV2-S7 (plan §3 S7): the one movement document — وارد · منصرف · تحويل. The form and the entry are their own
        // pages (`/inventory/stock-entries/new`, `/inventory/stock-entries/<id>`); a header action lands on the list
        // with `?new=1&type=…`, which opens the form page. `invdocs` stays until S8 retires it.
        id: 'stockentries',
        label: 'حركات المخزون',
        title: 'حركات المخزون',
        subtitle: 'كل ما يدخل ويخرج من المخازن في مكان واحد — وارد، منصرف، تحويل.',
        icon: 'list',
        path: '/inventory/stock-entries',
        tabParam: 'tab',
        actionsLabel: 'حركة جديدة',
        actions: [
          { id: 'receipt', label: 'وارد', detail: 'تبرع، شراء، مرتجع', tab: 'entries', permission: 'Inventory.StockEntries.Create', query: { type: 'Receipt' } },
          { id: 'issue', label: 'منصرف', detail: 'مستفيد، مطبخ، مورد، تالف', tab: 'entries', permission: 'Inventory.StockEntries.Create', query: { type: 'Issue' } },
          { id: 'transfer', label: 'تحويل', detail: 'نقل بين مخزنين', tab: 'entries', permission: 'Inventory.StockEntries.Create', query: { type: 'Transfer' } },
          {
            id: 'issue-family',
            label: 'صرف لمستفيد',
            detail: 'اختصار يفتح المنصرف جاهزًا',
            tab: 'entries',
            permission: 'Inventory.StockEntries.Create',
            query: { type: 'Issue', purpose: 'Family' },
          },
          {
            id: 'issue-kitchen',
            label: 'صرف لمطبخ',
            detail: 'اختصار يفتح المنصرف جاهزًا',
            tab: 'entries',
            permission: 'Inventory.StockEntries.Create',
            query: { type: 'Issue', purpose: 'Kitchen' },
          },
        ],
        tabs: [tab('entries', 'الحركات', ['Inventory.StockEntries.View', 'Kitchen.Store.View'], 'warehouse')],
      },
      {
        id: 'kreqs',
        label: 'طلبات المطابخ',
        icon: 'clipboard',
        path: '/inventory/kitchen-requests',
        tabParam: 'tab',
        tabs: [
          tab('requests', 'طلبات المطابخ', ['Inventory.KitchenIssues.View'], 'warehouse', { badgeKeys: ['openReq'] }),
          tab('issues', 'أذون الصرف للمطبخ', ['Inventory.KitchenIssues.View'], 'warehouse'),
          tab('returns', 'مرتجعات المطبخ', ['Inventory.KitchenReturns.View'], 'warehouse', { badgeKeys: ['pendKrr'] }),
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
        actions: [{ id: 'lending', label: 'إعارة جديدة', detail: 'أجهزة تُسلَّم لمستفيد وتعود', tab: 'lendings', permission: 'Inventory.Lending.Manage' }],
        tabs: [
          tab('dash', 'لوحة الإعارة', ['Inventory.Lending.View'], 'warehouse'),
          tab('lendings', 'الإعارات', ['Inventory.Lending.View'], 'warehouse'),
          tab('units', 'الأجهزة', ['Inventory.Lending.View'], 'warehouse'),
          tab('retirement', 'طلبات التكهين', ['Inventory.Retirement.Request', 'Inventory.Retirement.Approve'], 'warehouse'),
        ],
      },
      {
        id: 'stock',
        label: 'الأرصدة والحركات',
        icon: 'layers',
        path: '/inventory/stock',
        tabParam: 'tab',
        tabs: [
          tab('stock', 'الأرصدة', ['Inventory.Stock.View'], 'warehouse'),
          tab('batches', 'الدفعات', ['Inventory.Batches.View'], 'warehouse'),
          tab('transactions', 'سجل الحركات', ['Inventory.Transactions.View'], 'warehouse'),
        ],
      },
      {
        id: 'products',
        label: 'الأصناف',
        icon: 'box',
        path: '/inventory/products',
        tabParam: 'tab',
        tabs: [
          tab('products', 'الأصناف', ['Inventory.Products.View'], 'warehouse'),
          tab('categories-units', 'التصنيفات والوحدات', ['Inventory.Categories.View'], 'warehouse'),
        ],
      },
      {
        // RD2 (A1): the vendor Suppliers page (outside the beneficiaries module) moved here from «الأسر والموردون».
        id: 'sups',
        label: 'الموردون والمتبرعون',
        icon: 'truck',
        path: '/suppliers',
        tabParam: 'tab',
        tabs: [
          tab('list', 'الموردون والمتبرعون', ['Inventory.Suppliers.View'], null),
          tab('catalogue', 'حسب الصنف', ['Inventory.Suppliers.View'], null, { allOf: ['Inventory.SupplierProducts.View'] }),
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
        tabs: [tab('waiting', 'قائمة الانتظار', ['Inventory.Beneficiaries.View'], null, { badgeKeys: ['waiting'] })],
      },
      {
        // RD2 (R6, v2 §1): sponsors and donors - every non-vendor supplier with its sponsorship money (Finance's read, M2).
        id: 'spons',
        label: 'الكفلاء والمتبرعون',
        icon: 'handCoins',
        path: '/sponsors',
        tabParam: 'tab',
        tabs: [tab('list', 'الكفلاء والمتبرعون', ['Inventory.Suppliers.View'], null)],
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
    pages: [
      {
        id: 'ktoday',
        label: 'اليوم',
        title: 'المطبخ اليوم',
        icon: 'dashboard',
        path: '/kitchen',
        tabParam: 'tab',
        tabs: [
          tab('today', 'لوحة المطبخ', ['Kitchen.Dashboard.View'], 'kitchen'),
          tab('staff', 'لوحة طاقم المطبخ', ['Kitchen.Kitchens.View'], 'kitchen', { context: 'kitchen' }),
        ],
      },
      {
        id: 'kprod',
        label: 'الإنتاج',
        icon: 'flame',
        path: '/kitchen/production',
        // D9: the plan page (/kitchen/plans/:id) and its report are «الإنتاج», not KitToday's `/kitchen` prefix
        // KXW-3: the extra's page (/kitchen/extras/:id) is «الإنتاج» too
        ownsPaths: ['/kitchen/plans', '/kitchen/extras'],
        tabParam: 'tab',
        actionsLabel: 'جديد',
        actions: [
          { id: 'order', label: 'أمر إنتاج', detail: 'إنتاج وجبة بعدد حصص', tab: 'orders', permission: 'Kitchen.Production.Create' },
          { id: 'plan', label: 'خطة إنتاج', detail: 'وجبات يوم في مطبخ', tab: 'plans', permission: 'Kitchen.Plans.Create' },
          { id: 'extra', label: 'مادة إضافية', detail: 'على أمر إنتاج مفتوح', tab: 'extras', permission: 'Kitchen.Extras.Create' },
        ],
        tabs: [
          tab('orders', 'أوامر الإنتاج', ['Kitchen.Production.View'], 'kitchen', { badgeKeys: ['readyPo'] }),
          tab('plans', 'خطط الإنتاج', ['Kitchen.Plans.View'], 'kitchen'),
          // KXW-3 (FR-017, W-D1): no header kitchen (scope null) — the FinanceManager approves org-wide with no kitchen
          // picker; the page filters by kitchen itself.
          tab('extras', 'المواد الإضافية', ['Kitchen.Extras.View'], null, { badgeKeys: ['xtrPend', 'xtrAct'] }),
        ],
      },
      {
        id: 'kmeals',
        label: 'الوجبات الجاهزة والصرف',
        icon: 'salad',
        path: '/kitchen/meals',
        tabParam: 'tab',
        requiresTab: true,
        tabs: [
          tab('batches', 'الوجبات الجاهزة', ['Kitchen.Stock.View'], 'kitchen', { badgeKeys: ['expMeals'] }),
          tab('distributions', 'صرف الوجبات', ['Kitchen.MealDistributions.View'], 'kitchen', { badgeKeys: ['draftKmd'] }),
          tab('waste', 'هدر الوجبات', ['Kitchen.MealWaste.View'], 'kitchen'),
        ],
      },
      {
        id: 'kmat',
        label: 'المواد',
        title: 'مواد المطبخ',
        icon: 'package',
        path: '/kitchen/materials',
        tabParam: 'tab',
        actionsLabel: 'جديد',
        actions: [
          { id: 'request', label: 'طلب مواد', detail: 'مواد من المخزن للمطبخ', tab: 'requests', permission: 'Kitchen.MaterialRequests.Create' },
        ],
        tabs: [
          tab('requests', 'طلبات المواد', ['Kitchen.MaterialRequests.View'], 'kitchen'),
          tab('deliveries', 'الاستلام من المخزن', ['Kitchen.Deliveries.View'], 'kitchen', { badgeKeys: ['pendDel'] }),
          tab('stock', 'مواد في المطبخ', ['Kitchen.Stock.View'], 'kitchen'),
          tab('write-offs', 'إتلاف المواد', ['Kitchen.MaterialWriteOffs.View'], 'kitchen'),
          tab('returns', 'مرتجعات للمخزن', ['Kitchen.MaterialReturns.View'], 'kitchen'),
        ],
      },
      {
        id: 'kstore',
        label: 'مخزن المطبخ والشراء',
        title: 'مخزن المطبخ',
        icon: 'store',
        path: '/kitchen/store',
        tabParam: 'tab',
        tabs: [
          tab('store', 'مخزن المطبخ', ['Kitchen.Store.View'], 'kitchen', { context: 'kitchen' }),
          tab('purchase-orders', 'أوامر الشراء', ['Kitchen.Store.View'], 'kitchen', { context: 'kitchen', badgeKeys: ['openPo'] }),
        ],
      },
      {
        id: 'krecipes',
        label: 'الوجبات والوصفات',
        icon: 'bookOpen',
        path: '/kitchen/recipes',
        tabParam: 'tab',
        tabs: [tab('meals', 'الوجبات والوصفات', ['Kitchen.Meals.View'], 'kitchen')],
      },
      {
        id: 'ksetup',
        label: 'المطابخ والطاقم والمواسم',
        icon: 'chef',
        path: '/kitchen/setup',
        ownsPaths: ['/kitchen/seasons'], // the R2 season report
        tabParam: 'tab',
        tabs: [
          tab('kitchens', 'المطابخ والطاقم', ['Kitchen.Kitchens.View'], 'kitchen'),
          tab('seasons', 'المواسم', ['Kitchen.Seasons.View'], 'kitchen'),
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
          { id: 'income', label: 'إيراد', detail: 'تبرع أو إيراد يدخل حسابًا', tab: 'register', permission: 'Finance.Transactions.Create', query: { kind: 'Income' } },
          { id: 'expense', label: 'مصروف', detail: 'صرف من حساب', tab: 'register', permission: 'Finance.Transactions.Create', query: { kind: 'Expense' } },
          { id: 'transfer', label: 'تحويل', detail: 'بين حسابين أو صندوقين', tab: 'register', permission: 'Finance.Transactions.Create', query: { kind: 'Transfer' } },
          // R2W6 (G6-A): an entry moves no money — its form opens with the question «هل دخلت أو خرجت فلوس…؟».
          { id: 'entry', label: 'تسوية جديدة', detail: 'بلا حركة فلوس (فاتورة لم تُدفع، مستحق لنا…)', tab: 'entries', permission: 'Finance.Entries.Create' },
        ],
        tabs: [
          tab('register', 'الحركات المالية', ['Finance.Transactions.View'], 'fund', { badgeKeys: ['fRev'] }),
          tab('approvals', 'الاعتمادات', ['Finance.Transactions.Approve'], 'fund', { badgeKeys: ['fAppr'] }),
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
          { id: 'collect', label: 'تحصيل قسط', detail: 'تحصيل من مستفيد', tab: 'loans', permission: 'Finance.Loans.Collect', query: { kind: 'collect' } },
          { id: 'loan', label: 'قرض جديد', detail: 'تسجيل مستفيد وقرض', tab: 'loans', permission: 'Finance.Loans.Manage' },
          // R2W-FU4 (I-1): an existing loan entered with what was collected before the system (`POST /loans/opening`).
          { id: 'existing', label: 'قرض قائم', detail: 'قرض بدأ قبل النظام', tab: 'loans', permission: 'Finance.Loans.Setup', query: { mode: 'opening' } },
        ],
        tabs: [
          tab('dashboard', 'اللوحة', ['Finance.Loans.View'], null, { badgeKeys: ['lnLate'] }),
          tab('loans', 'المستفيدون والقروض', ['Finance.Loans.View'], null),
          // R2W-FU2 (A-3): the collections register, `GET /loans/collections` (Loans.View).
          tab('collections', 'التحصيلات', ['Finance.Loans.View'], null),
          // G9-B / R2W-FU1: `GET /loans/pending` takes any of the three approve permissions; Loans.View for the workspace.
          tab('pending', 'تنتظر اعتمادك', ['Finance.Loans.Approve', 'Finance.Transactions.Approve', 'Finance.Entries.Approve'], null, {
            allOf: ['Finance.Loans.View'],
            badgeKeys: ['lnAppr'],
          }),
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
        actions: [{ id: 'asset', label: 'أصل', detail: 'تسجيل أصل ثابت', tab: 'assets', permission: 'Finance.Assets.Manage' }],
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
        actions: [{ id: 'payroll', label: 'مسير جديد', detail: 'مسير شهر', tab: 'months', permission: 'Finance.Payroll.Post' }],
        tabs: [tab('months', 'الشهور', ['Finance.Payroll.View'], null)],
      },
      {
        id: 'fspn',
        label: 'الكفالات',
        icon: 'handHeart',
        path: '/finance/sponsorships',
        tabParam: 'tab',
        drawerTab: 'sponsorships',
        // BS-W5b (BS-A9 D2–D6, Main.dc.html): «لوحة الكفالات» first, then the list.
        tabs: [
          tab('dashboard', 'لوحة الكفالات', ['Finance.Sponsorships.View'], 'fund'),
          tab('sponsorships', 'الكفالات', ['Finance.Sponsorships.View'], 'fund', { badgeKeys: ['fOver'] }),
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
        notice: {
          text: 'إعدادات المستفيدين والكفلاء انتقلت إلى وحدتها.',
          linkLabel: 'فتح إعدادات الوحدة',
          link: '/beneficiaries/settings/gov',
          anyOf: ['Settings.View'],
        },
        // D-11: each section keeps its old page's guard. «كلمة المرور» first, so a bare /settings is still the old
        // password-policy page for whoever held it.
        tabs: [
          tab('password', 'سياسة كلمة المرور', ['Identity.PasswordPolicy.View'], null, { group: 'عام' }),
          tab('hr-lookups', 'البيانات الأساسية للموارد البشرية', ['Settings.View'], null, { group: 'الموارد البشرية' }),
          // D3: the leave policy, moved here from the leaves page (plan §1.2).
          tab('leave-policy', 'سياسة الإجازات', ['Settings.View'], null, { group: 'الموارد البشرية' }),
          tab('warehouses', 'المخازن', ['Inventory.Warehouses.View'], null, { group: 'المخزون' }),
          tab('contribution-kinds', 'أنواع المساهمات', ['Settings.View'], null, { group: 'المخزون' }),
          tab('inventory', 'إعدادات المخزون', ['Settings.View'], null, { group: 'المخزون' }),
          tab('funds', 'الصناديق', ['Finance.Funds.View'], null, { group: 'الحسابات' }),
          tab('categories', 'بنود الإيرادات والمصروفات', ['Finance.Categories.View'], null, { group: 'الحسابات' }),
          tab('asset-categories', 'فئات الأصول', ['Finance.Assets.View'], null, { group: 'الحسابات' }),
          tab('finance', 'إعدادات الحسابات', ['Settings.View'], null, { group: 'الحسابات' }),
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
export function reportCategory(tabId: string): { readonly id: string; readonly label: string; readonly icon: IaIcon } {
  const tab = IA_PAGES.find((p) => p.id === 'reports')?.tabs.find((t) => t.id === tabId);
  return { id: tabId, label: tab?.label ?? '', icon: REPORT_CATEGORY_ICON[tabId] ?? 'chartColumn' };
}

/** The link to a page for this caller: its path, plus the first visible tab when the page `requiresTab`. */
export function pageLink(page: IaPage, has: (p: string) => boolean): { path: string; query: Record<string, string> | null } {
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
export function resolveTab(page: IaPage, requested: string | null, has: (p: string) => boolean, opensRecord = false): IaTab | null {
  const allowed = page.tabs.filter((t) => tabAllowed(t, has));
  const wanted = requested ?? (opensRecord ? (page.drawerTab ?? null) : null);
  return allowed.find((t) => t.id === wanted) ?? allowed[0] ?? null;
}

/**
 * FAM-W1 (review V3): the one rule for a link into another screen or module — shown only when the caller can open its
 * target page (and, with `tab`, that tab). Otherwise the caller renders the same words as plain text. Never decided
 * case by case.
 */
export function canOpen(path: string, has: (p: string) => boolean, tab: string | null = null): boolean {
  const page = pageForPath(path.split('?')[0]);
  if (!page) return false;
  if (tab === null) return pageAllowed(page, has);
  const t = page.tabs.find((x) => x.id === tab);
  return !!t && tabAllowed(t, has);
}
