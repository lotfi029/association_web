/**
 * W0 (web chain, docs/WEB-CHAIN-PLAN.md §3 W0.7): the one registry for Arabic enum and status labels.
 * Every session of the chain adds its own entries here (a new `ENUM_LABELS` key per enum) instead of a
 * per-screen map. Screens built before the chain keep their local maps; they move here only when a
 * session touches them.
 *
 * Values are keyed by the exact string the API sends (enums travel as names, Finance and Kitchen alike),
 * so a lookup never needs a number → name step. An unknown value falls back to `—`, never to the raw
 * Latin name (rule 5 of the plan: no Latin text outside codes, numbers, e-mails and `dir="ltr"` values).
 */
export const ENUM_LABELS = {
  /** `PermissionCatalogEntry.module` (Hr.Contracts/Permissions/PermissionContracts.cs). */
  permissionModule: {
    HR: 'الموارد البشرية',
    Identity: 'الهوية والدخول',
    Settings: 'الإعدادات',
    Inventory: 'المخزون',
    Kitchen: 'المطبخ',
    Finance: 'الحسابات',
  },
  /** `PermissionCatalogEntry.entity`, keyed `Module.Entity` (several entity names repeat across modules). */
  permissionEntity: {
    'HR.Departments': 'الأقسام',
    'HR.Employees': 'الموظفون',
    'HR.Leaves': 'الإجازات والأذونات',
    'Identity.AccessPolicy': 'سياسة الدخول',
    'Identity.PasswordPolicy': 'سياسة كلمات المرور',
    'Identity.Roles': 'الأدوار',
    'Settings.Settings': 'الإعدادات العامة',
    'Inventory.Adjustments': 'التسويات',
    'Inventory.Batches': 'الدفعات',
    'Inventory.Beneficiaries': 'المستفيدون',
    'Inventory.Categories': 'التصنيفات',
    'Inventory.Dashboard': 'لوحة المخزون',
    'Inventory.Distributions': 'الصرف للمستفيدين',
    'Inventory.KitchenIssues': 'الصرف للمطابخ',
    'Inventory.KitchenReturns': 'مرتجعات المطابخ',
    'Inventory.Needs': 'الاحتياجات',
    'Inventory.Products': 'الأصناف',
    'Inventory.PurchaseOrders': 'أوامر الشراء',
    'Inventory.Receipts': 'الاستلام',
    'Inventory.Reports': 'تقارير المخزون',
    'Inventory.Returns': 'المرتجعات',
    'Inventory.Stock': 'الأرصدة',
    'Inventory.SupplierProducts': 'كتالوج الموردين',
    'Inventory.Suppliers': 'الموردون والمتبرعون',
    'Inventory.Transactions': 'سجل الحركات',
    'Inventory.Transfers': 'التحويلات',
    'Inventory.Units': 'الوحدات',
    'Inventory.Warehouses': 'المخازن',
    'Kitchen.Costing': 'تكلفة الوجبة',
    'Kitchen.Dashboard': 'لوحة المطبخ',
    'Kitchen.Deliveries': 'الاستلام من المخزن',
    'Kitchen.Kitchens': 'المطابخ والطاقم',
    'Kitchen.MaterialRequests': 'طلبات المواد',
    'Kitchen.MaterialReturns': 'مرتجعات للمخزن',
    'Kitchen.MaterialWriteOffs': 'إتلاف المواد',
    'Kitchen.MealDistributions': 'صرف الوجبات',
    'Kitchen.Meals': 'الوجبات والوصفات',
    'Kitchen.MealWaste': 'هدر الوجبات',
    'Kitchen.Plans': 'خطط الإنتاج',
    'Kitchen.Production': 'أوامر الإنتاج',
    'Kitchen.Reports': 'تقارير المطبخ',
    'Kitchen.Seasons': 'مواسم المطبخ',
    'Kitchen.Stock': 'مخزون المطبخ',
    'Kitchen.Store': 'مخزن المطبخ',
    'Finance.Accounts': 'الخزائن والحسابات',
    'Finance.Categories': 'بنود الإيرادات والمصروفات',
    'Finance.Dashboard': 'لوحة الحسابات',
    'Finance.Funds': 'الصناديق',
    'Finance.Reconciliation': 'التسويات والجرد',
    'Finance.Reports': 'التقارير المالية',
    'Finance.Sponsorships': 'الكفالات',
    'Finance.Transactions': 'الحركات المالية',
  },
  /** W2 (DS-W): `DistributionSource` — prototype v3.5 `SRCT`. */
  distributionSource: {
    Any: 'أي مصدر (الأقدم انتهاءً أولاً)',
    Supplier: 'مورد / متبرع',
    Association: 'مخزون الجمعية (بدون مورد)',
  },
  /** W2: `Suppliers.Contracts` `SupplierType` (the API's enum names). */
  supplierType: {
    DonorIndividual: 'متبرع فرد',
    DonorOrganisation: 'متبرع مؤسسي',
    Vendor: 'مورد',
    Government: 'جهة حكومية',
    Other: 'أخرى',
  },
} as const satisfies Record<string, Record<string, string>>;

export type EnumKind = keyof typeof ENUM_LABELS;

/** The Arabic label of `value` in the `kind` registry; `—` when the value is null or unknown. */
export function enumLabel(kind: EnumKind, value: string | null | undefined): string {
  if (value == null) return '—';
  return (ENUM_LABELS[kind] as Record<string, string>)[value] ?? '—';
}

/** The `{ value, label }` options of a registry, in declaration order — for filter `<select>`s. */
export function enumOptions(kind: EnumKind): readonly { readonly value: string; readonly label: string }[] {
  return Object.entries(ENUM_LABELS[kind] as Record<string, string>).map(([value, label]) => ({ value, label }));
}
