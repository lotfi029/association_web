import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { NgTemplateOutlet } from '@angular/common';
import { firstValueFrom } from 'rxjs';
import { RouterLink } from '@angular/router';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { FundAsk, type FundConsent } from '@data/finance/fund-short';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanDetail, LoanInstallmentItem, LoanPaymentItem, LoanWriteOffItem } from '@data/finance/models/loan.model';
import type { BorrowerDetail } from '@data/finance/models/loan-setup.model';
import { enumLabel } from '@util/enum-labels';
import { Paper } from '@util/paper';
import { telHref, waHref } from '@util/phone';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AMS_DRAWER_PAGE, AmsDrawer, type DrawerChip } from '@ui/drawer/drawer';
import { AmsFundOffer } from '@ui/fund-offer/fund-offer';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { AmsTableCards } from '@ui/table/table-cards';
import { NOT_IN_SCOPE, safeValue } from '../../shared/finance-errors';
import { BorrowerEdit } from '../borrower/borrower-edit';
import { CollectDialog, CollectRequest } from '../collect-dialog/collect-dialog';
import { loanErrorMessage } from '../shared/loan-errors';
import { checkPill, displayStatusPill, installmentPill, loanStatusPill, percent } from '../shared/loan-view';
import { inOrder, liveWriteOff, loanBox, loanMain, loanMenu, mayReverseWriteOff, type LoanMenuId } from '../shared/loan-window';
import { LoanAction, type LoanActionKind } from './loan-action';
import { LoanSheet } from './loan-sheet';

/** One line of the folded schedule: an installment, or a run of paid ones. */
type ScheduleRow =
  | { readonly kind: 'one'; readonly key: string; readonly item: LoanInstallmentItem }
  | { readonly kind: 'run'; readonly key: string; readonly first: LoanInstallmentItem; readonly last: LoanInstallmentItem; readonly amount: number; readonly paid: number; readonly count: number };

const PAYMENT_COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'المستند', stackRole: 'main' },
  { key: 'date', label: 'تاريخ التحصيل' },
  { key: 'amount', label: 'المدفوع', numeric: true },
  { key: 'scheduled', label: 'المقرر', numeric: true },
  { key: 'check', label: 'التحقق', stackRole: 'wide' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

/**
 * One loan in one window (`?open=`), and the same content as its page (`/finance/loans/:id`, `AMS_DRAWER_PAGE`):
 * `GET /api/finance/loans/{id}` (`Finance.Loans.View`; a 404 reads «غير موجود أو خارج صناديقك», R3).
 * - From the top: what is late or comes next (`loanBox`); «القرض» = «سُدّد» + «الباقي» (+ what was written off, which the box
 *   says); the installments, each run of paid ones folded into one row; the collections; the loan's data; the contacts; the
 *   write-offs. Every figure is the API's.
 * - One main button by the loan's state (`loanMain`), and everything else under «…» (`loanMenu`), each gated like its call.
 * - An action that asks for something is asked here (`LoanAction`), in the place of the content, with its own button and
 *   «رجوع»; closing with something typed asks first. «تحصيل قسط» and «تعديل المستفيد» are windows over this one.
 * - The loan is read again after every call, a refused one too, and the buttons are off until it is.
 */
@Component({
  selector: 'app-loan-drawer',
  imports: [AmsTableCards, 
    AmsButton, AmsCellTemplateDirective, AmsDrawer, AmsFundOffer, AmsLeaveConfirm, AmsMenuButton, AmsOpener, AmsPill, AmsReasonDialog, AmsTable, BorrowerEdit, CollectDialog, LoanAction,
    LoanSheet, NgTemplateOutlet, RouterLink,
  ],
  templateUrl: './loan-drawer.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './loan-drawer.scss'],
})
export class LoanDrawer {
  private readonly api = inject(LoansApiService);
  private readonly readiness = inject(LoanReadinessStore);
  private readonly toast = inject(ToastBus);
  private readonly paper = inject(Paper);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly permissions = inject(PermissionService);
  private readonly injector = inject(Injector);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  /** On the loan's page there is no window header: the content says the name. */
  protected readonly onPage = inject(AMS_DRAWER_PAGE, { optional: true }) !== null;
  protected readonly exporting = injectDocumentsExport('loans', true);
  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly enumLabel = enumLabel;
  protected readonly displayStatusPill = displayStatusPill;
  protected readonly loanStatusPill = loanStatusPill;
  protected readonly installmentPill = installmentPill;
  protected readonly checkPill = checkPill;
  protected readonly paymentColumns = PAYMENT_COLUMNS;
  protected readonly paymentId = (p: LoanPaymentItem): string => p.transactionId;
  protected readonly paymentText = (p: LoanPaymentItem, key: string): string => (key === 'date' ? formatDateOnly(p.date) : key === 'scheduled' ? money(p.scheduled) : '');
  protected readonly telHref = telHref;
  protected readonly waHref = waHref;

  readonly loanId = input<string | null>(null);
  /** What to say on opening (a loan just registered whose payout was refused). */
  readonly notice = input<string | null>(null);
  /** The refusal of that payout, which waits: a short fund is asked about here. */
  readonly refusal = input<unknown>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  private readonly has = (p: string): boolean => this.permissions.has(p);
  protected readonly canViewTransactions = computed(() => this.has(FinancePermissions.Transactions.View));

  protected readonly detail = safeHttpResource<LoanDetail>(() => {
    const id = this.loanId();
    return id ? `/api/finance/loans/${id}` : undefined;
  });
  protected readonly loaded = computed(() => safeValue(this.detail) ?? null);
  protected readonly detailError = computed(() => {
    const e = this.detail.error();
    return e ? loanErrorMessage(e, this.errorDisplay) : null;
  });
  protected readonly box = computed(() => {
    const d = this.loaded();
    return d ? loanBox(d, todayCairo()) : null;
  });

  /**
   * FRD W6 (LoanWinC): the schedule with each run of two or more paid installments as one row («1–6», the dates' span, the
   * run's sums); «عرض كل الأقساط» lists every installment again.
   */
  protected readonly scheduleExpanded = signal(false);
  private readonly schedule = computed(() => inOrder(this.loaded()?.schedule ?? []));
  protected readonly scheduleRows = computed(() => {
    const out: ScheduleRow[] = [];
    let run: LoanInstallmentItem[] = [];
    const flush = (): void => {
      if (run.length >= 2 && !this.scheduleExpanded()) {
        out.push({ kind: 'run', key: `run-${run[0].seqNo}`, first: run[0], last: run[run.length - 1], amount: run.reduce((t, i) => t + i.amount, 0), paid: run.reduce((t, i) => t + i.paidAmount, 0), count: run.length });
      } else {
        for (const i of run) out.push({ kind: 'one', key: `i-${i.seqNo}`, item: i });
      }
      run = [];
    };
    for (const i of this.schedule()) {
      if (i.state === 'Paid') run.push(i);
      else {
        flush();
        out.push({ kind: 'one', key: `i-${i.seqNo}`, item: i });
      }
    }
    flush();
    return out;
  });
  protected readonly hasPaidRuns = computed(() => this.schedule().some((i, n, all) => i.state === 'Paid' && all[n + 1]?.state === 'Paid'));

  // ─── the header ─────────────────────────────────────────────────────────────────────────────
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = this.loaded();
    if (!d) return [];
    const st = displayStatusPill(d.loan.figures.displayStatus);
    return [{ label: st.label, tone: st.variant }, { label: d.loan.productNameAr, tone: 'neutral' }];
  });
  protected readonly meta = computed(() => {
    const d = this.loaded();
    return d ? `قرض حسن · ${d.loan.number}` : null;
  });
  protected readonly title = computed(() => {
    const d = this.loaded();
    if (d) return d.loan.borrowerName;
    return this.detail.error() ? NOT_IN_SCOPE : '';
  });

  private readonly borrower = safeHttpResource<BorrowerDetail>(() => {
    const d = this.loaded();
    return d ? `/api/finance/borrowers/${d.loan.borrowerId}` : undefined;
  });
  /** The borrower's other loans (chips linking to their pages). */
  protected readonly otherLoans = computed(() => {
    const d = this.loaded();
    const b = safeValue(this.borrower);
    return d && b ? b.loans.filter((l) => l.id !== d.loan.id) : [];
  });

  // ─── the buttons ────────────────────────────────────────────────────────────────────────────
  protected readonly main = computed(() => {
    const d = this.loaded();
    return d ? loanMain(d.loan, this.has, d.payoutAccountId !== null) : null;
  });
  protected readonly menu = computed(() => {
    const d = this.loaded();
    return d ? loanMenu(d, this.has).map((m) => (m.id === 'print' ? { ...m, disabled: this.exporting.printing() } : m)) : [];
  });
  /** The write-off that may be reversed here, if any. */
  protected readonly reversible = computed(() => {
    const d = this.loaded();
    return d && mayReverseWriteOff(d, this.has) ? liveWriteOff(d) : null;
  });

  private readonly calling = signal(false);
  /** A call runs, or the loan is being read again after one. */
  protected readonly busy = computed(() => this.calling() || this.detail.isLoading());
  protected readonly error = signal<string | null>(null);
  /** The loan fund was short for the payout (association_docs#157). */
  protected readonly fundAsk = new FundAsk();

  private readonly asked = signal<LoanActionKind | null>(null);
  /** The action asked in the window, while the loan still takes it. */
  protected readonly panel = computed<LoanActionKind | null>(() => {
    const asked = this.asked();
    const allowed =
      asked === 'payout' ? this.main()?.action === 'payout' : asked === 'reverse' ? this.reversible() !== null : this.menu().some((m) => m.id === asked);
    return allowed ? asked : null;
  });
  private readonly action = viewChild(LoanAction);
  protected readonly saveLabel = computed(() => this.action()?.saveLabel() ?? 'حفظ');
  protected readonly typed = computed(() => this.panel() !== null && (this.action()?.dirty() ?? false));

  private readonly cancelDialog = viewChild.required(AmsReasonDialog);
  private readonly leave = viewChild.required(AmsLeaveConfirm);
  /** «تعديل المستفيد»: the borrower's id while its window is open over this one. */
  protected readonly borrowerEdit = signal<string | null>(null);
  protected readonly collect = signal<CollectRequest | null>(null);

  protected ask(kind: LoanActionKind): void {
    this.say(null);
    this.asked.set(kind);
  }

  protected async pressMain(): Promise<void> {
    const d = this.loaded();
    const main = this.main();
    if (!d || !main || this.busy()) return;
    switch (main.action) {
      case 'payout':
        this.ask('payout');
        break;
      case 'collect':
        this.collect.set({ loanId: d.loan.id });
        break;
      case 'post':
        await this.postWaiting(d.loan.id, null);
        break;
      case 'activate':
        await this.run(async () => {
          await firstValueFrom(this.api.activate(d.loan.id));
          return 'فُعّل القرض';
        });
        break;
    }
  }

  /** Posts the payout that waits, from its own account. */
  private async postWaiting(loanId: string, consent: FundConsent | null): Promise<void> {
    await this.run(
      async () => {
        await firstValueFrom(this.api.postPayout(loanId, null, consent));
        return `صُرف القرض ورُحّل المستند ${this.loaded()?.payoutNumber ?? ''}`.trim();
      },
      (answer) => this.postWaiting(loanId, answer),
    );
  }

  protected async choose(id: string): Promise<void> {
    const d = this.loaded();
    if (!d || this.busy()) return;
    switch (id as LoanMenuId) {
      case 'borrower':
        this.borrowerEdit.set(d.loan.borrowerId);
        break;
      case 'print':
        this.paper.print(() => void this.exporting.print(d.loan.id, { wanted: () => this.loanId() === d.loan.id }));
        break;
      case 'cancel': {
        const reason = await this.cancelDialog().request();
        if (!reason) return;
        await this.run(async () => {
          await firstValueFrom(this.api.cancel(d.loan.id, reason));
          return 'أُلغي القرض';
        });
        break;
      }
      default:
        this.ask(id as LoanActionKind);
    }
  }

  /** The action's own button. A refused one stays open with everything typed. */
  protected async save(): Promise<void> {
    const action = this.action();
    if (!action || this.busy()) return;
    const problem = action.problem();
    this.say(problem);
    if (problem) return;
    await this.sendAction(action, null);
  }

  private async sendAction(action: LoanAction, consent: FundConsent | null): Promise<void> {
    if (await this.run(() => action.send(consent), (answer) => this.sendAction(action, answer))) this.showLoan();
  }

  /** `call` answers with what to say once it is done; `again` sends it with the answer to a short fund. True when it went through. */
  private async run(call: () => Promise<string>, again?: (consent: FundConsent) => Promise<void>): Promise<boolean> {
    if (this.busy()) return false;
    this.calling.set(true);
    this.say(null);
    try {
      this.toast.show(await call(), 'success');
      return true;
    } catch (error: unknown) {
      if (again && this.fundAsk.met(error, again)) return false;
      this.say(loanErrorMessage(error, this.errorDisplay));
      return false;
    } finally {
      this.reload();
      this.calling.set(false);
    }
  }

  private say(message: string | null): void {
    this.fundAsk.clear();
    this.error.set(message);
  }

  // ─── leaving an action, or the window ───────────────────────────────────────────────────────
  private mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.calling(), changed: this.typed() });
  }

  protected async back(): Promise<void> {
    if (!(await this.mayLeave())) return;
    this.say(null);
    this.showLoan();
  }

  protected async close(): Promise<void> {
    if (await this.mayLeave()) this.closed.emit();
  }

  /** Back to the loan's content; its button had the focus, so it goes to the first one that is there now. */
  private showLoan(): void {
    this.asked.set(null);
    afterNextRender(() => this.host.querySelector<HTMLElement>('[data-testid="loan-actions"] button:not(:disabled), [data-testid="drawer-close"]')?.focus(), { injector: this.injector });
  }

  constructor() {
    // A short fund was asked about for the account and date sent: other ones are a new press.
    effect(() => {
      this.action()?.answers();
      untracked(() => this.fundAsk.clear());
    });
    effect(() => {
      this.loanId();
      untracked(() => {
        this.asked.set(null);
        this.scheduleExpanded.set(false);
        this.borrowerEdit.set(null);
        this.collect.set(null);
        this.say(this.notice());
        const id = this.loanId();
        if (id) this.fundAsk.met(this.refusal(), (answer) => this.postWaiting(id, answer));
      });
    });
  }

  protected onCollected(): void {
    this.collect.set(null);
    this.say(null);
    this.reload();
  }

  protected reload(): void {
    // C-4: after any action here (the payout included) the available balance may have moved.
    this.readiness.refresh();
    this.detail.reload();
    this.borrower.reload();
    this.changed.emit();
  }

  protected async download(w: LoanWriteOffItem): Promise<void> {
    const d = this.loaded();
    if (!d || !w.hasAttachment) return;
    try {
      await this.api.downloadWriteOffFile(d.loan.id, w.id, w.attachmentFileName ?? 'مستند الإعفاء');
    } catch (error: unknown) {
      this.say(loanErrorMessage(error, this.errorDisplay));
    }
  }
}
