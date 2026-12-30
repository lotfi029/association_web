import { countAr } from './date';

/**
 * FIX-I3: Arabic words for the audit log «سجل التغييرات». The API stores the CLR entity name (`shared.audit_logs`); the
 * screen never shows it, so an entity with no word here reads «سجل <module>». The fields are in `audit-fields.ts`.
 */

/** The API's `AuditAction` names. */
const ACTIONS: Readonly<Record<string, string>> = { Create: 'إضافة', Update: 'تعديل', Delete: 'حذف' };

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
  AppRole: 'دور',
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
  FamilyMoneyLine: 'دخل أو مصروف أسرة',
  FamilyHousing: 'سكن الأسرة',
  FamilyResearch: 'بحث الحالة',
  FamilyExport: 'تصدير ملف أسرة',
  BeneficiaryPriority: 'أولوية',
  CaseLookup: 'قيمة في قوائم الأسر',
  SocialStatus: 'حالة اجتماعية',
  EducationStatus: 'حالة تعليم',
  WorkStatus: 'حالة عمل',
  HealthStatus: 'حالة صحية',
  IncomeStatus: 'حالة دخل',
  CaseType: 'نوع حالة',
  // ntf
  KindDays: 'موعد إشعار',
  // ben: the sponsorship engine
  DurationType: 'فترة كفالة',
  SponsorEngineSettings: 'إعدادات الكفالات',
  SponsorPayment: 'دفعة كافل',
  DisbursementOrder: 'أمر صرف كفالة',
  OrderLine: 'بند أمر صرف',
  OrderCharge: 'تحميل أمر صرف',
  SponsorNeed: 'احتياج كفالة',
  NeedCost: 'تكلفة احتياج',
  SponsorshipMember: 'مكفول',
  MemberAmount: 'مبلغ مكفول',
  NeedAssignment: 'تخصيص احتياج',
  // sup
  Supplier: 'مورد أو جهة',
  SupplierProduct: 'صنف عند مورد',
  SupplierType: 'نوع مورد',
  // inv
  Warehouse: 'مخزن',
  WarehouseCategory: 'فئة مخازن',
  WarehouseKeeper: 'أمين مخزن',
  Item: 'صنف',
  ItemGroup: 'مجموعة أصناف',
  ItemAttribute: 'سمة',
  ItemAttributeValue: 'قيمة سمة',
  ItemReorderLevel: 'حد الطلب لصنف',
  UnitOfMeasure: 'وحدة قياس',
  UomConversion: 'تحويل وحدات',
  StockDocument: 'مستند مخزون',
  PurchaseOrder: 'أمر شراء',
  PurchaseOrderNeed: 'احتياج في أمر شراء',
  Lending: 'إعارة',
  LendingItem: 'جهاز معار',
  LendingReturn: 'إرجاع إعارة',
  RetirementRequest: 'طلب تكهين',
  // kit
  KitchenSite: 'مطبخ',
  KitchenStaff: 'فريق المطبخ',
  KitchenWarehouse: 'مخزن مطبخ',
  Season: 'موسم',
  Meal: 'وجبة',
  MealCategory: 'تصنيف وجبات',
  RecipeVersion: 'إصدار وصفة',
  ProductionSetting: 'إعدادات الإنتاج',
  ProductionRequest: 'طلب إنتاج',
  ProductionLine: 'بند إنتاج',
  ProductionRun: 'تشغيلة',
  ProductionExtra: 'إضافة إنتاج',
  LineOtherCost: 'تكلفة أخرى لبند إنتاج',
  MaterialRequest: 'طلب مواد',
  MaterialWriteOff: 'إتلاف مواد',
  KitchenReturn: 'مرتجع مطبخ',
  MealDistribution: 'صرف وجبات',
  MealWaste: 'هالك وجبات',
  // fin
  Fund: 'صندوق',
  FundAccess: 'وصول إلى صندوق',
  FinancialAccount: 'حساب مالي',
  FinancialTransaction: 'حركة مالية',
  TransactionNeed: 'احتياج في حركة مالية',
  TransactionCategory: 'بند إيرادات ومصروفات',
  SimpleEntry: 'تسوية بسيطة',
  Sponsorship: 'كفالة',
  Reconciliation: 'جرد أو مطابقة',
  PartyAccount: 'حساب كافل أو مستفيد',
  PartyPocketLimit: 'حد صرف',
  Loan: 'قرض',
  LoanInstallment: 'قسط قرض',
  LoanAllocation: 'توزيع تحصيل',
  LoanCenter: 'مركز قروض',
  LoanVillage: 'قرية قروض',
  LoanProject: 'مشروع قروض',
  LoanProduct: 'نوع تمويل',
  Borrower: 'مقترض',
  AssetCategory: 'فئة أصول',
  FixedAsset: 'أصل ثابت',
  Payroll: 'كشف رواتب',
  PayrollPosting: 'كشف رواتب',
  PayrollPostingLine: 'بند كشف رواتب',
};

/** What was done, with how many fields an edit touched: «تعديل حقلين». */
export function auditActionText(action: string, fields: number): string {
  if (action === 'Update' && fields > 0) return `تعديل ${countAr(fields, 'حقل', 'حقلين', 'حقول', 'حقلًا')}`;
  return ACTIONS[action] ?? 'تغيير';
}

export function auditModuleLabel(module: string | null | undefined): string {
  return (module && MODULES[module]) ?? 'النظام';
}

/** The entity's Arabic word, else «سجل <module>». */
export function auditEntityLabel(entityName: string, module: string | null | undefined): string {
  return ENTITIES[entityName] ?? `سجل ${auditModuleLabel(module)}`;
}
