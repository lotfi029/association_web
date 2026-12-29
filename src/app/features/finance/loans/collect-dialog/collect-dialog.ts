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
import type { LoanCollectionPreview, LoanDetail, LoanListItem } from '@data/finance/models/loan.model';
import type { BorrowerItem, LoanAccountLookupItem } from '@data/finance/models/loan-setup.model';
import { enumOptions } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { financeErrorMessage, isMoney, problemCode, safeValue } from '../../shared/finance-errors';
import { BorrowerPicker } from '../shared/borrower-picker';
import { loanErrorMessage, unanswered } from '../shared/loan-errors';
import { coverageRows, loanBox, suggestedAmount } from '../shared/loan-window';
import { injectLoanSetupHints } from '../shared/inject-loan-setup-hints';
import { LoanSetupHint } from '../start/loan-setup-hint';
import { safeHttpResource } from '@util/safe-resource';

/** How the window is opened: for one loan (a row, the loan's window) or with the borrower picker (the page action). */
export interface CollectRequest {
  readonly loanId: string | null;
}

const ACCOUNT_KEY = 'ams.loans.collect.account.';

/** The preview `check` codes that block the press (C9: the preview is 200 with a code, not an error). */
const BLOCKING: Readonly<Record<string, string>> = {
  'Loan.Overpaid': 'أكثر من الباقي على القرض: الباقي',
  'Loan.NotActive': 'لا يوجد قرض نشط للمستفيد — لا يمكن التحصيل.',
  'Loan.NotPaidOut': 'القرض لم يُصرف بعد — لا يمكن التحصيل قبل صرف القرض.',
  'Finance.FutureDate': 'تاريخ في المستقبل — اختر تاريخ اليوم أو قبله.',
  // R2W-FU4 (R2-FIX-2 F-2): the date's lower bound is shown under the date field (`dateMessage`).
  'Loan.CollectionBeforeOpening': 'تاريخ التحصيل قبل تاريخ إدخال القرض القائم — اختر تاريخًا بعده.',
};

/**
 * «تحصيل قسط»: the one collection form (`ams-quick-create`, at the side), behind every «تحصيل» button: «المطلوب الآن», the
 * loans list, the loan's window, and the page action, which adds the borrower picker.
 * - The amount starts at what the loan itself says is due (`suggestedAmount`: the late amount, else what is unpaid up to today,
 *   else what is left of the next installment), so every opener suggests the same. Date (≤ today); account (those of
 *   `/loans/lookups/accounts`: the last one this user collected into, kept in `localStorage`, else the only one); method; notes.
 * - The live preview `GET /loans/{id}/collections/preview` (300 ms) says what the amount covers, one line for each
 *   installment, what stays on the loan, and the check: «✔ سليم» or «⚠ المبلغ يختلف عن القسط». A blocking check
 *   (`Loan.Overpaid` with what is left, `Loan.NotActive`, `Loan.NotPaidOut`, `Finance.FutureDate`) turns the button off.
 * - `POST /loans/{id}/collections` (`Finance.Loans.Collect`) makes the document and posts it in the one request (NOAPP); the
 *   API shares the amount out, oldest first. `saved` names the loan.
 */
@Component({
  selector: 'app-collect-dialog',
  imports: [AmsField, AmsOpener, AmsPill, AmsQuickCreate, BorrowerPicker, LoanSetupHint],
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
  protected readonly today = todayCairo();
  protected readonly methodOptions: readonly FieldOption[] = enumOptions('paymentMethod');

  readonly request = input<CollectRequest | null>(null);
  readonly closed = output<void>();
  /** The loan that was collected from. */
  readonly saved = output<string>();

  protected readonly canCollect = computed(() => this.permissions.has(FinancePermissions.Loans.Collect));
  protected readonly loanId = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  // ─── the borrower picker (page action) ───────────────────────────────────────────────────────
  protected readonly picking = computed(() => !!this.request() && !this.request()!.loanId);
  protected readonly borrowerLoans = signal<readonly LoanListItem[]>([]);
  protected readonly pickedBorrower = signal<BorrowerItem | null>(null);

  /** WEBF-10: a later pick wins; a failed read shows its message; the previous borrower's loan never stays selected. */
  private pickSeq = 0;
  protected async pickBorrower(b: BorrowerItem): Promise<void> {
    const seq = ++this.pickSeq;
    this.pickedBorrower.set(b);
    this.error.set(null);
    this.borrowerLoans.set([]);
    this.loanId.set(null);
    this.amount.set(null);
    this.suggested.set(null);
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
  protected readonly loanError = computed(() => {
    const e = this.loan.error();
    return e ? loanErrorMessage(e, this.errorDisplay) : null;
  });
  /** FRD W6: the side window's title, «تحصيل قسط من <المستفيد>» once the loan is read. */
  protected readonly windowTitle = computed(() => {
    const d = this.loaded();
    return d ? `تحصيل قسط من ${d.loan.borrowerName}` : 'تحصيل قسط';
  });
  /** What is late, as the loan's window says it. */
  protected readonly late = computed(() => {
    const d = this.loaded();
    return d && d.loan.status === 'Active' && d.loan.figures.late > 0 ? loanBox(d, this.today) : null;
  });
  private readonly accounts = safeHttpResource<readonly LoanAccountLookupItem[]>(() => (this.request() ? '/api/finance/loans/lookups/accounts' : undefined));
  protected readonly accountOptions = computed<readonly FieldOption[]>(() => (safeValue(this.accounts) ?? []).map((a) => ({ value: a.id, label: `${a.nameAr} (${a.number})` })));
  /** LD-4 / C-9: an empty account picker shows the ① sentence from the readiness lines, never the access message. */
  protected readonly hints = injectLoanSetupHints();
  protected readonly accountEmpty = computed(() => this.accounts.hasValue() && this.accountOptions().length === 0);
  protected readonly amount = signal<number | null>(null);
  protected readonly amountMessage = computed(() =>
    this.amount() === null || isMoney(this.amount(), false) ? null : 'أدخل مبلغًا أكبر من صفر بمنزلتين عشريتين على الأكثر.',
  );
  private readonly suggested = signal<number | null>(null);
  protected readonly date = signal(todayCairo());
  protected onDate(value: string | null): void {
    this.date.set(value ?? '');
    this.dateError.set(null);
  }
  protected readonly accountId = signal<string | null>(null);
  private readonly suggestedAccount = signal<string | null>(null);
  protected readonly method = signal<string | null>(null);
  protected readonly notes = signal('');
  protected readonly dirty = computed(
    () =>
      this.pickedBorrower() !== null ||
      this.amount() !== this.suggested() ||
      this.date() !== this.today ||
      (this.accountId() !== this.suggestedAccount() && this.accountOptions().length > 1) ||
      this.method() !== null ||
      this.notes().trim() !== '',
  );
  protected readonly saveLabel = computed(() => (this.loaded() && (this.amount() ?? 0) > 0 ? `تحصيل ${money(this.amount())}` : 'تحصيل'));

  // live preview (300 ms debounce)
  private readonly previewKey = signal<{ id: string; amount: number; date: string } | null>(null);
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  protected readonly preview = safeHttpResource<LoanCollectionPreview>(() => {
    const k = this.previewKey();
    return k ? { url: `/api/finance/loans/${k.id}/collections/preview`, params: { amount: k.amount, date: k.date } } : undefined;
  });
  protected readonly shownPreview = computed(() => safeValue(this.preview) ?? null);
  protected readonly coverage = computed(() => coverageRows(this.shownPreview()?.coverage ?? [], this.loaded()?.schedule ?? []));
  /** WEBF-9: true while the inputs differ from the ones the preview was asked for (the 300 ms debounce): the press waits. */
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
      isMoney(this.amount(), false) &&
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
    // The amount, once the loan is read; a later read of the same loan keeps what was typed.
    effect(() => {
      const d = this.loaded();
      if (!d) return;
      untracked(() => {
        if (this.suggested() !== null) return;
        this.suggested.set(suggestedAmount(d, this.today));
        this.amount.set(this.suggested());
      });
    });
    effect(() => {
      const id = this.loanId();
      const amount = this.amount();
      const date = this.date();
      untracked(() => {
        if (this.previewTimer !== null) clearTimeout(this.previewTimer);
        if (!id || !isMoney(amount, false) || !date) {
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
        // The association's main box always; without one, the last box used here, else the only one there is.
        const main = safeValue(this.accounts)?.find((a) => a.isMain)?.id;
        const stored = this.storedAccount();
        this.suggestedAccount.set(main ?? (options.some((o) => o.value === stored) ? stored : options.length === 1 ? options[0].value : null));
        this.accountId.set(this.suggestedAccount());
      });
    });
  }

  private reset(r: CollectRequest | null): void {
    this.pickSeq++;
    this.loanId.set(r?.loanId ?? null);
    this.amount.set(null);
    this.suggested.set(null);
    this.date.set(this.today);
    this.dateError.set(null);
    this.accountId.set(null);
    this.suggestedAccount.set(null);
    this.method.set(null);
    this.notes.set('');
    this.error.set(null);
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
    if (!id || this.busy() || !this.canSave()) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const result = await firstValueFrom(
        this.loans.collect(id, { date: this.date(), amount: Number(this.amount()), accountId: this.accountId()!, method: this.method(), notes: this.notes().trim() || null }),
      );
      this.rememberAccount(this.accountId()!);
      this.toast.show(`حُصّل المبلغ ورُحّل المستند ${result.number}${result.needsReview ? ' · سيظهر في «تحتاج مراجعة»' : ''}`, 'success');
      this.readiness.refresh(); // C-4: re-read the «ابدأ هنا» figures after a collection
      this.saved.emit(id);
    } catch (error: unknown) {
      if (problemCode(error) === 'Loan.CollectionBeforeOpening') this.dateError.set(financeErrorMessage(error, this.errorDisplay));
      else if (unanswered(error)) this.error.set('انقطع الاتصال، ولا نعرف هل سُجّل التحصيل. راجع الباقي على القرض أعلاه قبل أن تعيد المحاولة.');
      else this.error.set(loanErrorMessage(error, this.errorDisplay));
      // The loan may have changed since it was read.
      this.loan.reload();
      this.preview.reload();
    } finally {
      this.busy.set(false);
    }
  }
}
