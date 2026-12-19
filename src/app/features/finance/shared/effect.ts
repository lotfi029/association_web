import { computed, inject } from '@angular/core';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { AccountSummary } from '@data/finance/models/account.model';
import type { TransactionType } from '@data/finance/models/transaction.model';
import type { EffectFigure } from '@ui/effect-box/effect-box';
import { safeHttpResource } from '@util/safe-resource';
import { safeValue } from './finance-errors';

const FIGURE = new Intl.NumberFormat('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const MINUS = '\u2212';

/** FRD: an amount as the canvas draws it - Latin digits, two decimals, no currency (`2,500.00`); «—» when unknown. */
export function plainMoney(value: number | null | undefined): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  return value < 0 ? `${MINUS}${FIGURE.format(-value)}` : FIGURE.format(value);
}

/** FRD: a signed amount - money in «+», money out «−» (`−2,500.00`); a move (sign 0) has no sign. */
export function signedMoney(value: number | null | undefined, sign: number): string {
  if (value === null || value === undefined || Number.isNaN(value)) return '—';
  const text = FIGURE.format(Math.abs(value));
  return sign > 0 ? `+${text}` : sign < 0 ? `${MINUS}${text}` : text;
}

/** The sign a document puts on the money of its own row: income +, expense −, a transfer none; an adjustment by its
 * sign; a reversal the opposite of the type it reverses (unknown on the list: none). */
export function rowSign(type: TransactionType, adjustmentSign?: number | null): number {
  if (type === 'Income') return 1;
  if (type === 'Expense') return -1;
  if (type === 'Adjustment') return adjustmentSign && adjustmentSign < 0 ? -1 : adjustmentSign ? 1 : 0;
  return 0;
}

/** One account a post moves: `sign` +1 adds the amount, −1 takes it. */
export interface Leg {
  readonly accountId: string | null;
  readonly accountNameAr: string | null;
  readonly sign: 1 | -1;
}

/** What `documentLegs` reads (a `TransactionDetail` or the create form's choice). */
export interface LegDoc {
  readonly type: TransactionType;
  readonly accountId: string | null;
  readonly accountNameAr: string | null;
  readonly fromAccountId: string | null;
  readonly fromAccountNameAr: string | null;
  readonly toAccountId: string | null;
  readonly toAccountNameAr: string | null;
  readonly adjustmentSign?: number | null;
}

/**
 * The accounts a post moves, by the document's legs (`TransactionPostings.For` on the API): income + on the account,
 * expense −, a transfer − from and + to, an adjustment by `adjustmentSign`, a reversal the original's legs inverted
 * (none until the original is known).
 */
export function documentLegs(doc: LegDoc, original?: LegDoc | null): readonly Leg[] {
  const one = (id: string | null, name: string | null, sign: 1 | -1): Leg => ({ accountId: id, accountNameAr: name, sign });
  switch (doc.type) {
    case 'Income':
      return [one(doc.accountId, doc.accountNameAr, 1)];
    case 'Expense':
      return [one(doc.accountId, doc.accountNameAr, -1)];
    case 'Transfer':
      return [one(doc.fromAccountId, doc.fromAccountNameAr, -1), one(doc.toAccountId, doc.toAccountNameAr, 1)];
    case 'Adjustment':
      return doc.adjustmentSign ? [one(doc.accountId, doc.accountNameAr, doc.adjustmentSign < 0 ? -1 : 1)] : [];
    case 'Reversal':
      return original && original.type !== 'Reversal' ? documentLegs(original).map((l) => ({ ...l, sign: l.sign === 1 ? -1 : 1 })) : [];
  }
}

export interface EffectView {
  readonly sentence: string;
  readonly figures: readonly EffectFigure[];
}

/**
 * The «ماذا بعد؟» box for a post: one sentence per leg («بعد الترحيل يخرج 2,500.00 من الخزينة الرئيسية») and the balance
 * after it. With no amount yet (a create form), it says which way the balance moves. A balance the page could not read
 * shows «—». Null when there is nothing to say (no leg, no account chosen).
 */
export function effectLines(legs: readonly Leg[], amount: number | null | undefined, balances: ReadonlyMap<string, number>): EffectView | null {
  const known = legs.filter((l) => l.accountId);
  if (!known.length) return null;
  const hasAmount = amount !== null && amount !== undefined && amount > 0;
  const parts: string[] = [];
  const figures: EffectFigure[] = [];
  for (const leg of known) {
    const name = leg.accountNameAr ?? 'الحساب';
    const balance = balances.get(leg.accountId!);
    if (!hasAmount) {
      parts.push(`رصيد ${name} الآن ${plainMoney(balance)}. بعد الترحيل ${leg.sign > 0 ? 'يزيد' : 'ينقص'} بقيمة المبلغ الذي تكتبه.`);
      continue;
    }
    parts.push(`بعد الترحيل ${leg.sign > 0 ? 'يدخل' : 'يخرج'} ${plainMoney(amount)} ${leg.sign > 0 ? 'إلى' : 'من'} ${name}.`);
    const after = balance === undefined ? null : Math.round((balance + leg.sign * amount!) * 100) / 100;
    figures.push({ label: known.length > 1 ? `رصيد ${name} بعدها` : 'الرصيد بعدها', value: plainMoney(after), tone: null });
  }
  return { sentence: parts.join(' '), figures };
}

/**
 * The balances «ماذا بعد؟» reads: ONE `GET /api/finance/accounts` per window or page (fund-scoped by the server; `fundId`
 * narrows it), never one `/accounts/{id}` per row. Read only with `Finance.Accounts.View` (the route's gate), so it never
 * answers 403; without it every balance is «—».
 */
export function accountBalances(fundId: () => string | null | undefined, enabled: () => boolean = () => true) {
  const permissions = inject(PermissionService);
  const list = safeHttpResource<readonly AccountSummary[]>(() => {
    if (!enabled() || !permissions.has(FinancePermissions.Accounts.View)) return undefined;
    const fund = fundId();
    const params: Record<string, string> = fund ? { fundId: fund } : {};
    return { url: '/api/finance/accounts', params };
  });
  const map = computed<ReadonlyMap<string, number>>(() => new Map((safeValue(list) ?? []).map((a) => [a.id, a.balance] as const)));
  const names = computed<ReadonlyMap<string, string>>(() => new Map((safeValue(list) ?? []).map((a) => [a.id, a.nameAr] as const)));
  return { list, map, names, reload: () => list.reload() };
}
