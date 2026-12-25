import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { RouterLink } from '@angular/router';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanDetail, LoanInstallmentItem } from '@data/finance/models/loan.model';
import type { DrawerChip } from '@ui/drawer/drawer';
import type { BorrowerDetail, LoanAccountLookupItem } from '@data/finance/models/loan-setup.model';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { telHref, waHref } from '@util/phone';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsMeter } from '@ui/meter/meter';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { NOT_IN_SCOPE, safeValue } from '../../shared/finance-errors';
import { loanErrorMessage } from '../shared/loan-errors';
import { checkPill, displayStatusPill, installmentPill, loanStatusPill, percent } from '../shared/loan-view';
import { BorrowerEdit } from '../borrower/borrower-edit';
import { CollectDialog, CollectRequest } from '../collect-dialog/collect-dialog';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { LoanSetupHint } from '../start/loan-setup-hint';
import { safeHttpResource } from '@util/safe-resource';

const TABS: readonly DrawerTab[] = [
  { id: 'summary', label: 'ملخص' },
  { id: 'schedule', label: 'الأقساط' },
  { id: 'payments', label: 'المدفوعات' },
  { id: 'contacts', label: 'التواصل' },
  { id: 'actions', label: 'الإجراءات' },
];

/**
 * R2W2 (G5-B, prototype `lnstmt`): one loan — `GET /api/finance/loans/{id}` (`Finance.Loans.View`; a 404 reads
 * «غير موجود أو خارج صناديقك», R3). Rendered as an overlay from the loans list (`?open=`) and inline as the loan page
 * (`/finance/loans/:id`, `detail()`).
 * - Header: the borrower, the display + lifecycle pills, the number, «قرض متزامن»; chips to the borrower's other loans
 *   (`GET /borrowers/{borrowerId}`).
 * - KPI strip: remaining, late, first unpaid, the payment ratio meter. Every figure is the API's (rule 1).
 * - Tabs: «ملخص» (terms, dates, guarantor, the sheet's three figure rows), «الأقساط» (the schedule with its states),
 *   «المدفوعات» (collection order, the check, review flag, document link, reversed), «التواصل», «الإجراءات».
 * - «طباعة الكشف»: the sheet layout (G5-A) in `ams-print-page` (A4, the letterhead with the logo).
 * The actions by permission × lifecycle are added by R2W3 (payout, cancel, approve, edit), R2W4 (collect) and R2W5
 * (write-off, contacts).
 */
/** One line of the collapsed schedule: an installment, or a run of paid ones. */
type ScheduleRow =
  | { readonly kind: 'one'; readonly key: string; readonly item: LoanInstallmentItem }
  | { readonly kind: 'run'; readonly key: string; readonly first: LoanInstallmentItem; readonly last: LoanInstallmentItem; readonly amount: number; readonly paid: number; readonly count: number };

@Component({
  selector: 'app-loan-drawer',
  imports: [AmsButton, AmsDrawer, AmsField, AmsMeter, AmsPill, AmsPrintPage, AmsReasonDialog, BorrowerEdit, CollectDialog, LoanSetupHint, RouterLink],
  templateUrl: './loan-drawer.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './loan-drawer.scss'],
})
export class LoanDrawer {
  private readonly api = inject(LoansApiService);
  private readonly readiness = inject(LoanReadinessStore);
  private readonly store = inject(LoanSetupStore);
  private readonly toast = inject(ToastBus);
  private readonly errorDisplay = inject(ErrorDisplayService);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly enumLabel = enumLabel;
  protected readonly displayStatusPill = displayStatusPill;
  protected readonly loanStatusPill = loanStatusPill;
  protected readonly installmentPill = installmentPill;
  protected readonly checkPill = checkPill;
  protected readonly telHref = telHref;
  protected readonly waHref = waHref;
  protected readonly tabs = TABS;

  readonly loanId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly activeTabId = signal('summary');
  protected readonly canViewTransactions = computed(() => this.permissions.has(FinancePermissions.Transactions.View));

  protected readonly detail = safeHttpResource<LoanDetail>(() => {
    const id = this.loanId();
    return id ? `/api/finance/loans/${id}` : undefined;
  });
  protected readonly loaded = computed(() => safeValue(this.detail) ?? null);
  protected readonly detailError = computed(() => {
    const e = this.detail.error();
    return e ? loanErrorMessage(e, this.errorDisplay) : null;
  });
  /**
   * FRD W6 (LoanWinC): the schedule with each run of two or more paid installments as one row («1–6», the dates' span, the
   * run's sums); «عرض كل الأقساط» lists every installment again.
   */
  protected readonly scheduleExpanded = signal(false);
  protected readonly scheduleRows = computed(() => {
    // The API's schedule is not in installment order: sort by the installment number first.
    const items = [...(this.loaded()?.schedule ?? [])].sort((a, b) => a.seqNo - b.seqNo);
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
    for (const i of items) {
      if (i.state === 'Paid') run.push(i);
      else {
        flush();
        out.push({ kind: 'one', key: `i-${i.seqNo}`, item: i });
      }
    }
    flush();
    return out;
  });
  protected readonly hasPaidRuns = computed(() => {
    const items = [...(this.loaded()?.schedule ?? [])].sort((a, b) => a.seqNo - b.seqNo);
    return items.some((i, n) => i.state === 'Paid' && items[n + 1]?.state === 'Paid');
  });

  /** FRD W6: the window band - the display status and the funding type as chips, «قرض حسن · <number>» as the meta. */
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

  // ─── actions (R2W3): by permission × lifecycle; each call is gated like its button ─────────────────────────
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Loans.Manage));
  /** NOAPP: «تفعيل» (`POST /{id}/activate`) — Loans.Manage or Loans.Setup. */
  protected readonly canActivate = computed(() => this.permissions.hasAny([FinancePermissions.Loans.Manage, FinancePermissions.Loans.Setup]));
  /** «تعديل المستفيد»: the borrower's id while its window is open over this one. */
  protected readonly borrowerEdit = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly panel = signal<'payout' | 'edit' | 'opening' | 'writeoff' | 'contact' | null>(
    null,
  );
  protected readonly cancelOpen = signal(false);

  private has(...statuses: readonly string[]): LoanDetail | null {
    const d = this.loaded();
    return d && statuses.includes(d.loan.status) ? d : null;
  }
  protected readonly mayPayout = computed(() => this.canManage() && !!this.has('Draft'));
  protected readonly mayCancel = computed(
    () => this.canManage() && !!this.has('Draft', 'AwaitingApproval', 'PayoutPending'),
  );
  protected readonly mayActivate = computed(
    () => this.canActivate() && !!this.has('AwaitingApproval'),
  );
  /** The plain edit is for a normal loan; an opening loan answers it 409 `Loan.InvalidTransition` (R2-FIX-1 I-1). */
  protected readonly mayEdit = computed(
    () =>
      this.canManage() &&
      !this.loaded()?.loan.isOpeningBalance &&
      !!this.has('Draft', 'AwaitingApproval'),
  );
  /** R2W-FU4 (I-1): «تعديل البيانات الافتتاحية» (`PUT /{id}/opening`, Loans.Setup). The API alone knows the lock (a
   * collection or a write-off) — the web never guesses it: 409 `Loan.OpeningLocked` reads «… لا يمكن التعديل». */
  protected readonly mayEditOpening = computed(
    () =>
      this.permissions.has(FinancePermissions.Loans.Setup) &&
      !!this.loaded()?.loan.isOpeningBalance &&
      !!this.has('Active', 'AwaitingApproval'),
  );
  // R2W5: write-off (Active, Loans.WriteOff — a Draft entry, «ترحيل» posts it (NOAPP)) and the contact log (Loans.Collect)
  protected readonly mayWriteOff = computed(() => this.permissions.has(FinancePermissions.Loans.WriteOff) && !!this.has('Active'));
  protected readonly mayContact = computed(() => this.permissions.has(FinancePermissions.Loans.Collect) && !!this.loaded());
  protected readonly writeOffReason = signal('');
  protected readonly writeOffFile = signal<File | null>(null);
  protected onWriteOffFile(event: Event): void {
    this.writeOffFile.set((event.target as HTMLInputElement).files?.[0] ?? null);
  }
  protected async requestWriteOff(): Promise<void> {
    const d = this.has('Active');
    if (!d || !this.mayWriteOff() || !this.writeOffReason().trim()) return;
    await this.run(async () => {
      await firstValueFrom(this.api.requestWriteOff(d.loan.id, this.writeOffReason().trim(), this.writeOffFile()));
      this.toast.show('سُجّل الإعفاء كمسودة — رحّله من «التسويات البسيطة»', 'success');
      this.panel.set(null);
      this.writeOffReason.set('');
      this.writeOffFile.set(null);
    });
  }
  protected readonly reasonOptions = enumOptions('contactReason');
  protected readonly outcomeOptions = enumOptions('contactOutcome');
  protected readonly contactReason = signal<string | null>(null);
  protected readonly contactOutcome = signal<string | null>(null);
  protected readonly contactFollowUp = signal('');
  protected readonly contactNote = signal('');
  protected async addContact(): Promise<void> {
    const d = this.loaded();
    if (!d || !this.mayContact() || !this.contactReason() || !this.contactOutcome()) return;
    await this.run(async () => {
      await firstValueFrom(this.api.addContact(d.loan.id, { reason: this.contactReason()!, outcome: this.contactOutcome()!, followUpOn: this.contactFollowUp() || null, note: this.contactNote().trim() || null }));
      this.toast.show('سُجّل التواصل', 'success');
      this.panel.set(null);
      this.contactReason.set(null);
      this.contactOutcome.set(null);
      this.contactFollowUp.set('');
      this.contactNote.set('');
    });
  }
  protected readonly mayCollect = computed(() => this.permissions.has(FinancePermissions.Loans.Collect) && !!this.has('Active'));
  /** R2W4: the one collection dialog (G4-B). */
  protected readonly collect = signal<CollectRequest | null>(null);
  protected openCollect(): void {
    const d = this.has('Active');
    if (d && this.mayCollect()) this.collect.set({ loanId: d.loan.id, prefillAmount: d.loan.figures.amountThisMonth || null });
  }
  protected onCollected(): void {
    this.collect.set(null);
    this.reload();
  }

  // payout
  protected readonly accounts = safeHttpResource<readonly LoanAccountLookupItem[]>(() => (this.panel() === 'payout' ? '/api/finance/loans/lookups/accounts' : undefined));
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` })));
  /** LD-4 / C-9: an empty account picker shows the ① sentence from the readiness lines, never the access message. */
  protected readonly hints = injectLoanSetupHints();
  protected readonly accountEmpty = computed(() => this.accounts.hasValue() && this.accountOptions().length === 0);
  protected readonly payoutAccount = signal<string | null>(null);
  protected readonly payoutDate = signal(todayCairo());
  protected readonly payoutReference = signal('');

  protected async requestPayout(): Promise<void> {
    const d = this.has('Draft');
    if (!d || !this.canManage() || !this.payoutAccount()) return;
    await this.run(async () => {
      const doc = await firstValueFrom(this.api.payout(d.loan.id, { accountId: this.payoutAccount()!, date: this.payoutDate() || null, method: null, reference: this.payoutReference().trim() || null }));
      this.toast.show(`أُنشئ مستند الصرف ${doc.number} — رحّله من «الحركات المالية»`, 'success');
      this.panel.set(null);
    });
  }

  protected async cancelLoan(reason: string): Promise<void> {
    const d = this.has('Draft', 'AwaitingApproval', 'PayoutPending');
    if (!d || !this.canManage()) return;
    await this.run(async () => {
      await firstValueFrom(this.api.cancel(d.loan.id, reason));
      this.toast.show('أُلغي القرض', 'success');
    });
  }

  protected async activate(): Promise<void> {
    const d = this.has('AwaitingApproval');
    if (!d || !this.canActivate()) return;
    await this.run(async () => {
      await firstValueFrom(this.api.activate(d.loan.id));
      this.toast.show('فُعّل القرض', 'success');
    });
  }

  // edit (Draft / AwaitingApproval): project, dates, guarantor, notes
  protected readonly projectOptions = computed<readonly FieldOption[]>(() => this.store.activeProjects().map((p) => ({ value: p.id, label: p.nameAr })));
  protected readonly editProject = signal<string | null>(null);
  protected readonly editRegistration = signal('');
  protected readonly editOverride = signal('');
  protected readonly editGuarantor = signal('');
  protected readonly editGuarantorNid = signal('');
  protected readonly editGuarantorPhone = signal('');
  protected readonly editNotes = signal('');

  // opening figures (I-1): project, dates, guarantor, notes + what was collected before the system and its date
  protected readonly editCollected = signal('');
  protected readonly editAsOf = signal('');

  protected openEditOpening(): void {
    const d = this.loaded();
    if (!d || !this.mayEditOpening()) return;
    void this.store.ensureLoaded();
    this.editProject.set(d.loan.projectId);
    this.editRegistration.set(d.loan.registrationDate);
    this.editOverride.set(d.loan.executionDateOverride ?? '');
    this.editGuarantor.set(d.loan.guarantorName ?? '');
    this.editGuarantorNid.set(d.loan.guarantorNationalId ?? '');
    this.editGuarantorPhone.set(d.loan.guarantorPhone ?? '');
    this.editNotes.set(d.notes ?? '');
    this.editCollected.set(String(d.openingCollected));
    this.editAsOf.set(d.openingAsOfDate ?? '');
    this.panel.set('opening');
  }

  protected async saveOpening(): Promise<void> {
    const d = this.loaded();
    const collected = Number(this.editCollected().replace(/,/g, ''));
    if (
      !d ||
      !this.mayEditOpening() ||
      !this.editProject() ||
      !this.editRegistration() ||
      !this.editAsOf() ||
      !Number.isFinite(collected)
    )
      return;
    await this.run(async () => {
      await firstValueFrom(
        this.api.updateOpening(d.loan.id, {
          projectId: this.editProject()!,
          registrationDate: this.editRegistration(),
          executionDateOverride: this.editOverride() || null,
          guarantor: this.editGuarantor().trim()
            ? {
                name: this.editGuarantor().trim(),
                nationalId: this.editGuarantorNid().trim() || null,
                phone: this.editGuarantorPhone().trim() || null,
              }
            : null,
          notes: this.editNotes().trim() || null,
          collectedToDate: collected,
          asOfDate: this.editAsOf(),
        }),
      );
      this.toast.show('حُفظت البيانات الافتتاحية', 'success');
      this.panel.set(null);
    });
  }

  protected openEdit(): void {
    const d = this.has('Draft', 'AwaitingApproval');
    if (!d) return;
    void this.store.ensureLoaded();
    this.editProject.set(d.loan.projectId);
    this.editRegistration.set(d.loan.registrationDate);
    this.editOverride.set(d.loan.executionDateOverride ?? '');
    this.editGuarantor.set(d.loan.guarantorName ?? '');
    this.editGuarantorNid.set(d.loan.guarantorNationalId ?? '');
    this.editGuarantorPhone.set(d.loan.guarantorPhone ?? '');
    this.editNotes.set(d.notes ?? '');
    this.panel.set('edit');
  }

  protected async saveEdit(): Promise<void> {
    const d = this.has('Draft', 'AwaitingApproval');
    if (!d || !this.canManage() || !this.editProject() || !this.editRegistration()) return;
    await this.run(async () => {
      await firstValueFrom(
        this.api.update(d.loan.id, {
          projectId: this.editProject()!,
          registrationDate: this.editRegistration(),
          executionDateOverride: this.editOverride() || null,
          guarantor: this.editGuarantor().trim() ? { name: this.editGuarantor().trim(), nationalId: this.editGuarantorNid().trim() || null, phone: this.editGuarantorPhone().trim() || null } : null,
          notes: this.editNotes().trim() || null,
        }),
      );
      this.toast.show('حُفظ القرض', 'success');
      this.panel.set(null);
    });
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await action();
      this.reload();
    } catch (error: unknown) {
      this.actionError.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  constructor() {
    effect(() => {
      this.loanId();
      untracked(() => {
        this.activeTabId.set('summary');
        this.panel.set(null);
        this.actionError.set(null);
        this.borrowerEdit.set(null);
        this.payoutAccount.set(null);
        this.payoutDate.set(todayCairo());
      });
    });
  }

  protected reload(): void {
    // C-4: after any action here (the payout included) the available balance may have moved.
    this.readiness.refresh();
    this.detail.reload();
    this.borrower.reload();
    this.changed.emit();
  }

  protected print(): void {
    window.print();
  }
}
