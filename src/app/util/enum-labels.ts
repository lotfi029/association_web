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
    // SPN: the sponsorship engine's own module.
    Beneficiaries: 'الكفالات',
  },
  /** `PermissionCatalogEntry.entity`, keyed `Module.Entity` (several entity names repeat across modules). */
  permissionEntity: {
    'HR.Departments': 'الأقسام',
    'HR.Employees': 'الموظفون',
    'Identity.Roles': 'الأدوار',
    'Identity.Audit': 'سجل التغييرات',
    'Settings.Settings': 'الجمعية والأمان',
    // INV3-W0: the API catalog's new entities (Inventory.Batches is gone with the batches).
    'Inventory.Adjustments': 'اعتماد التسويات',
    'Inventory.Beneficiaries': 'المستفيدون',
    // BS-W1: the API's BS-A3 entity of `Inventory.Beneficiaries.Attachments.*`. The API sends no entity heading; since
    // FAM-A6 its per-permission labels say «الأسرة» too («عرض مرفقات الأسرة»), and these headings stay the web's.
    'Inventory.BeneficiaryAttachments': 'مرفقات المستفيدين',
    // FAM-W1: the API's FAM-A2 entity of `Inventory.Beneficiaries.Members.Health`.
    'Inventory.FamilyMembers': 'أفراد الأسرة',
    // NWF N1: the API's entity of `Inventory.Beneficiaries.Needs.Delete`.
    'Inventory.BeneficiaryNeeds': 'احتياجات الأسر',
    'Inventory.ItemAttributes': 'سمات الأصناف',
    'Inventory.OpeningBalances': 'أرصدة أول المدة',
    'Inventory.Receipts': 'الاستلام',
    'Inventory.Categories': 'التصنيفات',
    'Inventory.Dashboard': 'لوحة المخزون',
    'Inventory.Products': 'الأصناف',
    'Inventory.Lending': 'الإعارة والأجهزة',
    'Inventory.Retirement': 'التكهين',
    'Inventory.PurchaseOrders': 'أوامر الشراء',
    'Inventory.Reports': 'تقارير المخزون',
    'Inventory.Stock': 'الأرصدة',
    // INV2-S7: the movement document and the count (API `InventoryPermissionSource.DeclareStockEntries`).
    'Inventory.StockEntries': 'حركات المخزون',
    'Inventory.StockCounts': 'الجرد',
    'Inventory.SupplierProducts': 'كتالوج الموردين',
    'Inventory.Suppliers': 'الموردون والمتبرعون',
    'Inventory.Transactions': 'سجل الحركات',
    'Inventory.Units': 'الوحدات',
    'Inventory.Warehouses': 'المخازن',
    // RR: each module's own settings.
    'Inventory.Settings': 'إعدادات المخزون',
    'Kitchen.Costing': 'تكلفة الوجبة',
    'Kitchen.Extras': 'المواد الإضافية',
    'Kitchen.Dashboard': 'لوحة المطبخ',
    'Kitchen.Deliveries': 'الاستلام من المخزن',
    'Kitchen.Kitchens': 'المطابخ والطاقم',
    'Kitchen.MaterialRequests': 'طلبات المواد',
    'Kitchen.MaterialReturns': 'مرتجعات للمخزن',
    'Kitchen.MaterialWriteOffs': 'إتلاف المواد',
    'Kitchen.MealDistributions': 'صرف الوجبات',
    'Kitchen.Meals': 'الوجبات والوصفات',
    'Kitchen.MealWaste': 'هدر الوجبات',
    'Kitchen.Production': 'طلبات وبنود الإنتاج',
    'Kitchen.Purchases': 'مشتريات المطبخ',
    'Kitchen.Requests': 'طلبات الإنتاج',
    'Kitchen.Delete': 'الحذف',
    'Kitchen.Reports': 'تقارير المطبخ',
    'Kitchen.Seasons': 'مواسم المطبخ',
    'Kitchen.Stock': 'مخزون المطبخ',
    'Kitchen.Store': 'مخزن المطبخ',
    'Finance.Accounts': 'الخزائن والحسابات',
    'Finance.Categories': 'بنود الإيرادات والمصروفات',
    'Finance.Dashboard': 'لوحة الحسابات',
    'Finance.Funds': 'الصناديق',
    'Finance.Reconciliation': 'الجرد والمطابقة',
    'Finance.Reports': 'التقارير المالية',
    'Finance.Transactions': 'الحركات',
    // R2W0: Finance rev. 2
    'Finance.Loans': 'القرض الحسن',
    'Finance.Entries': 'التسويات البسيطة',
    'Finance.Settings': 'إعدادات الحسابات',
    // SPN: the sponsorship engine (`Beneficiaries.*`).
    'Beneficiaries.Sponsorships': 'الكفالات',
    'Beneficiaries.SponsorNeeds': 'احتياجات الكفالة',
    // The API's entity of `Beneficiaries.Needs.ViewMoney`.
    'Beneficiaries.Needs': 'الاحتياجات المالية',
    'Beneficiaries.SponsorPayments': 'دفعات الكفلاء',
    'Beneficiaries.SponsorOrders': 'أوامر صرف الكفالات',
    'Beneficiaries.Settings': 'قوائم الأسر والاحتياجات',
  },
  /** W6 (SE-W W3): `LinkedRequestItem.purpose` (SE-A2 F2). */
  requestPurpose: {
    Manual: 'يدوي',
    Initial: 'أولي',
    TopUp: 'تكميلي',
    ReRequest: 'إعادة طلب',
    Extra: 'إضافي',
  },
  /** W6 (SE-W): `SeasonSponsorRole` — prototype v3.5 `SROLE`. */
  seasonSponsorRole: {
    Main: 'راعٍ رئيسي',
    Meals: 'راعي وجبات',
    InKind: 'دعم عيني',
    Cash: 'دعم نقدي',
    Other: 'أخرى',
  },
  /** KW7 (KV2 `SeasonCloseCheckBuilder.cs`): `SeasonCloseBlocker.kind`. */
  seasonCloseBlocker: {
    OpenProductionLine: 'بند إنتاج مفتوح',
    PendingExtra: 'مادة إضافية بانتظار الاعتماد',
    OpenMaterialRequest: 'طلب مواد مفتوح',
    DraftWriteOff: 'إتلاف مسودة',
    DraftKitchenReturn: 'مرتجع مسودة',
    OpenMealDistribution: 'صرف وجبات لم يُسلَّم',
    OpenPurchaseOrder: 'أمر شراء مفتوح',
    OpenStoreDocument: 'مستند مخزن مفتوح',
    KitchenStoreStock: 'رصيد في مخزن المطبخ',
    MealBatchRemaining: 'وجبات جاهزة متبقية',
  },
  /** KW7: `SeasonCloseBlocker.action` - the way out of each blocker. */
  seasonCloseAction: {
    Cancel: 'إلغاء',
    Close: 'إغلاق',
    CloseShort: 'إغلاق بما تحقق',
    ApproveOrReject: 'اعتماد أو رفض',
    ConfirmOrCancel: 'تأكيد أو إلغاء',
    ConfirmOrDelete: 'تأكيد أو حذف',
    DeliverOrCancel: 'تسليم أو إلغاء',
    ReceiveOrCancel: 'استلام أو إلغاء',
    ReturnOrCarryOver: 'إرجاع للمخزن أو ترحيل',
    DistributeOrWaste: 'صرف أو هدر',
  },
  /** KW8: `DeletionLogItem.entity` - the planner's entity names (`KitchenDeletePlanner.cs`). */
  kitchenDeleteEntity: {
    ProductionRun: 'دفعة تشغيل',
    ProductionLine: 'بند إنتاج',
    ProductionRequest: 'طلب إنتاج',
    MaterialRequest: 'طلب مواد',
    KitchenReturn: 'مرتجع للمخزن',
    MaterialWriteOff: 'إتلاف مواد',
    ProductionExtra: 'مادة إضافية',
    MealBatch: 'دفعة وجبات',
    MealDistribution: 'صرف وجبات',
    MealWaste: 'هدر وجبات',
    OperationalPlan: 'خطة تشغيلية',
    SeasonMealPlan: 'خطة وجبة',
    MealCategory: 'تصنيف وجبات',
    RecipeVersion: 'نسخة وصفة',
    Meal: 'وجبة',
    SeasonSponsor: 'كفيل موسم',
    Season: 'موسم',
    Kitchen: 'مطبخ',
  },
  /** W2: `Suppliers.Contracts` `SupplierType` (the API's enum names). */
  supplierType: {
    DonorIndividual: 'متبرع فرد',
    DonorOrganisation: 'متبرع مؤسسي',
    Vendor: 'مورد',
    Government: 'جهة حكومية',
    Other: 'أخرى',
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
    LoansOfficer: 'مسؤول القروض',
    Auditor: 'مراجع داخلي',
    BeneficiaryOfficer: 'باحث اجتماعي',
    BeneficiariesManager: 'مدير شؤون المستفيدين',
    SponsorshipOfficer: 'مسؤول الكفالات',
  },
  /** KS-W1 (D8): HR `EmploymentStatus` as sent in `RoleMember.employmentStatus`. */
  employmentStatus: {
    Active: 'نشط',
    Inactive: 'غير نشط',
    Suspended: 'موقوف',
    Terminated: 'منتهي الخدمة',
  },
  /** W5 (KS-A2 P7): `PurchaseOrderSource` — prototype v3.5 `POSRC`. */
  purchaseOrderSource: {
    Manual: 'يدوي',
    KitchenMealCheck: 'فحص وجبة',
    KitchenPlanRelease: 'خطة إنتاج',
    // KW: the Kitchen V2 sources (API `PurchaseOrderSource` 4 and 5).
    KitchenExtra: 'مادة إضافية',
    KitchenLine: 'بند إنتاج',
    // KD-2: one purchase order per production request (API `PurchaseOrderSource` 6).
    KitchenRequest: 'طلب إنتاج',
  },
  /** W5 (KS-A2 P6): `MealAvailability.status` — the check's banner. */
  mealAvailabilityStatus: {
    Ready: 'كل المكوّنات في المطبخ — يمكن الإنتاج مباشرة.',
    RequestNeeded: 'المكوّنات متوفرة في مخزن المطبخ — يُرسل طلب مواد للمخزن.',
    PurchaseNeeded: 'بعض المكوّنات ناقصة — يُنشأ أمر شراء بالنواقص.',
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
    Extra: 'إضافي',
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
  // R2W0: the API wording wins (`FinanceEnumLabels.cs:69-78`) — «آخر», and the applies-to labels below.
  fundKind: { General: 'عام', Kitchen: 'المطبخ', Other: 'آخر', Loan: 'القرض الحسن' },
  /** `FundModule`: the module whose documents belong to the fund. */
  fundModule: { Inventory: 'المخزن', Kitchen: 'المطبخ', Needs: 'احتياجات الأسر', Sponsorships: 'الكفالات', Loans: 'القرض الحسن' },
  accountType: { Cash: 'خزينة نقدية', Bank: 'حساب بنكي' },
  categoryDirection: { Income: 'إيراد', Expense: 'مصروف' },
  /** prototype `FAPT` */
  categoryAppliesTo: {
    AnyFund: 'أي صندوق',
    General: 'الصندوق العام',
    Kitchen: 'صندوق المطبخ',
    Loan: 'صندوق القرض الحسن',
  },
  /** prototype `FTT` */
  transactionType: {
    Income: 'قبض',
    Expense: 'صرف',
    Transfer: 'تحويل',
    FundTransfer: 'تحويل بين الصناديق',
    Adjustment: 'تسوية فرق',
    Reversal: 'عكس',
  },
  /** prototype `FST` */
  transactionStatus: {
    Draft: 'مسودة',
    PendingApproval: 'بانتظار الترحيل',
    Approved: 'مُرحّل',
    Rejected: 'مرفوض',
    Cancelled: 'ملغي',
  },
  /** «المصدر»: the module a finance document came from. */
  transactionSource: {
    Inventory: 'المخزن',
    Kitchen: 'المطبخ',
    Needs: 'احتياجات الأسر',
    Sponsorships: 'الكفالات',
    Loans: 'القرض الحسن',
    Manual: 'إدخال يدوي',
  },
  /** prototype `PM` */
  paymentMethod: {
    Cash: 'نقدًا',
    BankTransfer: 'تحويل بنكي',
    Cheque: 'شيك',
    Card: 'بطاقة',
    MobileWallet: 'محفظة / إنستاباي',
  },
  /** prototype `FLT` */
  ledgerEntryType: {
    Opening: 'رصيد افتتاحي',
    Income: 'قبض',
    Expense: 'صرف',
    TransferOut: 'تحويل صادر',
    TransferIn: 'تحويل وارد',
    AdjustmentIn: 'تسوية فرق (زيادة)',
    AdjustmentOut: 'تسوية فرق (عجز)',
    ReversalIn: 'عكس (وارد)',
    ReversalOut: 'عكس (صادر)',
    FundOut: 'تحويل إلى صندوق آخر',
    FundIn: 'تحويل من صندوق آخر',
  },
  /** `TransactionHistoryItem.kind` */
  transactionHistoryKind: { Status: 'تغيير الحالة', Audit: 'تعديل' },
  // ─── SPN: the sponsorship engine (twins of the API's `SpnLabels`, Beneficiaries.Application/Features/Spn/SpnExport.cs) ───
  spnUnit: { Day: 'يوم', Week: 'أسبوع', Month: 'شهر', Year: 'سنة' },
  spnNeedKind: { OneTime: 'مرة واحدة', Repeating: 'متكرر' },
  spnNature: { Cash: 'نقدي', Goods: 'عيني' },
  /** SPN-R: who a need is for (API `SpnRecipient.Kind`). */
  spnRecipientKind: { Family: 'أسرة', Sponsor: 'كفيل' },
  spnPriceSource: { Manual: 'يدوي', Inventory: 'من المخزون' },
  spnNeedStatus: {
    Draft: 'مسودة',
    PendingApproval: 'بانتظار الاعتماد',
    Approved: 'معتمد',
    Sponsored: 'مكفول',
    Ended: 'منتهٍ',
    Cancelled: 'ملغى',
  },
  spnCostKind: { Cost: 'التكلفة', CashAlternative: 'البديل النقدي' },
  spnCostStatus: { Proposed: 'مقترح', Approved: 'معتمد', Rejected: 'مرفوض' },
  // ─── NWF: a family's needs (association_docs needs-workflow 05-web "Labels"; no CSV twin in the API yet) ───
  needKind: { Issue: 'صرف مخزني', Lending: 'إعارة', Finance: 'مالي' },
  /** The create window's two choices (`NeedInput.kind`). */
  needType: { Inventory: 'مخزني', Finance: 'مالي' },
  needStatus: { Draft: 'مسودة', Completed: 'مكتمل', Cancelled: 'ملغى', Reversed: 'معكوس', Returned: 'مُعاد' },
  needTag: {
    Available: 'متاح',
    Unavailable: 'غير متاح',
    Buying: 'قيد الشراء',
    Incomplete: 'بيانات ناقصة',
    AwaitingCompletion: 'بانتظار الإكمال',
    PartlyReturned: 'مرتجع جزئيًا',
  },
  needPriority: { Urgent: 'عاجل', Normal: 'عادي' },
  /** N4 `NeedMadeDocument.status`: a stock issue, lending, purchase order or expense status (the window's «المستندات»). */
  needDocStatus: {
    Draft: 'مسودة',
    Submitted: 'مُرحّل',
    InTransit: 'في الطريق',
    Cancelled: 'ملغى',
    Active: 'لدى المستفيد',
    PartiallyReturned: 'مُعاد جزئيًا',
    Returned: 'مُعاد',
    InProgress: 'قيد التنفيذ',
    PartiallyReceived: 'استُلم جزئيًا',
    Received: 'مستلم',
    ClosedShort: 'مغلق ناقصًا',
    PendingApproval: 'بانتظار الترحيل',
    Posted: 'مُرحّل',
    Approved: 'مُرحّل',
    Reversed: 'معكوس',
    Rejected: 'مرفوض',
  },
  /** D28: an expense line's state. */
  expenseStatus: { Open: 'قائم', Completed: 'مكتمل' },
  spnIssueStatus: { Draft: 'مسودة', Submitted: 'صُرف', Cancelled: 'ملغى' },
  spnSponsorshipType: { Direct: 'مباشرة', Batch: 'دفعة' },
  spnSponsorshipStatus: { Draft: 'مسودة', Active: 'نشطة', Suspended: 'موقوفة', Closed: 'مغلقة' },
  spnShare: { Full: 'كامل', Fixed: 'مبلغ ثابت', Responsible: 'مسؤول' },
  spnMemberStatus: { Active: 'نشط', Ended: 'منتهٍ' },
  spnPaysIn: { Cash: 'نقدي', Goods: 'عيني' },
  spnPaymentStatus: { Pending: 'معلق', Approved: 'معتمد', Rejected: 'مرفوض', Cancelled: 'ملغى' },
  spnOrderStatus: { Prepared: 'مُعدّ', Approved: 'معتمد', Executed: 'منفّذ', Completed: 'مكتمل', Cancelled: 'ملغى' },
  spnFunding: { Member: 'من الكفيل', Pool: 'من رصيد الكفالة', Advance: 'سُلفة على الكفيل', Held: 'معلّق' },
  spnDelivery: { Pending: 'لم يؤكَّد', Delivered: 'سُلّم', NotReceived: 'لم يُستلم' },
  spnEvent: {
    created: 'أُنشئ',
    updated: 'عُدّل',
    submitted: 'أُرسل للاعتماد',
    approved: 'اعتُمد',
    returned: 'أُعيد للتعديل',
    rejected: 'رُفض',
    sponsored: 'كُفل',
    assigned: 'أُسند',
    reassigned: 'أُعيد الإسناد',
    activate: 'فُعّلت',
    suspend: 'أُوقفت',
    resume: 'استؤنفت',
    closed: 'أُغلقت',
    ended: 'انتهى',
    cancelled: 'أُلغي',
    recorded: 'سُجّل',
    prepared: 'أُعدّ',
    executed: 'نُفّذ',
    delivered: 'سُلّم',
  },
  spnChangeKind: { Added: 'إضافة', CostChanged: 'تغيّر التكلفة', AmountChanged: 'تغيّر المبلغ' },
  reconciliationKind: { CashCount: 'جرد خزينة', BankStatement: 'مطابقة بنك' },
  reconciliationStatus: {
    Draft: 'مسودة',
    PendingApproval: 'بانتظار الترحيل',
    Approved: 'مُرحّل',
    Cancelled: 'ملغي',
  },
  /** FRD: derived states shown as pills - not API enums, so `FinanceEnumLabels.cs` has no twin. An approved
   * reconciliation with a difference / without one; a document that still waits to be posted. */
  frdState: {
    WithDifference: 'بفرق',
    Matched: 'بلا فرق',
    NotPosted: 'لم تُرحَّل بعد',
  },
  // ─── R2W0 Finance rev. 2 — copied verbatim from association_api `FinanceEnumLabels.cs:79-147` (the API wording wins) ─
  categoryKind: {
    Normal: 'عادي',
    LoanPayout: 'صرف قرض',
    LoanRepayment: 'سداد قرض',
    AssetPurchase: 'شراء أصل',
    Payroll: 'رواتب',
    Settlement: 'سداد مستحقات',
  },
  /** The stored loan lifecycle (`LoanStatus`). */
  loanStatus: {
    Draft: 'مسودة',
    AwaitingApproval: 'بانتظار موافقة المدير',
    PayoutPending: 'بانتظار ترحيل الصرف',
    Active: 'نشط',
    Paid: 'مسدد',
    WrittenOff: 'معفى',
    Cancelled: 'ملغي',
  },
  /** The sheet's computed status (`LoanDisplayStatus`). */
  loanDisplayStatus: {
    NotStarted: 'لم يبدأ',
    Regular: 'منتظم',
    Late: 'متأخر',
    Paid: 'مسدد بالكامل',
    WrittenOff: 'معفى',
    Cancelled: 'ملغي',
  },
  contactReason: {
    Overdue: 'متأخر',
    DueThisMonth: 'مستحق هذا الشهر',
    EndingSoon: 'ينتهي قريبًا',
    Other: 'أخرى',
  },
  contactOutcome: {
    Promised: 'وعد بالسداد',
    NoAnswer: 'لا يرد',
    AlreadyPaid: 'سدد بالفعل',
    TravellingOrIll: 'مسافر / مريض',
    Refuses: 'يرفض',
    WillRenew: 'سيجدد',
    WillStop: 'سيتوقف',
  },
  entryTemplate: {
    Bill: 'فاتورة لم تُدفع',
    OwedToUs: 'مبلغ مستحق لنا',
    Retype: 'تصحيح نوع عملية',
    Opening: 'أرصدة البداية',
    Forgive: 'إعفاء',
    Free: 'تسوية حرة',
    Payroll: 'مستحقات الرواتب',
  },
  entryPlace: {
    ExpenseType: 'نوع صرف',
    IncomeType: 'نوع وارد',
    WeOwe: 'مستحقات علينا',
    OwedToUs: 'مستحقات لنا',
    Assets: 'الأصول الثابتة',
    Loans: 'قروض لدى المستفيدين',
    Opening: 'أرصدة البداية',
  },
  entryStatus: {
    Draft: 'مسودة',
    Pending: 'بانتظار الترحيل',
    Approved: 'مُرحّلة',
    Rejected: 'مرفوضة',
    Cancelled: 'ملغاة',
    Reversed: 'معكوسة',
  },
  // RAP (2026-12): assetSource / assetStatus / disposalType / payrollStatus left with their screens (twin of
  // FinanceEnumLabels.cs). The categoryKind / entryTemplate / entryPlace words above stay: old rows still show them.
  // KXW-0 (FR-017): copied verbatim from association_api `Kitchen.Infrastructure/Endpoints/KitchenCsvLabels.cs`
  // (`ExtraKinds`, `ExtraReasons`, `ExtraCharges`, `ExtraSourceStatuses`; the status words from its `Statuses`).
  /** `Kitchen.Domain/Enums/ExtraEnums.cs` `ExtraKind`. */
  extraKind: { OutsideRecipe: 'خارج الوصفة', RecipeIncrease: 'زيادة على الوصفة' },
  /** `ExtraReason`. */
  extraReason: {
    SponsorTaste: 'ذوق الكفيل',
    MoreBeneficiaries: 'زيادة المستفيدين',
    RecipeShortfall: 'نقص في الوصفة',
    Packaging: 'تغليف',
    Other: 'أخرى',
  },
  /** `ExtraCharge`. */
  extraCharge: { Production: 'على تكلفة الوجبة', KitchenOverhead: 'مصروفات المطبخ العامة' },
  /** `ExtraStatus`. */
  extraStatus: {
    PendingApproval: 'بانتظار الاعتماد',
    Approved: 'معتمدة',
    Rejected: 'مرفوض',
    Cancelled: 'ملغي',
  },
  /** `ExtraSourceStatus` (C5/C7). */
  extraSourceStatus: {
    PurchaseCancelled: 'أُلغي الشراء',
    ClosedShort: 'أُغلق الشراء ناقصًا',
    ReceivedAfterClose: 'مستلم بعد الإغلاق',
  },
  // ─── R2W0 web-only labels (C7: no API label table yet — recorded in PROGRESS «follow-ups for the API») ─────────
  /** `LoanInstallmentItem.state` (derived, `LoanReads.cs:146-148`); wording from prototype `lnstmt`. */
  loanInstallmentState: {
    Paid: 'مدفوع',
    Partial: 'جزئي',
    Late: 'متأخر',
    Due: 'مستحق هذا الشهر',
    Upcoming: 'قادم',
  },
  /** `LoanPaymentItem.check` / `LoanCollectionPreview.check` (the two non-error values); prototype `lncol`. */
  loanPaymentCheck: { Ok: '✔ سليم', AmountDiffers: '⚠ المبلغ يختلف عن القسط' },
  /** `BorrowerDetail.status`: a loan display status, or `NoFunding`. */
  borrowerStatus: {
    NotStarted: 'لم يبدأ',
    Regular: 'منتظم',
    Late: 'متأخر',
    Paid: 'مسدد بالكامل',
    WrittenOff: 'معفى',
    Cancelled: 'ملغي',
    NoFunding: 'بدون تمويل',
  },
  /** LR: twins of the API's `Inventory.Domain/Lending/LendingEnums.cs` `LendingLabels` (an Arabic change updates both repos). */
  unitStatus: {
    Available: 'متاح',
    OnLoan: 'معار',
    UnderMaintenance: 'في الصيانة',
    PendingRetirement: 'بانتظار التكهين',
    Retired: 'مُكهَّن',
    Voided: 'ملغى',
  },
  unitCondition: { New: 'جديد', Good: 'جيد', Fair: 'مقبول', Poor: 'ضعيف', Damaged: 'تالف' },
  lendingStatus: {
    Draft: 'مسودة',
    Active: 'لدى المستفيد',
    PartiallyReturned: 'مُعاد جزئيًا',
    Returned: 'مُعاد',
    Cancelled: 'ملغاة',
  },
  lendingPeriodType: { Fixed: 'لمدة محددة', Open: 'مفتوحة حتى الإرجاع' },
  periodChangeType: {
    Extend: 'تمديد',
    ToOpen: 'تحويل إلى مفتوحة',
    SetEndDate: 'تحديد تاريخ إرجاع',
  },
  returnOutcome: {
    ToStock: 'إلى المخزن',
    ToMaintenance: 'إلى الصيانة',
    ToRetirement: 'للتكهين',
    Lost: 'مفقود',
  },
  retirementReason: {
    Damaged: 'تالف',
    Obsolete: 'متقادم',
    Unusable: 'غير صالح للاستخدام',
    Lost: 'مفقود',
    Expired: 'منتهي الصلاحية',
    Other: 'أخرى',
  },
  disposalMethod: {
    Scrap: 'إتلاف',
    DonateOut: 'تبرع لجهة أخرى',
    Sell: 'بيع',
    ReturnToDonor: 'إرجاع للمتبرع',
    Other: 'أخرى',
  },
  retirementStatus: {
    Pending: 'بانتظار الاعتماد',
    Approved: 'معتمد',
    Rejected: 'مرفوض',
    Cancelled: 'ملغى',
  },
  // INV3-W5: a V3 ledger row's voucher type - twin of the API's `InventoryDocumentText.VoucherAr`
  // (`Inventory.Infrastructure/Discovery/InventoryDiscoverySources.cs`); the ledger rows also carry the API's own word.
  voucherType: {
    OpeningBalance: 'رصيد أول المدة',
    PurchaseReceipt: 'استلام',
    StockIssue: 'صرف',
    StockTransfer: 'تحويل',
    StockAdjustment: 'تسوية',
    LendingOut: 'تسليم عهدة',
    LendingReturn: 'إرجاع عهدة',
    Retirement: 'تكهين',
    Found: 'عُثر عليه',
  },
  /** INV3: a purchase receipt's kind (`ReceiptsBySupplierRow.kind`, the documents' `receiptKind`). */
  receiptKind: { Purchase: 'شراء', Donation: 'تبرع' },
  // ─── KW0 (Kitchen V2): line and plan words are twins of API `KitchenLabels.cs` (both-repos rule). ──────────────────
  kitchenLineStatus: {
    Draft: 'مسودة',
    AwaitingMaterials: 'بانتظار المواد',
    AwaitingPurchase: 'بانتظار الشراء',
    MaterialsRejected: 'رُفضت المواد',
    Ready: 'جاهز للإنتاج',
    InProduction: 'قيد الإنتاج',
    PartiallyProduced: 'أُنتج جزئيًا',
    ToClose: 'بانتظار الإغلاق',
    Produced: 'مكتمل الإنتاج',
    ClosedShort: 'أُغلق ناقصًا',
    Cancelled: 'ملغى',
  },
  kitchenRequestStatus: {
    Draft: 'مسودة',
    Approved: 'معتمد',
    InProgress: 'قيد التنفيذ',
    Completed: 'مكتمل',
    PartiallyCompleted: 'مكتمل جزئيًا',
    Cancelled: 'ملغى',
  },
  kitchenMaterialRequestStatus: {
    Draft: 'مسودة',
    Submitted: 'مُرسل',
    PartiallyFulfilled: 'مُلبّى جزئيًا',
    Fulfilled: 'مُلبّى',
    Rejected: 'مرفوض',
    Cancelled: 'ملغى',
    Closed: 'مغلق',
  },
  kitchenTransferStatus: { Draft: 'مسودة', Submitted: 'مُستلم', InTransit: 'في الطريق', Cancelled: 'ملغى' },
  kitchenDocumentStatus: { Draft: 'مسودة', Confirmed: 'مؤكد', Cancelled: 'ملغى' },
  recipeMode: { PerMeal: 'لكل حصة', PerBatch: 'لكل دفعة' },
  shelfLifeUnit: { Hours: 'ساعة', Days: 'يوم' },
  lineMaterialKind: {
    Received: 'استلام',
    FromShared: 'من المخزون المشترك',
    Returned: 'مرتجع',
    Consumed: 'استهلاك',
    Wasted: 'هدر',
    Released: 'تحرير للمشترك',
    ReceiptCancelled: 'إلغاء استلام',
  },
  mealDistributionMode: { Beneficiaries: 'مستفيدون', Bulk: 'عام', Sponsor: 'كفلاء ومتبرعون' },
  mealDistributionStatus: { Draft: 'مسودة', Approved: 'معتمد', Dispatched: 'تم الصرف', Delivered: 'تم التسليم', Cancelled: 'ملغى' },
  mealBatchStatus: { Available: 'متاحة', Expired: 'منتهية', Depleted: 'نفدت' },
  materialWriteOffReason: { Expired: 'منتهي الصلاحية', Spoiled: 'فاسد', Damaged: 'تالف', Other: 'غير ذلك' },
  kitchenSeasonStatus: { Planned: 'مخطط', Active: 'نشط', Closed: 'مغلق', Cancelled: 'ملغى' },
  /** KD-1 / KD-5: where a request material's price came from (API `PriceSources`, `RequestCostSheet`). */
  kitchenPriceSource: { Override: 'سعر الطلب', Invoice: 'الفاتورة', Stock: 'متوسط مخزن المطبخ', Estimate: 'تقديري', None: 'بلا سعر' },
  /** KOC: the payment of a production request's «تكلفة أخرى» - its Kitchen-fund expense's status (web-only words). */
  kitchenOtherCostPayment: {
    Recording: 'قيد التسجيل',
    Draft: 'مسودة',
    PendingApproval: 'بانتظار الترحيل',
    Approved: 'مدفوع',
    Rejected: 'مرفوض',
    Cancelled: 'ملغي',
    Reversed: 'معكوس',
  },
  /** KH: the kitchen fund's spend split (twin of API `KitchenLabels` spend kinds; the API also sends `labelAr`). */
  /** REVIEW-2026-12 (H2): why a purchase quantity was never put on an order - twin of API `KitchenLabels.NotOrdered`. */
  kitchenNotOrderedReason: {
    ItemInactive: 'تعذّر الشراء: الصنف غير موجود أو غير نشط',
    OrderNotDraft: 'تعذّر الشراء: أمر الشراء لم يعد مسودة',
  },
  kitchenSpendKind: { Materials: 'مواد خام', Labour: 'عمالة', Gas: 'غاز', Other: 'أخرى' },
  // PTY (party accounts): twins of the API's FinanceEnumLabels (PartyType / PartyLedgerKind / PartyStatus / PartyDirection)
  // and association_docs modules/finance/party-accounts/05-web.md «Labels» - an Arabic change updates both repos.
  partyType: { Sponsor: 'كفيل', Family: 'أسرة', Association: 'الجمعية' },
  partyLedgerKind: {
    Payment: 'دفعة كفالة',
    Donation: 'تبرع',
    GeneralIncome: 'إيراد عام',
    Spending: 'صرف',
    Received: 'استلم',
    Loan: 'قرض',
    LoanRepaid: 'سداد قرض',
    ChargedForOther: 'صرف عن غيره',
    Move: 'نقل بين الجيوب',
    Reversal: 'عكس',
  },
  partyStatus: { Active: 'نشط', Closed: 'مغلق' },
  partyDirection: { In: 'وارد', Out: 'صادر' },
  /** What named a family on a document it received money by (`GET /api/finance/families/{id}/payments`; web-only words). */
  familyPaymentSource: { Direct: 'صرف مباشر', Need: 'احتياج', Sponsorship: 'كفالة', Loan: 'قرض حسن' },
  /** The execute body's `choice` (decision 12). */
  chargeChoice: { Own: 'من رصيده', AssociationPaysRest: 'الباقي من أموال الجمعية' },
  /** An SPN payment's / order's state in Finance (`financeState` on the SPN lists) - twin of the API's SponsorshipDocumentState labels. */
  financeState: { Waiting: 'بانتظار الترحيل', Posted: 'مُرحّل', Rejected: 'مرفوض في المالية', Cancelled: 'أُلغي في المالية', Reversed: 'معكوس' },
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
export function enumOptions(
  kind: EnumKind,
): readonly { readonly value: string; readonly label: string }[] {
  return Object.entries(ENUM_LABELS[kind] as Record<string, string>).map(([value, label]) => ({
    value,
    label,
  }));
}
