import type { StockEntryPurpose, StockEntryStatus, StockEntryType } from '@data/inventory/models/stock-entry.model';
import type { PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';

/**
 * INV2-S7. The stock entry's type × purpose matrix (plan §2.2) as the form and the list read it, and the permission
 * rule per purpose — one place, mirrored from the API's `StockEntryAccess` (Inventory.Application):
 * - every purpose needs `Inventory.StockEntries.Create` (`.Submit` to submit), except the kitchen side of a kitchen
 *   store, which `Kitchen.Store.Operate` also admits for Donation, Purchase and Kitchen (and KitchenReturn, system only);
 * - Loss and InternalUse write stock off, so they also need `Inventory.StockCounts.Create` (`.Submit` to submit).
 * KitchenReturn is created by the system only (a kitchen's return) — never offered in the form, only received.
 */

export const STOCK_ENTRY_TYPES: readonly StockEntryType[] = ['Receipt', 'Issue', 'Transfer'];

/** The purposes a user may pick, per type, in the order of the prototype's chips. */
export const PURPOSES_BY_TYPE: Readonly<Record<StockEntryType, readonly StockEntryPurpose[]>> = {
  Receipt: ['Donation', 'Purchase', 'FamilyReturn'],
  Issue: ['Family', 'Kitchen', 'SupplierReturn', 'InternalUse', 'Loss'],
  Transfer: ['Transfer'],
};

export function typeOfPurpose(purpose: StockEntryPurpose): StockEntryType {
  if (purpose === 'Transfer') return 'Transfer';
  return (['Donation', 'Purchase', 'FamilyReturn', 'KitchenReturn'] as const).includes(purpose as 'Donation') ? 'Receipt' : 'Issue';
}

export function isStockEntryType(value: string | null | undefined): value is StockEntryType {
  return value === 'Receipt' || value === 'Issue' || value === 'Transfer';
}

export function isPickablePurpose(type: StockEntryType, value: string | null | undefined): value is StockEntryPurpose {
  return !!value && (PURPOSES_BY_TYPE[type] as readonly string[]).includes(value);
}

/** The prototype's type cards: title, a line under it, and the colour family. */
export const TYPE_CARDS: Readonly<Record<StockEntryType, { readonly title: string; readonly detail: string; readonly sign: string }>> = {
  Receipt: { title: 'وارد', detail: 'استلام تبرع أو شراء أو مرتجع', sign: '+' },
  Issue: { title: 'منصرف', detail: 'صرف لمستفيد أو مطبخ أو مورد أو تالف', sign: '−' },
  Transfer: { title: 'تحويل', detail: 'نقل بين مخزنين', sign: '⇄' },
};

/** Purposes the kitchen side of a kitchen store may use with `Kitchen.Store.Operate` alone (API `KitchenSideAllowed`). */
const KITCHEN_SIDE: readonly StockEntryPurpose[] = ['Donation', 'Purchase', 'Kitchen', 'KitchenReturn'];

export type HasPermission = (permission: string) => boolean;

/** May the caller author (create / edit a draft of) this purpose. */
export function canCreatePurpose(purpose: StockEntryPurpose, has: HasPermission): boolean {
  if (purpose === 'KitchenReturn') return false;
  if (has('Inventory.StockEntries.Create')) {
    return purpose === 'Loss' || purpose === 'InternalUse' ? has('Inventory.StockCounts.Create') : true;
  }
  return KITCHEN_SIDE.includes(purpose) && has('Kitchen.Store.Operate');
}

/** May the caller submit this purpose (the «حفظ وترحيل» button). */
export function canSubmitPurpose(purpose: StockEntryPurpose, has: HasPermission): boolean {
  if (has('Inventory.StockEntries.Submit')) {
    return purpose === 'Loss' || purpose === 'InternalUse' ? has('Inventory.StockCounts.Submit') : true;
  }
  return KITCHEN_SIDE.includes(purpose) && has('Kitchen.Store.Operate');
}

/** Purposes that need a reason (plan §2.1 + the matrix). */
export function reasonRequired(purpose: StockEntryPurpose): boolean {
  return purpose === 'InternalUse' || purpose === 'Loss' || purpose === 'FamilyReturn' || purpose === 'SupplierReturn';
}

/** Which warehouse fields the purpose shows. */
export function warehouseFields(type: StockEntryType): { readonly source: boolean; readonly target: boolean } {
  return { source: type !== 'Receipt', target: type !== 'Issue' };
}

/** The pill of a stock entry status (local: the shared `STATUS_MAP` already uses «Submitted» for a kitchen request). */
const STATUS_VARIANT: Readonly<Record<StockEntryStatus, PillVariant>> = {
  Draft: 'archived',
  Submitted: 'success',
  InTransit: 'warning',
  Cancelled: 'danger',
};

export function stockEntryStatusPill(status: string): { readonly variant: PillVariant; readonly label: string } {
  return { variant: STATUS_VARIANT[status as StockEntryStatus] ?? 'neutral', label: enumLabel('stockEntryStatus', status) };
}

/** The type colour of the prototype (`t-in` green, `t-out` red, `t-tr` blue) as a token class suffix. */
export function typeTone(type: string): 'in' | 'out' | 'tr' {
  return type === 'Receipt' ? 'in' : type === 'Issue' ? 'out' : 'tr';
}

/** A ledger row's `TransactionType` (`Inventory.Domain/Enums/StockTransactionType.cs`, D10: the purpose picks one). */
const LEDGER_TYPE: Readonly<Record<string, string>> = {
  Receipt: 'استلام',
  Distribution: 'صرف لمستفيد',
  Transfer: 'تحويل',
  Adjustment: 'تسوية',
  Return: 'مرتجع',
  Reversal: 'عكس حركة',
  KitchenIssue: 'صرف للمطبخ',
  KitchenReturn: 'مرتجع من مطبخ',
  LendingOut: 'إعارة',
  LendingReturn: 'إرجاع إعارة',
  Retirement: 'تكهين',
};

export function ledgerTypeLabel(type: string): string {
  return LEDGER_TYPE[type] ?? '—';
}

/** A batch number as shown: the implicit batch of an untracked product reads «بدون دفعة». */
export function batchText(batchNumber: string | null | undefined): string {
  if (!batchNumber) return '—';
  return batchNumber === '(none)' ? 'بدون دفعة' : batchNumber;
}
