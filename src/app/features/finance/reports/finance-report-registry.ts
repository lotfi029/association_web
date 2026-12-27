import { type DateRangePreset, formatDateOnly, formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import type { RecordRef } from '@core/nav/record-window';
import type { LoanFundSummary } from '@data/finance/models/loan.model';
import type { PositionReport } from '@data/finance/models/position.model';
import type {
  AccountMovement,
  AccountStatement,
  BalancesReport,
  CategoryAmount,
  FundStatement,
  IncomeExpenseGroup,
  IncomeExpenseReport,
  KitchenFinanceReport,
  MovementReport,
  RegisterPage,
  SummaryAccount,
  SummaryFigures,
  SummaryLoans,
  SummaryReport,
} from '@data/finance/models/finance-report.model';
import type { PillVariant } from '@ui/pill/pill';
import { enumLabel } from '@util/enum-labels';
import type { SortValue } from '@util/sort-rows';
import type { AssociationMoneyReport, FamilyReceivedReport, PartyBalancesReport } from '@data/finance/models/party-account.model';
import { activePill } from '../shared/finance-errors';
import { statusPill } from '../transactions/transaction-labels';

/**
 * W11 (prototype v3.5 `vFRep` / `FREPS`) — the one Finance report registry, the Kitchen/Inventory registry pattern
 * (`features/kitchen/reports/report-registry.ts`): each report names its route segment, its filters and how its reply is
 * shown. Finance replies are not flat pages but statements (totals, sections, per-account blocks), so a report maps its
 * reply to a `FinanceReportView` — metric tiles plus one or more tables — that the one generic page renders. Read verbatim
 * from `Finance.Contracts/Reports/ReportContracts.cs` / `FinanceReportEndpoints.cs`. Every cell is Arabic text or a number;
 * enum names go through `enumLabel`, never shown raw.
 */

export type FinanceReportFilterKind =
  | 'date'
  | 'fund'
  | 'account'
  | 'category'
  | 'transactionType'
  | 'transactionStatus'
  | 'transactionSource'
  /** PTY P6: Sponsor / Family / Association (empty = the API's default, Sponsor). */
  | 'partyType';

/** A default the page fills in when the query string has no value: this month's first day, today, the header fund. */
export type FinanceReportDefault = 'monthStart' | 'today' | 'headerFund';

export interface FinanceReportFilterDef {
  readonly param: string;
  readonly label: string;
  readonly kind: FinanceReportFilterKind;
  /** The report does not run without it (the page asks for it instead of calling). */
  readonly required?: boolean;
  readonly defaultValue?: FinanceReportDefault;
}

export interface FinanceReportColumn {
  readonly key: string;
  readonly label: string;
  readonly numeric?: boolean;
}

/** A cell: its text alone, or with what it sorts by (a figure), the code under it, the record it opens, its pill's tone. */
export type FinanceReportCell =
  | string
  | {
      readonly text: string;
      readonly sort?: SortValue;
      readonly code?: string | null;
      readonly record?: RecordRef | null;
      readonly tone?: PillVariant;
    };

export interface FinanceReportTable {
  readonly title?: string;
  readonly columns: readonly FinanceReportColumn[];
  readonly rows: readonly Readonly<Record<string, FinanceReportCell>>[];
  /** The rows are a calculation read from top to bottom: they keep their order, so the titles do not sort. */
  readonly fixedOrder?: true;
  readonly footer?: Readonly<Record<string, string>>;
  readonly empty?: string;
}

export interface FinanceReportMetric {
  readonly label: string;
  readonly value: string;
  readonly detail?: string;
}

export interface FinanceReportView {
  readonly metrics: readonly FinanceReportMetric[];
  readonly tables: readonly FinanceReportTable[];
  readonly notes?: readonly string[];
}

/** R2W8: what a report's view may need beyond the reply — the header fund (C4: the position report marks its row). */
export interface FinanceReportContext {
  readonly headerFundId: string | null;
}

export interface FinanceReportDef {
  /** The `?r=` key (prototype `FREPS` ids). */
  readonly key: string;
  /** The route segment under `/api/finance/reports/`, or (R2W8) an absolute API path starting with `/`. */
  readonly path: string;
  /** R2W8: a read gated other than `Finance.Reports.View` — the entry is listed and run only with it (never a 403). */
  readonly permission?: string;
  /** R2W8: the endpoint has no `?format=csv`. */
  readonly noCsv?: boolean;
  readonly label: string;
  readonly description: string;
  /** FRD: the catalog section the report is listed under (ReportsC's four groups). */
  readonly group: FinanceReportGroup;
  /** UIA-R [W5]: the params the report does not run without — static, so the report screen knows which filters are missing;
   * equals the filters marked `required` (checked in `finance-report-registry.spec.ts`). */
  readonly requires: readonly string[];
  /** UIA-R: «طباعة» is offered (default true). */
  readonly printable?: boolean;
  /** FRD review R6: the report lists documents in every state (drafts included), so the shell does not say «من الحركات
   * المُرحّلة فقط». Every other report reads approved (or posted) money only. */
  readonly allStates?: true;
  readonly filters: readonly FinanceReportFilterDef[];
  /** The ready periods above the filters; each sets `from` and `to`. */
  readonly periods?: readonly DateRangePreset[];
  /** `page`/`size` paging (account statement, register): ≤ 200 on screen, one ≤ 5000 page for the CSV. */
  readonly paged?: boolean;
  /** The columns the endpoint of a paged report sorts by (`sort`); its files and the paper follow the same sort. */
  readonly sortKeys?: readonly string[];
  /** A paged report that opens with metrics: the rows that fit the window leave room for them while they load. */
  readonly hasMetrics?: boolean;
  /** The most rows the endpoint gives in one page when it is not the usual 500; it refuses more. */
  readonly maxPageSize?: number;
  /** BS-W5b (K2): how a paged report pages — `{ base: 1, size: 'size' }` by default (register); the BS-A9 sponsorship
   * reports are 0-based with `pageSize` and give the total in `X-Total-Count` (their CSV ignores the page). */
  readonly pageParam?: FinanceReportPaging;
  view(data: unknown, context?: FinanceReportContext): FinanceReportView;
  /** Total rows of a paged reply; `headerTotal` is the reply's `X-Total-Count` (null when it sent none). */
  totalCount?(data: unknown, headerTotal: number | null): number;
}

/** BS-W5b: a paged report's query parameters. */
export interface FinanceReportPaging {
  readonly base: 0 | 1;
  readonly size: string;
}

/** FRD: the catalog's four sections, in order. */
export const FINANCE_REPORT_GROUPS = ['الصناديق والحسابات', 'الإيرادات والمصروفات', 'الكفلاء والمستفيدون', 'القرض الحسن'] as const;
export type FinanceReportGroup = (typeof FINANCE_REPORT_GROUPS)[number];

export const DEFAULT_PAGING: FinanceReportPaging = { base: 1, size: 'size' };

/** The query parameters of one page (`page` is the 1-based page the URL shows). */
export function pageParams(def: Pick<FinanceReportDef, 'pageParam'>, page: number, size: number): Record<string, number> {
  const p = def.pageParam ?? DEFAULT_PAGING;
  return { page: p.base === 0 ? page - 1 : page, [p.size]: size };
}

// ─── shared pieces ─────────────────────────────────────────────────────────────────────────────────────────────────────
const period = (from: string, to: string) => `من ${formatDateOnly(from)} إلى ${formatDateOnly(to)}`;
const yesNo = (value: boolean) => (value ? 'نعم' : '—');
const text = (value: string | null | undefined) => (value && value.trim() ? value : '—');

const amount = (value: number): FinanceReportCell => ({ text: money(value), sort: value });
const pill = (p: { readonly variant: PillVariant; readonly label: string }): FinanceReportCell => ({ text: p.label, tone: p.variant });
const accountCell = (a: { readonly accountId: string; readonly number: string; readonly nameAr: string }): FinanceReportCell => ({
  text: a.nameAr,
  code: a.number,
  record: { kind: 'account', id: a.accountId },
});
const fundCell = (id: string, name: string): FinanceReportCell => ({ text: name, record: { kind: 'fund', id } });

const FROM: FinanceReportFilterDef = { param: 'from', label: 'من تاريخ', kind: 'date', required: true, defaultValue: 'monthStart' };
const TO: FinanceReportFilterDef = { param: 'to', label: 'إلى تاريخ', kind: 'date', required: true, defaultValue: 'today' };
const FUND_OPTIONAL: FinanceReportFilterDef = { param: 'fundId', label: 'الصندوق', kind: 'fund', defaultValue: 'headerFund' };

const MOVEMENT_COLUMNS: readonly FinanceReportColumn[] = [
  { key: 'name', label: 'الحساب' },
  { key: 'type', label: 'النوع' },
  { key: 'opening', label: 'رصيد أول الفترة', numeric: true },
  { key: 'in', label: 'وارد', numeric: true },
  { key: 'out', label: 'صادر', numeric: true },
  { key: 'closing', label: 'رصيد آخر الفترة', numeric: true },
];
function movementRows(accounts: readonly AccountMovement[]): FinanceReportTable['rows'] {
  return accounts.map((a) => ({
    name: accountCell(a),
    type: enumLabel('accountType', a.type),
    opening: amount(a.opening),
    in: amount(a.in),
    out: amount(a.out),
    closing: amount(a.closing),
  }));
}

function categoryTable(title: string, rows: readonly CategoryAmount[]): FinanceReportTable {
  return {
    title,
    columns: [
      { key: 'category', label: 'البند' },
      { key: 'amount', label: 'المبلغ', numeric: true },
    ],
    rows: rows.map((c) => ({ category: text(c.categoryNameAr), amount: amount(c.amount) })),
    empty: 'لا مبالغ في الفترة.',
  };
}

function groupTable(title: string, head: string, kind: 'fund' | 'account', rows: readonly IncomeExpenseGroup[]): FinanceReportTable {
  return {
    title,
    columns: [
      { key: 'name', label: head },
      { key: 'income', label: 'الإيرادات', numeric: true },
      { key: 'expense', label: 'المصروفات', numeric: true },
    ],
    rows: rows.map((g) => ({ name: { text: g.nameAr, record: { kind, id: g.id } }, income: amount(g.income), expense: amount(g.expense) })),
    empty: 'لا حركات في الفترة.',
  };
}

function movementView(r: MovementReport): FinanceReportView {
  return {
    metrics: [
      { label: 'رصيد أول الفترة', value: money(r.opening), detail: period(r.from, r.to) },
      { label: 'الوارد', value: money(r.in) },
      { label: 'الصادر', value: money(r.out) },
      { label: 'رصيد آخر الفترة', value: money(r.closing) },
    ],
    tables: [
      {
        columns: MOVEMENT_COLUMNS,
        rows: movementRows(r.accounts),
        footer: { name: 'الإجمالي', opening: money(r.opening), in: money(r.in), out: money(r.out), closing: money(r.closing) },
        empty: 'لا حسابات من هذا النوع في النطاق.',
      },
    ],
  };
}

const REGISTER_COLUMNS: readonly FinanceReportColumn[] = [
  { key: 'name', label: 'المستند' },
  { key: 'status', label: 'الحالة' },
  { key: 'date', label: 'التاريخ' },
  { key: 'amount', label: 'المبلغ', numeric: true },
  { key: 'fund', label: 'الصندوق' },
  { key: 'account', label: 'الحساب' },
  { key: 'category', label: 'البند' },
  { key: 'system', label: 'آلي' },
  { key: 'review', label: 'يحتاج مراجعة' },
  { key: 'source', label: 'المصدر' },
  { key: 'created', label: 'أنشأه' },
  { key: 'submitted', label: 'أرسله' },
  { key: 'approved', label: 'رحّله' },
  { key: 'rejected', label: 'رفضه' },
  { key: 'cancelled', label: 'ألغاه' },
];

// ─── «ملخص الحسابات» ───────────────────────────────────────────────────────────────────────────────────────────────
const summaryFigures = (f: SummaryFigures) => ({
  opening: amount(f.opening),
  income: amount(f.income),
  expense: amount(f.expense),
  net: amount(f.net),
  other: amount(f.other),
  closing: amount(f.closing),
});

function summaryAccounts(place: string, accounts: readonly SummaryAccount[], opening: number, closing: number): FinanceReportTable {
  return {
    title: `أرصدة البنك والخزائن: ${place}`,
    columns: [
      { key: 'name', label: 'الحساب' },
      { key: 'type', label: 'النوع' },
      { key: 'opening', label: 'أول الفترة', numeric: true },
      { key: 'closing', label: 'آخر الفترة', numeric: true },
    ],
    rows: accounts.map((a) => ({ name: accountCell(a), type: enumLabel('accountType', a.type), opening: amount(a.opening), closing: amount(a.closing) })),
    footer: { name: `إجمالي ${place}`, opening: money(opening), closing: money(closing) },
    empty: 'لا حسابات من هذا النوع في النطاق.',
  };
}

function summaryLoans(loans: SummaryLoans): FinanceReportTable {
  // Not «متأخر»: an installment of the period may not be due yet, and what was collected may be of an earlier one.
  const way = loans.difference > 0 ? ' (المحصَّل أقل من المطلوب)' : loans.difference < 0 ? ' (المحصَّل أكثر من المطلوب)' : '';
  return {
    title: 'القرض الحسن: المحصَّل من المطلوب',
    fixedOrder: true,
    columns: [
      { key: 'item', label: 'البيان' },
      { key: 'amount', label: 'القيمة', numeric: true },
    ],
    rows: [
      { item: 'المطلوب في الفترة', amount: money(loans.required) },
      { item: 'المحصَّل', amount: money(loans.collected) },
      { item: `الفرق${way}`, amount: money(loans.difference) },
    ],
  };
}

// ─── the reports ───────────────────────────────────────────────────────────────────────────────────────────────────
export const FINANCE_REPORTS: readonly FinanceReportDef[] = [
  {
    // association_docs#141: `GET /reports/summary`. First on purpose: the manager judges the month from it.
    key: 'summary',
    group: 'الصناديق والحسابات',
    path: 'summary',
    label: 'ملخص الحسابات',
    description: 'ما دخل وما خرج والصافي لكل صندوق في الفترة، وأرصدة البنك والخزائن، والمحصَّل من القروض مقارنًا بالمطلوب — من الحركات المُرحّلة في صناديق نطاقك.',
    requires: ['from', 'to'],
    filters: [FROM, TO, FUND_OPTIONAL],
    periods: ['thisMonth', 'lastMonth', 'yearStart'],
    view: (data) => {
      const r = data as SummaryReport;
      const accountsOf = (type: string) => r.accounts.filter((a) => a.type === type);
      return {
        metrics: [],
        tables: [
          {
            title: 'الدخل والمصروف بحسب الصندوق',
            columns: [
              { key: 'fund', label: 'الصندوق' },
              { key: 'opening', label: 'أول الفترة', numeric: true },
              { key: 'income', label: 'دخل', numeric: true },
              { key: 'expense', label: 'مصروف', numeric: true },
              { key: 'net', label: 'الصافي', numeric: true },
              { key: 'other', label: 'تحويلات وقروض وفروق', numeric: true },
              { key: 'closing', label: 'آخر الفترة', numeric: true },
            ],
            rows: r.funds.map((f) => ({ fund: fundCell(f.fundId, f.fundNameAr), ...summaryFigures(f) })),
            footer: {
              fund: 'الإجمالي',
              opening: money(r.total.opening),
              income: money(r.total.income),
              expense: money(r.total.expense),
              net: money(r.total.net),
              other: money(r.total.other),
              closing: money(r.total.closing),
            },
            empty: 'لا صناديق في نطاقك.',
          },
          summaryAccounts('البنك', accountsOf('Bank'), r.bankOpening, r.bankClosing),
          summaryAccounts('الخزائن', accountsOf('Cash'), r.cashOpening, r.cashClosing),
          ...(r.loans ? [summaryLoans(r.loans)] : []),
        ],
        notes: [
          `الأرصدة في نهاية يوم ${formatDateOnly(r.to)}، وأول الفترة هو الرصيد قبل يوم ${formatDateOnly(r.from)}. ورصيد كل حساب هنا هو نصيب الصناديق المعروضة منه.`,
          'التحويل بين الصناديق والقروض وفروق الجرد ليست دخلًا ولا مصروفًا، والمستند المعكوس خارج الدخل والمصروف هو وعكسه، حتى لو عُكس بعد الفترة.',
          'أول الفترة + الصافي + «تحويلات وقروض وفروق» = آخر الفترة. وفي هذا العمود أيضًا الأرصدة الافتتاحية، والمستند المعكوس وعكسه كلٌّ في يومه.',
          ...(r.loans ? ['المطلوب من القروض هو الأقساط المستحقة في الفترة، والمحصَّل هو كل ما حُصِّل فيها ولو عن قسط من فترة أخرى.'] : []),
        ],
      };
    },
  },
  {
    key: 'fund',
    group: 'الصناديق والحسابات',
    path: 'fund-statement',
    label: 'كشف الصندوق',
    description: 'رصيد أول الفترة والإيرادات والمصروفات والتحويلات وتسويات الفروق والعكس حتى رصيد آخر الفترة، مع حركة كل حساب — من الحركات المُرحّلة في صناديق نطاقك.',
    requires: ['fundId', 'from', 'to'],
    filters: [{ param: 'fundId', label: 'الصندوق', kind: 'fund', required: true, defaultValue: 'headerFund' }, FROM, TO],
    view: (data) => {
      const r = data as FundStatement;
      const lines: [string, number][] = [
        ['الرصيد الافتتاحي', r.opening],
        ['أرصدة افتتاحية لحسابات جديدة', r.newAccountOpenings],
        ['الإيرادات', r.income],
        ['المصروفات', r.expense],
        ['تحويلات واردة', r.transfersIn],
        ['تحويلات صادرة', r.transfersOut],
        ['منها بين الصناديق — وارد', r.interFundIn],
        ['منها بين الصناديق — صادر', r.interFundOut],
        ['تسويات الفروق (زيادة)', r.adjustmentsIn],
        ['تسويات الفروق (عجز)', r.adjustmentsOut],
        ['عكس وارد', r.reversalsIn],
        ['عكس صادر', r.reversalsOut],
        ['الرصيد الختامي', r.closing],
      ];
      return {
        metrics: [
          { label: 'الصندوق', value: r.fundNameAr, detail: `${enumLabel('fundKind', r.fundKind)} · ${period(r.from, r.to)}` },
          { label: 'رصيد أول الفترة', value: money(r.opening) },
          { label: 'رصيد آخر الفترة', value: money(r.closing) },
        ],
        tables: [
          {
            title: 'ملخص الصندوق',
            fixedOrder: true,
            columns: [
              { key: 'item', label: 'البند' },
              { key: 'amount', label: 'المبلغ', numeric: true },
            ],
            rows: lines.map(([item, value]) => ({ item, amount: money(value) })),
          },
          categoryTable('الإيرادات حسب البند', r.incomeByCategory),
          categoryTable('المصروفات حسب البند', r.expenseByCategory),
          { title: 'مال الصندوق في كل حساب', columns: MOVEMENT_COLUMNS, rows: movementRows(r.accounts), empty: 'لا مال للصندوق في أي حساب.' },
        ],
        notes: ['رصيد أول الفترة + الإيرادات − المصروفات + الوارد − الصادر ± تسويات الفروق ± العكس = رصيد آخر الفترة = مجموع السجل حتى التاريخ.'],
      };
    },
  },
  {
    key: 'account',
    group: 'الصناديق والحسابات',
    path: 'account-statement',
    label: 'كشف حساب',
    description: 'حركات حساب واحد في الفترة بالرصيد الجاري بعد كل حركة، ولمن المال في كل منها — من الحركات المُرحّلة.',
    requires: ['accountId', 'from', 'to'],
    filters: [{ param: 'accountId', label: 'الحساب', kind: 'account', required: true }, FROM, TO],
    paged: true,
    hasMetrics: true,
    maxPageSize: 200,
    // Not by another column: each row carries the balance after it.
    sortKeys: ['date'],
    totalCount: (data) => (data as AccountStatement).totalCount,
    view: (data) => {
      const r = data as AccountStatement;
      return {
        metrics: [
          { label: 'الحساب', value: `${r.nameAr} (${r.number})`, detail: `${enumLabel('accountType', r.type)} · ${period(r.from, r.to)}` },
          { label: 'رصيد أول الفترة', value: money(r.opening) },
          { label: 'رصيد آخر الفترة', value: money(r.closing) },
        ],
        tables: [
          {
            columns: [
              { key: 'name', label: 'الحركة' },
              { key: 'date', label: 'التاريخ' },
              { key: 'fund', label: 'الصندوق' },
              { key: 'category', label: 'البند' },
              { key: 'party', label: 'الطرف' },
              { key: 'reference', label: 'المرجع' },
              { key: 'debit', label: 'مدين', numeric: true },
              { key: 'credit', label: 'دائن', numeric: true },
              { key: 'running', label: 'الرصيد', numeric: true },
            ],
            rows: r.rows.map((x) => ({
              name: {
                text: enumLabel('ledgerEntryType', x.entryType),
                code: x.number,
                record: x.transactionId ? { kind: 'transaction', id: x.transactionId } : null,
              },
              date: formatDateOnly(x.date),
              fund: text(x.fundNameAr),
              category: text(x.categoryNameAr),
              party: text(x.counterpartyAr),
              reference: text(x.reference),
              debit: x.amount > 0 ? money(x.amount) : '',
              credit: x.amount < 0 ? money(-x.amount) : '',
              running: money(x.running),
            })),
            empty: 'لا حركات على الحساب في الفترة.',
          },
        ],
      };
    },
  },
  {
    key: 'balances',
    group: 'الصناديق والحسابات',
    path: 'balances',
    label: 'الأرصدة في تاريخ',
    description: 'ما لكل صندوق في كل حساب في تاريخ محدد — من الحركات المُرحّلة في صناديق نطاقك.',
    requires: [],
    filters: [{ param: 'asOf', label: 'في تاريخ', kind: 'date', defaultValue: 'today' }, FUND_OPTIONAL],
    view: (data) => {
      const r = data as BalancesReport;
      return {
        metrics: [
          { label: 'النقدية', value: money(r.cashTotal), detail: `في ${formatDateOnly(r.asOf)}` },
          { label: 'البنوك', value: money(r.bankTotal) },
          { label: 'الإجمالي', value: money(r.total) },
        ],
        tables: r.funds.map((f) => ({
          title: `${f.fundNameAr} — نقدية ${money(f.cash)} · بنوك ${money(f.bank)}`,
          columns: [
            { key: 'name', label: 'الحساب' },
            { key: 'type', label: 'النوع' },
            { key: 'active', label: 'الحالة' },
            { key: 'balance', label: 'الرصيد', numeric: true },
          ],
          rows: f.accounts.map((a) => ({
            name: accountCell(a),
            type: enumLabel('accountType', a.type),
            active: pill(activePill(a.isActive)),
            balance: amount(a.balance),
          })),
          footer: { name: 'الإجمالي', balance: money(f.total) },
          empty: 'لا حسابات.',
        })),
      };
    },
  },
  {
    key: 'cash',
    group: 'الصناديق والحسابات',
    path: 'cash-movement',
    label: 'حركة النقدية',
    description: 'حركة الخزائن النقدية في الفترة: رصيد أول الفترة والوارد والصادر ورصيد آخرها — من الحركات المُرحّلة في صناديق نطاقك.',
    requires: ['from', 'to'],
    filters: [FROM, TO, FUND_OPTIONAL],
    view: (data) => movementView(data as MovementReport),
  },
  {
    key: 'bank',
    group: 'الصناديق والحسابات',
    path: 'bank-movement',
    label: 'حركة البنوك',
    description: 'حركة الحسابات البنكية في الفترة: رصيد أول الفترة والوارد والصادر ورصيد آخرها — من الحركات المُرحّلة في صناديق نطاقك.',
    requires: ['from', 'to'],
    filters: [FROM, TO, FUND_OPTIONAL],
    view: (data) => movementView(data as MovementReport),
  },
  {
    key: 'ie',
    group: 'الإيرادات والمصروفات',
    path: 'income-expense',
    label: 'الإيرادات والمصروفات',
    description: 'الإيرادات والمصروفات المُرحّلة حسب البند والشهر، وما عُكس منها — من الحركات المُرحّلة في صناديق نطاقك.',
    requires: ['from', 'to'],
    filters: [
      FROM,
      TO,
      FUND_OPTIONAL,
      { param: 'accountId', label: 'الحساب', kind: 'account' },
      { param: 'categoryId', label: 'البند', kind: 'category' },
    ],
    view: (data) => {
      const r = data as IncomeExpenseReport;
      return {
        metrics: [
          { label: 'الإيرادات', value: money(r.income), detail: `المعكوس منها ${money(r.reversedIncome)}` },
          { label: 'المصروفات', value: money(r.expense), detail: `المعكوس منها ${money(r.reversedExpense)}` },
          { label: 'الصافي', value: money(Math.round((r.income - r.expense) * 100) / 100), detail: period(r.from, r.to) },
        ],
        tables: [
          {
            title: 'حسب البند والشهر',
            columns: [
              { key: 'month', label: 'الشهر' },
              { key: 'direction', label: 'النوع' },
              { key: 'category', label: 'البند' },
              { key: 'amount', label: 'المبلغ', numeric: true },
              { key: 'reversed', label: 'المعكوس', numeric: true },
            ],
            rows: r.rows.map((x) => ({
              month: x.month,
              direction: enumLabel('categoryDirection', x.direction),
              category: text(x.categoryNameAr),
              amount: amount(x.amount),
              reversed: amount(x.reversed),
            })),
            empty: 'لا إيرادات ولا مصروفات في الفترة.',
          },
          groupTable('حسب الصندوق', 'الصندوق', 'fund', r.byFund),
          groupTable('حسب الحساب', 'الحساب', 'account', r.byAccount),
        ],
        notes: ['التحويلات بين الحسابات والصناديق وتسويات الفروق لا تظهر هنا — ليست إيرادًا ولا مصروفًا.'],
      };
    },
  },
  {
    key: 'kitchen',
    group: 'الإيرادات والمصروفات',
    path: 'kitchen',
    label: 'تقرير صندوق الإنتاج',
    description: 'تمويل صندوق واحد ومصروفاته حسب البند، والمسودات الآلية المفتوحة — صندوق المطبخ إن لم تختر صندوقًا، من الحركات المُرحّلة في صناديق نطاقك.',
    allStates: true,
    requires: ['from', 'to'],
    filters: [FROM, TO, FUND_OPTIONAL],
    view: (data) => {
      const r = data as KitchenFinanceReport;
      return {
        metrics: [
          { label: 'رصيد الصندوق', value: money(r.balance), detail: `حتى ${formatDateOnly(r.to)}` },
          { label: 'تمويل وارد من صناديق أخرى', value: money(r.fundingReceived), detail: period(r.from, r.to) },
          { label: 'مصروفات الصندوق', value: money(r.expense), detail: 'في الفترة (إجمالي)' },
          // API RV5 (FIN-F4): reversals beside the gross figures, never netted into them.
          { label: 'مصروفات معكوسة', value: money(r.expenseReversed ?? 0), detail: `الصافي ${money(r.expense - (r.expenseReversed ?? 0))}` },
          { label: 'تمويل معكوس', value: money(r.fundingReversed ?? 0), detail: `الصافي ${money(r.fundingReceived - (r.fundingReversed ?? 0))}` },
          { label: 'مسودات آلية مفتوحة', value: number(r.openAutoDrafts), detail: money(r.openAutoDraftsAmount) },
          { label: 'تحتاج مراجعة', value: number(r.needsReview) },
        ],
        tables: [
          categoryTable('المصروفات حسب البند', r.expenseByCategory),
        ],
      };
    },
  },
  {
    key: 'register',
    group: 'الصناديق والحسابات',
    path: 'register',
    label: 'سجل المستندات',
    description: 'كل مستند بأي حالة، ومن أنشأه وأرسله ورحّله أو رفضه أو ألغاه ومتى.',
    allStates: true,
    requires: [],
    filters: [
      { param: 'from', label: 'من تاريخ', kind: 'date', defaultValue: 'monthStart' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date', defaultValue: 'today' },
      { param: 'type', label: 'النوع', kind: 'transactionType' },
      { param: 'status', label: 'الحالة', kind: 'transactionStatus' },
      { param: 'source', label: 'المصدر', kind: 'transactionSource' },
      FUND_OPTIONAL,
      { param: 'accountId', label: 'الحساب', kind: 'account' },
      { param: 'categoryId', label: 'البند', kind: 'category' },
    ],
    paged: true,
    hasMetrics: true,
    maxPageSize: 200,
    // The five person columns sort by their time: the names are not in the finance database.
    // The server does not sort by the source (it refuses the key).
    sortKeys: REGISTER_COLUMNS.map((c) => c.key).filter((key) => key !== 'source'),
    totalCount: (data) => (data as RegisterPage).totalCount,
    view: (data) => {
      const r = data as RegisterPage;
      const who = (name: string | null, at: string | null) => (name || at ? `${text(name)}${at ? ` · ${formatInstantCairo(at)}` : ''}` : '—');
      return {
        metrics: [{ label: 'المستندات', value: number(r.totalCount) }],
        tables: [
          {
            columns: REGISTER_COLUMNS,
            rows: r.rows.map((x) => ({
              name: { text: enumLabel('transactionType', x.type), code: x.number, record: { kind: 'transaction', id: x.id } },
              status: pill(statusPill(x.status)),
              date: formatDateOnly(x.date),
              amount: money(x.amount),
              fund: x.fundNameAr,
              account: text(x.accountNameAr),
              category: text(x.categoryNameAr),
              system: yesNo(x.isSystemGenerated),
              review: yesNo(x.needsReview),
              source: enumLabel('transactionSource', x.source),
              created: x.createdByAr ? who(x.createdByAr, x.createdAtUtc) : `النظام · ${formatInstantCairo(x.createdAtUtc)}`,
              submitted: who(x.submittedByAr, x.submittedAtUtc),
              approved: who(x.approvedByAr, x.approvedAtUtc),
              rejected: who(x.rejectedByAr, x.rejectedAtUtc),
              cancelled: who(x.cancelledByAr, x.cancelledAtUtc),
            })),
            empty: 'لا مستندات مطابقة.',
          },
        ],
      };
    },
  },
  // ─── R2W8: Finance rev. 2 ───────────────────────────────────────────────────────────────────────────────────────
  {
    // D-15 «ما نملكه وما علينا»: `GET /reports/position?asOf` (Reports.View; CSV with Reports.Export). No `fundId` (C4):
    // the rows are the caller's funds, the header fund's row is marked, the total is the API's.
    key: 'position',
    group: 'الصناديق والحسابات',
    path: 'position',
    label: 'ما نملكه وما علينا',
    description: 'النقدية والقروض لدى المستفيدين والمستحقات لنا وعلينا، لكل صندوق في تاريخ — من الحركات المُرحّلة في صناديق نطاقك.',
    requires: [],
    filters: [{ param: 'asOf', label: 'في تاريخ', kind: 'date', defaultValue: 'today' }],
    view: (data, context) => {
      const r = data as PositionReport;
      return {
        metrics: [
          { label: 'النقدية', value: money(r.cash) },
          {
            label: 'القروض لدى المستفيدين',
            value: money(r.loans),
            detail: `منها قروض قائمة عند البدء ${money(r.openingLoans)}`,
          },
          { label: 'مستحقات لنا', value: money(r.owedToUs) },
          { label: 'مستحقات علينا', value: money(r.weOwe) },
          { label: 'الصافي', value: money(r.net), detail: `في ${formatDateOnly(r.asOf)}` },
        ],
        tables: [
          {
            columns: [
              { key: 'fund', label: 'الصندوق' },
              { key: 'cash', label: 'النقدية', numeric: true },
              { key: 'loans', label: 'القروض', numeric: true },
              { key: 'openingLoans', label: 'منها قروض قائمة عند البدء', numeric: true },
              { key: 'owedToUs', label: 'لنا', numeric: true },
              { key: 'weOwe', label: 'علينا', numeric: true },
              { key: 'net', label: 'الصافي', numeric: true },
            ],
            rows: r.funds.map((f) => ({
              fund: fundCell(f.fundId, f.fundId === context?.headerFundId ? `${f.fundNameAr} ◀ صندوق رأس الصفحة` : f.fundNameAr),
              cash: amount(f.cash),
              loans: amount(f.loans),
              openingLoans: amount(f.openingLoans),
              owedToUs: amount(f.owedToUs),
              weOwe: amount(f.weOwe),
              net: amount(f.net),
            })),
            footer: {
              fund: 'الإجمالي',
              cash: money(r.cash),
              loans: money(r.loans),
              openingLoans: money(r.openingLoans),
              owedToUs: money(r.owedToUs),
              weOwe: money(r.weOwe),
              net: money(r.net),
            },
            empty: 'لا صناديق في نطاقك.',
          },
        ],
        notes: [
          'الصافي = النقدية + القروض + مستحقات لنا − مستحقات علينا. كل بند حتى تاريخه، ويُحسب حتى تاريخ عكسه إن عُكس.',
          '«منها قروض قائمة عند البدء» جزء من القروض (لا يُضاف مرة أخرى): ما بقي على القروض التي بدأت قبل النظام.',
        ],
      };
    },
  },
  {
    // «صندوق القرض الحسن»: `GET /api/finance/loans/fund-summary?from&to` (Loans.View — listed only with it; no CSV). The
    // same figures as the loan dashboard's «صندوق القرض» tab; «مصروفات أخرى من صندوق القرض» on its own line (R10).
    key: 'loan-fund',
    group: 'القرض الحسن',
    path: '/api/finance/loans/fund-summary',
    permission: 'Finance.Loans.View',
    noCsv: true,
    label: 'صندوق القرض الحسن',
    description: 'رصيد أول المدة + التبرعات + التحصيلات − الصرف ± الباقي = رصيد آخر المدة، ثم ما لدى المستفيدين والمنح والإعفاءات والمتبرعون.',
    requires: ['from', 'to'],
    filters: [FROM, TO],
    view: (data) => {
      const s = data as LoanFundSummary;
      const line = (label: string, value: number) => ({ item: label, amount: money(value) });
      return {
        metrics: [
          { label: 'رصيد أول المدة', value: money(s.openingCash), detail: period(s.from, s.to) },
          { label: 'رصيد آخر المدة', value: money(s.closingCash) },
          { label: 'لدى المستفيدين (متبقٍ)', value: money(s.outstandingWithBorrowers) },
        ],
        tables: [
          {
            title: 'حركة النقدية',
            fixedOrder: true,
            columns: [
              { key: 'item', label: 'البند' },
              { key: 'amount', label: 'المبلغ', numeric: true },
            ],
            rows: [
              line('رصيد أول المدة', s.openingCash),
              line('+ تبرعات للصندوق', s.donations),
              line('+ تحصيلات الأقساط', s.collections),
              line('− صرف القروض', s.payouts),
              line('+ إيرادات أخرى', s.otherIncome),
              line('− مصروفات أخرى من صندوق القرض', s.otherExpenses),
              line('± تحويلات وتسويات الفروق', s.transfersAndAdjustments),
              line('± عكس مستندات', s.reversals),
            ],
            footer: { item: 'رصيد آخر المدة', amount: money(s.closingCash) },
          },
          {
            title: 'خارج النقدية',
            fixedOrder: true,
            columns: [
              { key: 'item', label: 'البند' },
              { key: 'amount', label: 'المبلغ', numeric: true },
            ],
            rows: [
              line('لدى المستفيدين (متبقٍ)', s.outstandingWithBorrowers),
              line('منها قروض قائمة عند البدء', s.openingLoans),
              line('منح (خصومات القروض)', s.grants),
              line('إعفاءات', s.writeOffs),
            ],
          },
          {
            title: 'المتبرعون للصندوق',
            columns: [
              { key: 'name', label: 'المتبرع' },
              { key: 'amount', label: 'المبلغ', numeric: true },
              { key: 'count', label: 'عدد التبرعات', numeric: true },
            ],
            rows: s.donors.map((d) => ({
              name: { text: d.name, record: d.supplierId ? { kind: 'supplier', id: d.supplierId } : null },
              amount: amount(d.amount),
              count: { text: number(d.count), sort: d.count },
            })),
            empty: 'لا تبرعات في الفترة.',
          },
        ],
      };
    },
  },
  // ─── PTY P6: the party reports (`/api/finance/reports/{party-balances,family-received,association-money}`) ───────
  {
    key: 'party-balances',
    group: 'الكفلاء والمستفيدون',
    path: 'party-balances',
    label: 'أرصدة الكفلاء',
    description: 'رصيد كل جيب لكل كفيل (أو أسرة، أو الجمعية) في تاريخ — من الحركات المُرحّلة في صناديق نطاقك.',
    requires: [],
    filters: [
      { param: 'asOf', label: 'في تاريخ', kind: 'date', defaultValue: 'today' },
      { param: 'type', label: 'نوع الطرف', kind: 'partyType' },
      FUND_OPTIONAL,
    ],
    view: (data) => {
      const r = data as PartyBalancesReport;
      return {
        metrics: [
          { label: 'الإجمالي', value: money(r.total), detail: `في ${formatDateOnly(r.asOf)}` },
          { label: 'عدد الجيوب', value: number(r.lines.length) },
        ],
        tables: [
          {
            columns: [
              { key: 'name', label: 'الاسم' },
              { key: 'fund', label: 'الصندوق' },
              { key: 'pocket', label: 'الجيب' },
              { key: 'balance', label: 'الرصيد', numeric: true },
            ],
            rows: r.lines.map((l) => ({
              name: { text: l.nameAr, code: l.number, record: { kind: 'partyAccount', id: l.accountId } },
              fund: l.fundNameAr,
              pocket: l.sponsorshipNumber ?? 'رصيد حر',
              balance: amount(l.balance),
            })),
            footer: { name: 'الإجمالي', balance: money(r.total) },
            empty: 'لا أرصدة في هذا التاريخ.',
          },
        ],
      };
    },
  },
  {
    key: 'family-received',
    group: 'الكفلاء والمستفيدون',
    path: 'family-received',
    label: 'ما صُرف للأسر',
    description: 'ما استلمته كل أسرة في الفترة، حسب الكفالة والجهة التي دفعت (كفيل أو الجمعية).',
    requires: ['from', 'to'],
    filters: [
      { param: 'from', label: 'من', kind: 'date', required: true, defaultValue: 'monthStart' },
      { param: 'to', label: 'إلى', kind: 'date', required: true, defaultValue: 'today' },
    ],
    view: (data) => {
      const r = data as FamilyReceivedReport;
      return {
        metrics: [
          { label: 'الإجمالي', value: money(r.total), detail: `${formatDateOnly(r.from)} — ${formatDateOnly(r.to)}` },
          { label: 'عدد الأسر', value: number(new Set(r.lines.map((l) => l.familyId)).size) },
        ],
        tables: [
          {
            columns: [
              { key: 'family', label: 'الأسرة' },
              { key: 'sponsorship', label: 'الكفالة' },
              { key: 'payer', label: 'الدافع' },
              { key: 'amount', label: 'المبلغ', numeric: true },
            ],
            rows: r.lines.map((l) => ({
              family: { text: l.familyNameAr, code: l.familyNumber },
              sponsorship: l.sponsorshipNumber ?? '—',
              payer: l.payerNameAr,
              amount: amount(l.amount),
            })),
            footer: { family: 'الإجمالي', amount: money(r.total) },
            empty: 'لم تستلم أي أسرة شيئًا في الفترة.',
          },
        ],
      };
    },
  },
  {
    key: 'association-money',
    group: 'الكفلاء والمستفيدون',
    path: 'association-money',
    label: 'أموال الجمعية',
    description: 'أموال الجمعية في كل صندوق من صناديق نطاقك في تاريخ — ما ليس لكفيل بعينه.',
    requires: [],
    filters: [{ param: 'asOf', label: 'في تاريخ', kind: 'date', defaultValue: 'today' }],
    view: (data) => {
      const r = data as AssociationMoneyReport;
      return {
        metrics: [{ label: 'الإجمالي', value: money(r.total), detail: `في ${formatDateOnly(r.asOf)}` }],
        tables: [
          {
            columns: [
              { key: 'fund', label: 'الصندوق' },
              { key: 'kind', label: 'النوع' },
              { key: 'balance', label: 'أموال الجمعية', numeric: true },
            ],
            rows: r.lines.map((l) => ({
              fund: fundCell(l.fundId, l.fundNameAr),
              kind: enumLabel('fundKind', l.fundKind),
              balance: amount(l.balance),
            })),
            footer: { fund: 'الإجمالي', balance: money(r.total) },
            empty: 'لا صناديق في نطاقك.',
          },
        ],
      };
    },
  },
];

export function findFinanceReport(key: string | null | undefined): FinanceReportDef {
  return FINANCE_REPORTS.find((r) => r.key === key) ?? FINANCE_REPORTS[0];
}
