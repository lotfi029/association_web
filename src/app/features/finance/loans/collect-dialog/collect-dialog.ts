import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { BorrowersApiService } from '@data/finance/borrowers-api.service';
import { LoanReadinessStore } from '@data/finance/loan-readiness.store';
import { LoansApiService } from '@data/finance/loans-api.service';
import type { LoanCollectionPreview, LoanCollectionResult, LoanDetail, LoanListItem } from '@data/finance/models/loan.model';
import type { BorrowerItem, LoanAccountLookupItem } from '@data/finance/models/loan-setup.model';
import { enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsDrawer } from '@ui/drawer/drawer';
import { financeErrorMessage, problemCode, safeValue } from '../../shared/finance-errors';
import { loanErrorMessage } from '../shared/loan-errors';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { LoanSetupHint } from '../start/loan-setup-hint';
import { safeHttpResource } from '@util/safe-resource';

/** How the dialog is opened: for one loan (a row, the loan page) or with the borrower picker (the page action). */
export interface CollectRequest {
  readonly loanId: string | null;
  /** The row's `amountThisMonth`, or null → the next installment. */
  readonly prefillAmount?: number | null;
}

const ACCOUNT_KEY = 'ams.loans.collect.account.';

/** The preview `check` codes that block «حفظ» (C9: the preview is 200 with a code, not an error). */
const BLOCKING: Readonly<Record<string, string>> = {
  'Loan.Overpaid': 'زيادة عن عدد الأقساط — المتبقي على المستفيد',
  'Loan.NotActive': 'لا يوجد قرض نشط للمستفيد — لا يمكن التحصيل.',
  'Loan.NotPaidOut': 'القرض لم يُصرف بعد — لا يمكن التحصيل قبل صرف القرض.',
  'Finance.FutureDate': 'تاريخ في المستقبل — اختر تاريخ اليوم أو قبله.',
  // R2W-FU4 (R2-FIX-2 F-2): the date's lower bound is shown under the date field (`dateMessage`).
  'Loan.CollectionBeforeOpening': 'تاريخ التحصيل قبل تاريخ إدخال القرض القائم — اختر تاريخًا بعده.',
};

/**
 * R2W4 (G4-B, prototype `lncol`): the one collection form (plan §4 rule 2) — every «تحصيل» button opens it: «المطلوب الآن»
 * worklist, the loans list, the loan page, and the page action «تحصيل قسط» (which adds the borrower picker: national ID,
 * name or phone, the village beside each name).
 * Fields: amount (the row's amount this month, else the next installment), date (≤ today), account (the loan-fund
 * accounts of `/loans/lookups/accounts`; the last one used is kept per user in `localStorage`, in try/catch), method,
 * notes. The live preview `GET /loans/{id}/collections/preview` (300 ms) shows the installment, its number, the server's
 * coverage sentence, the remaining after and the check: «✔ سليم» or «⚠ المبلغ يختلف عن القسط …». A blocking check
 * (`Loan.Overpaid` with the remaining, `Loan.NotActive`, `Loan.NotPaidOut`, `Finance.FutureDate`) disables «تحصيل».
 * «تحصيل»: `POST /loans/{id}/collections` (`Finance.Loans.Collect`) creates the document and posts it in the one request
 * (NOAPP), so the remaining falls at once → «حُصّل المبلغ ورُحّل المستند INC_…».
 */
@Component({
  selector: 'app-collect-dialog',
  imports: [AmsButton, AmsDrawer, AmsField, AmsPill, LoanSetupHint],
  templateUrl: './collect-dialog.html',
  styleUrls: ['../../shared/finance.scss', '../shared/loans.scss', './collect-dialog.scss'],
  host: { style: 'display: contents' },
})
export class CollectDialog {
  private readonly loans = inject(LoansApiService);
  private readonly readiness = inject(LoanReadinessStore);
  private readonly borrowers = inject(BorrowersApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly today = todayCairo();
  protected readonly methodOptions: readonly FieldOption[] = enumOptions('paymentMethod');

  readonly request = input<CollectRequest | null>(null);
  readonly closed = output<void>();
  readonly saved = output<LoanCollectionResult>();

  protected readonly canCollect = computed(() => this.permissions.has(FinancePermissions.Loans.Collect));
  protected readonly loanId = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // ─── the borrower picker (page action) ───────────────────────────────────────────────────────
  protected readonly picking = computed(() => !!this.request() && !this.request()!.loanId);
  protected readonly query = signal('');
  protected readonly hits = signal<readonly BorrowerItem[]>([]);
  protected readonly borrowerLoans = signal<readonly LoanListItem[]>([]);
  protected readonly pickedBorrower = signal<BorrowerItem | null>(null);
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  protected onQuery(value: string | null): void {
    this.query.set(value ?? '');
    if (this.searchTimer !== null) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.searchBorrowers(), 300);
  }

  private async searchBorrowers(): Promise<void> {
    const q = this.query().trim();
    if (q.length < 2) {
      this.hits.set([]);
      return;
    }
    try {
      this.hits.set(await firstValueFrom(this.borrowers.search({ search: q, page: 0, pageSize: 10 })));
    } catch (error: unknown) {
      this.error.set(loanErrorMessage(error, this.errorDisplay));
    }
  }

  /** WEBF-10: a later pick wins; a failed read shows its message; the previous borrower's loan never stays selected. */
  private pickSeq = 0;
  protected async pickBorrower(b: BorrowerItem): Promise<void> {
    const seq = ++this.pickSeq;
    this.pickedBorrower.set(b);
    this.hits.set([]);
    this.error.set(null);
    this.borrowerLoans.set([]);
    this.loanId.set(null);
    this.amount.set(null);
    try {
      const detail = await firstValueFrom(this.borrowers.get(b.id));
      if (seq !== this.pickSeq) return;
      const active = detail.loans.filter((l) => l.status === 'Active');
      this.borrowerLoans.set(active);
      if (active.length === 1) this.loanId.set(active[0].id);
      else if (active.length === 0) this.error.set('لا يوجد قرض نشط للمستفيد — لا يمكن التحصيل.');
    } catch (error: unknown) {
      if (seq === this.pickSeq) this.error.set(loanErrorMessage(error, this.errorDisplay));
    }
  }

  // ─── the loan and its form ──────────────────────────────────────────────────────────────────
  protected readonly loan = safeHttpResource<LoanDetail>(() => (this.loanId() ? `/api/finance/loans/${this.loanId()}` : undefined));
  protected readonly loaded = computed(() => safeValue(this.loan) ?? null);
  /** FRD W6: the side window's title, «تحصيل قسط من <المستفيد>» once the loan is read. */
  protected readonly windowTitle = computed(() => {
    const d = this.loaded();
    return d ? `تحصيل قسط من ${d.loan.borrowerName}` : 'تحصيل قسط';
  });
  private readonly accounts = safeHttpResource<readonly LoanAccountLookupItem[]>(() => (this.request() ? '/api/finance/loans/lookups/accounts' : undefined));
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` })));
  /** LD-4 / C-9: an empty account picker shows the ① sentence from the readiness lines, never the access message. */
  protected readonly hints = injectLoanSetupHints();
  protected readonly accountEmpty = computed(() => this.accounts.hasValue() && this.accountOptions().length === 0);
  protected readonly amount = signal<number | null>(null);
  protected readonly date = signal(todayCairo());
  protected onDate(value: string | null): void {
    this.date.set(value ?? '');
    this.dateError.set(null);
  }
  protected readonly accountId = signal<string | null>(null);
  protected readonly method = signal<string | null>(null);
  protected readonly notes = signal('');

  // live preview (300 ms debounce)
  private readonly previewKey = signal<{ id: string; amount: number; date: string } | null>(null);
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly preview = safeHttpResource<LoanCollectionPreview>(() => {
    const k = this.previewKey();
    return k ? { url: `/api/finance/loans/${k.id}/collections/preview`, params: { amount: k.amount, date: k.date } } : undefined;
  });
  protected readonly shownPreview = computed(() => safeValue(this.preview) ?? null);
  /** WEBF-9: true while the inputs differ from the ones the preview was asked for (the 300 ms debounce) — «حفظ» waits. */
  protected readonly previewPending = computed(() => {
    const k = this.previewKey();
    return !k || k.id !== this.loanId() || k.amount !== this.amount() || k.date !== this.date();
  });
  /** The blocking message (C9), or null when the check is Ok / AmountDiffers. */
  protected readonly blocking = computed(() => {
    const p = this.shownPreview();
    if (!p || p.check === 'Ok' || p.check === 'AmountDiffers') return null;
    const base = BLOCKING[p.check] ?? 'لا يمكن الحفظ.';
    return p.check === 'Loan.Overpaid' ? `${base} ${money(p.remaining - p.pendingCollections)} فقط` : base;
  });
  /** R2W-FU4 (I-1, R2-FIX-2 F-2): an existing loan's collections start on its `openingAsOfDate` — the date's lower bound
   * (what was collected before it is already in the opening figure). The server's 400 `Loan.CollectionBeforeOpening`
   * lands on the same field (`dateError`). */
  protected readonly minDate = computed(() => this.loaded()?.openingAsOfDate ?? null);
  protected readonly dateError = signal<string | null>(null);
  protected readonly dateMessage = computed(() => {
    const min = this.minDate();
    if (min && this.date() && this.date() < min)
      return `قرض قائم — لا يسبق التحصيل ${formatDateOnly(min)} (ما قبله داخل المبلغ الافتتاحي).`;
    return this.dateError();
  });
  protected readonly canSave = computed(
    () =>
      this.canCollect() &&
      !!this.loaded() &&
      !!this.shownPreview() &&
      !this.blocking() &&
      !!this.accountId() &&
      (this.amount() ?? 0) > 0 &&
      !!this.date() &&
      this.date() <= this.today &&
      !(this.minDate() && this.date() < this.minDate()!) &&
      !this.preview.isLoading() &&
      !this.previewPending(),
  );

  constructor() {
    effect(() => {
      const r = this.request();
      untracked(() => this.reset(r));
    });
    // prefill the amount once the loan is loaded: the row's amount this month, else the next installment
    effect(() => {
      const d = this.loaded();
      if (!d) return;
      untracked(() => {
        if (this.amount() !== null) return;
        const p = this.request()?.prefillAmount;
        const next = d.schedule.find((i) => i.paidAmount < i.amount);
        this.amount.set(p && p > 0 ? p : next ? Math.round((next.amount - next.paidAmount) * 100) / 100 : d.loan.installmentAmount);
      });
    });
    effect(() => {
      const id = this.loanId();
      const amount = this.amount();
      const date = this.date();
      untracked(() => {
        if (this.previewTimer !== null) clearTimeout(this.previewTimer);
        if (!id || !amount || amount <= 0 || !date) {
          this.previewKey.set(null);
          return;
        }
        this.previewTimer = setTimeout(() => this.previewKey.set({ id, amount, date }), 300);
      });
    });
    effect(() => {
      const options = this.accountOptions();
      untracked(() => {
        if (this.accountId() || options.length === 0) return;
        const stored = this.storedAccount();
        this.accountId.set(options.some((o) => o.value === stored) ? stored : options.length === 1 ? options[0].value : null);
      });
    });
  }

  private reset(r: CollectRequest | null): void {
    this.loanId.set(r?.loanId ?? null);
    this.amount.set(null);
    this.date.set(todayCairo());
    this.dateError.set(null);
    this.accountId.set(null);
    this.method.set(null);
    this.notes.set('');
    this.error.set(null);
    this.query.set('');
    this.hits.set([]);
    this.borrowerLoans.set([]);
    this.pickedBorrower.set(null);
    this.previewKey.set(null);
  }

  private storedAccount(): string | null {
    try {
      return localStorage.getItem(ACCOUNT_KEY + (this.permissions.employeeId() ?? '')) ?? null;
    } catch {
      return null;
    }
  }

  private rememberAccount(id: string): void {
    try {
      localStorage.setItem(ACCOUNT_KEY + (this.permissions.employeeId() ?? ''), id);
    } catch {
      // per-viewer convenience only
    }
  }

  protected async save(): Promise<void> {
    const id = this.loanId();
    if (!id || !this.canSave()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(
        this.loans.collect(id, { date: this.date(), amount: Number(this.amount()), accountId: this.accountId()!, method: this.method(), notes: this.notes().trim() || null }),
      );
      this.rememberAccount(this.accountId()!);
      this.toast.show(`حُصّل المبلغ ورُحّل المستند ${result.number}${result.needsReview ? ' · سيظهر في «تحتاج مراجعة»' : ''}`, 'success');
      this.readiness.refresh(); // C-4: re-read the «ابدأ هنا» figures after a collection
      this.saved.emit(result);
    } catch (error: unknown) {
      if (problemCode(error) === 'Loan.CollectionBeforeOpening')
        this.dateError.set(financeErrorMessage(error, this.errorDisplay));
      else this.error.set(loanErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }
}
