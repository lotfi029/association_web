import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { BorrowersApiService } from '@data/finance/borrowers-api.service';
import { LoanSetupStore } from '@data/finance/loan-setup.store';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanAccountLookupItem, LoanProductLookupItem, LoanSettings, BorrowerDetail } from '@data/finance/models/loan-setup.model';
import { isNationalId, nationalIdMessage } from '@util/national-id';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsStepper, StepperStep } from '@ui/stepper/stepper';
import { problemCode, safeValue } from '../../shared/finance-errors';
import { loanErrorMessage, takenBorrowerId } from '../shared/loan-errors';
import { loanStatusPill, percent } from '../shared/loan-view';

const STEP_LABELS = ['المستفيد', 'التمويل', 'مراجعة وحفظ'] as const;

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
 *    loans (`GET /borrowers/{id}`), with «قرض متزامن — يحتاج موافقة المدير» when one is Active or PayoutPending.
 *    Not found → the new-borrower fields (name, phone, center → village, notes).
 * 2. «التمويل»: an active funding type (its terms read-only), project, registration date, the execution-date override
 *    («فارغ = التسجيل + N يوم», N from `GET /loans/settings`), the guarantor (optional, collapsed).
 * 3. «مراجعة وحفظ»: the plain sentence, «حفظ» → `POST /loans`; then «طلب الصرف الآن» (an account from
 *    `/loans/lookups/accounts` + date) → `POST /loans/{id}/payout` — skipped for a concurrent loan, which reads
 *    «بانتظار موافقة المدير». I-1 (opening loans) is absent on the API target, so there is no opening mode.
 * Codes: `Loan.NationalIdTaken` → «found» with `extensions.borrowerId`; `Loan.VillageNotInCenter` → step 1;
 * `Loan.ProductInactive` → step 2; `Loan.FundMissing`, `Loan.AccountNotInLoanFund`, `Finance.InsufficientBalance` → the
 * way-out text.
 */
@Component({
  selector: 'app-loan-wizard',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, AmsStepper, RouterLink],
  templateUrl: './loan-wizard.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss'],
  host: { style: '--drawer-w: 880px' },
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
  readonly closed = output<void>();
  readonly saved = output<string>();

  protected readonly step = signal(0);
  protected readonly steps = computed<readonly StepperStep[]>(() =>
    STEP_LABELS.map((label, i) => ({ label, state: i < this.step() ? 'done' : i === this.step() ? 'current' : 'todo' })),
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
  /** A live loan (Active or PayoutPending) → this one is concurrent and needs a manager. */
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

  // ─── step 2: the funding ───────────────────────────────────────────────────────────────────
  private readonly products = httpResource<readonly LoanProductLookupItem[]>(() => (this.open() ? '/api/finance/loans/lookups/products' : undefined));
  private readonly settings = httpResource<LoanSettings>(() => (this.open() ? '/api/finance/loans/settings' : undefined));
  protected readonly productOptions = computed<readonly FieldOption[]>(() => (safeValue(this.products) ?? []).map((p) => ({ value: p.id, label: p.nameAr })));
  protected readonly projectOptions = computed<readonly FieldOption[]>(() => this.store.activeProjects().map((p) => ({ value: p.id, label: p.nameAr })));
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

  // ─── step 3: review, save, payout ──────────────────────────────────────────────────────────
  protected readonly savedId = signal<string | null>(null);
  protected readonly savedStatus = signal<string | null>(null);
  protected readonly accounts = httpResource<readonly LoanAccountLookupItem[]>(() => (this.savedId() ? '/api/finance/loans/lookups/accounts' : undefined));
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` })));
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
  }

  protected next(): void {
    this.error.set(null);
    if ((this.step() === 0 && this.step1Valid()) || (this.step() === 1 && this.step2Valid())) this.step.update((s) => s + 1);
  }

  protected back(): void {
    if (this.savedId()) return;
    this.step.update((s) => Math.max(0, s - 1));
  }

  protected async save(): Promise<void> {
    const product = this.product();
    if (!product || !this.step1Valid() || !this.step2Valid() || this.savedId()) return;
    this.busy.set(true);
    this.error.set(null);
    const f = this.found();
    try {
      const { id } = await firstValueFrom(
        this.loans.register({
          borrowerId: f ? f.borrower.id : null,
          newBorrower: f
            ? null
            : { fullName: this.newName().trim(), nationalId: this.nid().trim(), phone: this.newPhone().trim() || null, centerId: this.newCenter()!, villageId: this.newVillage()!, beneficiaryId: null, notes: this.newNotes().trim() || null },
          productId: product.id,
          projectId: this.projectId()!,
          registrationDate: this.registrationDate(),
          executionDateOverride: this.executionOverride() || null,
          guarantor: this.showGuarantor() ? { name: this.guarantorName().trim(), nationalId: this.guarantorNid().trim() || null, phone: this.guarantorPhone().trim() || null } : null,
          notes: this.notes().trim() || null,
        }),
      );
      const detail = await firstValueFrom(this.loans.get(id));
      this.savedId.set(id);
      this.savedStatus.set(detail.loan.status);
      this.toast.show(`سُجّل ${detail.loan.number}`, 'success');
      this.saved.emit(id);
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
    this.error.set(loanErrorMessage(error, this.errorDisplay));
  }

  protected async requestPayout(): Promise<void> {
    const id = this.savedId();
    if (!id || !this.payoutAccount() || this.savedStatus() !== 'Draft') return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const doc = await firstValueFrom(this.loans.payout(id, { accountId: this.payoutAccount()!, date: this.payoutDate() || null, method: null, reference: null }));
      this.payoutNumber.set(doc.number);
      this.savedStatus.set('PayoutPending');
      this.toast.show(`أُنشئ مستند الصرف ${doc.number} — ينتظر الاعتماد`, 'success');
      this.saved.emit(id);
    } catch (error: unknown) {
      this.error.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
