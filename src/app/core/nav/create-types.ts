// The one catalogue of what a person can add («ماذا تريد أن تضيف؟» on Home), as plain data (`import type` only), so the live
// proofs read the very same table (Node type stripping). The search, the usual six and the permission filter are in
// `create-type-rules.ts`. Each type opens the create window its own screen already has (`?new=1`, `core/router/new-param.ts`).
import type { Permission } from '@core/permissions/permissions';
import type { IaIcon } from './ia';

export type CreateGroupId = 'inventory' | 'finance' | 'kitchen' | 'people';

export interface CreateGroup {
  readonly id: CreateGroupId;
  readonly label: string;
  readonly icon: IaIcon;
}

export interface CreateType {
  /** `data-create-id`; never reused for another type. */
  readonly id: string;
  readonly group: CreateGroupId;
  /** The name under its group's title. */
  readonly short: string;
  /** The name when it stands alone. */
  readonly label: string;
  readonly detail: string;
  /** A `ui/icon` name. */
  readonly icon: IaIcon;
  /** What the create button of the screen checks; of several, any one is enough. */
  readonly permission: Permission | readonly Permission[];
  /** What else that window needs: all of these too. */
  readonly also?: readonly Permission[];
  readonly path: string;
  /** Always names the tab (`tab`) the window lives on. */
  readonly query: Readonly<Record<string, string>>;
}

export const CREATE_GROUPS: readonly CreateGroup[] = [
  { id: 'inventory', label: 'المخزون', icon: 'package' },
  { id: 'finance', label: 'الحسابات', icon: 'wallet' },
  { id: 'kitchen', label: 'المطبخ', icon: 'chef' },
  { id: 'people', label: 'الأشخاص', icon: 'users' },
];

const DOCS = '/inventory/documents';
const MOVES = '/finance/transactions';
const LOANS = '/finance/loans';
const SUPPLY = '/kitchen/supply';

const TYPES = [
  // المخزون
  { id: 'stock-receipt', group: 'inventory', short: 'استلام', label: 'استلام أصناف', detail: 'شراء أو تبرع عيني', icon: 'package', permission: 'Inventory.StockEntries.Create', path: DOCS, query: { tab: 'pr', new: '1', type: 'PurchaseReceipt' } },
  { id: 'stock-issue', group: 'inventory', short: 'صرف', label: 'صرف أصناف', detail: 'لأسرة أو استخدام داخلي', icon: 'package', permission: 'Inventory.StockEntries.Create', path: DOCS, query: { tab: 'si', new: '1', type: 'StockIssue' } },
  { id: 'stock-transfer', group: 'inventory', short: 'تحويل', label: 'تحويل أصناف', detail: 'نقل بين مخزنين', icon: 'package', permission: 'Inventory.StockEntries.Create', path: DOCS, query: { tab: 'st', new: '1', type: 'StockTransfer' } },
  { id: 'stock-adjustment', group: 'inventory', short: 'تسوية', label: 'تسوية مخزون', detail: 'تصحيح بعد جرد فعلي', icon: 'package', permission: 'Inventory.StockCounts.Create', path: DOCS, query: { tab: 'sa', new: '1', type: 'StockAdjustment' } },
  { id: 'lending', group: 'inventory', short: 'إعارة', label: 'إعارة', detail: 'جهاز يُسلَّم لمستفيد ويعود', icon: 'package', permission: 'Inventory.Lending.Manage', path: '/inventory/lending', query: { tab: 'lendings', new: '1' } },
  { id: 'purchase-order', group: 'inventory', short: 'أمر شراء', label: 'أمر شراء', detail: 'طلب أصناف من مورد', icon: 'package', permission: 'Inventory.PurchaseOrders.Manage', path: '/inventory/purchase-orders', query: { tab: 'purchase-orders', new: '1' } },
  { id: 'opening-balance', group: 'inventory', short: 'رصيد أول المدة', label: 'رصيد أول المدة', detail: 'إدخال الأرصدة القائمة', icon: 'package', permission: 'Inventory.OpeningBalances.Create', path: DOCS, query: { tab: 'ob', new: '1', type: 'OpeningBalance' } },
  // الحسابات: the details keep «إيراد» and «مصروف», the older words a person may still search by.
  { id: 'income', group: 'finance', short: 'قبض', label: 'قبض', detail: 'تبرع أو إيراد يدخل حسابًا', icon: 'wallet', permission: 'Finance.Transactions.Create', path: MOVES, query: { tab: 'register', new: '1', kind: 'Income' } },
  { id: 'expense', group: 'finance', short: 'صرف', label: 'صرف', detail: 'مصروف يُدفع من حساب', icon: 'wallet', permission: 'Finance.Transactions.Create', path: MOVES, query: { tab: 'register', new: '1', kind: 'Expense' } },
  { id: 'money-transfer', group: 'finance', short: 'تحويل', label: 'تحويل', detail: 'من حساب إلى حساب', icon: 'wallet', permission: 'Finance.Transactions.Create', path: MOVES, query: { tab: 'register', new: '1', kind: 'Transfer' } },
  { id: 'entry', group: 'finance', short: 'تسوية بسيطة', label: 'تسوية بسيطة', detail: 'بلا حركة فلوس', icon: 'wallet', permission: ['Finance.Entries.Create', 'Finance.Entries.Free'], path: MOVES, query: { tab: 'entries', new: '1' } },
  { id: 'loan-collection', group: 'finance', short: 'تحصيل قسط', label: 'تحصيل قسط', detail: 'من مستفيد في القرض الحسن', icon: 'wallet', permission: 'Finance.Loans.Collect', path: LOANS, query: { tab: 'loans', new: '1', kind: 'collect' } },
  { id: 'loan', group: 'finance', short: 'قرض جديد', label: 'قرض جديد', detail: 'تسجيل مستفيد وقرض', icon: 'wallet', permission: 'Finance.Loans.Manage', path: LOANS, query: { tab: 'loans', new: '1' } },
  { id: 'cash-count', group: 'finance', short: 'جرد خزينة', label: 'جرد خزينة', detail: 'عدّ النقدية في الخزينة', icon: 'wallet', permission: 'Finance.Reconciliation.Prepare', also: ['Finance.Funds.AllFunds'], path: '/finance/accounts', query: { tab: 'reconciliations', new: '1' } },
  // المطبخ
  { id: 'production-line', group: 'kitchen', short: 'بند إنتاج', label: 'بند إنتاج', detail: 'وجبة بعدد حصص وتاريخ', icon: 'chef', permission: 'Kitchen.Production.Create', path: '/kitchen/production', query: { tab: 'lines', new: '1' } },
  { id: 'meal-distribution', group: 'kitchen', short: 'صرف وجبات', label: 'صرف وجبات', detail: 'لمستفيدين أو كفلاء أو عام', icon: 'chef', permission: 'Kitchen.MealDistributions.Create', path: '/kitchen/meals', query: { tab: 'distributions', new: '1' } },
  { id: 'meal-waste', group: 'kitchen', short: 'هدر وجبات', label: 'هدر وجبات', detail: 'من دفعة جاهزة', icon: 'chef', permission: 'Kitchen.MealWaste.Create', path: '/kitchen/meals', query: { tab: 'waste', new: '1' } },
  // One window for both, on the kind `part` names. Without that kind's View its new record could not be shown. Both kinds
  // read the kitchen store.
  { id: 'material-return', group: 'kitchen', short: 'مرتجع للمخزن', label: 'مرتجع للمخزن', detail: 'مواد تعود إلى المخزن', icon: 'chef', permission: 'Kitchen.MaterialReturns.Confirm', also: ['Kitchen.Stock.View', 'Kitchen.MaterialReturns.View'], path: SUPPLY, query: { tab: 'returns', part: 'returns', new: '1' } },
  { id: 'material-write-off', group: 'kitchen', short: 'إتلاف مواد', label: 'إتلاف مواد', detail: 'مواد تالفة في مخزن المطبخ', icon: 'chef', permission: 'Kitchen.MaterialWriteOffs.Create', also: ['Kitchen.Stock.View', 'Kitchen.MaterialWriteOffs.View'], path: SUPPLY, query: { tab: 'returns', part: 'write-offs', new: '1' } },
  // الأشخاص
  { id: 'family', group: 'people', short: 'أسرة جديدة', label: 'أسرة جديدة', detail: 'تسجيل أسرة ومن فيها', icon: 'users', permission: 'Inventory.Beneficiaries.Create', path: '/beneficiaries', query: { tab: 'list', new: '1' } },
  { id: 'employee', group: 'people', short: 'موظف جديد', label: 'موظف جديد', detail: 'إضافة موظف وحسابه', icon: 'users', permission: 'HR.Employees.Create', path: '/employees', query: { tab: 'list', new: '1' } },
] as const satisfies readonly CreateType[];

export type CreateTypeId = (typeof TYPES)[number]['id'];
export const CREATE_TYPES: readonly CreateType[] = TYPES;

/** The usual types, in the owner's order: a person's six buttons are the first six of these they may create. */
export const USUAL_CREATE_IDS: readonly CreateTypeId[] = ['stock-issue', 'expense', 'production-line', 'stock-receipt', 'income', 'meal-distribution'];
