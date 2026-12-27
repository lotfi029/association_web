import { money } from '@core/format/format';
import { FinancePermissions } from '@core/permissions/permissions';
import type { FundChange, FundDocument, FundSummary } from '@data/finance/models/fund.model';
import type { FieldOption } from '@ui/field/field';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import type { PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import { pocketsOf, topFunds } from '@util/fund-tree';
import { signedMoney } from '../shared/effect';
import { isWaiting } from '../shared/next-step';

/** What the funds list and a fund's window say, as pure functions of what the API sent. */

const UNKNOWN = '—';
const BELOW_ZERO = 'تحت الصفر';

/** «تحويل بين الصناديق»: its form reads the accounts, which takes the documents' view. */
export function mayMoveBetweenFunds(permissions: { has(permission: string): boolean }): boolean {
  return permissions.has(FinancePermissions.Transactions.Create) && permissions.has(FinancePermissions.Transactions.View);
}

/** The fund with what is in its pockets: what its row and its window say it holds. */
export function withPockets(f: FundSummary): FundSummary {
  const p = f.pockets;
  if (!p) return f;
  const sum = (a: number, b: number) => Math.round((a + b) * 100) / 100;
  return {
    ...f,
    balance: sum(f.balance, p.balance),
    bankBalance: sum(f.bankBalance, p.bankBalance),
    cashBalance: sum(f.cashBalance, p.cashBalance),
    waitingIn: sum(f.waitingIn ?? 0, p.waitingIn),
    waitingOut: sum(f.waitingOut ?? 0, p.waitingOut),
    waitingCount: (f.waitingCount ?? 0) + p.waitingCount,
  };
}

/** The list's rows: each fund with its pockets' money in it, and its pockets under it only while it is open. */
export function fundRows(funds: readonly FundSummary[], open: ReadonlySet<string>): readonly FundSummary[] {
  return topFunds(funds).flatMap((f) => [withPockets(f), ...(open.has(f.id) ? pocketsOf(funds, f.id) : [])]);
}

export interface FundPill {
  readonly variant: PillVariant;
  readonly label: string;
}

/** The fund's state in words: stopped, below zero (by its whole balance, never by one part of it), else active. */
export function fundPills(f: FundSummary): readonly FundPill[] {
  const pills: FundPill[] = [];
  if (!f.isActive) pills.push({ variant: 'archived', label: f.parentFundId ? 'مغلق' : 'موقوف' });
  if (f.balance < 0) pills.push({ variant: 'danger', label: BELOW_ZERO });
  return pills.length ? pills : [{ variant: 'success', label: 'نشط' }];
}

/** The bank or the cash part below zero: said, but no alarm as long as the whole balance is not. */
export function partNote(part: number, balance: number): string | null {
  if (!(part < 0)) return null;
  return balance < 0 ? 'بالسالب' : 'بالسالب، ويغطيه الجزء الآخر';
}

export function fundFigures(f: FundSummary): readonly KpiItem[] {
  const below = f.balance < 0;
  return [
    { key: 'balance', label: 'الرصيد', value: money(f.balance), tone: below ? 'danger' : null, detail: below ? BELOW_ZERO : null },
    { key: 'bank', label: 'في البنك', value: money(f.bankBalance), detail: partNote(f.bankBalance, f.balance) },
    { key: 'cash', label: 'نقدًا', value: money(f.cashBalance), detail: partNote(f.cashBalance, f.balance) },
  ];
}

/** «داخل … / خارج …» of the documents that wait to post, or their number when they move nothing (a transfer inside the fund,
 * a draft with no amount yet); null when none waits, or when the API does not say. */
export function waitingText(f: FundSummary): string | null {
  const parts: string[] = [];
  if ((f.waitingIn ?? 0) > 0) parts.push(`داخل ${money(f.waitingIn)}`);
  if ((f.waitingOut ?? 0) > 0) parts.push(`خارج ${money(f.waitingOut)}`);
  if (parts.length) return parts.join(' / ');
  return (f.waitingCount ?? 0) > 0 ? `مستندات لا تغيّر رصيده: ${f.waitingCount}` : null;
}

/** May an active fund stop: `never` (the general fund alone), `blocked` until its balance is zero, `ready`, or `ask`: with
 * documents waiting on it, or the loans' fund, which takes no installment meanwhile. The API still decides. */
export type FundStop =
  | { readonly kind: 'ready' }
  | { readonly kind: 'never' | 'blocked'; readonly message: string }
  | { readonly kind: 'ask'; readonly waiting: number; readonly loans: boolean };

export function fundStop(f: FundSummary): FundStop {
  if (f.kind === 'General') return { kind: 'never', message: 'صندوق الخير العام لا يُوقف أبدًا.' };
  if (f.pockets?.count) return { kind: 'blocked', message: `فيه برامج مفتوحة، وعددها ${f.pockets.count}. يتوقف بعد إغلاقها.` };
  if (f.balance !== 0) return { kind: 'blocked', message: `يتوقف الصندوق حين يصبح رصيده صفرًا. رصيده الآن ${money(f.balance)}` };
  const waiting = f.waitingCount ?? 0;
  const loans = f.kind === 'Loan';
  return waiting > 0 || loans ? { kind: 'ask', waiting, loans } : { kind: 'ready' };
}

/** The modules a fund can serve, «لا يخدم وحدة» first (its `''` is sent as null). */
export const FUND_MODULES: readonly FieldOption[] = [
  { value: '', label: 'لا يخدم وحدة' },
  ...(['Inventory', 'Kitchen', 'Needs', 'Sponsorships', 'Loans'] as const).map((value) => ({ value, label: enumLabel('fundModule', value) })),
];

/** One line of «سجل التغييرات». */
export function changeText(c: FundChange): string {
  const module = (value: string | null) => (value ? `«${enumLabel('fundModule', value)}»` : 'لا وحدة');
  switch (c.field) {
    case 'Created':
      return 'أُنشئ الصندوق';
    case 'NameAr':
      return `تغيّر الاسم من «${c.from ?? UNKNOWN}» إلى «${c.to ?? UNKNOWN}»`;
    case 'IsActive':
      return c.to === 'true' ? 'شُغّل الصندوق' : 'أُوقف الصندوق';
    case 'AllowNegative':
      return c.to === 'true' ? 'سُمح برصيد تحت الصفر' : 'مُنع الرصيد تحت الصفر';
    case 'ServesModule':
      return `تغيّرت الوحدة التي يخدمها من ${module(c.from)} إلى ${module(c.to)}`;
  }
}

export interface FundsTotal {
  readonly balance: number;
  readonly bank: number;
  readonly cash: number;
}

export function fundsTotal(funds: readonly FundSummary[]): FundsTotal {
  const sum = (of: (f: FundSummary) => number) => Math.round(funds.reduce((total, f) => total + of(f), 0) * 100) / 100;
  return { balance: sum((f) => f.balance), bank: sum((f) => f.bankBalance), cash: sum((f) => f.cashBalance) };
}

/** What a document did to this fund, in words and in sign. */
export interface DocumentEffect {
  readonly words: string;
  readonly figure: string | null;
  readonly tone: 'in' | 'out' | 'move' | 'waiting';
}

export function documentEffect(d: FundDocument): DocumentEffect {
  if (d.effect === null) return isWaiting(d.status) ? { words: 'ينتظر الترحيل', figure: null, tone: 'waiting' } : { words: UNKNOWN, figure: null, tone: 'move' };
  if (d.effect === 0) return { words: 'لا يغيّر الرصيد', figure: null, tone: 'move' };
  const comesIn = d.effect > 0;
  return { words: comesIn ? 'دخل الصندوق' : 'خرج من الصندوق', figure: signedMoney(d.effect, d.effect), tone: comesIn ? 'in' : 'out' };
}

/** The other fund of a transfer between two; null for every other document. */
export function otherFund(d: FundDocument): string | null {
  if (!d.otherFundNameAr) return null;
  if (!d.effect) return `الصندوق الآخر: ${d.otherFundNameAr}`;
  return `${d.effect < 0 ? 'إلى' : 'من'} ${d.otherFundNameAr}`;
}

export function documentTitle(d: FundDocument): string {
  return d.counterpartyAr?.trim() || d.notes?.trim() || d.categoryNameAr || enumLabel('transactionType', d.type);
}

/** The account it used; «من ← إلى» for a transfer between accounts. */
export function documentAccounts(d: FundDocument): string {
  const account = d.accountNameAr ?? 'لم يُحدَّد';
  return d.toAccountNameAr ? `${account} ← ${d.toAccountNameAr}` : account;
}
