import type { MoneyLine } from '@data/beneficiaries/models/case-data.model';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { AfterConvert, NeedCategoryNode, NeedItemStock, NeedPressKind } from '@data/beneficiaries/models/need.model';
import type { AccountLookupItem } from '@data/finance/models/finance-lookup.model';
import { EMPTY_NEED_DRAFT, type NeedDraft } from '../needs/need-fields';
import { rootRefusal, selectableUnder } from '../needs/need-rules';

/** What is chosen once for every selected expense; '' = nothing chosen. */
export interface SharedFields {
  readonly categoryId: string;
  readonly accountId: string;
  readonly expenseCategoryId: string;
  readonly priority: NeedDraft['priority'];
  readonly afterConvert: AfterConvert;
}

/** One expense in the window: only what was changed on it alone is kept, so a shared change still reaches the rest. */
export interface ExpenseRow {
  readonly line: MoneyLine;
  readonly own: Partial<NeedDraft>;
  readonly ownAfter: AfterConvert | null;
}

export interface CategoryOption {
  readonly id: string;
  readonly path: string;
  readonly root: NeedCategoryNode;
}

export function categoryOptions(tree: readonly NeedCategoryNode[]): readonly CategoryOption[] {
  return [...tree]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((root) => selectableUnder(root).map((f) => ({ id: f.node.id, path: f.path, root })));
}

/** The need one expense becomes: its own changes, then the shared fields, then its type's usual category. A category that
 *  the expense's person can't take is passed over (the shared one may suit the others only). */
export function rowDraft(row: ExpenseRow, shared: SharedFields, suggested: ReadonlyMap<string, string>, options: readonly CategoryOption[], people: readonly FamilyMemberDto[]): NeedDraft {
  const { line, own } = row;
  const beneficiaryId = own.beneficiaryId ?? line.beneficiaryId ?? '';
  const person = people.find((p) => p.id === beneficiaryId) ?? null;
  const fits = (id: string | undefined): id is string => {
    const o = id ? options.find((x) => x.id === id) : undefined;
    return !!o && (!beneficiaryId || person !== null) && rootRefusal(o.root, person) === null;
  };
  const usual = suggested.get(line.typeId);
  return {
    ...EMPTY_NEED_DRAFT,
    type: 'Finance',
    amount: line.amount,
    description: line.note ?? '',
    accountId: shared.accountId,
    expenseCategoryId: shared.expenseCategoryId,
    priority: shared.priority,
    categoryId: fits(shared.categoryId) ? shared.categoryId : fits(usual) ? usual : '',
    ...own,
    beneficiaryId,
  };
}

/** The changes made on one expense: whatever differs from what it showed. */
export function changedFields(before: NeedDraft, after: NeedDraft): Partial<NeedDraft> {
  return Object.fromEntries(Object.entries(after).filter(([k, v]) => v !== before[k as keyof NeedDraft]));
}

/** What «حفظ وتنفيذ» will do with one expense's need. */
export interface RowEffect {
  readonly kind: NeedPressKind;
  /** Why its need will only be saved; null = it is executed. */
  readonly kept: string | null;
}
export interface AccountEffect {
  readonly id: string;
  readonly nameAr: string;
  readonly before: number;
  readonly after: number;
}
export interface StockEffect {
  readonly itemId: string;
  readonly warehouseId: string;
  readonly before: number;
  readonly after: number;
}
export interface PlanEffect {
  readonly rows: readonly RowEffect[];
  readonly accounts: readonly AccountEffect[];
  readonly stock: readonly StockEffect[];
}

export interface EffectSources {
  readonly mayPress: (kind: NeedPressKind) => boolean;
  readonly lendable: (itemId: string) => boolean;
  /** The caller's accounts with their balances. */
  readonly accounts: readonly AccountLookupItem[];
  readonly defaultAccountId: string | null;
  readonly defaultWarehouseId: string | null;
  readonly stock: readonly NeedItemStock[];
}

/** The effect in the server's order (the expenses' own): a balance or a stock pays what it covers, the rest stay saved. */
export function planEffect(drafts: readonly NeedDraft[], s: EffectSources): PlanEffect {
  const left = new Map<string, number>();
  const accounts = new Map<string, AccountEffect>();
  const stock = new Map<string, StockEffect>();
  const rows = drafts.map((d): RowEffect => {
    const kind: NeedPressKind = d.type === 'Finance' ? 'spend' : s.lendable(d.itemId) ? 'lend' : 'issue';
    if (!s.mayPress(kind)) return { kind, kept: kind === 'spend' ? 'بانتظار المالية' : 'بانتظار المخزن' };
    if (kind === 'spend') {
      const account = s.accounts.find((a) => a.id === (d.accountId || s.defaultAccountId));
      if (!account) return { kind, kept: 'لم يُحدَّد حساب' };
      const balance = left.get(account.id) ?? account.balance;
      const row = accounts.get(account.id) ?? { id: account.id, nameAr: account.nameAr, before: account.balance, after: account.balance };
      accounts.set(account.id, row);
      const amount = d.amount ?? 0;
      if (amount > balance) return { kind, kept: 'الرصيد لا يكفي' };
      left.set(account.id, balance - amount);
      accounts.set(account.id, { ...row, after: balance - amount });
      return { kind, kept: null };
    }
    if (!d.itemId) return { kind, kept: 'لم يُحدَّد صنف' };
    const shelves = s.stock.find((i) => i.itemId === d.itemId)?.warehouses ?? [];
    const free = (w: (typeof shelves)[number]): number => (kind === 'lend' ? w.freeUnits : w.freeQty);
    const asked = d.warehouseId || s.defaultWarehouseId || '';
    const warehouseId = asked || ([...shelves].sort((a, b) => free(b) - free(a))[0]?.warehouseId ?? '');
    const key = `${d.itemId}|${warehouseId}`;
    const shelf = shelves.find((w) => w.warehouseId === warehouseId);
    const row = stock.get(key) ?? { itemId: d.itemId, warehouseId, before: shelf ? free(shelf) : 0, after: shelf ? free(shelf) : 0 };
    stock.set(key, row);
    const quantity = d.quantity ?? 0;
    if (quantity > row.after) return { kind, kept: 'الكمية غير متاحة في هذا المخزن' };
    stock.set(key, { ...row, after: row.after - quantity });
    return { kind, kept: null };
  });
  return { rows, accounts: [...accounts.values()], stock: [...stock.values()] };
}
