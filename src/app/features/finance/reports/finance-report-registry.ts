import { formatDateOnly, formatInstantCairo, formatMonth, isolate } from '@core/date/date';
import { money, number } from '@core/format/format';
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
  KitchenAmount,
  KitchenFinanceReport,
  MovementReport,
  OverdueAgingReport,
  MonthlySponsorshipReport,
  MonthlySponsorshipRow,
  RegisterPage,
  SponsorsDueReport,
  SponsorshipPaidOutReport,
  SponsorshipReport,
  SponsorshipReportRow,
} from '@data/finance/models/finance-report.model';
import type { SponsorDueRow } from '@data/finance/models/sponsorship.model';
import { enumLabel } from '@util/enum-labels';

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
  | 'kitchen'
  | 'season'
  | 'transactionType'
  | 'transactionStatus'
  | 'sponsorshipStatus'
  | 'groupBy'
  | 'sponsor'
  | 'beneficiary'
  // BS-W5b: R-S2's month (`yyyy-MM`) and «من عليه مستحقات فقط» (onlyWithDue).
  | 'month'
  | 'dueOnly';

/** A default the page fills in when the query string has no value: this month's first day, today, the header fund. */
export type FinanceReportDefault = 'monthStart' | 'today' | 'headerFund' | 'sponsorship' | 'yearStart' | 'currentMonth' | 'true';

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

export interface FinanceReportTable {
  readonly title?: string;
  readonly columns: readonly FinanceReportColumn[];
  readonly rows: readonly Readonly<Record<string, string>>[];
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
  /** UIA-R [W5]: the params the report does not run without — static, so the catalog reads it with no screen loaded;
   * equals the filters marked `required` (checked in `finance-report-registry.spec.ts`). */
  readonly requires: readonly string[];
  /** UIA-R: «طباعة» is offered (default true). */
  readonly printable?: boolean;
  readonly filters: readonly FinanceReportFilterDef[];
  /** `page`/`size` paging (account statement, register): ≤ 200 on screen, one ≤ 5000 page for the CSV. */
  readonly paged?: boolean;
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

export const DEFAULT_PAGING: FinanceReportPaging = { base: 1, size: 'size' };
/** BS-A9 (K2): R-S2, R-S3, R-S4 — `page` 0-based, `pageSize`, `X-Total-Count`. */
export const SPONSOR_REPORT_PAGING: FinanceReportPaging = { base: 0, size: 'pageSize' };

/** The query parameters of one page (`page` is the 1-based page the URL shows). */
export function pageParams(def: Pick<FinanceReportDef, 'pageParam'>, page: number, size: number): Record<string, number> {
  const p = def.pageParam ?? DEFAULT_PAGING;
  return { page: p.base === 0 ? page - 1 : page, [p.size]: size };
}

// ─── shared pieces ─────────────────────────────────────────────────────────────────────────────────────────────────────
const period = (from: string, to: string) => `من ${formatDateOnly(from)} إلى ${formatDateOnly(to)}`;
const yesNo = (value: boolean) => (value ? 'نعم' : '—');
const text = (value: string | null | undefined) => (value && value.trim() ? value : '—');

const FROM: FinanceReportFilterDef = { param: 'from', label: 'من تاريخ', kind: 'date', required: true, defaultValue: 'monthStart' };
const TO: FinanceReportFilterDef = { param: 'to', label: 'إلى تاريخ', kind: 'date', required: true, defaultValue: 'today' };
const FUND_OPTIONAL: FinanceReportFilterDef = { param: 'fundId', label: 'الصندوق', kind: 'fund', defaultValue: 'headerFund' };

/** The aging buckets the API sends (`1-30` / `31-60` / `61-90` / `90+`), in Arabic. */
export const AGING_BUCKET_LABELS: Readonly<Record<string, string>> = {
  '1-30': 'من يوم إلى 30 يومًا',
  '31-60': 'من 31 إلى 60 يومًا',
  '61-90': 'من 61 إلى 90 يومًا',
  '90+': 'أكثر من 90 يومًا',
};
export const GROUP_BY_OPTIONS: readonly { readonly value: string; readonly label: string }[] = [
  { value: 'sponsorship', label: 'لكل كفالة' },
  { value: 'sponsor', label: 'لكل كافل' },
  { value: 'beneficiary', label: 'لكل مستفيد' },
];

const MOVEMENT_COLUMNS: readonly FinanceReportColumn[] = [
  { key: 'number', label: 'الحساب' },
  { key: 'name', label: 'الاسم' },
  { key: 'type', label: 'النوع' },
  { key: 'opening', label: 'رصيد أول الفترة', numeric: true },
  { key: 'in', label: 'وارد', numeric: true },
  { key: 'out', label: 'صادر', numeric: true },
  { key: 'closing', label: 'رصيد آخر الفترة', numeric: true },
];
function movementRows(accounts: readonly AccountMovement[]): Record<string, string>[] {
  return accounts.map((a) => ({
    number: a.number,
    name: a.nameAr,
    type: enumLabel('accountType', a.type),
    opening: money(a.opening),
    in: money(a.in),
    out: money(a.out),
    closing: money(a.closing),
  }));
}

function categoryTable(title: string, rows: readonly CategoryAmount[]): FinanceReportTable {
  return {
    title,
    columns: [
      { key: 'category', label: 'البند' },
      { key: 'amount', label: 'المبلغ', numeric: true },
    ],
    rows: rows.map((c) => ({ category: text(c.categoryNameAr), amount: money(c.amount) })),
    empty: 'لا مبالغ في الفترة.',
  };
}

function kitchenAmountTable(title: string, head: string, rows: readonly KitchenAmount[]): FinanceReportTable {
  return {
    title,
    columns: [
      { key: 'name', label: head },
      { key: 'amount', label: 'المصروف', numeric: true },
    ],
    rows: rows.map((k) => ({ name: k.nameAr ?? 'غير محدد', amount: money(k.amount) })),
    empty: 'لا مصروفات في الفترة.',
  };
}

function groupTable(title: string, head: string, rows: readonly IncomeExpenseGroup[]): FinanceReportTable {
  return {
    title,
    columns: [
      { key: 'name', label: head },
      { key: 'income', label: 'الإيرادات', numeric: true },
      { key: 'expense', label: 'المصروفات', numeric: true },
    ],
    rows: rows.map((g) => ({ name: g.nameAr, income: money(g.income), expense: money(g.expense) })),
    empty: 'لا حركات في الفترة.',
  };
}

function sponsorshipRow(r: SponsorshipReportRow): Record<string, string> {
  return {
    name: r.nameAr,
    count: number(r.sponsorships),
    expected: money(r.expected),
    due: money(r.dueToDate),
    received: money(r.received),
    remaining: money(r.remaining),
    overdue: money(r.overdue),
    overdueCount: number(r.overdueCount),
    rate: `${number(r.collectionRate)}٪`,
    // BS-A8 L6: groupBy=sponsorship rows carry their term (omitted for the other groupings and the total row).
    start: r.startDate ? formatDateOnly(r.startDate) : '',
    end: r.startDate ? (r.endDate ? formatDateOnly(r.endDate) : '—') : '',
    open: r.isOpenEnded === undefined ? '' : r.isOpenEnded ? 'نعم' : 'لا',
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
        footer: { number: 'الإجمالي', opening: money(r.opening), in: money(r.in), out: money(r.out), closing: money(r.closing) },
        empty: 'لا حسابات من هذا النوع في النطاق.',
      },
    ],
  };
}

// ─── BS-A9: the sponsorship reports' shared pieces ─────────────────────────────────────────────────────────────────────
const MONTHLY_COLUMNS: readonly FinanceReportColumn[] = [
  { key: 'month', label: 'الشهر' },
  { key: 'required', label: 'المطلوب', numeric: true },
  { key: 'collected', label: 'المحصّل عن الشهر', numeric: true },
  { key: 'remaining', label: 'المتبقي', numeric: true },
  { key: 'unpaid', label: 'غير المسدد حتى اليوم', numeric: true },
  { key: 'paidOut', label: 'المصروف للمستفيدين', numeric: true },
  { key: 'cash', label: 'المقبوض فعليًا في الشهر', numeric: true },
];
function monthlyRow(m: MonthlySponsorshipRow, label: string): Record<string, string> {
  return {
    month: label,
    required: money(m.required),
    collected: money(m.collectedForMonth),
    remaining: money(m.remaining),
    unpaid: money(m.unpaidNow),
    paidOut: money(m.paidOut),
    cash: money(m.cashReceived),
  };
}

/** The dashboard's sponsor columns (D6) plus R-S2's e-mail. */
const SPONSOR_DUE_COLUMNS: readonly FinanceReportColumn[] = [
  { key: 'name', label: 'الكفيل' },
  { key: 'phone', label: 'الهاتف', numeric: true },
  { key: 'email', label: 'البريد' },
  { key: 'count', label: 'الكفالات', numeric: true },
  { key: 'required', label: 'المطلوب هذا الشهر', numeric: true },
  { key: 'paid', label: 'المدفوع', numeric: true },
  { key: 'remaining', label: 'المتبقي', numeric: true },
  { key: 'late', label: 'متأخر سابق', numeric: true },
  { key: 'total', label: 'إجمالي المستحق', numeric: true },
  { key: 'advance', label: 'مدفوع مقدمًا', numeric: true },
  { key: 'last', label: 'آخر دفعة' },
];
/** FIX-S1: «شهرية» / «سجل قديم» from the row's appended `model` (2 = Monthly). */
function modelLabel(model: number | undefined): string {
  return enumLabel('sponsorshipModel', model === 2 ? 'Monthly' : 'Legacy');
}

export function sponsorDueRow(x: SponsorDueRow): Record<string, string> {
  return {
    name: x.sponsorNameAr,
    phone: x.phone ? isolate(x.phone) : '—',
    email: x.email ? isolate(x.email) : '—',
    count: number(x.sponsorships),
    required: money(x.requiredThisMonth),
    paid: money(x.paidThisMonth),
    remaining: money(x.remainingThisMonth),
    late: money(x.lateEarlierMonths),
    total: money(x.totalDue),
    advance: money(x.advance),
    last: x.lastPaymentDate ? formatDateOnly(x.lastPaymentDate) : '—',
  };
}

// ─── the reports ───────────────────────────────────────────────────────────────────────────────────────────────────
export const FINANCE_REPORTS: readonly FinanceReportDef[] = [
  {
    key: 'fund',
    path: 'fund-statement',
    label: 'كشف الصندوق',
    description: 'رصيد أول الفترة والإيرادات والمصروفات والتحويلات والتسويات والعكس حتى رصيد آخر الفترة، مع حركة كل حساب — من الحركات المعتمدة في صناديق نطاقك.',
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
        ['تسويات بالزيادة', r.adjustmentsIn],
        ['تسويات بالعجز', r.adjustmentsOut],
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
            columns: [
              { key: 'item', label: 'البند' },
              { key: 'amount', label: 'المبلغ', numeric: true },
            ],
            rows: lines.map(([item, amount]) => ({ item, amount: money(amount) })),
          },
          categoryTable('الإيرادات حسب البند', r.incomeByCategory),
          categoryTable('المصروفات حسب البند', r.expenseByCategory),
          { title: 'حركة الحسابات', columns: MOVEMENT_COLUMNS, rows: movementRows(r.accounts), empty: 'لا حسابات في الصندوق.' },
        ],
        notes: ['رصيد أول الفترة + الإيرادات − المصروفات + الوارد − الصادر ± التسويات ± العكس = رصيد آخر الفترة = مجموع السجل حتى التاريخ.'],
      };
    },
  },
  {
    key: 'account',
    path: 'account-statement',
    label: 'كشف حساب',
    description: 'حركات حساب واحد في الفترة بالرصيد الجاري بعد كل حركة — من الحركات المعتمدة في صناديق نطاقك.',
    requires: ['accountId', 'from', 'to'],
    filters: [{ param: 'accountId', label: 'الحساب', kind: 'account', required: true }, FROM, TO],
    paged: true,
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
              { key: 'date', label: 'التاريخ' },
              { key: 'number', label: 'المستند' },
              { key: 'type', label: 'النوع' },
              { key: 'category', label: 'البند' },
              { key: 'party', label: 'الطرف' },
              { key: 'reference', label: 'المرجع' },
              { key: 'debit', label: 'مدين', numeric: true },
              { key: 'credit', label: 'دائن', numeric: true },
              { key: 'running', label: 'الرصيد', numeric: true },
            ],
            rows: r.rows.map((x) => ({
              date: formatDateOnly(x.date),
              number: text(x.number),
              type: enumLabel('ledgerEntryType', x.entryType),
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
    path: 'balances',
    label: 'الأرصدة في تاريخ',
    description: 'رصيد كل حساب في تاريخ محدد، مجمّعًا حسب الصندوق والنوع — من الحركات المعتمدة في صناديق نطاقك.',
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
            { key: 'number', label: 'الحساب' },
            { key: 'name', label: 'الاسم' },
            { key: 'type', label: 'النوع' },
            { key: 'active', label: 'الحالة' },
            { key: 'balance', label: 'الرصيد', numeric: true },
          ],
          rows: f.accounts.map((a) => ({
            number: a.number,
            name: a.nameAr,
            type: enumLabel('accountType', a.type),
            active: a.isActive ? 'نشط' : 'معطّل',
            balance: money(a.balance),
          })),
          footer: { number: 'الإجمالي', balance: money(f.total) },
          empty: 'لا حسابات.',
        })),
      };
    },
  },
  {
    key: 'cash',
    path: 'cash-movement',
    label: 'حركة النقدية',
    description: 'حركة الخزائن النقدية في الفترة: رصيد أول الفترة والوارد والصادر ورصيد آخرها — من الحركات المعتمدة في صناديق نطاقك.',
    requires: ['from', 'to'],
    filters: [FROM, TO, FUND_OPTIONAL],
    view: (data) => movementView(data as MovementReport),
  },
  {
    key: 'bank',
    path: 'bank-movement',
    label: 'حركة البنوك',
    description: 'حركة الحسابات البنكية في الفترة: رصيد أول الفترة والوارد والصادر ورصيد آخرها — من الحركات المعتمدة في صناديق نطاقك.',
    requires: ['from', 'to'],
    filters: [FROM, TO, FUND_OPTIONAL],
    view: (data) => movementView(data as MovementReport),
  },
  {
    key: 'ie',
    path: 'income-expense',
    label: 'الإيرادات والمصروفات',
    description: 'الإيرادات والمصروفات المعتمدة حسب البند والشهر، وما عُكس منها — من الحركات المعتمدة في صناديق نطاقك.',
    requires: ['from', 'to'],
    filters: [
      FROM,
      TO,
      FUND_OPTIONAL,
      { param: 'accountId', label: 'الحساب', kind: 'account' },
      { param: 'categoryId', label: 'البند', kind: 'category' },
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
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
              amount: money(x.amount),
              reversed: money(x.reversed),
            })),
            empty: 'لا إيرادات ولا مصروفات في الفترة.',
          },
          groupTable('حسب الصندوق', 'الصندوق', r.byFund),
          groupTable('حسب الحساب', 'الحساب', r.byAccount),
        ],
        notes: ['التحويلات بين الحسابات والصناديق والتسويات لا تظهر هنا — ليست إيرادًا ولا مصروفًا.'],
      };
    },
  },
  {
    key: 'kitchen',
    path: 'kitchen',
    label: 'تقرير المطبخ المالي',
    description: 'تمويل صندوق المطبخ ومصروفاته حسب البند والمطبخ والموسم، والمسودات الآلية المفتوحة — من الحركات المعتمدة في صناديق نطاقك.',
    requires: ['from', 'to'],
    filters: [FROM, TO, { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' }, { param: 'seasonId', label: 'الموسم', kind: 'season' }],
    view: (data) => {
      const r = data as KitchenFinanceReport;
      return {
        metrics: [
          { label: 'رصيد صندوق المطبخ', value: money(r.balance), detail: `حتى ${formatDateOnly(r.to)}` },
          { label: 'تمويل وارد من صناديق أخرى', value: money(r.fundingReceived), detail: period(r.from, r.to) },
          { label: 'مصروفات المطبخ', value: money(r.expense), detail: 'في الفترة (إجمالي)' },
          // API RV5 (FIN-F4): reversals beside the gross figures, never netted into them.
          { label: 'مصروفات معكوسة', value: money(r.expenseReversed ?? 0), detail: `الصافي ${money(r.expense - (r.expenseReversed ?? 0))}` },
          { label: 'تمويل معكوس', value: money(r.fundingReversed ?? 0), detail: `الصافي ${money(r.fundingReceived - (r.fundingReversed ?? 0))}` },
          { label: 'مسودات آلية مفتوحة', value: number(r.openAutoDrafts), detail: money(r.openAutoDraftsAmount) },
          { label: 'تحتاج مراجعة', value: number(r.needsReview) },
        ],
        tables: [
          categoryTable('المصروفات حسب البند', r.expenseByCategory),
          kitchenAmountTable('المصروفات حسب المطبخ', 'المطبخ', r.byKitchen),
          kitchenAmountTable('المصروفات حسب الموسم', 'الموسم', r.bySeason),
        ],
      };
    },
  },
  {
    key: 'spn',
    path: 'sponsorships',
    label: 'تقرير الكفالات',
    description: 'المتوقع والمستحق والمحصَّل والمتبقي والمتأخر ونسبة التحصيل — لكل كفالة أو كافل أو مستفيد.',
    requires: [],
    filters: [
      { param: 'groupBy', label: 'التجميع', kind: 'groupBy', defaultValue: 'sponsorship' },
      { param: 'status', label: 'حالة الكفالة', kind: 'sponsorshipStatus' },
      { param: 'sponsorId', label: 'الكافل', kind: 'sponsor' },
      { param: 'familyId', label: 'المستفيد', kind: 'beneficiary' },
    ],
    view: (data) => {
      const r = data as SponsorshipReport;
      const head = r.groupBy === 'sponsor' ? 'الكافل' : r.groupBy === 'beneficiary' ? 'المستفيد' : 'الكفالة';
      return {
        metrics: [
          { label: 'المحصَّل', value: money(r.total.received), detail: `من ${money(r.total.dueToDate)} مستحق حتى اليوم` },
          { label: 'المتأخر', value: money(r.total.overdue), detail: `${number(r.total.overdueCount)} قسط` },
          { label: 'نسبة التحصيل', value: `${number(r.total.collectionRate)}٪`, detail: `${number(r.total.sponsorships)} كفالة` },
        ],
        tables: [
          {
            columns: [
              { key: 'name', label: head },
              { key: 'count', label: 'الكفالات', numeric: true },
              { key: 'expected', label: 'المتوقع', numeric: true },
              { key: 'due', label: 'المستحق حتى اليوم', numeric: true },
              { key: 'received', label: 'المحصَّل', numeric: true },
              { key: 'remaining', label: 'المتبقي', numeric: true },
              { key: 'overdue', label: 'المتأخر', numeric: true },
              { key: 'overdueCount', label: 'أقساط متأخرة', numeric: true },
              { key: 'rate', label: 'نسبة التحصيل', numeric: true },
              ...(r.groupBy === 'sponsorship'
                ? [
                    { key: 'start', label: 'تاريخ البدء' },
                    { key: 'end', label: 'تاريخ الانتهاء' },
                    { key: 'open', label: 'مفتوحة' },
                  ]
                : []),
            ],
            rows: r.rows.map(sponsorshipRow),
            footer: sponsorshipRow(r.total),
            empty: 'لا كفالات مطابقة.',
          },
        ],
      };
    },
  },
  // ─── BS-A9 (D5): the sponsorship reports R-S1 … R-S3 (R-S4 is «الكفالات المتأخرة» below) ─────────────────────────
  {
    key: 'rs1',
    path: 'sponsorships/monthly',
    label: 'ملخص الكفالات الشهري',
    description: 'لكل شهر: المطلوب والمحصّل عنه والمتبقي، وغير المسدد حتى اليوم، والمصروف للمستفيدين والمقبوض فعليًا.',
    requires: ['from', 'to'],
    filters: [
      { param: 'from', label: 'من تاريخ', kind: 'date', required: true, defaultValue: 'yearStart' },
      TO,
      FUND_OPTIONAL,
    ],
    view: (data) => {
      const r = data as MonthlySponsorshipReport;
      const t = r.total;
      return {
        metrics: [
          { label: 'المطلوب', value: money(t.required), detail: period(r.range.from, r.range.to) },
          { label: 'المحصّل عن الشهور', value: money(t.collectedForMonth) },
          { label: 'غير المسدد حتى اليوم', value: money(t.unpaidNow) },
          { label: 'المصروف للمستفيدين', value: money(t.paidOut) },
          { label: 'المقبوض فعليًا', value: money(t.cashReceived) },
        ],
        tables: [
          {
            columns: MONTHLY_COLUMNS,
            rows: r.rows.map((m) => monthlyRow(m, formatMonth(m.monthStart?.slice(0, 7)))),
            footer: monthlyRow(t, 'الإجمالي'),
            empty: 'لا شهور في الفترة.',
          },
        ],
        notes: [r.note],
      };
    },
  },
  {
    key: 'rs2',
    path: 'sponsorships/sponsors-due',
    label: 'المطلوب من الكفلاء',
    description: 'كل الكفلاء لشهر تختاره، الكفالات الشهرية والسجل القديم كلٌّ في سطره: المطلوب والمدفوع والمتبقي، والمتأخر من الشهور السابقة، والمدفوع مقدمًا.',
    requires: ['month'],
    filters: [
      { param: 'month', label: 'الشهر', kind: 'month', required: true, defaultValue: 'currentMonth' },
      FUND_OPTIONAL,
      { param: 'onlyWithDue', label: 'الكفلاء', kind: 'dueOnly', defaultValue: 'true' },
    ],
    paged: true,
    pageParam: SPONSOR_REPORT_PAGING,
    totalCount: (data, headerTotal) => headerTotal ?? (data as SponsorsDueReport).rows.length,
    view: (data) => {
      const r = data as SponsorsDueReport;
      const t = r.total;
      return {
        metrics: [
          { label: 'المطلوب هذا الشهر', value: money(t.requiredThisMonth), detail: `من ${formatDateOnly(r.monthStart)} إلى ${formatDateOnly(r.monthEnd)}` },
          { label: 'المدفوع', value: money(t.paidThisMonth) },
          { label: 'متأخرات الشهور السابقة', value: money(t.lateEarlierMonths) },
          { label: 'إجمالي المستحق', value: money(t.totalDue), detail: `${number(t.sponsorships)} كفالة` },
          { label: 'مدفوع مقدمًا', value: money(t.advance), detail: 'للكفالات النشطة' },
        ],
        tables: [
          {
            // FIX-S1: a sponsor with both models has a row each («النظام»).
            columns: [...SPONSOR_DUE_COLUMNS, { key: 'model', label: 'النظام' }],
            rows: r.rows.map((x) => ({ ...sponsorDueRow(x), model: modelLabel(x.model) })),
            footer: { ...sponsorDueRow(t), name: 'الإجمالي', phone: '', email: '', last: '', model: '' },
            empty: 'لا كفلاء عليهم مستحقات في هذا الشهر.',
          },
        ],
      };
    },
  },
  {
    key: 'rs3',
    path: 'sponsorships/paid-out',
    label: 'مصروفات الكفالات',
    description: 'ما صُرف للمستفيدين المكفولين في فترة، والعكس سطرًا سالبًا بتاريخه، مجمّعًا لكل شهر ولكل مستفيد.',
    requires: ['from', 'to'],
    filters: [
      { param: 'from', label: 'من تاريخ', kind: 'date', required: true, defaultValue: 'yearStart' },
      TO,
      FUND_OPTIONAL,
      { param: 'familyId', label: 'المستفيد', kind: 'beneficiary' },
    ],
    paged: true,
    pageParam: SPONSOR_REPORT_PAGING,
    totalCount: (data, headerTotal) => headerTotal ?? (data as SponsorshipPaidOutReport).rows.length,
    view: (data): FinanceReportView => {
      const r = data as SponsorshipPaidOutReport;
      return {
        metrics: [{ label: 'إجمالي المصروف للمستفيدين', value: money(r.total), detail: period(r.range.from, r.range.to) }],
        tables: [
          {
            title: 'المستندات',
            columns: [
              { key: 'date', label: 'التاريخ' },
              { key: 'number', label: 'المستند' },
              { key: 'kind', label: 'النوع' },
              { key: 'beneficiary', label: 'المستفيد' },
              { key: 'category', label: 'البند' },
              { key: 'account', label: 'الحساب' },
              { key: 'amount', label: 'المبلغ', numeric: true },
            ],
            rows: r.rows.map((x) => ({
              date: formatDateOnly(x.date),
              number: x.number,
              kind: x.isReversal ? 'عكس' : 'صرف',
              beneficiary: x.familyNameAr,
              category: text(x.categoryNameAr),
              account: text(x.accountNameAr),
              amount: money(x.amount),
            })),
            empty: 'لا مصروفات للمستفيدين المكفولين في الفترة.',
          },
          {
            title: 'لكل شهر',
            columns: [
              { key: 'month', label: 'الشهر' },
              { key: 'amount', label: 'المبلغ', numeric: true },
            ],
            rows: r.byMonth.map((m) => ({ month: formatMonth(m.monthStart.slice(0, 7)), amount: money(m.amount) })),
            footer: { month: 'الإجمالي', amount: money(r.total) },
            empty: 'لا شهور.',
          },
          {
            title: 'لكل مستفيد',
            columns: [
              { key: 'beneficiary', label: 'المستفيد' },
              { key: 'amount', label: 'المبلغ', numeric: true },
            ],
            rows: r.byBeneficiary.map((b) => ({ beneficiary: b.familyNameAr, amount: money(b.amount) })),
            footer: { beneficiary: 'الإجمالي', amount: money(r.total) },
            empty: 'لا مستفيدين.',
          },
        ],
      };
    },
  },
  {
    key: 'aging',
    path: 'overdue-aging',
    label: 'الكفالات المتأخرة',
    description: 'الشهور التي بدأت ولم تُسدَّد بعد مهلة كل كافل، موزعة على فئات أيام التأخير.',
    requires: [],
    filters: [{ param: 'sponsorId', label: 'الكافل', kind: 'sponsor' }, FUND_OPTIONAL],
    // BS-A9: the rows page (0-based, X-Total-Count); the buckets and totals cover the whole filter.
    paged: true,
    pageParam: SPONSOR_REPORT_PAGING,
    totalCount: (data, headerTotal) => headerTotal ?? (data as OverdueAgingReport).count,
    view: (data) => {
      const r = data as OverdueAgingReport;
      return {
        metrics: [
          { label: 'أقساط وأشهر متأخرة', value: number(r.count), detail: `في ${formatDateOnly(r.asOf)}` },
          { label: 'إجمالي المتأخر', value: money(r.amount) },
        ],
        tables: [
          {
            title: 'الفئات',
            columns: [
              { key: 'bucket', label: 'مدة التأخير' },
              { key: 'count', label: 'العدد', numeric: true },
              { key: 'amount', label: 'المبلغ', numeric: true },
            ],
            rows: r.buckets.map((b) => ({ bucket: AGING_BUCKET_LABELS[b.bucket] ?? b.bucket, count: number(b.count), amount: money(b.amount) })),
          },
          {
            title: 'الأقساط والأشهر المتأخرة',
            columns: [
              { key: 'number', label: 'الكفالة' },
              { key: 'sponsor', label: 'الكافل' },
              { key: 'phone', label: 'هاتف الكافل', numeric: true },
              { key: 'beneficiary', label: 'المستفيد' },
              { key: 'seq', label: 'القسط', numeric: true },
              { key: 'due', label: 'الاستحقاق' },
              { key: 'model', label: 'النظام' },
              { key: 'grace', label: 'أيام المهلة', numeric: true },
              { key: 'days', label: 'أيام التأخير', numeric: true },
              { key: 'bucket', label: 'الفئة' },
              { key: 'outstanding', label: 'المتبقي', numeric: true },
            ],
            rows: r.rows.map((x) => ({
              number: x.sponsorshipNumber,
              sponsor: x.sponsorNameAr,
              phone: x.sponsorPhone ? isolate(x.sponsorPhone) : '—',
              beneficiary: x.familyNameAr,
              seq: x.model === 2 ? '—' : number(x.seqNo),
              due: x.model === 2 ? formatMonth(x.dueDate.slice(0, 7)) : formatDateOnly(x.dueDate),
              model: modelLabel(x.model),
              grace: number(x.graceDays),
              days: number(x.daysOverdue),
              bucket: AGING_BUCKET_LABELS[x.bucket] ?? x.bucket,
              outstanding: money(x.outstanding),
            })),
            empty: 'لا متأخرات.',
          },
        ],
      };
    },
  },
  {
    key: 'register',
    path: 'register',
    label: 'سجل المستندات',
    description: 'كل مستند بأي حالة، ومن أنشأه وأرسله واعتمده أو رفضه أو ألغاه ومتى.',
    requires: [],
    filters: [
      { param: 'from', label: 'من تاريخ', kind: 'date', defaultValue: 'monthStart' },
      { param: 'to', label: 'إلى تاريخ', kind: 'date', defaultValue: 'today' },
      { param: 'type', label: 'النوع', kind: 'transactionType' },
      { param: 'status', label: 'الحالة', kind: 'transactionStatus' },
      FUND_OPTIONAL,
      { param: 'accountId', label: 'الحساب', kind: 'account' },
      { param: 'categoryId', label: 'البند', kind: 'category' },
      { param: 'kitchenId', label: 'المطبخ', kind: 'kitchen' },
      { param: 'seasonId', label: 'الموسم', kind: 'season' },
    ],
    paged: true,
    totalCount: (data) => (data as RegisterPage).totalCount,
    view: (data) => {
      const r = data as RegisterPage;
      const who = (name: string | null, at: string | null) => (name || at ? `${text(name)}${at ? ` · ${formatInstantCairo(at)}` : ''}` : '—');
      return {
        metrics: [{ label: 'المستندات', value: number(r.totalCount) }],
        tables: [
          {
            columns: [
              { key: 'number', label: 'الرقم' },
              { key: 'type', label: 'النوع' },
              { key: 'status', label: 'الحالة' },
              { key: 'date', label: 'التاريخ' },
              { key: 'amount', label: 'المبلغ', numeric: true },
              { key: 'fund', label: 'الصندوق' },
              { key: 'account', label: 'الحساب' },
              { key: 'category', label: 'البند' },
              { key: 'system', label: 'آلي' },
              { key: 'review', label: 'يحتاج مراجعة' },
              { key: 'created', label: 'أنشأه' },
              { key: 'submitted', label: 'أرسله' },
              { key: 'approved', label: 'اعتمده' },
              { key: 'rejected', label: 'رفضه' },
              { key: 'cancelled', label: 'ألغاه' },
            ],
            rows: r.rows.map((x) => ({
              number: x.number,
              type: enumLabel('transactionType', x.type),
              status: enumLabel('transactionStatus', x.status),
              date: formatDateOnly(x.date),
              amount: money(x.amount),
              fund: x.fundNameAr,
              account: text(x.accountNameAr),
              category: text(x.categoryNameAr),
              system: yesNo(x.isSystemGenerated),
              review: yesNo(x.needsReview),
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
    path: 'position',
    label: 'ما نملكه وما علينا',
    description: 'النقدية والقروض لدى المستفيدين وقيمة الأصول والمستحقات لنا وعلينا، لكل صندوق في تاريخ — من الحركات المعتمدة في صناديق نطاقك.',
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
          { label: 'قيمة الأصول', value: money(r.assets) },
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
              { key: 'assets', label: 'الأصول', numeric: true },
              { key: 'owedToUs', label: 'لنا', numeric: true },
              { key: 'weOwe', label: 'علينا', numeric: true },
              { key: 'net', label: 'الصافي', numeric: true },
            ],
            rows: r.funds.map((f) => ({
              fund: f.fundId === context?.headerFundId ? `${f.fundNameAr} ◀ صندوق رأس الصفحة` : f.fundNameAr,
              cash: money(f.cash),
              loans: money(f.loans),
              openingLoans: money(f.openingLoans),
              assets: money(f.assets),
              owedToUs: money(f.owedToUs),
              weOwe: money(f.weOwe),
              net: money(f.net),
            })),
            footer: {
              fund: 'الإجمالي',
              cash: money(r.cash),
              loans: money(r.loans),
              openingLoans: money(r.openingLoans),
              assets: money(r.assets),
              owedToUs: money(r.owedToUs),
              weOwe: money(r.weOwe),
              net: money(r.net),
            },
            empty: 'لا صناديق في نطاقك.',
          },
        ],
        notes: [
          'الصافي = النقدية + القروض + الأصول + مستحقات لنا − مستحقات علينا. كل بند حتى تاريخه، ويُحسب حتى تاريخ عكسه إن عُكس.',
          '«منها قروض قائمة عند البدء» جزء من القروض (لا يُضاف مرة أخرى): ما بقي على القروض التي بدأت قبل النظام.',
        ],
      };
    },
  },
  {
    // «صندوق القرض الحسن»: `GET /api/finance/loans/fund-summary?from&to` (Loans.View — listed only with it; no CSV). The
    // same figures as the loan dashboard's «صندوق القرض» tab; «مصروفات أخرى من صندوق القرض» on its own line (R10).
    key: 'loan-fund',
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
              line('± تحويلات وتسويات', s.transfersAndAdjustments),
              line('± عكس مستندات', s.reversals),
            ],
            footer: { item: 'رصيد آخر المدة', amount: money(s.closingCash) },
          },
          {
            title: 'خارج النقدية',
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
            rows: s.donors.map((d) => ({ name: d.name, amount: money(d.amount), count: number(d.count) })),
            empty: 'لا تبرعات في الفترة.',
          },
        ],
      };
    },
  },
];

export function findFinanceReport(key: string | null | undefined): FinanceReportDef {
  return FINANCE_REPORTS.find((r) => r.key === key) ?? FINANCE_REPORTS[0];
}
