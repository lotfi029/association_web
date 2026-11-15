// D2 (design v2, artboard Main): «إجراءات سريعة» on Home as plain data (`import type` only), so the live proofs read the
// very same table (Node type stripping). Each action opens the screen whose primary button creates the thing and is
// gated like that button.
import type { Permission } from '@core/permissions/permissions';

export interface QuickAction {
  /** `data-quick-id`. */
  readonly id: string;
  readonly label: string;
  /** A `ui/icon` name (checked by Home — `core` may not import `ui`). */
  readonly icon: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>> | null;
  readonly permission: Permission;
}

export const QUICK_ACTIONS: readonly QuickAction[] = [
  { id: 'employee', label: 'إضافة موظف', icon: 'users', path: '/employees', query: null, permission: 'HR.Employees.Create' },
  { id: 'leave', label: 'طلب إجازة', icon: 'calendar', path: '/leaves', query: null, permission: 'HR.Leaves.Request' },
  // INV3-W2: a purchase receipt (PR) - the documents' receipt tab opens its create window.
  { id: 'receipt', label: 'استلام جديد', icon: 'download', path: '/inventory/documents', query: { tab: 'pr', new: '1', type: 'PurchaseReceipt' }, permission: 'Inventory.StockEntries.Create' },
  { id: 'beneficiary', label: 'تسجيل مستفيد', icon: 'heart', path: '/beneficiaries', query: { new: '1' }, permission: 'Inventory.Beneficiaries.Create' },
  { id: 'production-request', label: 'طلب إنتاج للمطبخ', icon: 'clipboard', path: '/kitchen/requests', query: { tab: 'requests', new: '1' }, permission: 'Kitchen.Production.Create' },
  { id: 'transaction', label: 'تسجيل حركة مالية', icon: 'wallet', path: '/finance/transactions', query: null, permission: 'Finance.Transactions.Create' },
];
