import type { DrawerChip } from '@ui/drawer/drawer';
import { reconciliationResult } from '../shared/next-step';
import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { recordPageLink } from '@core/nav/record-pages';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { ReconciliationsApiService } from '@data/finance/reconciliations-api.service';
import { DEFAULT_CASH_DENOMINATIONS } from '@data/finance/models/reconciliation.model';
import type { ReconciliationCandidate, ReconciliationDetail } from '@data/finance/models/reconciliation.model';
import type { FinanceSettingItem } from '@data/finance/models/finance-setting.model';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow } from '@ui/status-flow/status-flow';
import { NOT_IN_SCOPE, financeErrorMessage, isMoney, safeValue } from '../shared/finance-errors';
import { RECONCILIATION_CODES, reconciliationCode, reconciliationErrorMessage } from './reconciliation-errors';
import { reconciliationPill } from './reconciliation-pill';
import { safeHttpResource } from '@util/safe-resource';

/** The one tab, named by the kind once it is known. */
const tabLabel = (kind: string | undefined): string => (kind === 'CashCount' ? 'الجرد' : kind === 'BankStatement' ? 'المطابقة' : 'جرد أو مطابقة');
const DENOMINATIONS_KEY = 'Finance.CashDenominations';

const round2 = (value: number) => Math.round(value * 100) / 100;

/** One figure of the snapshot / preview grid. */
interface Figure {
  readonly label: string;
  readonly value: number | null;
  readonly danger?: boolean;
}

/**
 * W11 (prototype v3.5 `frec` drawer) — one reconciliation: `GET /reconciliations/{id}` (snapshot + live preview) and, for
 * a bank statement, `GET /{id}/candidates`.
 * - Draft (`…Prepare`): the cash count editor (denomination × count, live total against the system balance) saved with
 *   `PUT /cash-count`; the bank statement balance (`PUT /statement-balance`) and the cleared items
 *   (`PUT /cleared-items`) with the live outstanding and difference; the reason (required when the difference is not 0 —
 *   checked here first, 400 `Reconciliation.ReasonRequired` otherwise); «ترحيل» saves what changed, then submits — NOAPP:
 *   one step, answering the posted `ADJ_…` number.
 * - PendingApproval (left from before NOAPP): «ترحيل الفرق» (the same submit), «إعادة إلى المسودة» and «إلغاء»
 *   (`…Prepare`). 409 `Reconciliation.SnapshotChanged` (or a live preview that no longer matches the snapshot) shows the
 *   banner with «إعادة إلى المسودة».
 * - Approved: the reason, the adjustment and the period-lock note.
 * The denominations come from `Finance.CashDenominations` for a caller holding `Finance.Settings.Manage`, else the server default.
 * People are not named (the finance employee lookup is not open to every reconciliation role) — only the times.
 */
@Component({
  selector: 'app-reconciliation-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, AmsReasonDialog, AmsStatusFlow, RouterLink],
  templateUrl: './reconciliation-drawer.html',
  styleUrls: ['../shared/finance.scss', './reconciliations.scss'],
})
export class ReconciliationDrawer {
  private readonly api = inject(ReconciliationsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it - the same list tab guard as its route (R2, SFW-FIX-4). */
  protected readonly pageLink = computed(() => recordPageLink('reconciliation', this.reconciliationId(), (p) => this.permissions.has(p)));
  protected readonly tabs = computed<readonly DrawerTab[]>(() => [{ id: 'info', label: tabLabel(this.d()?.kind) }]);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly pill = reconciliationPill;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly flowSteps = ['Draft', 'PendingApproval', 'Approved'];

  readonly reconciliationId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  private readonly cancelDialog = viewChild.required<AmsReasonDialog>('cancelDialog');

  protected readonly canPrepare = computed(() => this.permissions.has(FinancePermissions.Reconciliation.Prepare));
  protected readonly canOpenTransactions = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  protected readonly activeTabId = signal('info');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly reasonError = signal<string | null>(null);
  /** Set by a 409 `Reconciliation.SnapshotChanged` on approve; cleared by «إعادة إلى المسودة». */
  protected readonly snapshotChanged = signal(false);

  protected readonly detail = safeHttpResource<ReconciliationDetail>(() => {
    const id = this.reconciliationId();
    return id ? `/api/finance/reconciliations/${id}` : undefined;
  });
  protected readonly detailError = computed(() => {
    const error = this.detail.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly d = computed(() => safeValue(this.detail));
  protected readonly title = computed(() => {
    const d = this.d();
    if (d) return `${enumLabel('reconciliationKind', d.kind)}: ${d.accountNameAr}`;
    return this.detail.error() ? NOT_IN_SCOPE : '';
  });
  /** FRD band: kind and status (or «بفرق» / «بلا فرق») chips, number · as-of date; the difference as the figure. */
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = this.d();
    if (!d) return [];
    const result = reconciliationResult(d);
    return [
      { label: enumLabel('reconciliationKind', d.kind), tone: 'neutral' },
      result ? { label: enumLabel('frdState', result), tone: result === 'Matched' ? 'success' : 'warning' } : { label: reconciliationPill(d.status).label, tone: reconciliationPill(d.status).variant },
    ];
  });
  protected readonly meta = computed(() => {
    const d = this.d();
    return d ? `${d.number} · حتى ${formatDateOnly(d.asOfDate)}` : '';
  });
  protected readonly isCash = computed(() => this.d()?.kind === 'CashCount');
  protected readonly cancelLabel = computed(() => (this.isCash() ? 'إلغاء الجرد' : 'إلغاء المطابقة'));
  /** The finance words of the step track (the shared status map has the other modules'). */
  protected readonly statusLabel = (status: string): string => reconciliationPill(status).label;
  protected readonly editable = computed(() => this.d()?.status === 'Draft' && this.canPrepare());

  /** Bank statement only (the endpoint is 409 `WrongKind` on a cash count — never called then). */
  protected readonly candidates = safeHttpResource<readonly ReconciliationCandidate[]>(() => {
    const d = this.d();
    return d && d.kind === 'BankStatement' ? `/api/finance/reconciliations/${d.id}/candidates` : undefined;
  });
  protected readonly candidateRows = computed(() => safeValue(this.candidates) ?? []);

  /** `Finance.CashDenominations` — only with `Finance.Settings.Manage` (never a 403); otherwise the server default list. */
  private readonly settings = safeHttpResource<readonly FinanceSettingItem[]>(() =>
    this.isCash() && this.editable() && this.permissions.has(FinancePermissions.Settings.Manage) ? '/api/finance/settings' : undefined,
  );
  protected readonly denominations = computed<readonly number[]>(() => {
    const raw = safeValue(this.settings)?.find((s) => s.key === DENOMINATIONS_KEY)?.value;
    const configured = raw
      ? raw
          .split(',')
          .map((p) => Number.parseFloat(p.trim()))
          .filter((n) => Number.isFinite(n) && n > 0)
      : [...DEFAULT_CASH_DENOMINATIONS];
    const saved = (this.d()?.cashCount ?? []).map((l) => l.denomination);
    return [...new Set([...configured, ...saved])].sort((a, b) => b - a);
  });

  // ─── the editable state, reset from the detail on every load ────────────────────────────────────────────────────────
  protected readonly counts = signal<Readonly<Record<string, number>>>({});
  protected readonly countDirty = signal(false);
  protected readonly statement = signal<number | null>(null);
  protected readonly statementDirty = signal(false);
  protected readonly cleared = signal<ReadonlySet<string>>(new Set());
  protected readonly clearedDirty = signal(false);
  protected readonly reason = signal('');

  constructor() {
    effect(() => {
      this.reconciliationId();
      untracked(() => {
        this.activeTabId.set('info');
        this.error.set(null);
        this.reasonError.set(null);
        this.snapshotChanged.set(false);
      });
    });
    effect(() => {
      const d = this.d();
      if (!d) return;
      untracked(() => {
        const counts: Record<string, number> = {};
        for (const line of d.cashCount) counts[String(line.denomination)] = line.count;
        this.counts.set(counts);
        this.countDirty.set(false);
        this.statement.set(d.statementBalance);
        this.statementDirty.set(false);
        this.cleared.set(new Set(d.clearedLedgerEntryIds));
        this.clearedDirty.set(false);
        this.reason.set(d.reason ?? '');
        if (d.status !== 'PendingApproval') this.snapshotChanged.set(false);
      });
    });
  }

  // ─── live figures ─────────────────────────────────────────────────────────────────────────────────────────────────
  protected countOf(denomination: number): number {
    return this.counts()[String(denomination)] ?? 0;
  }
  protected readonly countTotal = computed(() =>
    round2(this.denominations().reduce((sum, d) => sum + d * this.countOf(d), 0)),
  );
  /** Outstanding in/out = the candidates not ticked (deposits in transit / unpresented payments). */
  protected readonly liveOutstanding = computed(() => {
    const ticked = this.cleared();
    let inSum = 0;
    let outSum = 0;
    for (const c of this.candidateRows()) {
      if (ticked.has(c.ledgerEntryId)) continue;
      if (c.amount > 0) inSum += c.amount;
      else outSum -= c.amount;
    }
    return { in: round2(inSum), out: round2(outSum) };
  });
  /** The difference the screen shows while editing: cash = counted − system; bank = statement − (system − in + out). */
  protected readonly liveDifference = computed<number | null>(() => {
    const d = this.d();
    if (!d) return null;
    if (d.kind === 'CashCount') {
      const hasCount = this.countDirty() || d.countedBalance !== null;
      return hasCount ? round2(this.countTotal() - d.previewSystemBalance) : null;
    }
    const stmt = this.statement();
    if (stmt === null) return null;
    const o = this.liveOutstanding();
    return round2(stmt - (d.previewSystemBalance - o.in + o.out));
  });

  /** The submit snapshot (PendingApproval / Approved). */
  protected readonly snapshotFigures = computed<readonly Figure[]>(() => {
    const d = this.d();
    if (!d || d.systemBalance === null) return [];
    return this.figures(d, d.systemBalance, d.outstandingIn, d.outstandingOut, d.difference);
  });
  /** Computed now: a Draft's editing figures, or the live re-check of a submitted one. */
  protected readonly previewFigures = computed<readonly Figure[]>(() => {
    const d = this.d();
    if (!d) return [];
    if (this.editable()) {
      const o = this.liveOutstanding();
      return this.figures(d, d.previewSystemBalance, o.in, o.out, this.liveDifference(), this.isCash() ? this.countTotal() : this.statement());
    }
    return this.figures(d, d.previewSystemBalance, d.previewOutstandingIn, d.previewOutstandingOut, d.previewDifference);
  });
  /** A submitted reconciliation whose live figures no longer match its snapshot — approve would be 409. */
  protected readonly snapshotStale = computed(() => {
    const d = this.d();
    if (!d || d.status !== 'PendingApproval' || d.systemBalance === null) return false;
    return (
      d.previewSystemBalance !== d.systemBalance ||
      d.previewOutstandingIn !== d.outstandingIn ||
      d.previewOutstandingOut !== d.outstandingOut ||
      d.previewDifference !== d.difference
    );
  });
  protected readonly showBanner = computed(() => this.d()?.status === 'PendingApproval' && (this.snapshotChanged() || this.snapshotStale()));

  private figures(d: ReconciliationDetail, system: number, outIn: number, outOut: number, diff: number | null, actual?: number | null): Figure[] {
    const counted = actual !== undefined ? actual : d.kind === 'CashCount' ? d.countedBalance : d.statementBalance;
    const rows: Figure[] = [
      { label: 'رصيد السجل حتى التاريخ', value: system },
      { label: d.kind === 'CashCount' ? 'المعدود فعليًا' : 'رصيد الكشف', value: counted },
    ];
    if (d.kind === 'BankStatement') {
      rows.push({ label: 'إيداعات في الطريق', value: outIn }, { label: 'مدفوعات لم تُصرف', value: outOut });
    }
    rows.push({ label: 'الفرق', value: diff, danger: diff !== null && diff !== 0 });
    return rows;
  }

  // ─── editing ──────────────────────────────────────────────────────────────────────────────────────────────────────
  protected setCount(denomination: number, raw: string): void {
    const parsed = Number.parseInt(raw, 10);
    const value = Number.isFinite(parsed) && parsed >= 0 ? Math.min(parsed, 1_000_000) : 0;
    this.counts.update((c) => ({ ...c, [String(denomination)]: value }));
    this.countDirty.set(true);
  }

  protected setStatement(value: number | null): void {
    this.statement.set(value === null || Number.isNaN(value) ? null : value);
    this.statementDirty.set(true);
  }

  protected toggleCleared(id: string): void {
    this.cleared.update((set) => {
      const next = new Set(set);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    this.clearedDirty.set(true);
  }

  protected setReason(value: string): void {
    this.reason.set(value);
    this.reasonError.set(null);
  }

  /** Saves whatever changed (count, statement balance, cleared items). Returns false when a client rule refused. */
  private async saveChanges(d: ReconciliationDetail): Promise<boolean> {
    if (d.kind === 'CashCount' && this.countDirty()) {
      const lines = this.denominations()
        .map((denomination) => ({ denomination, count: this.countOf(denomination) }))
        .filter((l) => l.count > 0);
      await firstValueFrom(this.api.setCashCount(d.id, lines));
      this.countDirty.set(false);
    }
    if (d.kind === 'BankStatement') {
      if (this.statementDirty()) {
        const stmt = this.statement();
        if (stmt === null || !isMoney(Math.abs(stmt))) {
          this.error.set('رصيد الكشف مبلغ بمنزلتين عشريتين على الأكثر.');
          return false;
        }
        await firstValueFrom(this.api.setStatementBalance(d.id, stmt));
        this.statementDirty.set(false);
      }
      if (this.clearedDirty()) {
        await firstValueFrom(this.api.setClearedItems(d.id, [...this.cleared()]));
        this.clearedDirty.set(false);
      }
    }
    return true;
  }

  protected async save(): Promise<void> {
    const d = this.d();
    if (!d) return;
    await this.run(async () => {
      if (await this.saveChanges(d)) this.toast.show(d.kind === 'CashCount' ? 'حُفظ العد.' : 'حُفظت بيانات الكشف.', 'success');
    });
  }

  protected async submit(): Promise<void> {
    const d = this.d();
    if (!d) return;
    const reason = this.reason().trim();
    const diff = this.liveDifference();
    if (diff === null) {
      this.error.set(d.kind === 'CashCount' ? 'أدخل العد بالفئات قبل الإرسال.' : 'أدخل رصيد الكشف قبل الإرسال.');
      return;
    }
    if (diff !== 0 && !reason) {
      this.reasonError.set(`الفرق ${money(diff)} يحتاج سببًا.`);
      return;
    }
    await this.run(async () => {
      if (!(await this.saveChanges(d))) return;
      const result = await firstValueFrom(this.api.submit(d.id, reason || null));
      this.posted(result.adjustmentNumber);
    });
  }

  /** PendingApproval left from before NOAPP: the same submit, with the stored reason. */
  protected async post(): Promise<void> {
    const d = this.d();
    if (!d) return;
    await this.run(async () => {
      const result = await firstValueFrom(this.api.submit(d.id, d.reason ?? null));
      this.posted(result.adjustmentNumber);
    });
  }

  private posted(adjustmentNumber: string | null): void {
    const posted = this.isCash() ? 'رُحّل الجرد' : 'رُحّلت المطابقة';
    this.toast.show(adjustmentNumber ? `${posted}، ورُحّل الفرق في ${adjustmentNumber}.` : `${posted} بلا فرق.`, 'success');
  }

  protected async returnToDraft(): Promise<void> {
    const d = this.d();
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.returnToDraft(d.id));
      this.snapshotChanged.set(false);
      this.toast.show(d.kind === 'CashCount' ? 'أُعيد الجرد إلى المسودة: راجع العد وأرسله من جديد.' : 'أُعيدت المطابقة إلى المسودة: راجع الكشف وأرسلها من جديد.', 'success');
    });
  }

  protected async cancel(): Promise<void> {
    const d = this.d();
    if (!d) return;
    const reason = await this.cancelDialog().request();
    if (reason === null) return;
    await this.run(async () => {
      await firstValueFrom(this.api.cancel(d.id, reason));
      this.toast.show(d.kind === 'CashCount' ? 'أُلغي الجرد.' : 'أُلغيت المطابقة.', 'success');
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.reasonError.set(null);
    try {
      await action();
    } catch (error: unknown) {
      const code = reconciliationCode(error);
      const message = reconciliationErrorMessage(error, this.errorDisplay);
      if (code === RECONCILIATION_CODES.SnapshotChanged) this.snapshotChanged.set(true);
      if (code === RECONCILIATION_CODES.ReasonRequired) this.reasonError.set(message);
      else this.error.set(message);
    } finally {
      this.busy.set(false);
      this.detail.reload();
      this.candidates.reload();
      this.changed.emit();
    }
  }
}
