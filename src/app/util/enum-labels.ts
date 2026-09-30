/**
 * W0 (web chain, docs/WEB-CHAIN-PLAN.md §3 W0.7): the one registry for Arabic enum and status labels.
 * Every session of the chain adds its own entries here (a new `ENUM_LABELS` key per enum) instead of a
 * per-screen map. Screens built before the chain keep their local maps; they move here only when a
 * session touches them.
 *
 * Values are keyed by the exact string the API sends (enums travel as names, Finance and Kitchen alike),
 * so a lookup never needs a number → name step. An unknown value falls back to `—`, never to the raw
 * Latin name (rule 5 of the plan: no Latin text outside codes, numbers, e-mails and `dir="ltr"` values).
 * Twin (FU-1): the API's CSV label tables copy these words — association_api `Finance.Infrastructure/Endpoints/FinanceEnumLabels.cs`
 * and `Kitchen.Infrastructure/Endpoints/KitchenCsvLabels.cs`; an Arabic label change updates both repos.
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
  /** W6 (SE-W W3): `LinkedRequestItem.purpose` (SE-A2 F2). */
  requestPurpose: {
    Manual: 'يدوي',
    Initial: 'أولي',
    TopUp: 'تكميلي',
    ReRequest: 'إعادة طلب',
  },
  /** W6 (SE-W): `SeasonSponsorRole` — prototype v3.5 `SROLE`. */
  seasonSponsorRole: {
    Main: 'راعٍ رئيسي',
    Meals: 'راعي وجبات',
    InKind: 'دعم عيني',
    Cash: 'دعم نقدي',
    Other: 'أخرى',
  },
  /** W6 (SE-W W1): `SeasonCloseBlocker.kind` — prototype v3.5 `SCK` (+ FIX-4 `ApprovedPlan`). */
  seasonCloseBlocker: {
    OpenProductionOrder: 'أمر إنتاج مفتوح',
    ApprovedPlan: 'خطة معتمدة لم تُغلق',
    OpenMaterialRequest: 'طلب مواد مفتوح',
    PendingDelivery: 'استلام معلّق',
    DraftWriteOff: 'إتلاف مسودة',
    DraftMaterialReturn: 'مرتجع مسودة',
    DraftMealDistribution: 'صرف وجبات مسودة',
    OpenPurchaseOrder: 'أمر شراء مفتوح',
    PendingReturnReceipt: 'استلام مرتجع معلّق في المخزن',
    KitchenStock: 'رصيد في المطبخ',
    KitchenStoreStock: 'رصيد في مخزن المطبخ',
    MealBatchRemaining: 'وجبات جاهزة متبقية',
  },
  /** W6 (SE-W W1): `SeasonCloseBlocker.action` — prototype v3.5 `SCA`. */
  seasonCloseAction: {
    Cancel: 'إلغاء',
    Close: 'إغلاق',
    Receive: 'استلام',
    ConfirmOrCancel: 'تأكيد أو إلغاء',
    ReturnToWarehouse: 'إرجاع للمخزن',
    TransferToMainWarehouse: 'تحويل للمخزن الرئيسي',
    DistributeOrWaste: 'صرف أو هدر',
    CloseShort: 'إغلاق بما استُلم',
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
  /** W6 (SE-W W4/W5): `Kitchen.Domain/Enums/MealWasteReason.cs` — R1/R2 «الهالك حسب السبب». */
  mealWasteReason: {
    Expired: 'منتهي الصلاحية',
    Spoiled: 'فاسد',
    Leftover: 'فائض غير مستهلك',
    Other: 'غير ذلك',
  },
  /** W6 (SE-W W4): R1 `ProductionReportCostLine.estimateSource`. */
  costEstimateSource: {
    Catalogue: 'كتالوج المورد',
    LastReceipt: 'آخر استلام',
    None: 'بلا سعر',
  },
  /** W6 (SE-W W4): R1 `mealCost.lines[].valueSource` — prototype v3.5 `VSRC`. */
  mealCostValueSource: {
    Actual: 'فعلي',
    Estimate: 'تقديري',
    None: 'بلا سعر',
  },
  /** W6 (SE-W W4): R1 `mealCost.basis`. */
  mealCostBasis: {
    Planned: 'مخطط — تقديري قبل الإنتاج',
    Produced: 'منتج فعلاً',
  },
  /** W6 (SE-W W4): R1 `ProductionTimelineEvent.kind`. */
  productionTimelineKind: {
    Status: 'تغيير الحالة',
    RequestSubmitted: 'طلب مواد',
    DeliveryIssued: 'صرف من المخزن',
    DeliveryReceived: 'استلام في المطبخ',
    PurchaseSent: 'إرسال أمر الشراء',
    PurchaseReceived: 'استلام أمر الشراء',
  },
  /** W6 (SE-W W4): `Kitchen.Domain/Enums/MaterialRequestPurpose.cs` (R1 timeline / documents). */
  materialRequestPurpose: {
    Manual: 'يدوي',
    Initial: 'أولي',
    TopUp: 'استكمال',
    ReRequest: 'إعادة طلب',
  },
  /** W6 (SE-W W4): R1 `DocumentRef.kind` (a material request's kind is `MaterialRequest:{Purpose}`). */
  productionDocumentKind: {
    MaterialRequest: 'طلب مواد',
    KitchenDelivery: 'استلام من المخزن',
    PurchaseOrder: 'أمر شراء',
    StockReceipt: 'استلام في المخزن',
    MealBatch: 'وجبات جاهزة',
    MealDistribution: 'صرف وجبات',
  },
  // ─── W8–W11 Finance (prototype v3.5 `fin` maps; the API sends the enum names, Finance.Domain/Enums) ─────────────
  fundKind: { General: 'عام', Kitchen: 'المطبخ', Other: 'أخرى' },
  accountType: { Cash: 'خزينة نقدية', Bank: 'حساب بنكي' },
  categoryDirection: { Income: 'إيراد', Expense: 'مصروف' },
  /** prototype `FAPT` */
  categoryAppliesTo: { AnyFund: 'كل الصناديق', General: 'العام فقط', Kitchen: 'المطبخ فقط' },
  /** prototype `FTT` */
  transactionType: { Income: 'إيراد', Expense: 'مصروف', Transfer: 'تحويل', Adjustment: 'تسوية', Reversal: 'عكس' },
  /** prototype `FST` */
  transactionStatus: { Draft: 'مسودة', PendingApproval: 'بانتظار الاعتماد', Approved: 'معتمد', Rejected: 'مرفوض', Cancelled: 'ملغي' },
  /** prototype `PM` */
  paymentMethod: { Cash: 'نقدًا', BankTransfer: 'تحويل بنكي', Cheque: 'شيك', Card: 'بطاقة', MobileWallet: 'محفظة / إنستاباي' },
  /** prototype `FLT` */
  ledgerEntryType: {
    Opening: 'رصيد افتتاحي',
    Income: 'إيراد',
    Expense: 'مصروف',
    TransferOut: 'تحويل صادر',
    TransferIn: 'تحويل وارد',
    AdjustmentIn: 'تسوية بالزيادة',
    AdjustmentOut: 'تسوية بالعجز',
    ReversalIn: 'عكس (وارد)',
    ReversalOut: 'عكس (صادر)',
  },
  /** `TransactionHistoryItem.kind` */
  transactionHistoryKind: { Status: 'تغيير الحالة', Audit: 'تعديل' },
  /** prototype `PRESET` */
  sponsorshipPreset: { Weekly: 'أسبوعي', Monthly: 'شهري', Quarterly: 'ربع سنوي', SemiAnnual: 'نصف سنوي', Yearly: 'سنوي', Custom: 'مخصص' },
  /** prototype `UNITAR` */
  intervalUnit: { Day: 'يوم', Week: 'أسبوع', Month: 'شهر', Year: 'سنة' },
  /** prototype `SPST` */
  sponsorshipStatus: { Draft: 'مسودة', Active: 'نشطة', Suspended: 'موقوفة', Completed: 'مكتملة', Cancelled: 'ملغاة' },
  /** prototype `INST` */
  installmentState: { Open: 'مفتوح', Suspended: 'موقوف', Cancelled: 'ملغي', Waived: 'متنازل عنه' },
  /** `InstallmentItem.paymentStatus` (SponsorshipMath.PaymentStatus) */
  installmentPaymentStatus: { Paid: 'مدفوع', PartiallyPaid: 'مدفوع جزئيًا', Unpaid: 'غير مدفوع', Suspended: 'موقوف', Cancelled: 'ملغي', Waived: 'متنازل عنه' },
  overpaymentPolicy: { Reject: 'رفض الزيادة', Credit: 'رصيد دائن للكافل' },
  reconciliationKind: { CashCount: 'جرد نقدية', BankStatement: 'كشف حساب بنكي' },
  reconciliationStatus: { Draft: 'مسودة', PendingApproval: 'بانتظار الاعتماد', Approved: 'معتمدة', Cancelled: 'ملغاة' },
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
