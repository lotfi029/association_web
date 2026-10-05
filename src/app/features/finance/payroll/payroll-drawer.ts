import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { AccountLookupItem } from '@data/finance/models/finance-lookup.model';
import type { PayrollItem, PayrollLineInput, PayrollPostResult } from '@data/finance/models/payroll.model';
import { PayrollApiService } from '@data/finance/payroll-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsStepper, StepperStep } from '@ui/stepper/stepper';
import { isMoney, safeValue } from '../shared/finance-errors';
import { MONTHS_AR, lineNet, payrollErrorMessage, problemExtension } from './payroll-errors';

interface EditLine {
  readonly id: string;
  readonly departmentId: string;
  readonly departmentName: string;
  readonly headcount: number;
  gross: number;
  insurance: number;
  tax: number;
  other: number;
  employerShare: number;
  fundId: string;
  readonly fundNameAr: string;
}

interface FundTotal {
  readonly fundId: string;
  readonly fundNameAr: string;
  readonly net: number;
  readonly insurance: number;
  readonly tax: number;
  readonly share: number;
}

const NUMBER_KEYS = ['gross', 'insurance', 'tax', 'other', 'employerShare'] as const;
type NumberKey = (typeof NUMBER_KEYS)[number];
const KEY_LABELS: Readonly<Record<NumberKey, string>> = {
  gross: 'إجمالي الرواتب',
  insurance: 'تأمينات (حصة الموظف)',
  tax: 'ضرائب',
  other: 'سلف وجزاءات',
  employerShare: 'حصة الجمعية في التأمينات',
};

/**
 * R2W8 (G8-B) — one payroll month, the page `/finance/payroll/:id` (`detail()`, this drawer inline) or a drawer. A Draft is
 * a three-step wizard (`ams-stepper`):
 *   1. «المسير» — department, headcount (from HR, read-only), gross, the employee's insurance, tax, advances and
 *      penalties, the association's insurance share, the net (live: gross − insurance − tax − other; the server's after
 *      «حفظ») and the paying fund. «حفظ» = `PUT /payroll/{id}/lines`; «لا رواتب هذا الشهر» = `no-payroll` (asks first).
 *   2. «حساب لكل صندوق» — one active account per paying fund (A1). A-5 is absent, so the accounts are the fund's active ones
 *      from `GET /lookups/accounts?fundId` (Transactions.View) with their balance, and the hint «الرصيد لا يشمل المصروفات
 *      المعلقة» (N6).
 *   3. «مراجعة وترحيل» — per fund: the net-pay expense (it waits for approval) and the owed insurance / tax / share;
 *      «ترحيل» = `POST /post` → the documents (links to «الحركات») and the owed entries (link to «المستحقات المفتوحة»).
 * A Posted month is read-only with «عكس» (a reason). Department totals only — never an employee name. Gates: reads
 * Payroll.View, writes Payroll.Post.
 */
@Component({
  selector: 'app-payroll-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, AmsStepper, RouterLink],
  templateUrl: './payroll-drawer.html',
  styleUrls: ['../shared/finance.scss', './payroll.scss'],
})
export class PayrollDrawer {
  private readonly api = inject(PayrollApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly fundScope = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly numberKeys = NUMBER_KEYS;
  protected readonly keyLabels = KEY_LABELS;

  readonly payrollId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly canPost = computed(() => this.permissions.has(FinancePermissions.Payroll.Post));
  protected readonly canReadAccounts = computed(() => this.permissions.has(FinancePermissions.Transactions.View));

  protected readonly sheet = httpResource<PayrollItem>(() => {
    const id = this.payrollId();
    return id ? `/api/finance/payroll/${id}` : undefined;
  });
  protected readonly p = computed(() => safeValue(this.sheet) ?? null);
  protected readonly loadError = computed(() => {
    const e = this.sheet.error();
    return e ? payrollErrorMessage(e, this.errorDisplay) : null;
  });
  protected readonly title = computed(() => {
    const p = this.p();
    return p ? `رواتب ${MONTHS_AR[p.month - 1]} ${p.year} — ${p.number}` : 'مسير الرواتب';
  });
  protected readonly editable = computed(() => {
    const p = this.p();
    return !!p && p.status === 'Draft' && !p.noPayroll && this.canPost();
  });

  protected readonly step = signal<1 | 2 | 3>(1);
  protected readonly steps = computed<readonly StepperStep[]>(() => {
    const s = this.step();
    return [
      { label: 'المسير', state: s === 1 ? 'current' : 'done' },
      { label: 'حساب لكل صندوق', state: s === 2 ? 'current' : s > 2 ? 'done' : 'todo' },
      { label: 'مراجعة وترحيل', state: s === 3 ? 'current' : 'todo' },
    ];
  });

  // ─── step 1: the lines ─────────────────────────────────────────────────────────────────────────
  protected readonly lines = signal<readonly EditLine[]>([]);
  protected readonly dirty = signal(false);
  protected readonly fundOptions = computed(() => {
    const known = new Map<string, string>(this.fundScope.funds().map((f) => [f.id, f.nameAr]));
    for (const l of this.lines()) if (!known.has(l.fundId)) known.set(l.fundId, l.fundNameAr);
    return [...known].map(([id, nameAr]) => ({ id, nameAr }));
  });
  protected readonly fundName = (id: string) => this.fundOptions().find((f) => f.id === id)?.nameAr ?? '—';
  protected readonly net = (l: EditLine) => lineNet(l.gross, l.insurance, l.tax, l.other);
  protected readonly totals = computed(() => {
    const t = { headcount: 0, gross: 0, insurance: 0, tax: 0, other: 0, employerShare: 0, net: 0 };
    for (const l of this.lines()) {
      t.headcount += l.headcount;
      t.gross += l.gross;
      t.insurance += l.insurance;
      t.tax += l.tax;
      t.other += l.other;
      t.employerShare += l.employerShare;
      t.net += this.net(l);
    }
    for (const k of Object.keys(t) as (keyof typeof t)[]) t[k] = Math.round(t[k] * 100) / 100;
    return t;
  });
  protected readonly byFund = computed<readonly FundTotal[]>(() => {
    const map = new Map<string, FundTotal>();
    for (const l of this.lines()) {
      const f = map.get(l.fundId) ?? { fundId: l.fundId, fundNameAr: this.fundName(l.fundId), net: 0, insurance: 0, tax: 0, share: 0 };
      map.set(l.fundId, { ...f, net: f.net + this.net(l), insurance: f.insurance + l.insurance, tax: f.tax + l.tax, share: f.share + l.employerShare });
    }
    return [...map.values()].filter((f) => f.net > 0 || f.insurance > 0 || f.tax > 0 || f.share > 0);
  });
  protected readonly payingFunds = computed(() => this.byFund().filter((f) => f.net > 0));

  // ─── step 2: one account per fund ───────────────────────────────────────────────────────────────
  protected readonly accountsByFund = signal<ReadonlyMap<string, readonly AccountLookupItem[]>>(new Map());
  protected readonly chosen = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly markedFunds = signal<ReadonlySet<string>>(new Set());

  // ─── step 3 / result ───────────────────────────────────────────────────────────────────────────
  protected readonly result = signal<PayrollPostResult | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly confirmNoPayroll = signal(false);
  protected readonly reversing = signal(false);
  protected readonly reverseReason = signal('');

  constructor() {
    this.fundScope.ensureLoaded();
    effect(() => {
      this.payrollId();
      untracked(() => {
        this.step.set(1);
        this.result.set(null);
        this.error.set(null);
        this.chosen.set(new Map());
        this.markedFunds.set(new Set());
        this.confirmNoPayroll.set(false);
        this.reversing.set(false);
      });
    });
    effect(() => {
      const p = this.p();
      untracked(() => {
        if (!p) return;
        this.lines.set(p.lines.map((l) => ({ ...l })));
        this.dirty.set(false);
      });
    });
  }

  protected setNumber(index: number, key: NumberKey, raw: string): void {
    const value = raw === '' ? 0 : Number(raw);
    this.lines.update((ls) => ls.map((l, i) => (i === index ? { ...l, [key]: Number.isFinite(value) ? value : 0 } : l)));
    this.dirty.set(true);
  }

  protected setFund(index: number, fundId: string): void {
    this.lines.update((ls) => ls.map((l, i) => (i === index ? { ...l, fundId } : l)));
    this.dirty.set(true);
  }

  private linesProblem(): string | null {
    for (const l of this.lines()) {
      if (NUMBER_KEYS.some((k) => !isMoney(l[k]))) return `مبالغ «${l.departmentName}» صفر أو أكثر، بقرشين على الأكثر.`;
      if (this.net(l) < 0) return `الاستقطاعات في «${l.departmentName}» أكبر من الإجمالي.`;
    }
    return null;
  }

  protected async saveLines(): Promise<boolean> {
    const p = this.p();
    if (!p) return false;
    const problem = this.linesProblem();
    if (problem) {
      this.error.set(problem);
      return false;
    }
    const body: PayrollLineInput[] = this.lines().map((l) => ({
      departmentId: l.departmentId,
      gross: l.gross,
      insurance: l.insurance,
      tax: l.tax,
      other: l.other,
      employerShare: l.employerShare,
      fundId: l.fundId,
    }));
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.saveLines(p.id, body));
      this.dirty.set(false);
      this.toast.show('حُفظ المسير.', 'success');
      this.sheet.reload();
      return true;
    } catch (error: unknown) {
      this.error.set(payrollErrorMessage(error, this.errorDisplay));
      return false;
    } finally {
      this.busy.set(false);
    }
  }

  protected async toAccounts(): Promise<void> {
    if (this.dirty() && !(await this.saveLines())) return;
    if (this.totals().net <= 0) {
      this.error.set('لا صافي رواتب للترحيل — أدخل المبالغ أولًا، أو اختر «لا رواتب هذا الشهر».');
      return;
    }
    this.error.set(null);
    this.step.set(2);
    if (!this.canReadAccounts()) return;
    const map = new Map(this.accountsByFund());
    for (const f of this.payingFunds()) {
      if (map.has(f.fundId)) continue;
      try {
        map.set(f.fundId, await firstValueFrom(this.lookups.accounts({ fundId: f.fundId })));
      } catch {
        map.set(f.fundId, []);
      }
    }
    this.accountsByFund.set(map);
  }

  protected choose(fundId: string, accountId: string): void {
    const next = new Map(this.chosen());
    if (accountId) next.set(fundId, accountId);
    else next.delete(fundId);
    this.chosen.set(next);
    const marked = new Set(this.markedFunds());
    marked.delete(fundId);
    this.markedFunds.set(marked);
  }

  protected accountName(fundId: string): string {
    const id = this.chosen().get(fundId);
    return this.accountsByFund().get(fundId)?.find((a) => a.id === id)?.nameAr ?? '—';
  }

  protected toReview(): void {
    const missing = this.payingFunds().filter((f) => !this.chosen().get(f.fundId));
    if (missing.length) {
      this.markedFunds.set(new Set(missing.map((f) => f.fundId)));
      this.error.set('اختر حسابًا واحدًا لكل صندوق يدفع رواتب.');
      return;
    }
    this.error.set(null);
    this.step.set(3);
  }

  protected async post(): Promise<void> {
    const p = this.p();
    if (!p) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const accounts = this.payingFunds().map((f) => ({ fundId: f.fundId, accountId: this.chosen().get(f.fundId)! }));
      const r = await firstValueFrom(this.api.post(p.id, accounts));
      this.result.set(r);
      this.toast.show('رُحّلت الرواتب — مصروفات الصافي تنتظر الاعتماد.', 'success');
      this.sheet.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(payrollErrorMessage(error, this.errorDisplay));
      const funds = problemExtension<readonly { fundId: string }[]>(error, 'funds');
      const one = problemExtension<string>(error, 'fundId');
      const marked = new Set<string>([...(funds ?? []).map((f) => f.fundId), ...(one ? [one] : [])]);
      if (marked.size) {
        this.markedFunds.set(marked);
        if (funds) this.step.set(2);
      }
    } finally {
      this.busy.set(false);
    }
  }

  protected async noPayroll(): Promise<void> {
    const p = this.p();
    if (!p) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.noPayroll(p.id));
      this.toast.show('سُجّل: لا رواتب هذا الشهر.', 'success');
      this.confirmNoPayroll.set(false);
      this.sheet.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(payrollErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  protected async reverse(): Promise<void> {
    const p = this.p();
    if (!p) return;
    if (!this.reverseReason().trim()) {
      this.error.set('اكتب سبب العكس.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.reverse(p.id, this.reverseReason().trim()));
      this.toast.show('عُكس الترحيل — الشهر متاح للترحيل من جديد.', 'success');
      this.reversing.set(false);
      this.reverseReason.set('');
      this.sheet.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(payrollErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  /** A net-pay document carries a transaction status, an owed entry an entry status. */
  protected docStatus(kind: string, status: string): string {
    return kind === 'Payment' ? enumLabel('transactionStatus', status) : enumLabel('entryStatus', status);
  }

  protected docKind(kind: string): string {
    return enumLabel('payrollDocumentKind', kind);
  }
}
