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
  // INV2-S8: the stock entry form, Receipt (the old «إذن استلام»).
  { id: 'receipt', label: 'وارد جديد', icon: 'download', path: '/inventory/stock-entries/new', query: { type: 'Receipt' }, permission: 'Inventory.StockEntries.Create' },
  { id: 'beneficiary', label: 'تسجيل مستفيد', icon: 'heart', path: '/beneficiaries', query: { new: '1' }, permission: 'Inventory.Beneficiaries.Create' },
  { id: 'material-request', label: 'طلب مواد للمطبخ', icon: 'clipboard', path: '/kitchen/materials', query: { tab: 'requests' }, permission: 'Kitchen.MaterialRequests.Create' },
  { id: 'transaction', label: 'تسجيل حركة مالية', icon: 'wallet', path: '/finance/transactions', query: null, permission: 'Finance.Transactions.Create' },
];
