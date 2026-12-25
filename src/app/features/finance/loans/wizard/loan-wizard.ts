import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { BorrowersApiService } from '@data/finance/borrowers-api.service';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { LoansApiService } from '@data/finance/loans-api.service';
import type {
  LoanAccountLookupItem,
  LoanProductLookupItem,
  LoanSettings,
  BorrowerDetail,
} from '@data/finance/models/loan-setup.model';
import type { RegisterLoanCommand } from '@data/finance/models/loan.model';
import { isNationalId, nationalIdMessage } from '@util/national-id';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsStepper, StepperStep } from '@ui/stepper/stepper';
import { problemCode, safeValue } from '../../shared/finance-errors';
import { BorrowerEdit } from '../borrower/borrower-edit';
import { loanErrorMessage, takenBorrowerId } from '../shared/loan-errors';
import { loanStatusPill, percent } from '../shared/loan-view';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { LoanSetupHint } from '../start/loan-setup-hint';
import { safeHttpResource } from '@util/safe-resource';

const STEP_LABELS = ['المستفيد', 'التمويل', 'مراجعة وحفظ'] as const;
/** I-1 opening mode: the extra step between the funding and the review. */
const OPENING_STEP_LABELS = [
  'المستفيد',
  'التمويل',
  'ما تم تحصيله حتى الآن',
  'مراجعة وحفظ',
] as const;

/** One row of the opening review's schedule preview (amounts only — the due dates are the server's, after saving). */
export interface OpeningScheduleRow {
  readonly seqNo: number;
  readonly amount: number;
  readonly paid: number;
}

/**
 * The opening preview: `months` installments of `installment` (the last one `lastInstallment`), and what was collected
 * before the system laid on them in order — the sheet's rule (installments are counted by amount, «Q by amount»).
 */
export function openingSchedule(
  months: number,
  installment: number,
  lastInstallment: number,
  collected: number,
): readonly OpeningScheduleRow[] {
  let left = Math.max(0, collected);
  return Array.from({ length: months }, (_, i) => {
    const amount = i === months - 1 ? lastInstallment : installment;
    const paid = Math.min(amount, left);
    left = Math.round((left - paid) * 100) / 100;
    return { seqNo: i + 1, amount, paid };
  });
}

/** `yyyy-MM-dd` + n days (string arithmetic through UTC — no local time zone involved). */
function addDays(date: string, days: number): string {
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * R2W3 (G3-B, prototype `lnlist` «تسجيل قرض جديد»): the register-loan wizard, a wide drawer with `ams-stepper`, opened by
 * «قرض جديد» (`?new=1` on `floan.loans`, `Finance.Loans.Manage`).
 * 1. «المستفيد»: the national ID (14 digits, live) → `GET /borrowers?search=<nid>`. Found → the borrower card and its
 *    loans (`GET /borrowers/{id}`), with «قرض متزامن» when one is Active or PayoutPending.
 *    Not found → the new-borrower fields (name, phone, center → village, notes).
 * 2. «التمويل»: an active funding type (its terms read-only), project, registration date, the execution-date override
 *    («فارغ = التسجيل + N يوم», N from `GET /loans/settings`), the guarantor (optional, collapsed).
 * 3. «مراجعة وحفظ»: the plain sentence, «حفظ» → `POST /loans`; then «صرف القرض الآن» (an account from
 *    `/loans/lookups/accounts` + date) → `POST /loans/{id}/payout`, which creates and posts the payout document in the one
 *    request (NOAPP). A concurrent loan is only marked: since NOAPP the API saves it as a Draft like any other, and it is
 *    paid out here too.
 * R2W-FU4 (I-1, `mode = 'opening'`, «قرض قائم», `Finance.Loans.Setup`): the same steps 1–2, then «ما تم تحصيله حتى الآن»
 * (`collectedToDate` 0 … < net due, live; `asOfDate` ≤ today and ≥ the execution date), then a review that previews the
 * installments with the first ones filled by that amount (`openingSchedule`) → `POST /loans/opening`. No payout step:
 * the money left before the system. Every opening loan waits for «تفعيل القرض» on its page.
 * Codes: `Loan.NationalIdTaken` → «found» with `extensions.borrowerId`; `Loan.VillageNotInCenter` → step 1;
 * `Loan.ProductInactive` → step 2; `Loan.FundMissing`, `Loan.AccountNotInLoanFund`, `Finance.InsufficientBalance` → the
 * way-out text.
 */
@Component({
  selector: 'app-loan-wizard',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, AmsStepper, BorrowerEdit, LoanSetupHint, RouterLink],
  templateUrl: './loan-wizard.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
})
export class LoanWizard {
  private readonly loans = inject(LoansApiService);
  private readonly borrowers = inject(BorrowersApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly store = inject(LoanSetupStore);
  protected readonly money = money;
  protected readonly percent = percent;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly loanStatusPill = loanStatusPill;

  readonly open = input(false);
  /** `opening` = «قرض قائم» (I-1). */
  readonly mode = input<'new' | 'opening'>('new');
  protected readonly opening = computed(() => this.mode() === 'opening');
  protected readonly lastStep = computed(() => (this.opening() ? 3 : 2));
  readonly closed = output<void>();
  readonly saved = output<string>();

  protected readonly step = signal(0);
  protected readonly steps = computed<readonly StepperStep[]>(() =>
    (this.opening() ? OPENING_STEP_LABELS : STEP_LABELS).map((label, i) => ({
      label,
      state: i < this.step() ? 'done' : i === this.step() ? 'current' : 'todo',
    })),
  );
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // ─── step 1: the borrower ──────────────────────────────────────────────────────────────────
  protected readonly nid = signal('');
  protected readonly nidMessage = computed(() => nationalIdMessage(this.nid()));
  protected readonly searched = signal(false);
  protected readonly found = signal<BorrowerDetail | null>(null);
  protected readonly newName = signal('');
  protected readonly newPhone = signal('');
  protected readonly newCenter = signal<string | null>(null);
  protected readonly newVillage = signal<string | null>(null);
  protected readonly newNotes = signal('');
  protected readonly centerOptions = computed<readonly FieldOption[]>(() => this.store.activeCenters().map((c) => ({ value: c.id, label: c.nameAr })));
  protected readonly villageOptions = computed<readonly FieldOption[]>(() =>
    this.newCenter() ? this.store.villagesOf(this.newCenter(), true).map((v) => ({ value: v.id, label: v.nameAr })) : [],
  );
  /** LD-4 / W-4: an empty picker explains itself with the matching «ابدأ هنا» line (C-9) — shown once its list loaded. */
  protected readonly hints = injectLoanSetupHints();
  protected readonly placeEmpty = computed(() => this.store.loaded() && (this.centerOptions().length === 0 || (!!this.newCenter() && this.villageOptions().length === 0)));
  protected readonly projectEmpty = computed(() => this.store.loaded() && this.projectOptions().length === 0);
  /** A live loan (Active or PayoutPending) → this one is concurrent. */
  protected readonly concurrent = computed(() => (this.found()?.loans ?? []).some((l) => l.status === 'Active' || l.status === 'PayoutPending'));
  protected readonly borrowerName = computed(() => this.found()?.borrower.fullName ?? this.newName().trim());
  protected readonly step1Valid = computed(() => {
    if (!this.searched() || !isNationalId(this.nid())) return false;
    if (this.found()) return this.found()!.borrower.isActive;
    return !!this.newName().trim() && !!this.newCenter() && !!this.newVillage();
  });

  protected async lookup(): Promise<void> {
    if (!isNationalId(this.nid())) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const nid = this.nid().trim();
      const hits = await firstValueFrom(this.borrowers.search({ search: nid, page: 0, pageSize: 5 }));
      const hit = hits.find((b) => b.nationalId === nid) ?? null;
      this.found.set(hit ? await firstValueFrom(this.borrowers.get(hit.id)) : null);
      this.searched.set(true);
    } catch (error: unknown) {
      this.error.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  protected onNid(value: string | null): void {
    this.nid.set((value ?? '').trim());
    this.searched.set(false);
    this.found.set(null);
  }

  protected setCenter(value: string | null): void {
    this.newCenter.set(value);
    this.newVillage.set(null);
  }

  // «تعديل المستفيد» over the wizard, for a found borrower who is not active
  private readonly permissions = inject(PermissionService);
  private readonly injector = inject(Injector);
  private readonly nextButton = viewChild('nextButton', { read: ElementRef });
  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Loans.Manage));
  protected readonly borrowerEdit = signal<string | null>(null);

  /** The found borrower was saved, stopped or started: read again, so the wizard goes on with what is true now. */
  protected async rereadFound(): Promise<void> {
    const id = this.found()?.borrower.id;
    if (!id) return;
    this.error.set(null);
    try {
      const read = await firstValueFrom(this.borrowers.get(id));
      if (this.found()?.borrower.id !== id) return;
      this.found.set(read);
      this.nid.set(read.borrower.nationalId);
      this.focusNext();
    } catch (error: unknown) {
      this.error.set(loanErrorMessage(error, this.errorDisplay));
    }
  }

  protected onBorrowerClosed(): void {
    this.borrowerEdit.set(null);
    this.focusNext();
  }

  /** The button that opened the window goes away once the borrower is active: the focus it would get back goes to «التالي». */
  private focusNext(): void {
    afterNextRender(
      () => {
        if (this.borrowerEdit() || document.activeElement !== document.body) return;
        (this.nextButton()?.nativeElement as HTMLElement | undefined)?.querySelector('button')?.focus();
      },
      { injector: this.injector },
    );
  }

  // ─── step 2: the funding ───────────────────────────────────────────────────────────────────
  private readonly products = safeHttpResource<readonly LoanProductLookupItem[]>(() => (this.open() ? '/api/finance/loans/lookups/products' : undefined));
  private readonly settings = safeHttpResource<LoanSettings>(() => (this.open() ? '/api/finance/loans/settings' : undefined));
  protected readonly productOptions = computed<readonly FieldOption[]>(() => (safeValue(this.products) ?? []).map((p) => ({ value: p.id, label: p.nameAr })));
  protected readonly projectOptions = computed<readonly FieldOption[]>(() => this.store.activeProjects().map((p) => ({ value: p.id, label: p.nameAr })));
  protected readonly productEmpty = computed(() => this.products.hasValue() && this.productOptions().length === 0);
  protected readonly productId = signal<string | null>(null);
  protected readonly projectId = signal<string | null>(null);
  protected readonly registrationDate = signal(todayCairo());
  protected readonly executionOverride = signal('');
  protected readonly showGuarantor = signal(false);
  protected readonly guarantorName = signal('');
  protected readonly guarantorNid = signal('');
  protected readonly guarantorPhone = signal('');
  protected readonly notes = signal('');
  protected readonly product = computed(() => (safeValue(this.products) ?? []).find((p) => p.id === this.productId()) ?? null);
  protected readonly daysToExecution = computed(() => safeValue(this.settings)?.daysToExecution ?? 0);
  protected readonly executionDate = computed(() => this.executionOverride() || (this.registrationDate() ? addDays(this.registrationDate(), this.daysToExecution()) : ''));
  protected readonly step2Valid = computed(() => !!this.product() && !!this.projectId() && !!this.registrationDate() && (!this.showGuarantor() || !!this.guarantorName().trim()));

  // ─── opening step: what was collected before the system (I-1) ─────────────────────────────
  protected readonly collectedText = signal('');
  protected readonly asOfDate = signal(todayCairo());
  protected readonly collected = computed(() => Number(this.collectedText().replace(/,/g, '')));
  protected readonly collectedMessage = computed(() => {
    const p = this.product();
    const n = this.collected();
    if (this.collectedText().trim() === '' || !Number.isFinite(n))
      return 'أدخل المبلغ (صفر إن لم يُحصّل شيء).';
    if (n < 0) return 'المبلغ لا يكون سالبًا.';
    if (p && n >= p.netDue)
      return `يجب أن يكون أقل من صافي المستحق (${money(p.netDue)}) — القرض المسدد بالكامل لا يُدخل.`;
    return '';
  });
  protected readonly asOfMessage = computed(() => {
    const d = this.asOfDate();
    if (!d) return 'أدخل التاريخ.';
    if (d > todayCairo()) return 'التاريخ لا يكون في المستقبل.';
    if (this.executionDate() && d < this.executionDate())
      return `لا يسبق تاريخ التنفيذ (${formatDateOnly(this.executionDate())}).`;
    return '';
  });
  protected readonly openingValid = computed(
    () => this.collectedMessage() === '' && this.asOfMessage() === '',
  );
  protected readonly preview = computed(() => {
    const p = this.product();
    return p && this.openingValid()
      ? openingSchedule(p.months, p.installment, p.lastInstallment, this.collected())
      : [];
  });
  protected readonly previewPaidCount = computed(
    () => this.preview().filter((r) => r.paid >= r.amount).length,
  );

  // ─── step 3: review, save, payout ──────────────────────────────────────────────────────────
  protected readonly savedId = signal<string | null>(null);
  protected readonly savedStatus = signal<string | null>(null);
  protected readonly accounts = safeHttpResource<readonly LoanAccountLookupItem[]>(() => (this.savedId() ? '/api/finance/loans/lookups/accounts' : undefined));
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` })));
  protected readonly accountEmpty = computed(() => this.accounts.hasValue() && this.accountOptions().length === 0);
  protected readonly payoutAccount = signal<string | null>(null);
  protected readonly payoutDate = signal(todayCairo());
  protected readonly payoutNumber = signal<string | null>(null);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        void this.store.ensureLoaded();
        this.reset();
      });
    });
  }

  private reset(): void {
    this.step.set(0);
    this.error.set(null);
    this.borrowerEdit.set(null);
    this.nid.set('');
    this.searched.set(false);
    this.found.set(null);
    for (const s of [this.newName, this.newPhone, this.newNotes, this.executionOverride, this.guarantorName, this.guarantorNid, this.guarantorPhone, this.notes]) s.set('');
    this.newCenter.set(null);
    this.newVillage.set(null);
    this.productId.set(null);
    this.projectId.set(null);
    this.registrationDate.set(todayCairo());
    this.showGuarantor.set(false);
    this.savedId.set(null);
    this.savedStatus.set(null);
    this.payoutAccount.set(null);
    this.payoutDate.set(todayCairo());
    this.payoutNumber.set(null);
    this.collectedText.set('');
    this.asOfDate.set(todayCairo());
  }

  protected next(): void {
    this.error.set(null);
    const ok =
      (this.step() === 0 && this.step1Valid()) ||
      (this.step() === 1 && this.step2Valid()) ||
      (this.opening() && this.step() === 2 && this.openingValid());
    if (ok) this.step.update((s) => Math.min(this.lastStep(), s + 1));
  }

  protected back(): void {
    if (this.savedId()) return;
    this.step.update((s) => Math.max(0, s - 1));
  }

  protected async save(): Promise<void> {
    const product = this.product();
    if (
      !product ||
      !this.step1Valid() ||
      !this.step2Valid() ||
      this.savedId() ||
      (this.opening() && !this.openingValid())
    )
      return;
    this.busy.set(true);
    this.error.set(null);
    const f = this.found();
    try {
      const command: RegisterLoanCommand = {
        borrowerId: f ? f.borrower.id : null,
        newBorrower: f
          ? null
          : {
              fullName: this.newName().trim(),
              nationalId: this.nid().trim(),
              phone: this.newPhone().trim() || null,
              centerId: this.newCenter()!,
              villageId: this.newVillage()!,
              familyId: null,
              notes: this.newNotes().trim() || null,
            },
        productId: product.id,
        projectId: this.projectId()!,
        registrationDate: this.registrationDate(),
        executionDateOverride: this.executionOverride() || null,
        guarantor: this.showGuarantor()
          ? {
              name: this.guarantorName().trim(),
              nationalId: this.guarantorNid().trim() || null,
              phone: this.guarantorPhone().trim() || null,
            }
          : null,
        notes: this.notes().trim() || null,
      };
      const { id } = await firstValueFrom(
        this.opening()
          ? this.loans.registerOpening({
              ...command,
              collectedToDate: this.collected(),
              asOfDate: this.asOfDate(),
            })
          : this.loans.register(command),
      );
      // WEBF-1: the loan exists from here on — «حفظ» must never register a second one, whatever the read below does.
      this.savedId.set(id);
      this.saved.emit(id);
      try {
        const detail = await firstValueFrom(this.loans.get(id));
        this.savedStatus.set(detail.loan.status);
        this.toast.show(`سُجّل ${detail.loan.number}`, 'success');
      } catch {
        this.toast.show('سُجّل القرض — تعذّر عرض تفاصيله الآن، افتحه من قائمة القروض.', 'success');
      }
    } catch (error: unknown) {
      await this.onSaveError(error);
    } finally {
      this.busy.set(false);
    }
  }

  private async onSaveError(error: unknown): Promise<void> {
    const code = problemCode(error);
    const taken = takenBorrowerId(error);
    if (taken) {
      // the national ID belongs to an existing borrower (e.g. an inactive one the search left out): switch to «found»
      this.found.set(await firstValueFrom(this.borrowers.get(taken)));
      this.step.set(0);
      this.error.set('الرقم القومي مسجل لمستفيد آخر — اخترنا المستفيد المسجل.');
      return;
    }
    if (code === 'Loan.VillageNotInCenter' || code === 'Loan.BorrowerInactive') this.step.set(0);
    if (code === 'Loan.ProductInactive' || code === 'Loan.ProjectInactive') this.step.set(1);
    if (
      code === 'Loan.OpeningAmountInvalid' ||
      code === 'Loan.OpeningDateInvalid' ||
      code === 'Finance.FutureDate'
    )
      this.step.set(2);
    this.error.set(loanErrorMessage(error, this.errorDisplay));
  }

  protected async requestPayout(): Promise<void> {
    const id = this.savedId();
    if (!id || this.busy() || this.payoutNumber() || !this.payoutAccount() || this.savedStatus() !== 'Draft') return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const doc = await firstValueFrom(this.loans.payout(id, { accountId: this.payoutAccount()!, date: this.payoutDate() || null, method: null, reference: null }));
      // The money is out and posted from here on: whatever the read below does, this is a success and never a second payout.
      this.payoutNumber.set(doc.number);
      this.savedStatus.set(null);
      this.toast.show(`صُرف القرض ورُحّل المستند ${doc.number}`, 'success');
      this.saved.emit(id);
      try {
        const detail = await firstValueFrom(this.loans.get(id));
        // The window may have been opened again for another loan meanwhile.
        if (this.savedId() === id) this.savedStatus.set(detail.loan.status);
      } catch {
        // The status stays unknown; the note already says the loan was paid out, and its page shows the rest.
      }
    } catch (error: unknown) {
      this.error.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
