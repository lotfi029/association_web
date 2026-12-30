import { describe, expect, it } from 'vitest';
import { ENUM_LABELS, enumLabel, enumOptions } from './enum-labels';

describe('enum-labels registry (W0)', () => {
  it('labels every permission module and entity of the permission catalog in Arabic (FAM-W1)', () => {
    expect(enumLabel('permissionModule', 'Finance')).toBe('الحسابات');
    expect(enumLabel('permissionEntity', 'Kitchen.Seasons')).toBe('مواسم المطبخ');
    expect(Object.keys(ENUM_LABELS.permissionModule)).toHaveLength(8); // SPN: + Beneficiaries. ticket 296 of association_docs: + Notifications
    expect(Object.keys(ENUM_LABELS.permissionEntity)).toHaveLength(64); // ticket 296 of association_docs: + Notifications.Settings. ticket 224 of association_docs: − Finance.Entries. + Beneficiaries.Needs (ViewMoney). NWF: + Inventory.BeneficiaryNeeds (Needs.Delete). RAP: − Finance.Assets, Finance.Payroll. KLF: − Kitchen.Destinations, Kitchen.Masters. KPC: = the API catalog's 63 entities (+ Identity.Audit, Kitchen.Purchases, Destinations, Requests, Masters, Delete; − Kitchen.Plans). SPN: − Finance.Sponsorships, + 4 Beneficiaries.Sponsor*. // HR-REDESIGN: − HR.Leaves, Identity.AccessPolicy, Identity.PasswordPolicy (197 catalog). INV3-W0: + Adjustments, ItemAttributes, OpeningBalances, Receipts − Batches = the API catalog's 58 entities; INV2-S7: + Inventory.StockEntries, Inventory.StockCounts; INV2-S8: − 7 old document entities (188 catalog)
  });

  it('copies the FR-017 extras words from KitchenCsvLabels.cs (KXW-0)', () => {
    expect(enumLabel('extraKind', 'RecipeIncrease')).toBe('زيادة على الوصفة');
    expect(enumLabel('extraReason', 'RecipeShortfall')).toBe('نقص في الوصفة');
    expect(enumLabel('extraReason', 'SponsorTaste')).toBe('ذوق الكفيل');
    // An old record in the kitchen's «سجل الحذف».
    expect(enumLabel('kitchenDeleteEntity', 'SeasonSponsor')).toBe('كفيل موسم');
    expect(enumLabel('extraCharge', 'KitchenOverhead')).toBe('مصروفات المطبخ العامة');
    expect(enumLabel('extraStatus', 'PendingApproval')).toBe('بانتظار الاعتماد');
    expect(enumLabel('extraSourceStatus', 'PurchaseCancelled')).toBe('أُلغي الشراء');
    expect(enumLabel('materialRequestPurpose', 'Extra')).toBe('إضافي');
    expect(enumLabel('permissionEntity', 'Kitchen.Extras')).toBe('المواد الإضافية');
  });

  it('never falls back to the raw Latin value', () => {
    expect(enumLabel('permissionModule', 'Unknown')).toBe('—');
    expect(enumLabel('permissionModule', null)).toBe('—');
  });

  it('builds select options in declaration order', () => {
    expect(enumOptions('permissionModule')[0]).toEqual({ value: 'HR', label: 'الموارد البشرية' });
  });

  it('has no Latin letters in any label', () => {
    for (const registry of Object.values(ENUM_LABELS)) {
      for (const label of Object.values(registry as Record<string, string>)) expect(label).not.toMatch(/[A-Za-z]/);
    }
  });
});

describe('the lending words (twin of the API\'s LendingEnums.cs)', () => {
  it('the receiver of a loan is the family (ticket 243), also on the documents of a need', () => {
    expect(enumLabel('lendingStatus', 'Active')).toBe('لدى الأسرة');
    expect(enumLabel('needDocStatus', 'Active')).toBe('لدى الأسرة');
  });
});

describe('the word of a finished stock document', () => {
  it('is «منفَّذ» wherever its status is named', () => {
    const words = [ENUM_LABELS.needDocStatus.Submitted, ENUM_LABELS.spnIssueStatus.Submitted, ENUM_LABELS.kitchenTransferStatus.Submitted];
    expect(words).toEqual(['منفَّذ', 'منفَّذ', 'منفَّذ']);
  });
});

describe('the finance words (twin of the API\'s FinanceEnumLabels.cs)', () => {
  it('are exactly the API\'s, letter for letter', () => {
    // «مُرحّل» by code point: another order or choice of its marks looks the same and is not the API's word.
    const posted = '\u0645\u064F\u0631\u062D\u0651\u0644';
    expect(ENUM_LABELS.transactionType).toEqual({ Income: 'قبض', Expense: 'صرف', Transfer: 'تحويل', Adjustment: 'تسوية فرق', Reversal: 'عكس', FundTransfer: 'تحويل بين الصناديق' });
    expect(ENUM_LABELS.transactionStatus).toEqual({ Draft: 'مسودة', PendingApproval: 'بانتظار الترحيل', Approved: posted, Rejected: 'مرفوض', Cancelled: 'ملغي' });
    // In the API's order too: the filters list them as they are declared.
    expect(Object.entries(ENUM_LABELS.transactionSource)).toEqual([
      ['Inventory', 'المخزن'], ['Kitchen', 'المطبخ'], ['Needs', 'احتياجات الأسر'], ['Sponsorships', 'الكفالات'], ['Loans', 'القرض الحسن'], ['Manual', 'إدخال يدوي'],
    ]);
    expect(ENUM_LABELS.reconciliationKind).toEqual({ CashCount: 'جرد خزينة', BankStatement: 'مطابقة بنك' });
    expect(ENUM_LABELS.reconciliationStatus).toEqual({ Draft: 'مسودة', PendingApproval: 'بانتظار الترحيل', Approved: posted, Cancelled: 'ملغي' });
    expect(ENUM_LABELS.ledgerEntryType).toMatchObject({ Income: 'قبض', Expense: 'صرف', AdjustmentIn: 'تسوية فرق (زيادة)', AdjustmentOut: 'تسوية فرق (عجز)' });
    expect(ENUM_LABELS.loanStatus.PayoutPending).toBe('بانتظار ترحيل الصرف');
    expect(ENUM_LABELS.financeState).toMatchObject({ Waiting: 'بانتظار الترحيل', Posted: posted });
    expect(ENUM_LABELS.needDocStatus).toMatchObject({ PendingApproval: 'بانتظار الترحيل', Posted: posted, Approved: posted });
    expect(ENUM_LABELS.familyPaymentSource).toEqual({ Direct: 'صرف مباشر', Need: 'احتياج', Sponsorship: 'كفالة', Loan: 'قرض حسن' });
    // A category's direction keeps its own words.
    expect(ENUM_LABELS.categoryDirection).toEqual({ Income: 'إيراد', Expense: 'مصروف' });
  });
});

describe('voucherType (INV3-W5)', () => {
  // The API's Inventory.Domain/Stock/StockEngineTypes.cs `VoucherType`, in order - twin of `InventoryDocumentText.VoucherAr`.
  const API_VALUES = ['OpeningBalance', 'PurchaseReceipt', 'StockIssue', 'StockTransfer', 'StockAdjustment', 'LendingOut', 'LendingReturn',
    'Retirement', 'Found'];

  it('labels every voucher type the API sends in Arabic, never the Latin name', () => {
    for (const v of API_VALUES) {
      const label = enumLabel('voucherType', v);
      expect(label).not.toBe('—');
      expect(/[A-Za-z]/.test(label)).toBe(false);
    }
  });
});

describe('retirementStatus (twin of LendingLabels in LendingEnums.cs)', () => {
  it('a retirement request waits in the words of its device: no approval step is left', () => {
    expect(enumLabel('retirementStatus', 'Pending')).toBe('بانتظار التكهين');
    expect(enumLabel('retirementStatus', 'Approved')).toBe('تم التكهين');
  });
});
