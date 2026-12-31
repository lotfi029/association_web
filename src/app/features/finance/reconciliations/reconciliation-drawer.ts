import { mayCheckAccounts } from '../shared/may';
import { checkedToday, reconciliationResult } from '../shared/next-step';
import { Component, DestroyRef, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { RouterLink } from '@angular/router';
import { type Observable, firstValueFrom, forkJoin, map } from 'rxjs';
import { recordPageLink } from '@core/nav/record-pages';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import { ReconciliationsApiService } from '@data/finance/reconciliations-api.service';
import { DEFAULT_CASH_DENOMINATIONS } from '@data/finance/models/reconciliation.model';
import type { CashCountLineInput, ReconciliationCandidate, ReconciliationDetail, ReconciliationKind, ReconciliationSummary } from '@data/finance/models/reconciliation.model';
import { FundAsk, type FundConsent } from '@data/finance/fund-short';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import type { FinanceSettingItem } from '@data/finance/models/finance-setting.model';
import { useTypedWork } from '@ui/overlay/typed-work';
import { enumLabel } from '@util/enum-labels';
import { PICK_PROGRAM, needsProgram } from '@util/fund-tree';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AMS_DRAWER_PAGE, AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFundOffer } from '@ui/fund-offer/fund-offer';
import { AmsFundPicker } from '@ui/fund-picker/fund-picker';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsTableCards } from '@ui/table/table-cards';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { NOT_IN_SCOPE, financeErrorMessage, isMoney, safeValue } from '../shared/finance-errors';
import { amountLines, checkWords, differenceText, expectedOnStatement, firstOpenDay, isAmountOnly, lockSentence, round2, savedUnticked } from './check-figures';
import { CheckTicks } from './check-ticks';
import { RECONCILIATION_CODES, reconciliationCode, reconciliationErrorMessage } from './reconciliation-errors';
import { reconciliationPill } from './reconciliation-pill';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';

const DENOMINATIONS_KEY = 'Finance.CashDenominations';
/** What the server keeps of a reason. */
const REASON_MAX = 500;

/** A new check: its kind, and the account when it is known (`''` = the user picks it). */
export interface CheckStart {
  readonly kind: ReconciliationKind;
  readonly accountId: string;
}

/** What the window needs of an account to start a check (`AccountSummary`, or the lookup's row). */
export interface CheckAccount {
  readonly id: string;
  readonly number: string;
  readonly nameAr: string;
  readonly type: string;
  readonly isActive?: boolean;
  readonly balance?: number;
  readonly lastReconciledOn?: string | null;
}

/** One figure of the snapshot / preview grid. */
interface Figure {
  readonly label: string;
  readonly value: number | null;
  readonly danger?: boolean;
}

/**
 * «جرد خزينة» and «مطابقة بنك», each one window from start to end, and the record of a past one.
 * - `start`: a new check. The API works in steps (create, the count or the statement's balance, the cleared items, submit)
 *   and the window hides them. An account has one open check at most, so the window first looks for it and goes on with it,
 *   whoever started it; a 409 `OpenExists` means the same.
 * - A count needs nothing saved to show its difference: it is made, filled and submitted by the one press at the end, or left
 *   open by «حفظ وإكمال لاحقًا». A bank check is made by «متابعة», because its movements are read from the check.
 * - `reconciliationId`: the check of that id. A Draft is the same form (`…Prepare`); its unsaved values are saved when the
 *   window closes, except a reason, which the API takes only with the submit: the window says so first (`asking`).
 *   Before the submit the server's own difference is read and must be the one on screen: a movement posted meanwhile stops
 *   the press, and nothing is posted for a figure nobody saw.
 * - A difference goes to one fund: the general one unless the user picks another. An account holds every fund's money, so only
 *   who sees every fund may check it (`mayCheckAccounts`).
 * - Every press runs alone (`locked`), and the id of a check made here is kept (`made`), so a second try never makes another.
 *   A failed step keeps everything typed.
 * - PendingApproval (left from before NOAPP): «ترحيل الفرق», «إعادة إلى المسودة» and «إلغاء». 409 `SnapshotChanged`, or a
 *   preview that no longer matches the snapshot, shows the banner. Approved: the reason, the adjustment and the lock.
 * - The denominations come from `Finance.CashDenominations` for a caller holding `Finance.Settings.Manage`, else the server default.
 *   Who started an open check is named only for a caller of the finance employee lookup.
 */
@Component({
  selector: 'app-reconciliation-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsFundOffer, AmsFundPicker, AmsMenuButton, AmsOpener, AmsPill, AmsReasonDialog, AmsTableCards, CheckTicks, NgTemplateOutlet, RouterLink],
  templateUrl: './reconciliation-drawer.html',
  styleUrls: ['../shared/finance.scss', './reconciliations.scss'],
})
export class ReconciliationDrawer {
  protected readonly onPage = inject(AMS_DRAWER_PAGE, { optional: true }) !== null;
  private readonly api = inject(ReconciliationsApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly funds = inject(FundScopeStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly exporting = injectDocumentsExport('reconciliations', true);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly pill = reconciliationPill;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly isAmountOnly = isAmountOnly;
  protected readonly reasonMax = REASON_MAX;

  readonly reconciliationId = input<string | null>(null);
  readonly start = input<CheckStart | null>(null);
  /** The accounts a new check may be for; needed with `start` only. */
  readonly accounts = input<readonly CheckAccount[]>([]);
  readonly closed = output<void>();
  readonly changed = output<void>();

  private readonly cancelDialog = viewChild.required(AmsReasonDialog);
  private destroyed = false;

  /** The check made by this window, and the one it goes on with. */
  private readonly made = signal<string | null>(null);
  private readonly adopted = signal<string | null>(null);
  protected readonly id = computed(() => this.reconciliationId() ?? this.adopted());
  protected readonly isOpen = computed(() => this.id() !== null || this.start() !== null);
  protected readonly starting = computed(() => this.id() === null && this.start() !== null);
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it - the same list tab guard as its route (R2, SFW-FIX-4).
   * Not while something typed is unsaved: the page would open without it. */
  protected readonly pageLink = computed(() => (this.unsaved() || this.unkept() ? null : recordPageLink('reconciliation', this.id(), (p) => this.permissions.has(p))));

  protected readonly canPrepare = computed(() => mayCheckAccounts((p) => this.permissions.has(p)));
  protected readonly canOpenTransactions = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly reasonError = signal<string | null>(null);
  /** Set by a 409 `Reconciliation.SnapshotChanged`; cleared by «إعادة إلى المسودة». */
  protected readonly snapshotChanged = signal(false);
  /** The press that waits for a second one, because something typed would be lost by it. */
  protected readonly asking = signal<'close' | 'later' | null>(null);
  protected readonly askingText = computed(() => {
    const press = this.asking();
    if (!press) return null;
    if (press === 'close' && this.starting()) return 'لم يُحفظ ما كتبته. اضغط «تجاهل» لتخرج دون حفظه.';
    return `سبب الفرق لا يُحفظ إلا مع «${this.words().save}»، وستكتبه من جديد حين تكمل. اضغط «${press === 'later' ? 'حفظ وإكمال لاحقًا' : 'إغلاق'}» مرة أخرى للمتابعة دونه.`;
  });

  protected readonly detail = safeHttpResource<ReconciliationDetail>(() => {
    const id = this.id();
    return id ? `/api/finance/reconciliations/${id}` : undefined;
  });
  protected readonly detailError = computed(() => {
    const error = this.detail.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly d = computed(() => safeValue(this.detail));
  /** No control answers while a press is on its way, or until the check is read again after it. */
  protected readonly locked = computed(() => this.busy() || this.detail.isLoading());

  protected readonly kind = computed<ReconciliationKind>(() => this.d()?.kind ?? this.start()?.kind ?? 'CashCount');
  protected readonly isCash = computed(() => this.kind() === 'CashCount');
  protected readonly words = computed(() => checkWords(this.kind()));
  protected readonly editable = computed(() => this.d()?.status === 'Draft' && this.canPrepare());
  protected readonly editing = computed(() => (this.starting() && this.canPrepare()) || this.editable());

  // ─── header ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly title = computed(() => {
    const d = this.d();
    if (d) return `${enumLabel('reconciliationKind', d.kind)}: ${d.accountNameAr}`;
    if (this.detail.error()) return NOT_IN_SCOPE;
    const account = this.account();
    const kind = enumLabel('reconciliationKind', this.kind());
    return this.starting() ? (account ? `${kind}: ${account.nameAr}` : kind) : '';
  });
  /** The status, or «بفرق» / «بلا فرق» once it is approved. */
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = this.d();
    if (!d) return [];
    const result = reconciliationResult(d);
    return [result ? { label: enumLabel('frdState', result), tone: result === 'Matched' ? 'success' : 'warning' } : { label: reconciliationPill(d.status).label, tone: reconciliationPill(d.status).variant }];
  });
  protected readonly meta = computed(() => {
    const d = this.d();
    return d ? `${d.number} · حتى ${formatDateOnly(d.asOfDate)}` : '';
  });

  // ─── a new check ──────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly today = signal(todayCairo());
  protected readonly accountId = signal('');
  protected readonly date = signal('');
  protected readonly notes = signal('');
  protected readonly showNotes = signal(false);
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => {
    const type = this.isCash() ? 'Cash' : 'Bank';
    return this.accounts()
      .filter((a) => a.type === type && a.isActive !== false)
      .map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` }));
  });
  protected readonly account = computed(() => this.accounts().find((a) => a.id === this.accountId()) ?? null);
  /** «جُردت اليوم» / «طوبقت حتى اليوم»: no day is left to check, so nothing is asked. */
  protected readonly checkedToday = computed(() => {
    const account = this.starting() ? this.account() : null;
    return account ? checkedToday(account, this.today()) : null;
  });
  /** A day the API refuses, said as soon as it is chosen: after today, or not after the last check. */
  protected readonly dateProblem = computed(() => {
    if (!this.starting() || this.checkedToday() || !this.date()) return null;
    if (this.date() > this.today()) return 'التاريخ لا يكون بعد اليوم.';
    const first = firstOpenDay(this.account()?.lastReconciledOn);
    if (!first || this.date() >= first) return null;
    return `اختر تاريخًا بعد آخر ${this.words().name} (${formatDateOnly(this.account()?.lastReconciledOn)}).`;
  });
  protected readonly dateHint = computed(() => {
    const first = firstOpenDay(this.account()?.lastReconciledOn);
    const name = this.words().name;
    return first ? `آخر ${name} ${formatDateOnly(this.account()?.lastReconciledOn)}، فيبدأ التالي من ${formatDateOnly(first)}.` : 'لا يكون بعد اليوم.';
  });

  private readonly openCheck = safeRxResource({
    params: () => (this.starting() && this.accountId() ? this.accountId() : undefined),
    stream: ({ params }) => this.findOpen(params),
  });
  protected readonly searching = computed(() => this.openCheck.isLoading());

  private findOpen(accountId: string): Observable<ReconciliationSummary | null> {
    const read = (status: string) => this.api.list({ accountId, status, size: 1 });
    return forkJoin([read('Draft'), read('PendingApproval')]).pipe(map(([drafts, waiting]) => drafts.items[0] ?? waiting.items[0] ?? null));
  }

  // ─── who started an open check, and when ──────────────────────────────────────────────────────────────────────────
  private readonly continued = computed(() => {
    const d = this.d();
    return d && (d.status === 'Draft' || d.status === 'PendingApproval') && this.made() !== d.id ? d : null;
  });
  private readonly startedRow = safeRxResource({
    params: () => this.continued()?.accountId,
    stream: ({ params }) => this.findOpen(params),
  });
  private readonly starter = safeRxResource({
    params: () => {
      const by = this.continued()?.preparedBy;
      const named = this.permissions.has(FinancePermissions.Accounts.Manage) || this.permissions.has(FinancePermissions.Funds.AssignAccess);
      return by && by !== this.permissions.employeeId() && named ? by : undefined;
    },
    stream: ({ params }) => this.lookups.employees({ ids: [params] }),
  });
  protected readonly startedText = computed(() => {
    const d = this.continued();
    if (!d) return null;
    const row = this.startedRow.value();
    const by = d.preparedBy === this.permissions.employeeId() ? 'بواسطتك' : (this.starter.value()?.find((e) => e.id === d.preparedBy)?.fullNameAr ?? null);
    const said = [row?.id === d.id ? `منذ ${formatInstantCairo(row.createdAtUtc)}` : null, by === null || by === 'بواسطتك' ? by : `بواسطة ${by}`].filter(Boolean).join('، ');
    return `${d.kind === 'CashCount' ? 'جرد مفتوح' : 'مطابقة مفتوحة'}${said ? ` ${said}` : ''}. أكمل من حيث توقف.`;
  });

  // ─── what is typed ────────────────────────────────────────────────────────────────────────────────────────────────
  /** The count: one amount, or by denomination. */
  protected readonly amount = signal<number | null>(null);
  protected readonly byDenomination = signal(false);
  protected readonly counts = signal<Readonly<Record<string, number>>>({});
  private readonly hasCount = signal(false);
  protected readonly statement = signal<number | null>(null);
  protected readonly unticked = signal<ReadonlySet<string>>(new Set());
  protected readonly reason = signal('');
  /** «على أي صندوق؟»: null is the general one. */
  private readonly pickedFund = signal<string | null>(null);
  /** A program's pocket has less than the difference takes: the general fund adds the rest (association_docs#158). */
  protected readonly ask = new FundAsk();
  protected readonly fundId = computed(() => this.pickedFund() ?? this.funds.funds().find((f) => f.kind === 'General')?.id ?? '');
  protected readonly allFunds = this.funds.all;
  /** Typed and not saved yet: a read of the check never writes over it. */
  private readonly countDirty = signal(false);
  private readonly statementDirty = signal(false);
  private readonly ticksDirty = signal(false);
  private readonly reasonDirty = signal(false);
  /** What closing an open check saves. */
  protected readonly unsaved = computed(() => this.countDirty() || this.statementDirty() || this.ticksDirty());
  /** The API keeps a reason only with the submit. One hidden because there is no difference is not missed. */
  private readonly reasonTyped = computed(() => this.editing() && this.reasonDirty() && this.reason().trim() !== '' && this.difference() !== 0);
  /** What no save on closing keeps: the reason, and the date and the notes of a check not made yet. */
  private readonly unkept = computed(() => this.reasonTyped() || (this.starting() && (this.date() !== this.today() || this.notes().trim() !== '')));
  /** The ticks were saved from this window. */
  private ticksSaved = false;
  /** The save on closing failed once: closing again leaves without it. */
  private leaveAnyway = false;

  /** `Finance.CashDenominations` — only with `Finance.Settings.Manage` (never a 403); otherwise the server default list. */
  private readonly settings = safeHttpResource<readonly FinanceSettingItem[]>(() =>
    this.isCash() && this.editing() && this.permissions.has(FinancePermissions.Settings.Manage) ? '/api/finance/settings' : undefined,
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

  /** Bank statement only (the endpoint is 409 `WrongKind` on a cash count — never called then). */
  private readonly bankCheckId = computed(() => {
    const d = this.d();
    return d && d.kind === 'BankStatement' ? d.id : null;
  });
  protected readonly candidates = safeHttpResource<readonly ReconciliationCandidate[]>(() => {
    const id = this.bankCheckId();
    return id ? `/api/finance/reconciliations/${id}/candidates` : undefined;
  });
  protected readonly candidatesError = computed(() => {
    const error = this.candidates.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });

  constructor() {
    useTypedWork(() => this.isOpen() && (this.unsaved() || this.unkept()));
    inject(DestroyRef).onDestroy(() => (this.destroyed = true));
    this.funds.ensureLoaded();
    // Another check, or a new one: nothing typed for the last one stays.
    effect(() => {
      this.reconciliationId();
      const start = this.start();
      untracked(() => {
        this.made.set(null);
        this.adopted.set(null);
        this.today.set(todayCairo());
        this.accountId.set(start?.accountId ?? '');
        this.date.set(this.today());
        this.notes.set('');
        this.showNotes.set(false);
        this.clearTyped();
        this.pickedFund.set(null);
        this.ask.clear();
        this.error.set(null);
        this.reasonError.set(null);
        this.snapshotChanged.set(false);
        this.asking.set(null);
      });
    });
    effect(() => {
      const found = this.openCheck.value();
      untracked(() => {
        if (found && this.starting() && !this.busy()) this.adopted.set(found.id);
      });
    });
    effect(() => {
      const d = this.d();
      if (d) untracked(() => this.fill(d));
    });
    effect(() => {
      const rows = safeValue(this.candidates);
      untracked(() => {
        if (rows && !this.ticksDirty()) this.unticked.set(savedUnticked(rows, this.ticksSaved ? 0 : (this.d()?.statementBalance ?? null)));
      });
    });
  }

  private clearTyped(): void {
    this.amount.set(null);
    this.byDenomination.set(false);
    this.counts.set({});
    this.hasCount.set(false);
    this.statement.set(null);
    this.unticked.set(new Set());
    this.reason.set('');
    for (const dirty of [this.countDirty, this.statementDirty, this.ticksDirty, this.reasonDirty]) dirty.set(false);
    this.ticksSaved = false;
    this.leaveAnyway = false;
  }

  private fill(d: ReconciliationDetail): void {
    if (!this.countDirty()) {
      const byDenomination = d.cashCount.length > 0 && !isAmountOnly(d.cashCount);
      this.byDenomination.set(byDenomination);
      this.counts.set(byDenomination ? Object.fromEntries(d.cashCount.map((l) => [String(l.denomination), l.count])) : {});
      this.hasCount.set(byDenomination);
      this.amount.set(d.countedBalance);
    }
    if (!this.statementDirty()) this.statement.set(d.statementBalance);
    if (!this.reasonDirty()) this.reason.set(d.reason ?? '');
    if (d.status !== 'PendingApproval') this.snapshotChanged.set(false);
  }

  // ─── live figures ─────────────────────────────────────────────────────────────────────────────────────────────────
  protected countOf(denomination: number): number {
    return this.counts()[String(denomination)] ?? 0;
  }
  protected readonly countTotal = computed(() => round2(this.denominations().reduce((sum, d) => sum + d * this.countOf(d), 0)));
  /** What was counted, or what the statement says; null while nothing is typed. */
  protected readonly typed = computed<number | null>(() => {
    if (!this.isCash()) return this.statement();
    if (this.byDenomination()) return this.hasCount() ? this.countTotal() : null;
    return this.amount();
  });
  /** What the books say. Before a count is saved it is the account's balance, true for today only: for an earlier day, or
   * for a bank's movements, the check must be made first. */
  protected readonly book = computed<number | null>(() => {
    const d = this.d();
    if (this.isCash()) return d ? d.previewSystemBalance : this.date() === this.today() ? (this.account()?.balance ?? null) : null;
    const rows = safeValue(this.candidates);
    return d && rows ? expectedOnStatement(d.previewSystemBalance, rows, this.unticked()) : null;
  });
  protected readonly difference = computed<number | null>(() => {
    const typed = this.typed();
    const book = this.book();
    return typed === null || book === null ? null : round2(typed - book);
  });
  protected readonly differenceText = computed(() => differenceText(this.difference() ?? 0));
  /** The check's day: the difference is dated on it, and it locks the account up to it. */
  protected readonly day = computed(() => this.d()?.asOfDate ?? this.date());
  protected readonly lock = computed(() => lockSentence(this.day()));
  /** A count begun on an earlier day is compared with the books of that day. */
  protected readonly oldCount = computed(() => this.isCash() && this.editable() && this.day() < this.today());
  /** «متابعة»: the check must be made before its difference can be shown. */
  protected readonly mustBegin = computed(() => this.starting() && (!this.isCash() || this.book() === null));
  protected readonly saveLabel = computed(() => {
    if (this.mustBegin()) return 'متابعة';
    return this.difference() ? `${this.words().save} وتسجيل الفرق` : this.words().save;
  });

  /** The submit snapshot (PendingApproval / Approved). */
  protected readonly snapshotFigures = computed<readonly Figure[]>(() => {
    const d = this.d();
    if (!d || d.systemBalance === null) return [];
    return this.figures(d, d.systemBalance, d.outstandingIn, d.outstandingOut, d.difference);
  });
  /** The live re-check of one that is not approved and not edited here. */
  protected readonly previewFigures = computed<readonly Figure[]>(() => {
    const d = this.d();
    if (!d || this.editing() || (d.status !== 'Draft' && d.status !== 'PendingApproval')) return [];
    return this.figures(d, d.previewSystemBalance, d.previewOutstandingIn, d.previewOutstandingOut, d.previewDifference);
  });
  /** A submitted reconciliation whose live figures no longer match its snapshot — a post would be 409. */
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

  private figures(d: ReconciliationDetail, system: number, outIn: number, outOut: number, diff: number | null): Figure[] {
    const rows: Figure[] = [
      { label: 'رصيد السجل حتى التاريخ', value: system },
      { label: d.kind === 'CashCount' ? 'المعدود فعليًا' : 'رصيد الكشف', value: d.kind === 'CashCount' ? d.countedBalance : d.statementBalance },
    ];
    if (d.kind === 'BankStatement') {
      rows.push({ label: 'إيداعات في الطريق', value: outIn }, { label: 'مدفوعات لم تُصرف', value: outOut });
    }
    rows.push({ label: 'الفرق', value: diff, danger: diff !== null && diff !== 0 });
    return rows;
  }

  // ─── typing ───────────────────────────────────────────────────────────────────────────────────────────────────────
  private touch(dirty: { set(value: boolean): void }): void {
    dirty.set(true);
    this.leaveAnyway = false;
    this.asking.set(null);
    this.error.set(null);
  }

  protected setAccount(id: string | null): void {
    this.accountId.set(id ?? '');
    this.asking.set(null);
    this.error.set(null);
  }
  protected setDate(value: string): void {
    this.date.set(value);
    this.asking.set(null);
    this.error.set(null);
  }
  protected setNotes(value: string): void {
    this.notes.set(value);
    this.asking.set(null);
  }
  protected setAmount(value: number | null): void {
    this.amount.set(value);
    this.touch(this.countDirty);
  }
  protected setCount(denomination: number, raw: string): void {
    const parsed = Number.parseInt(raw, 10);
    const value = Number.isFinite(parsed) && parsed >= 0 ? Math.min(parsed, 1_000_000) : 0;
    this.counts.update((c) => ({ ...c, [String(denomination)]: value }));
    this.hasCount.set(true);
    this.touch(this.countDirty);
  }
  /** Between one amount and the denominations; a count by denomination gives its total to the amount. */
  protected switchCount(): void {
    if (this.byDenomination() && this.hasCount()) this.amount.set(this.countTotal());
    this.byDenomination.update((on) => !on);
    this.touch(this.countDirty);
  }
  protected setStatement(value: number | null): void {
    this.statement.set(value);
    this.touch(this.statementDirty);
  }
  protected toggle(ledgerEntryId: string): void {
    this.unticked.update((set) => {
      const next = new Set(set);
      if (!next.delete(ledgerEntryId)) next.add(ledgerEntryId);
      return next;
    });
    this.touch(this.ticksDirty);
  }
  protected tickAll(): void {
    this.unticked.set(new Set());
    this.touch(this.ticksDirty);
  }
  protected setFund(id: string | null): void {
    this.pickedFund.set(id || null);
    this.error.set(null);
    this.ask.clear();
  }
  protected setReason(value: string): void {
    this.reason.set(value);
    this.ask.clear();
    this.touch(this.reasonDirty);
    this.reasonError.set(null);
  }

  /** The count as the API keeps it; null when the denominations can't make the amount. */
  private lines(): readonly CashCountLineInput[] | null {
    if (!this.byDenomination()) return amountLines(this.amount() ?? 0, this.denominations());
    return this.denominations()
      .map((denomination) => ({ denomination, count: this.countOf(denomination) }))
      .filter((l) => l.count > 0);
  }

  /** What is wrong with a typed value; nothing typed is not wrong yet. */
  private valueProblem(): string | null {
    const typed = this.typed();
    if (typed === null) return null;
    if (!this.isCash()) return isMoney(Math.abs(typed)) ? null : 'رصيد الكشف مبلغ بمنزلتين عشريتين على الأكثر.';
    if (!isMoney(typed)) return 'المبلغ المعدود رقم غير سالب بمنزلتين عشريتين على الأكثر.';
    if (this.lines()) return null;
    return `لا يُحفظ هذا المبلغ كما هو: أصغر فئة معتمدة ${money(Math.min(...this.denominations()))} اكتب مبلغًا من مضاعفاتها، أو عُدّ بالفئات.`;
  }

  private problem(): string | null {
    if (this.starting()) {
      if (!this.accountId()) return `اختر ${this.words().account}.`;
      if (!this.date()) return `${this.words().date} مطلوب.`;
      const refused = this.checkedToday() ?? this.dateProblem();
      if (refused) return refused;
    }
    if (this.typed() === null) return this.isCash() ? 'اكتب المبلغ الذي عددته.' : 'اكتب رصيد كشف البنك.';
    return this.valueProblem();
  }

  // ─── the steps ────────────────────────────────────────────────────────────────────────────────────────────────────
  /** The check to write to: the open one, or a new one, once. `other`: another was already open on the account, and the
   * window now shows it - nothing typed is written to it before the user has seen it. */
  private async ensure(): Promise<{ readonly id: string; readonly other: boolean }> {
    const id = this.id() ?? this.made();
    if (id) return { id, other: false };
    const accountId = this.accountId();
    try {
      const created = await firstValueFrom(this.api.create({ accountId, kind: this.kind(), asOfDate: this.date(), notes: this.notes().trim() || null }));
      this.made.set(created.id);
      return { id: created.id, other: false };
    } catch (error: unknown) {
      if (reconciliationCode(error) !== RECONCILIATION_CODES.OpenExists) throw error;
      const found = await firstValueFrom(this.findOpen(accountId)).catch(() => null);
      if (!found) throw error;
      this.adopted.set(found.id);
      return { id: found.id, other: true };
    }
  }

  /** Saves what the window shows. The ticks go before the balance (`savedUnticked`). */
  private async put(id: string): Promise<void> {
    if (this.isCash()) {
      const lines = this.lines();
      if (this.typed() === null || !lines) return;
      await firstValueFrom(this.api.setCashCount(id, lines));
      this.countDirty.set(false);
      return;
    }
    const rows = safeValue(this.candidates);
    if (rows) {
      const unticked = this.unticked();
      await this.putTicks(id, rows.filter((r) => !unticked.has(r.ledgerEntryId)));
    }
    await this.putStatement(id);
  }
  private async putTicks(id: string, ticked: readonly ReconciliationCandidate[]): Promise<void> {
    await firstValueFrom(this.api.setClearedItems(id, ticked.map((r) => r.ledgerEntryId)));
    this.ticksSaved = true;
    this.ticksDirty.set(false);
  }
  private async putStatement(id: string): Promise<void> {
    const statement = this.statement();
    if (statement === null) return;
    await firstValueFrom(this.api.setStatementBalance(id, statement));
    this.statementDirty.set(false);
  }

  /** «متابعة»: makes the check and saves what is typed; a bank check starts with every movement ticked. */
  protected async begin(): Promise<void> {
    if (this.locked() || this.searching() || this.refuse(this.problem())) return;
    await this.run(async () => {
      const { id, other } = await this.ensure();
      if (other) return;
      if (!this.isCash()) await this.putTicks(id, await firstValueFrom(this.api.candidates(id)));
      await (this.isCash() ? this.put(id) : this.putStatement(id));
    });
  }

  /** «حفظ الجرد» / «حفظ المطابقة»: the last press - whatever is left of the steps, then the submit. */
  protected async finish(consent: FundConsent | null = null): Promise<void> {
    if (this.locked() || this.searching() || this.refuse(this.problem())) return;
    const difference = this.difference();
    if (difference === null) return;
    if (difference !== 0 && needsProgram(this.funds.all(), this.fundId())) {
      this.error.set(PICK_PROGRAM);
      return;
    }
    this.ask.clear();
    const reason = this.reason().trim();
    if (difference !== 0 && !reason) {
      this.reasonError.set('اكتب سبب الفرق.');
      return;
    }
    if (reason.length > REASON_MAX) {
      this.reasonError.set(`السبب ${REASON_MAX} حرف على الأكثر، وكتبت ${reason.length}.`);
      return;
    }
    await this.run(async () => {
      const { id, other } = await this.ensure();
      if (other) return;
      await this.put(id);
      const now = await firstValueFrom(this.api.get(id));
      if (now.previewDifference === null || round2(now.previewDifference) !== difference) {
        this.error.set('تغيّرت حركات الحساب وأنت تكتب، فتغيّر الفرق. راجعه ثم احفظ من جديد. لم يُسجَّل شيء.');
        return;
      }
      try {
        const result = await firstValueFrom(this.api.submit(id, difference === 0 ? null : reason, difference === 0 ? null : this.fundId() || null, consent));
        this.reasonDirty.set(false);
        this.posted(result.adjustmentNumber);
      } catch (error: unknown) {
        if (!this.ask.met(error, (answer) => this.finish(answer))) throw error;
      }
    });
  }

  /** «حفظ وإكمال لاحقًا»: the check stays open, and opens again where it was left. */
  protected async saveLater(): Promise<void> {
    if (this.locked() || this.searching() || this.refuse(this.starting() ? this.problem() : this.valueProblem())) return;
    if (this.reasonTyped() && this.asking() !== 'later') {
      this.asking.set('later');
      return;
    }
    let other = false;
    const saved = await this.run(async () => {
      const check = await this.ensure();
      other = check.other;
      if (!other) await this.put(check.id);
    });
    if (saved && !other) this.leaveOpen();
  }

  private leaveOpen(): void {
    this.toast.show(this.isCash() ? 'بقي الجرد مفتوحًا، وتكمله متى شئت.' : 'بقيت المطابقة مفتوحة، وتكملها متى شئت.', 'success');
    this.closed.emit();
  }

  /** ✕, Escape and «إلغاء»: an open check keeps what was typed; one that was never made asks first, and so does a
   * reason, which nothing here can keep. */
  protected async requestClose(): Promise<void> {
    if (this.busy()) return;
    if ((this.unkept() || (this.starting() && this.unsaved())) && this.asking() !== 'close' && !this.leaveAnyway) {
      this.asking.set('close');
      return;
    }
    const id = this.id();
    if (id && this.editable() && !this.leaveAnyway && this.unsaved()) {
      const saved = !this.refuse(this.valueProblem()) && (await this.run(() => this.put(id)));
      if (!saved) {
        this.leaveAnyway = true;
        return;
      }
      this.leaveOpen();
      return;
    }
    this.closed.emit();
  }

  /** PendingApproval left from before NOAPP: the same submit, with the stored reason. */
  protected async post(): Promise<void> {
    const d = this.d();
    if (!d || this.locked()) return;
    await this.run(async () => {
      const result = await firstValueFrom(this.api.submit(d.id, d.reason ?? null));
      this.posted(result.adjustmentNumber);
    });
  }

  private posted(adjustmentNumber: string | null): void {
    const saved = this.isCash() ? 'حُفظ الجرد' : 'حُفظت المطابقة';
    this.toast.show(adjustmentNumber ? `${saved}، وسُجِّل الفرق في ${adjustmentNumber}.` : `${saved} بلا فرق.`, 'success');
  }

  protected async returnToDraft(): Promise<void> {
    const d = this.d();
    if (!d || this.locked()) return;
    await this.run(async () => {
      await firstValueFrom(this.api.returnToDraft(d.id));
      this.snapshotChanged.set(false);
      this.toast.show(d.kind === 'CashCount' ? 'أُعيد الجرد إلى المسودة: راجع العد ثم احفظه.' : 'أُعيدت المطابقة إلى المسودة: راجع الكشف ثم احفظها.', 'success');
    });
  }

  protected async cancel(): Promise<void> {
    const d = this.d();
    if (!d || this.locked()) return;
    const reason = await this.cancelDialog().request();
    if (reason === null) return;
    await this.run(async () => {
      await firstValueFrom(this.api.cancel(d.id, reason));
      this.clearTyped();
      this.toast.show(d.kind === 'CashCount' ? 'أُلغي الجرد.' : 'أُلغيت المطابقة.', 'success');
    });
  }

  private refuse(problem: string | null): boolean {
    this.error.set(problem);
    return problem !== null;
  }

  /** One press at a time. Whatever happened, the check is read again; what is typed and not saved stays. */
  private async run(action: () => Promise<void>): Promise<boolean> {
    if (this.busy()) return false;
    this.busy.set(true);
    this.asking.set(null);
    this.error.set(null);
    this.reasonError.set(null);
    let done = true;
    try {
      await action();
    } catch (error: unknown) {
      done = false;
      const code = reconciliationCode(error);
      const message = reconciliationErrorMessage(error, this.errorDisplay);
      if (code === RECONCILIATION_CODES.SnapshotChanged) this.snapshotChanged.set(true);
      if (code === RECONCILIATION_CODES.ReasonRequired) this.reasonError.set(message);
      else this.error.set(message);
    } finally {
      if (!this.destroyed) {
        // A check made by this press is read only now, after its last step.
        if (this.id() === null) this.adopted.set(this.made());
        else {
          this.detail.reload();
          this.candidates.reload();
        }
        this.busy.set(false);
        this.changed.emit();
      }
    }
    return done && !this.destroyed;
  }
}
