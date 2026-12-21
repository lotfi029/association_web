/**
 * FIX-I3: Arabic words for the audit log «سجل التغييرات». The API stores the CLR entity name (`shared.audit_logs`); the
 * screen never shows a Latin name outside `dir="ltr"`, so an entity with no word here reads «سجل <module>».
 */

const ACTIONS: Readonly<Record<string, string>> = { Created: 'إنشاء', Updated: 'تعديل', Deleted: 'حذف' };

const MODULES: Readonly<Record<string, string>> = {
  hr: 'الموظفين والصلاحيات',
  inv: 'المخزون',
  sup: 'الموردين',
  ben: 'المستفيدين',
  kit: 'المطبخ',
  fin: 'الحسابات',
  shared: 'النظام',
};

const ENTITIES: Readonly<Record<string, string>> = {
  // hr
  Employee: 'موظف',
  Department: 'قسم',
  Role: 'دور',
  IdentityRole: 'دور',
  UserPermissionOverride: 'استثناء صلاحية',
  Setting: 'إعداد',
  OrganizationProfile: 'بيانات الجمعية',
  OrganizationLogo: 'شعار الجمعية',
  // ben
  Family: 'أسرة',
  Beneficiary: 'فرد',
  FamilyCaseType: 'نوع حالة الأسرة',
  Attachment: 'مرفق',
  Need: 'احتياج',
  // NWF: need lines are gone; the label stays for their pre-NWF audit rows.
  NeedLine: 'بند احتياج',
  NeedDocument: 'مستند احتياج',
  NeedCategory: 'تصنيف احتياج',
  FamilyIncome: 'دخل الأسرة',
  FamilyExpense: 'مصروف الأسرة',
  FamilyHousing: 'سكن الأسرة',
  FamilyResearch: 'بحث الحالة',
  SocialStatus: 'حالة اجتماعية',
  CaseType: 'نوع حالة',
  // sup
  Supplier: 'مورد أو جهة',
  // inv
  Warehouse: 'مخزن',
  WarehouseKeeper: 'أمين مخزن',
  Item: 'صنف',
  ItemGroup: 'مجموعة أصناف',
  ItemAttribute: 'سمة',
  ItemAttributeValue: 'قيمة سمة',
  UnitOfMeasure: 'وحدة قياس',
  StockDocument: 'مستند مخزون',
  PurchaseOrder: 'أمر شراء',
  Lending: 'عهدة',
  // kit
  KitchenSite: 'مطبخ',
  KitchenStaff: 'فريق المطبخ',
  Season: 'موسم',
  Meal: 'وجبة',
  MealCategory: 'تصنيف وجبات',
  ProductionRequest: 'طلب إنتاج',
  ProductionLine: 'بند إنتاج',
  ProductionRun: 'تشغيلة',
  MealDistribution: 'صرف وجبات',
  MealWaste: 'هالك وجبات',
  // fin
  Fund: 'صندوق',
  FinancialAccount: 'حساب مالي',
  FinancialTransaction: 'حركة مالية',
  TransactionCategory: 'بند إيرادات ومصروفات',
  Sponsorship: 'كفالة',
  Reconciliation: 'تسوية حساب',
  Loan: 'قرض',
  FixedAsset: 'أصل ثابت',
  Payroll: 'كشف رواتب',
};

export function auditActionLabel(action: string): string {
  return ACTIONS[action] ?? 'تغيير';
}

export function auditModuleLabel(module: string | null | undefined): string {
  return (module && MODULES[module]) ?? 'النظام';
}

/** The entity's Arabic word, else «سجل <module>». */
export function auditEntityLabel(entityName: string, module: string | null | undefined): string {
  return ENTITIES[entityName] ?? `سجل ${auditModuleLabel(module)}`;
}

/** Whether `entityName` has its own Arabic word (else the screen also shows the stored name, `dir="ltr"`). */
export function auditEntityKnown(entityName: string): boolean {
  return entityName in ENTITIES;
}
