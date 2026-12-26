import type { LoanReadinessState } from '@data/finance/loan-readiness.store';
import type { LoanReadiness } from '@data/finance/models/loan.model';

/** What the caller may do (C-2): each link is shown only to someone who can act on its page. */
export interface LoanSetupPermissions {
  readonly accountsView: boolean;
  readonly accountsManage: boolean;
  readonly transactionsCreate: boolean;
  readonly loansSetup: boolean;
}

export interface LoanSetupLink {
  readonly label: string;
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
}

export type LoanSetupKey = 'account' | 'balance' | 'product' | 'place' | 'project';

export interface LoanSetupLine {
  readonly key: LoanSetupKey;
  readonly ok: boolean;
  readonly title: string;
  /** The status sentence; for a ⚠️ line, what to do next. */
  readonly text: string;
  readonly link: LoanSetupLink | null;
}

export interface LoanSetupHints {
  readonly lines: readonly LoanSetupLine[];
  /** Every line ✅. */
  readonly complete: boolean;
  /** The «ابدأ هنا» panel / list banner show: readiness `ok` (in scope) and at least one ⚠️ line. */
  readonly show: boolean;
  readonly byKey: Readonly<Record<LoanSetupKey, LoanSetupLine>>;
}

/** A section of «إعدادات الحسابات», with the form of a new one open. */
const setupLink = (label: string, tab: string): LoanSetupLink => ({ label, path: '/finance/settings', query: { tab, new: '1' } });
const TYPES_LINK = setupLink('أنواع التمويل', 'loan-types');
const PLACES_LINK = setupLink('المراكز والقرى', 'centers');
const PROJECTS_LINK = setupLink('المشروعات', 'projects');
const ACCOUNTS_LINK: LoanSetupLink = { label: 'الخزائن والحسابات', path: '/finance/accounts', query: { tab: 'accounts' } };
const INCOME_LINK: LoanSetupLink = { label: 'تسجيل قبض', path: '/finance/transactions', query: { tab: 'register', new: '1', kind: 'Income' } };

/**
 * LOAN-DELIVERY (review §2.3, LD-4): the five readiness lines, one source for the «ابدأ هنا» panel, the list banner and
 * every loan picker's empty state (C-9), so they never diverge. Pure: `money` formats an amount.
 *
 * ① an account in the loan fund; ② a balance one payout can use (C-3: `availableBalance > 0` AND the largest single
 * account ≥ the smallest active funding type — with no active type, `availableBalance > 0` alone); ③ a funding type;
 * ④ a center with an active village; ⑤ a project. A ⚠️ line's sentence and link depend only on the caller's permissions,
 * so a picker shows the right sentence even when the readiness read is unavailable.
 */
export function loanSetupHints(
  state: LoanReadinessState,
  readiness: LoanReadiness | null,
  minProductAmount: number | null,
  can: LoanSetupPermissions,
  money: (value: number) => string,
): LoanSetupHints {
  const r = readiness;
  const accounts = r?.activeAccounts ?? 0;
  const available = r?.availableBalance ?? 0;
  const largest = r?.largestAccountAvailable ?? 0;
  const setupOr = (link: LoanSetupLink, todo: string, ask: string) => (can.loansSetup ? { text: todo, link } : { text: ask, link: null });

  const accountOk = accounts > 0;
  const account: LoanSetupLine = {
    key: 'account',
    ok: accountOk,
    title: 'حساب في صندوق القرض الحسن',
    ...(accountOk
      ? { text: `${accounts} حساب نشط`, link: null }
      : can.accountsView && can.accountsManage
        ? { text: 'أضف خزينة واختر الصندوق: صندوق القرض الحسن', link: ACCOUNTS_LINK }
        : { text: 'اطلب من المدير المالي إضافة خزينة', link: null }),
  };

  const coversSmallest = minProductAmount === null || largest >= minProductAmount;
  const balanceOk = available > 0 && coversSmallest;
  const fundIt = can.transactionsCreate
    ? { text: 'سجّل قبضًا بالبند «تبرعات للقرض الحسن» في حساب الصندوق، أو أدخل رصيدًا افتتاحيًا للحساب', link: INCOME_LINK }
    : { text: 'اطلب من المدير المالي تسجيل تبرع لصندوق القرض الحسن', link: null };
  const balance: LoanSetupLine = {
    key: 'balance',
    ok: balanceOk,
    title: 'رصيد متاح للصرف',
    ...(balanceOk
      ? { text: `متاح ${money(available)} — أكبر مبلغ يمكن صرفه في قرض واحد ${money(largest)}`, link: null }
      : available > 0 && minProductAmount !== null
        ? { text: `أكبر رصيد في حساب واحد ${money(largest)} — أقل تمويل ${money(minProductAmount)}. الصرف يتم من حساب واحد`, link: fundIt.link }
        : fundIt),
  };

  const productOk = (r?.activeProducts ?? 0) > 0;
  const product: LoanSetupLine = {
    key: 'product',
    ok: productOk,
    title: 'نوع تمويل',
    ...(productOk ? { text: `${r!.activeProducts} نوع نشط`, link: null } : setupOr(TYPES_LINK, 'أضف نوع تمويل (القيمة والخصم وعدد الأقساط)', 'اطلب من المدير المالي إضافة نوع تمويل')),
  };

  const placeOk = (r?.centersWithActiveVillage ?? 0) > 0;
  const place: LoanSetupLine = {
    key: 'place',
    ok: placeOk,
    title: 'مركز به قرية',
    ...(placeOk ? { text: `${r!.centersWithActiveVillage} مركز به قرى نشطة`, link: null } : setupOr(PLACES_LINK, 'أضف مركزًا وقرية واحدة على الأقل فيه', 'اطلب من المدير المالي إضافة مركز وقرية')),
  };

  const projectOk = (r?.activeProjects ?? 0) > 0;
  const project: LoanSetupLine = {
    key: 'project',
    ok: projectOk,
    title: 'مشروع',
    ...(projectOk ? { text: `${r!.activeProjects} مشروع نشط`, link: null } : setupOr(PROJECTS_LINK, 'أضف مشروعًا (النشاط الذي يموّله القرض)', 'اطلب من المدير المالي إضافة مشروع')),
  };

  const lines = [account, balance, product, place, project];
  const complete = lines.every((l) => l.ok);
  return { lines, complete, show: state === 'ok' && !complete, byKey: { account, balance, product, place, project } };
}
