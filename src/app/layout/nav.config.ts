import type { IconName } from '@ui/icon/icon';
import {
  BeneficiariesPermissions,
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
 *    no Angular route or feature in this app, and building one is out of scope for M0 (HR gets no
 *    new screens here, only navigation wiring). `dash` is mapped to `/employees` — the existing HR
 *    landing page — rather than dropped, so `firstView()`'s own "first visible item of the first
 *    visible module" still resolves to a real, working route for an HR-only user. This is the one
 *    deliberate deviation from a literal id-for-id/path-for-path port; every id, label, icon and
 *    permission string is still exactly the prototype's own.
 * 2. `permission` values reference this app's own `Permission` constants (`HrPermissions.*`,
 *    `InventoryPermissions.*`, …) rather than bare strings — identical values, safer against typos,
 *    and consistent with how every route guard in this app already reads permissions (never a bare
 *    string literal at the call site).
 *
 * `badgeKey` mirrors the prototype's own `badge:'...'` values verbatim, wired to
 * `core/nav/nav-badge.service.ts`'s seam — no real counts are computed in M0 (see that file's own
 * doc comment).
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
        caption: 'نظرة عامة',
        items: [
          // See the class-level doc comment above — 'dash' has no dedicated route in this app.
          { id: 'dash', label: 'لوحة المعلومات', icon: 'dashboard', path: '/employees', permission: HrPermissions.Employees.View },
        ],
      },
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
        items: [{ id: 'kdash', label: 'لوحة المطبخ', icon: 'dashboard', path: '/kitchen/dashboard', permission: KitchenPermissions.Dashboard.View }],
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
          { id: 'kstock', label: 'مخزون المطبخ', icon: 'box', path: '/kitchen/stock', permission: KitchenPermissions.Stock.View },
          { id: 'kmw', label: 'إتلاف المواد', icon: 'trash', path: '/kitchen/write-offs', permission: KitchenPermissions.MaterialWriteOffs.View },
          { id: 'krt', label: 'مرتجعات للمخزن', icon: 'undo', path: '/kitchen/returns', permission: KitchenPermissions.MaterialReturns.View },
        ],
      },
      {
        caption: 'الإنتاج',
        items: [
          { id: 'meals', label: 'الوجبات والوصفات', icon: 'utensils', path: '/kitchen/meals', permission: KitchenPermissions.Meals.View },
          { id: 'kplan', label: 'خطط الإنتاج', icon: 'calendar', path: '/kitchen/plans', permission: KitchenPermissions.Plans.View },
          { id: 'kpo', label: 'أوامر الإنتاج', icon: 'flame', path: '/kitchen/production', permission: KitchenPermissions.Production.View },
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
];
