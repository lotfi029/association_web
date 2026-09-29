import type { IconName } from '@ui/icon/icon';
import {
  BeneficiariesPermissions,
  FinancePermissions,
  HrPermissions,
  IdentityPermissions,
  InventoryPermissions,
  KitchenPermissions,
  SettingsPermissions,
  SuppliersPermissions,
  type Permission,
} from '@core/permissions/permissions';

/**
 * M0. Ported word-for-word from `design/association-prototype.html`'s own `var MODS=` array
 * (search that exact string) — same module/section/item ids, same Arabic labels, same icon names,
 * same permission strings. Two things the prototype's own array does NOT carry, added here because
 * the prototype is a client-side demo with no router and this app has a real one:
 *
 * 1. `path` — a real Angular route for every item. Every Inventory/Suppliers/Beneficiaries/Kitchen
 *    path below is one of the M0 placeholder leaves this same session adds
 *    (`docs/WEB-MODULES-PLAN.md` §3.2's route list). Every HR path is one of the 68 already-live
 *    HR routes, **except one**: the prototype's HR module leads with `dash` (`لوحة المعلومات`,
 *    `HR.Employees.View`) — a dashboard view that exists in the prototype's own demo data but has
 *    no Angular route or feature in this app. M0 mapped `dash` to `/employees` anyway (alongside
 *    the real `emps` item, which is also `/employees`) so the module wouldn't start with a missing
 *    route — but the review (R5) found that just lit up two nav items ("لوحة المعلومات" AND
 *    "الموظفون") at once for the same URL, which is worse than one correct item. M0.1-7 drops
 *    `dash` outright instead: it comes back once a real HR dashboard route exists. Every other id,
 *    label, icon and permission string here is still exactly the prototype's own.
 * 2. `permission` values reference this app's own `Permission` constants (`HrPermissions.*`,
 *    `InventoryPermissions.*`, …) rather than bare strings — identical values, safer against typos,
 *    and consistent with how every route guard in this app already reads permissions (never a bare
 *    string literal at the call site).
 *
 * `badgeKey` mirrors the prototype's own `badge:'...'` values verbatim, wired to
 * `core/nav/nav-badge.service.ts`'s seam — no real counts are computed in M0 (see that file's own
 * doc comment).
 *
 * W0 (web chain): brought up to prototype **v3.5** — `hrkstaff` (HR), `ikstore`/`ipos` (Inventory, new section
 * «مخازن المطابخ»), `kstaff`/`kseasons` (Kitchen overview), `kstore`/`kpos` (new section «مخزن المطبخ»), the
 * `kstock` label «مواد في المطبخ», the `kpo` badge `readyPo`, and the whole `fin` module (10 items). Each new
 * item has a real route (a placeholder page until the session named in its route file builds it). The
 * prototype's HR `dash` item stays out (M0.1-7: there is still no HR dashboard route).
 */
export interface NavItemConfig {
  readonly id: string;
  readonly label: string;
  readonly icon: IconName;
  readonly path: string;
  readonly permission: Permission | string;
  readonly badgeKey?: string;
}

export interface NavSectionConfig {
  readonly caption: string;
  readonly items: readonly NavItemConfig[];
}

export interface NavModuleConfig {
  readonly id: string;
  readonly label: string;
  readonly shortLabel: string;
  readonly icon: IconName;
  readonly sections: readonly NavSectionConfig[];
}

export const NAV_MODULES: readonly NavModuleConfig[] = [
  {
    id: 'hr',
    label: 'الموارد البشرية',
    shortLabel: 'الأفراد',
    icon: 'users',
    sections: [
      {
        caption: 'الأفراد',
        items: [
          { id: 'emps', label: 'الموظفون', icon: 'users', path: '/employees', permission: HrPermissions.Employees.View },
          { id: 'depts', label: 'الأقسام', icon: 'building', path: '/departments', permission: HrPermissions.Departments.View },
          {
            id: 'leave',
            label: 'الإجازات والأذونات',
            icon: 'calendar',
            path: '/leaves',
            permission: HrPermissions.Leaves.View,
            badgeKey: 'leave',
          },
          { id: 'hrkstaff', label: 'موظفو المطبخ', icon: 'chef', path: '/kitchen-staff', permission: HrPermissions.Employees.View },
        ],
      },
      {
        caption: 'الصلاحيات',
        items: [{ id: 'roles', label: 'الأدوار والصلاحيات', icon: 'shield', path: '/roles', permission: IdentityPermissions.Roles.View }],
      },
      {
        caption: 'الإعداد',
        items: [
          { id: 'lookups', label: 'البيانات الأساسية', icon: 'list', path: '/lookups', permission: SettingsPermissions.View },
          { id: 'settings', label: 'الإعدادات', icon: 'settings', path: '/settings', permission: IdentityPermissions.PasswordPolicy.View },
        ],
      },
    ],
  },
  {
    id: 'inv',
    label: 'المخزون',
    shortLabel: 'المخزون',
    icon: 'box',
    sections: [
      {
        caption: 'نظرة عامة',
        items: [
          { id: 'invdash', label: 'لوحة المخزون', icon: 'dashboard', path: '/inventory/dashboard', permission: InventoryPermissions.Dashboard.View },
        ],
      },
      {
        caption: 'المستندات',
        items: [
          { id: 'rcv', label: 'الاستلام', icon: 'download', path: '/inventory/receipts', permission: InventoryPermissions.Receipts.View, badgeKey: 'dRcv' },
          {
            id: 'dsts',
            label: 'الصرف للمستفيدين',
            icon: 'heart',
            path: '/inventory/distributions',
            permission: InventoryPermissions.Distributions.View,
            badgeKey: 'dDst',
          },
          { id: 'trfs', label: 'التحويلات', icon: 'truck', path: '/inventory/transfers', permission: InventoryPermissions.Transfers.View, badgeKey: 'dTrf' },
          {
            id: 'adjs',
            label: 'التسويات',
            icon: 'sliders',
            path: '/inventory/adjustments',
            permission: InventoryPermissions.Adjustments.View,
            badgeKey: 'dAdj',
          },
          { id: 'rets', label: 'المرتجعات', icon: 'undo', path: '/inventory/returns', permission: InventoryPermissions.Returns.View },
        ],
      },
      {
        caption: 'المطابخ',
        items: [
          {
            id: 'kreqs',
            label: 'طلبات المطابخ',
            icon: 'clipboard',
            path: '/inventory/kitchen-requests',
            permission: InventoryPermissions.KitchenIssues.View,
            badgeKey: 'openReq',
          },
          { id: 'kissues', label: 'أذون الصرف للمطبخ', icon: 'send', path: '/inventory/kitchen-issues', permission: InventoryPermissions.KitchenIssues.View },
          {
            id: 'krr',
            label: 'مرتجعات المطبخ',
            icon: 'undo',
            path: '/inventory/kitchen-returns',
            permission: InventoryPermissions.KitchenReturns.View,
            badgeKey: 'pendKrr',
          },
        ],
      },
      {
        caption: 'مخازن المطابخ',
        items: [
          { id: 'ikstore', label: 'لوحة مخازن المطابخ', icon: 'chef', path: '/inventory/kitchen-stores', permission: InventoryPermissions.Stock.View },
          {
            id: 'ipos',
            label: 'أوامر الشراء',
            icon: 'file',
            path: '/inventory/purchase-orders',
            permission: InventoryPermissions.PurchaseOrders.View,
            badgeKey: 'openPo',
          },
        ],
      },
      {
        caption: 'الأرصدة',
        items: [
          { id: 'stock', label: 'الأرصدة', icon: 'layers', path: '/inventory/stock', permission: InventoryPermissions.Stock.View },
          { id: 'batches', label: 'الدفعات', icon: 'list', path: '/inventory/batches', permission: InventoryPermissions.Batches.View },
          { id: 'tx', label: 'سجل الحركات', icon: 'trending', path: '/inventory/transactions', permission: InventoryPermissions.Transactions.View },
        ],
      },
      {
        caption: 'التقارير',
        items: [{ id: 'reports', label: 'التقارير', icon: 'file', path: '/inventory/reports/current-stock', permission: InventoryPermissions.Reports.View }],
      },
      {
        caption: 'الإعداد',
        items: [
          { id: 'products', label: 'الأصناف', icon: 'box', path: '/inventory/products', permission: InventoryPermissions.Products.View },
          { id: 'catsunits', label: 'التصنيفات والوحدات', icon: 'list', path: '/inventory/categories-units', permission: InventoryPermissions.Categories.View },
          { id: 'whs', label: 'المخازن', icon: 'building', path: '/inventory/warehouses', permission: InventoryPermissions.Warehouses.View },
          { id: 'cks', label: 'أنواع المساهمات', icon: 'list', path: '/inventory/contribution-kinds', permission: SettingsPermissions.View },
          { id: 'invset', label: 'الإعدادات', icon: 'settings', path: '/inventory/settings', permission: SettingsPermissions.View },
        ],
      },
    ],
  },
  {
    id: 'sup',
    label: 'الموردون والمتبرعون',
    shortLabel: 'الموردون',
    icon: 'truck',
    sections: [
      {
        caption: 'الموردون',
        items: [
          { id: 'sups', label: 'الموردون والمتبرعون', icon: 'truck', path: '/suppliers/list', permission: SuppliersPermissions.Suppliers.View },
          { id: 'catalog', label: 'الكتالوج حسب الصنف', icon: 'list', path: '/suppliers/catalogue', permission: SuppliersPermissions.SupplierProducts.View },
        ],
      },
    ],
  },
  {
    id: 'ben',
    label: 'المستفيدون',
    shortLabel: 'المستفيدون',
    icon: 'heart',
    sections: [
      {
        caption: 'المستفيدون',
        items: [
          { id: 'bens', label: 'المستفيدون', icon: 'heart', path: '/beneficiaries/list', permission: BeneficiariesPermissions.Beneficiaries.View },
          { id: 'needs', label: 'الاحتياجات', icon: 'calendar', path: '/beneficiaries/needs', permission: BeneficiariesPermissions.Needs.View },
        ],
      },
      {
        caption: 'الإعداد',
        items: [{ id: 'blookups', label: 'البيانات الأساسية', icon: 'list', path: '/beneficiaries/lookups', permission: SettingsPermissions.View }],
      },
    ],
  },
  {
    id: 'kit',
    label: 'المطبخ',
    shortLabel: 'المطبخ',
    icon: 'chef',
    sections: [
      {
        caption: 'نظرة عامة',
        items: [
          { id: 'kdash', label: 'لوحة المطبخ', icon: 'dashboard', path: '/kitchen/dashboard', permission: KitchenPermissions.Dashboard.View },
          { id: 'kstaff', label: 'لوحة طاقم المطبخ', icon: 'users', path: '/kitchen/staff', permission: KitchenPermissions.Kitchens.View },
          { id: 'kseasons', label: 'مواسم المطبخ', icon: 'calendar', path: '/kitchen/seasons', permission: KitchenPermissions.Seasons.View },
        ],
      },
      {
        caption: 'مخزن المطبخ',
        items: [
          { id: 'kstore', label: 'مخزن المطبخ', icon: 'building', path: '/kitchen/store', permission: KitchenPermissions.Store.View },
          {
            id: 'kpos',
            label: 'أوامر الشراء',
            icon: 'file',
            path: '/kitchen/purchase-orders',
            permission: KitchenPermissions.Store.View,
            badgeKey: 'openPo',
          },
        ],
      },
      {
        caption: 'المواد',
        items: [
          { id: 'kmr', label: 'طلبات المواد', icon: 'clipboard', path: '/kitchen/requests', permission: KitchenPermissions.MaterialRequests.View },
          {
            id: 'kdl',
            label: 'الاستلام من المخزن',
            icon: 'download',
            path: '/kitchen/deliveries',
            permission: KitchenPermissions.Deliveries.View,
            badgeKey: 'pendDel',
          },
          { id: 'kstock', label: 'مواد في المطبخ', icon: 'box', path: '/kitchen/stock', permission: KitchenPermissions.Stock.View },
          { id: 'kmw', label: 'إتلاف المواد', icon: 'trash', path: '/kitchen/write-offs', permission: KitchenPermissions.MaterialWriteOffs.View },
          { id: 'krt', label: 'مرتجعات للمخزن', icon: 'undo', path: '/kitchen/returns', permission: KitchenPermissions.MaterialReturns.View },
        ],
      },
      {
        caption: 'الإنتاج',
        items: [
          { id: 'meals', label: 'الوجبات والوصفات', icon: 'utensils', path: '/kitchen/meals', permission: KitchenPermissions.Meals.View },
          { id: 'kplan', label: 'خطط الإنتاج', icon: 'calendar', path: '/kitchen/plans', permission: KitchenPermissions.Plans.View },
          {
            id: 'kpo',
            label: 'أوامر الإنتاج',
            icon: 'flame',
            path: '/kitchen/production',
            permission: KitchenPermissions.Production.View,
            badgeKey: 'readyPo',
          },
          {
            id: 'kmb',
            label: 'الوجبات الجاهزة',
            icon: 'layers',
            path: '/kitchen/meal-batches',
            permission: KitchenPermissions.Stock.View,
            badgeKey: 'expMeals',
          },
        ],
      },
      {
        caption: 'صرف الوجبات',
        items: [
          {
            id: 'kmd',
            label: 'صرف الوجبات',
            icon: 'heart',
            path: '/kitchen/distributions',
            permission: KitchenPermissions.MealDistributions.View,
            badgeKey: 'draftKmd',
          },
          { id: 'kmx', label: 'هدر الوجبات', icon: 'trash', path: '/kitchen/waste', permission: KitchenPermissions.MealWaste.View },
        ],
      },
      {
        caption: 'التقارير',
        items: [{ id: 'krep', label: 'تقارير المطبخ', icon: 'file', path: '/kitchen/reports/stock', permission: KitchenPermissions.Reports.View }],
      },
      {
        caption: 'الإعداد',
        items: [{ id: 'kitchens', label: 'المطابخ والطاقم', icon: 'building', path: '/kitchen/kitchens', permission: KitchenPermissions.Kitchens.View }],
      },
    ],
  },
  {
    id: 'fin',
    label: 'الحسابات',
    shortLabel: 'الحسابات',
    icon: 'wallet',
    sections: [
      {
        caption: 'نظرة عامة',
        items: [{ id: 'fdash', label: 'لوحة الحسابات', icon: 'dashboard', path: '/finance/dashboard', permission: FinancePermissions.Dashboard.View }],
      },
      {
        caption: 'الحركات',
        items: [
          {
            id: 'ftx',
            label: 'الحركات المالية',
            icon: 'repeat',
            path: '/finance/transactions',
            permission: FinancePermissions.Transactions.View,
            badgeKey: 'fRev',
          },
          {
            id: 'fappr',
            label: 'الاعتمادات',
            icon: 'check',
            path: '/finance/approvals',
            permission: FinancePermissions.Transactions.Approve,
            badgeKey: 'fAppr',
          },
        ],
      },
      {
        caption: 'الكفالات',
        items: [
          { id: 'fspn', label: 'الكفالات', icon: 'heart', path: '/finance/sponsorships', permission: FinancePermissions.Sponsorships.View, badgeKey: 'fOver' },
        ],
      },
      {
        caption: 'الخزائن والبنوك',
        items: [
          { id: 'facc', label: 'الخزائن والحسابات', icon: 'wallet', path: '/finance/accounts', permission: FinancePermissions.Accounts.View },
          { id: 'frec', label: 'التسويات والجرد', icon: 'scale', path: '/finance/reconciliations', permission: FinancePermissions.Reconciliation.View },
        ],
      },
      {
        caption: 'التقارير',
        items: [{ id: 'frep', label: 'التقارير المالية', icon: 'file', path: '/finance/reports', permission: FinancePermissions.Reports.View }],
      },
      {
        caption: 'الإعداد',
        items: [
          { id: 'ffund', label: 'الصناديق', icon: 'layers', path: '/finance/funds', permission: FinancePermissions.Funds.View },
          { id: 'fcat', label: 'بنود الإيرادات والمصروفات', icon: 'list', path: '/finance/categories', permission: FinancePermissions.Categories.View },
          { id: 'fset', label: 'إعدادات الحسابات', icon: 'settings', path: '/finance/settings', permission: SettingsPermissions.View },
        ],
      },
    ],
  },
];
