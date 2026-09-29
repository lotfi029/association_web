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
  /** KS-W1 (D8): Beneficiaries `NeedFrequency` (a beneficiary need's `frequency`). */
  needFrequency: {
    OneTime: 'مرة واحدة',
    Weekly: 'أسبوعي',
    Monthly: 'شهري',
    Quarterly: 'ربع سنوي',
  },
  /** KS-W1 (D8): the seeded roles' Latin `name` → Arabic. Used only when the API sends no `nameAr`
   * (see `roleLabel`); a custom role with no entry here shows its stored name. */
  roleName: {
    Admin: 'مدير النظام',
    HR: 'الموارد البشرية',
    InventoryManager: 'مدير المخازن',
    Storekeeper: 'أمين المخزن',
    KitchenManager: 'مدير المطبخ',
    Cook: 'طاهٍ',
    Manager: 'مدير',
    Employee: 'موظف',
    Accountant: 'محاسب',
    FinanceManager: 'مدير مالي',
  },
  /** KS-W1 (D8): HR `EmploymentStatus` as sent in `RoleMember.employmentStatus`. */
  employmentStatus: {
    Active: 'نشط',
    Inactive: 'غير نشط',
    Suspended: 'موقوف',
    Terminated: 'منتهي الخدمة',
  },
  /** W4 (KS-W1): `Inventory.Domain/Enums/AdjustmentReason.cs` (the inventory adjustments screen's own labels). */
  adjustmentReason: {
    Damaged: 'تالف',
    Lost: 'مفقود',
    Expired: 'منتهي الصلاحية',
    PhysicalCountDifference: 'فرق جرد فعلي',
    DataEntryError: 'خطأ إدخال بيانات',
    TransitLoss: 'خسارة نقل (تلقائي)',
    Other: 'غير ذلك',
  },
  /** W5 (KS-A2 P7): `PurchaseOrderSource` — prototype v3.5 `POSRC`. */
  purchaseOrderSource: {
    Manual: 'يدوي',
    KitchenMealCheck: 'فحص وجبة',
    KitchenPlanRelease: 'خطة إنتاج',
  },
  /** W5 (KS-A2 P6): `MealAvailability.status` — the check's banner. */
  mealAvailabilityStatus: {
    Ready: 'كل المكوّنات في المطبخ — يمكن الإنتاج مباشرة.',
    RequestNeeded: 'المكوّنات متوفرة في مخزن المطبخ — يُرسل طلب مواد للمخزن.',
    PurchaseNeeded: 'بعض المكوّنات ناقصة — يُنشأ أمر شراء بالنواقص.',
  },
  /** W4 (KS-A1 S6): `KitchenStoreManagedFrom` — prototype v3.5 `KMFT`. */
  managedFrom: {
    Kitchen: 'وحدة المطبخ',
    Inventory: 'وحدة المخازن',
    Both: 'الوحدتين معًا',
  },
} as const satisfies Record<string, Record<string, string>>;

export type EnumKind = keyof typeof ENUM_LABELS;

/** The Arabic label of `value` in the `kind` registry; `—` when the value is null or unknown. */
export function enumLabel(kind: EnumKind, value: string | null | undefined): string {
  if (value == null) return '—';
  return (ENUM_LABELS[kind] as Record<string, string>)[value] ?? '—';
}

/**
 * KS-W1 (D8): a role's display name — its `nameAr` when the API sends one, else the Arabic
 * `roleName` entry for a seeded role, else (a custom role with no mapping) its stored name.
 */
export function roleLabel(name: string, nameAr?: string | null): string {
  const ar = nameAr?.trim();
  if (ar) return ar;
  return (ENUM_LABELS.roleName as Record<string, string>)[name] ?? name;
}

/** The `{ value, label }` options of a registry, in declaration order — for filter `<select>`s. */
export function enumOptions(kind: EnumKind): readonly { readonly value: string; readonly label: string }[] {
  return Object.entries(ENUM_LABELS[kind] as Record<string, string>).map(([value, label]) => ({ value, label }));
}
