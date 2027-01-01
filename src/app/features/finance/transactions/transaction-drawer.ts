import { PrintOnce } from '../shared/print-once';
import { Component, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { recordPageLink } from '@core/nav/record-pages';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions } from '@core/permissions/permissions';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { FundAsk, type FundConsent } from '@data/finance/fund-short';
import type { LinkedDocument, PaymentMethod, TransactionDetail, TransactionHistoryItem } from '@data/finance/models/transaction.model';
import { LoansApiService } from '@data/finance/loans-api.service';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { enumLabel } from '@util/enum-labels';
import { Paper } from '@util/paper';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AMS_DRAWER_PAGE, AmsDrawer, DrawerChip } from '@ui/drawer/drawer';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsEffectBox } from '@ui/effect-box/effect-box';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsFundOffer } from '@ui/fund-offer/fund-offer';
import { AmsIcon } from '@ui/icon/icon';
import { AmsLeaveConfirm } from '@ui/leave-confirm/leave-confirm';
import { AmsOpener } from '@ui/opener/opener';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { NOT_IN_SCOPE, financeErrorMessage, isMoney, safeValue, transactionErrorMessage } from '../shared/finance-errors';
import { accountBalances, documentLegs, effectLines, type LegDoc } from '../shared/effect';
import { isWaiting, movesFund, reviewRoute } from '../shared/next-step';
import { amountText, documentSteps, type MissingField, missingFields, moneyPath, pocketMissing, reverseState } from './document-story';
import { ChangeFundDialog, type ChangeFundAsk } from './change-fund-dialog';
import { EditableTransactionType, TransactionForm, TransactionFormValue, emptyTransactionForm, focusFormField } from './transaction-form';
import { auditLine, statusPill } from './transaction-labels';
import { TransactionLinksChips } from '../shared/transaction-links';
import { TransactionPrint } from './transaction-print';
import { safeHttpResource } from '@util/safe-resource';

type ReasonAction = 'cancel' | 'reverse';
/** What the server keeps of a cancel or reversal reason. */
const REASON_MAX = 500;

/**
 * FRD record window - one money document in one window, for every type («قبض», «صرف», «تحويل», «تحويل بين الصناديق», «تسوية فرق»,
 * «عكس»), and the
 * same content as its page (`AMS_DRAWER_PAGE`): `GET /transactions/{id}` (`Finance.Transactions.View`; a 404 is «غير
 * موجود أو خارج صناديقك»).
 *
 * - First the path of the money (`moneyPath`: from which fund, through which account, to whom) with the amount, then one
 *   line: the source, its record, the category and the date. On a phone the header is one line, so the path is what is
 *   seen first; the type, number and status then stand on the path itself.
 * - Then one timeline (`documentSteps`), from the step that made the document to its posting and any reversal, the file
 *   under the step that brought it. Every change is behind «عرض سجل التغييرات» (`GET /transactions/{id}/history`).
 * - A waiting document lists what it lacks and has one main button: «إكمال» (goes to the first empty field) or «ترحيل».
 *   A Draft the caller may edit (`…Create`, their own or a system-generated one) is the editable form: «ترحيل» = `PUT`
 *   when the form changed, then `submit` (`…Submit`): when the submit fails, the edits stay saved and the server's
 *   Arabic message shows. «حفظ المسودة» = `PUT`. «إلغاء المستند» (`…Cancel`) asks a reason.
 * - A PendingApproval document left from before NOAPP: read-only (`PUT` is Draft-only), with «ترحيل» and «إلغاء المستند».
 * - A posted document: «طباعة» and «عكس» (`…Reverse` and `…Submit`: made and posted in one call, dated today), or in its
 *   place the server's reason why not (`reverseState`). Flagged for review, its note offers «تمت المراجعة»
 *   (`reviewRoute`: a loan collection's route or any other document's).
 * - «ماذا بعد؟» before a post follows the document's legs (`shared/effect.ts`), with the balances of ONE accounts call.
 * - A post or a reversal its fund is short for is asked about here (`FundAsk`, association_docs#157). A document the general fund
 *   completed names the transfer that did it, and that transfer names it; who let a fund go below zero is said too.
 * - Kept: `lockedBy` (amount and fund read-only), the system-draft note, an order's families, the attachment, the W9 way-out errors
 *   (`Finance.InsufficientBalance` adds the balance).
 * - `atMissing`: opened by «إكمال», it starts at the first empty field.
 * - Something typed and not saved is asked about before the window or the page is left (`mayLeave`).
 * - `print` (the register's «طباعة المستند»): once loaded, the voucher prints from here.
 */
@Component({
  selector: 'app-transaction-drawer',
  imports: [
    AmsNeedChips, AmsButton, AmsDrawer, AmsEffectBox, AmsFileDrop, AmsFundOffer, AmsIcon, AmsLeaveConfirm, AmsMenuButton, AmsOpener, AmsPill, AmsReasonDialog, ChangeFundDialog, TransactionForm, RouterLink, TransactionLinksChips, TransactionPrint],
  templateUrl: './transaction-drawer.html',
  styleUrls: ['../shared/finance.scss', './transactions.scss', './transaction-drawer.scss'],
})
export class TransactionDrawer {
  private readonly api = inject(TransactionsApiService);
  private readonly loansApi = inject(LoansApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly paper = inject(Paper);
  private readonly router = inject(Router);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  protected readonly permissions = inject(PermissionService);
  /** On the record's page there is no window header: the content says all of it. */
  protected readonly onPage = inject(AMS_DRAWER_PAGE, { optional: true }) !== null;
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it - the same list tab guard as its route (R2, SFW-FIX-4).
   * Not while something typed is unsaved: the way there does not ask. */
  protected readonly pageLink = computed(() => (this.typed() ? null : recordPageLink('transaction', this.transactionId(), (p) => this.permissions.has(p))));
  /** INV3-W5: the receipt opens on the inventory document page for a reader of purchase receipts. */
  protected readonly canOpenReceipt = computed(() => this.permissions.has(InventoryPermissions.StockEntries.View));
  protected readonly exporting = injectDocumentsExport('transactions', true);
  protected readonly money = money;
  protected readonly amountText = amountText;
  protected readonly reasonMax = REASON_MAX;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly auditLine = auditLine;

  readonly transactionId = input<string | null>(null);
  /** FRD: print the voucher once the document is loaded (the register's «طباعة المستند»). */
  readonly print = input(false);
  /** FRD: an error to show on opening (a «ترحيل» that failed on the finance home opens its document here with the message). */
  readonly initialError = input<string | null>(null);
  /** The same press refused because its fund is short: asked about here, as if pressed here. */
  readonly refusal = input<unknown>(null);
  /** Open at the question: the focus goes to the first empty field once the draft is loaded (the finance home's «إكمال»). */
  readonly atMissing = input(false);
  readonly closed = output<void>();
  readonly changed = output<void>();
  /** A reversal link: the page opens that document (`?open=`). */
  readonly openOther = output<string>();
  readonly printed = output<void>();

  private readonly reasonDialog = viewChild.required(AmsReasonDialog);
  protected readonly reasonTitle = signal('');
  protected readonly reasonDescription = signal('');
  protected readonly reasonConfirm = signal('تأكيد');

  protected readonly showHistory = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  /** The fund was short for the last post or reversal. */
  protected readonly ask = new FundAsk();
  private readonly funds = inject(FundScopeStore);
  protected readonly asksReversal = signal(false);

  protected readonly detail = safeHttpResource<TransactionDetail>(() => {
    const id = this.transactionId();
    return id ? `/api/finance/transactions/${id}` : undefined;
  });
  protected readonly detailError = computed(() => {
    const error = this.detail.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly d = computed(() => safeValue(this.detail));

  /** The document once read: a refused one asks for nothing more, and its reload asks for nothing twice. */
  private readonly loadedId = computed(() => this.d()?.id ?? null);
  protected readonly history = safeHttpResource<readonly TransactionHistoryItem[]>(() => {
    const id = this.loadedId();
    return id ? `/api/finance/transactions/${id}/history` : undefined;
  });
  protected readonly historyRows = computed(() => safeValue(this.history) ?? []);

  /** The other half of a reversal: the document this one reverses (its path and legs, inverted), or the one that reversed
   * it (when, by whom and why, for the timeline). */
  private readonly relatedId = computed(() => {
    const d = this.d();
    return (d?.type === 'Reversal' ? d.reversesTransactionId : d?.reversedByTransactionId) ?? null;
  });
  private readonly related = safeHttpResource<TransactionDetail>(() => {
    const id = this.relatedId();
    return id ? `/api/finance/transactions/${id}` : undefined;
  });
  private readonly relatedDoc = computed(() => safeValue(this.related) ?? null);

  // ─── permissions × state ────────────────────────────────────────────────────────────────
  private readonly has = (p: string) => this.permissions.has(p);
  protected readonly waiting = computed(() => {
    const d = this.d();
    return !!d && isWaiting(d.status);
  });
  protected readonly isOwn = computed(() => {
    const d = this.d();
    return !!d && d.createdBy !== null && d.createdBy === this.permissions.employeeId();
  });
  protected readonly editableType = computed<EditableTransactionType | null>(() => {
    const t = this.d()?.type;
    return t === 'Income' || t === 'Expense' || t === 'Transfer' || t === 'FundTransfer' ? t : null;
  });
  /** Only a Draft is edited (`PUT` is Draft-only); a PendingApproval left from before NOAPP is read-only. */
  protected readonly canEdit = computed(() => {
    const d = this.d();
    return !!d && d.status === 'Draft' && this.editableType() !== null && this.has(FinancePermissions.Transactions.Create) && (this.isOwn() || d.isSystemGenerated);
  });
  /** «تغيير الصندوق»: a Draft that does not keep its fund (`movesFund`), for whoever manages the funds and may not edit it; the form
   * asks an editor for the fund itself. */
  protected readonly canChangeFund = computed(() => {
    const d = this.d();
    return !!d && movesFund(d) && !this.canEdit() && this.has(FinancePermissions.Funds.View) && this.has(FinancePermissions.Funds.Manage);
  });
  protected readonly moving = signal<ChangeFundAsk | null>(null);
  protected changeFund(): void {
    const d = this.d();
    if (d && this.canChangeFund()) this.moving.set({ what: { transactionIds: [d.id] }, count: 1, leaving: d.fundId });
  }
  protected onFundChanged(): void {
    this.resetForm = true;
    this.detail.reload();
    this.history.reload();
    this.changed.emit();
  }

  /** NOAPP: submit posts in one step; a document left PendingApproval from before gets the same action. */
  protected readonly canSubmit = computed(() => this.waiting() && this.has(FinancePermissions.Transactions.Submit));
  protected readonly canCancel = computed(() => this.waiting() && this.has(FinancePermissions.Transactions.Cancel));
  protected readonly reverse = computed(() => {
    const d = this.d();
    return d ? reverseState(d, this.has) : null;
  });
  /** «تمت المراجعة»: the review call this posted, flagged document takes, or null (nothing to clear, or not allowed). */
  protected readonly reviewStep = computed(() => {
    const d = this.d();
    return d ? reviewRoute(d, this.has) : null;
  });

  /** What the waiting document still lacks before a post: the form's empty fields, else the document's own. */
  protected readonly missing = computed<readonly MissingField[]>(() => {
    const d = this.d();
    if (!d || !isWaiting(d.status)) return [];
    if (this.canEdit()) {
      const f = { ...this.form(), type: d.type };
      return this.fixedFund() === null ? [...missingFields(f), ...pocketMissing(this.funds.all(), f, this.has(FinancePermissions.Funds.AllowNegative))] : missingFields({ ...f, fundId: undefined });
    }
    // A hidden amount is not a missing one.
    return missingFields(d).filter((m) => m.field !== 'amount' || d.amount !== null);
  });
  /** The one main button of a waiting document. */
  protected readonly main = computed<'complete' | 'post' | null>(() => {
    if (this.missing().length) return this.canEdit() || this.canSubmit() ? 'complete' : null;
    return this.canSubmit() ? 'post' : null;
  });
  /** Who completes the document, for a caller who may post it but not edit it. */
  protected readonly completedBy = computed(() => {
    const d = this.d();
    if (!d || this.canEdit()) return null;
    if (d.status !== 'Draft') return 'لا تُعدَّل بياناته بعد إرساله.';
    return d.isSystemGenerated || this.isOwn() ? 'يكمله من يملك صلاحية إنشاء الحركات المالية.' : 'يكمله من أنشأه.';
  });

  // ─── the path and the timeline ───────────────────────────────────────────────────────────
  protected readonly stops = computed(() => {
    const d = this.d();
    if (!d) return [];
    const path = moneyPath(d, this.relatedDoc());
    const method = d.paymentMethod ? enumLabel('paymentMethod', d.paymentMethod) : null;
    return [
      { side: 'من', ...path.from },
      { side: 'عبر', ...path.via, detail: path.via.detail ?? method },
      { side: 'إلى', ...path.to },
    ];
  });
  protected readonly steps = computed(() => {
    const d = this.d();
    return d ? documentSteps(d, this.historyRows(), this.relatedDoc()) : [];
  });

  // ─── header band ─────────────────────────────────────────────────────────────────────────
  protected readonly title = computed(() => {
    const d = this.d();
    if (d) return d.notes?.trim() || `${enumLabel('transactionType', d.type)} ${d.number}`;
    return this.detail.error() ? NOT_IN_SCOPE : '';
  });
  protected readonly chips = computed<readonly DrawerChip[]>(() => {
    const d = this.d();
    if (!d) return [];
    const chips: DrawerChip[] = [{ label: statusPill(d.status).label, tone: statusPill(d.status).variant }];
    if (d.reversedByTransactionId) chips.push({ label: 'معكوس', tone: 'archived' });
    return chips;
  });
  protected readonly meta = computed(() => {
    const d = this.d();
    return d ? [d.number, enumLabel('transactionType', d.type), formatDateOnly(d.date)].join(' · ') : null;
  });

  // ─── the form ────────────────────────────────────────────────────────────────────────────
  protected readonly form = signal<TransactionFormValue>(emptyTransactionForm());
  private readonly snapshot = signal('');
  protected readonly dirty = computed(() => this.canEdit() && JSON.stringify(this.form()) !== this.snapshot());
  /** The saved values with what the form filled by itself: only what differs from these was typed. */
  private readonly untouched = signal<TransactionFormValue>(emptyTransactionForm());
  protected readonly typed = computed(() => this.dirty() && JSON.stringify(this.form()) !== JSON.stringify(this.untouched()));
  /** The form is (re)filled from the document when another one opens, and after a save - never after a failed one. */
  private formFor: string | null = null;
  private resetForm = false;
  protected readonly accountLabels = computed<Readonly<Record<string, string>>>(() => {
    const d = this.d();
    const labels: Record<string, string> = {};
    if (d?.accountId && d.accountNameAr) labels[d.accountId] = d.accountNameAr;
    if (d?.fromAccountId && d.fromAccountNameAr) labels[d.fromAccountId] = d.fromAccountNameAr;
    if (d?.toAccountId && d.toAccountNameAr) labels[d.toAccountId] = d.toAccountNameAr;
    return labels;
  });

  protected readonly fundLabels = computed<Readonly<Record<string, string>>>(() => {
    const d = this.d();
    const labels: Record<string, string> = {};
    if (d?.fundId && d.fundNameAr) labels[d.fundId] = d.fundNameAr;
    if (d?.toFundId && d.toFundNameAr) labels[d.toFundId] = d.toFundNameAr;
    return labels;
  });
  /** The fund's name on a draft whose record decides it, else null: the form asks. */
  protected readonly fixedFund = computed(() => {
    const d = this.d();
    return !d || d.type === 'FundTransfer' || movesFund(d) ? null : (d.fundNameAr ?? '—');
  });

  // ─── «ماذا بعد؟» ─────────────────────────────────────────────────────────────────────────
  private readonly balances = accountBalances(
    () => this.waiting() && this.canSubmit(),
  );
  protected readonly effectView = computed(() => {
    const d = this.d();
    if (!d || !isWaiting(d.status)) return null;
    const names = this.balances.names();
    const name = (id: string | null, fallback: string | null) => (id ? (names.get(id) ?? this.accountLabels()[id] ?? fallback) : fallback);
    const f = this.canEdit() ? this.form() : null;
    const doc: LegDoc = f
      ? {
          type: d.type,
          accountId: f.accountId,
          accountNameAr: name(f.accountId, null),
          fromAccountId: f.fromAccountId,
          fromAccountNameAr: name(f.fromAccountId, null),
          toAccountId: f.toAccountId,
          toAccountNameAr: name(f.toAccountId, null),
          adjustmentSign: d.adjustmentSign,
        }
      : d;
    const amount = f ? f.amount : d.amount;
    return effectLines(documentLegs(doc, this.relatedDoc()), amount, this.balances.map());
  });

  constructor() {
    effect(() => {
      this.transactionId();
      untracked(() => {
        this.showHistory.set(false);
        this.moving.set(null);
        this.error.set(this.initialError());
        this.ask.clear();
        this.ask.met(this.refusal(), (answer) => this.post(answer));
        this.formFor = null;
        this.printOnce.reset();
      });
    });
    effect(() => {
      const d = this.d();
      untracked(() => {
        if (!d) return;
        if (d.id !== this.formFor || this.resetForm) {
          this.fillForm(d);
          if (this.atMissing() && d.id !== this.formFor && this.canEdit()) afterNextRender(() => this.complete(), { injector: this.injector });
          this.formFor = d.id;
          this.resetForm = false;
        }
      });
    });
    // What was asked was about the document as it was saved.
    effect(() => {
      if (this.typed()) untracked(() => this.ask.clear());
    });
    // «طباعة المستند» (FRD correction 6): tracked, so a request for the record already open prints too; the guard
    // resets when the request ends, so each request prints once and a reload never prints by itself.
    effect(() => {
      const wanted = this.print();
      const id = this.d()?.id ?? null;
      untracked(() => {
        if (this.printOnce.next(wanted, id)) {
          this.printVoucher();
          this.printed.emit();
        }
      });
    });
    // A failed action on the page that opened this window (home «ترحيل») shows here even when the window was open.
    effect(() => {
      const message = this.initialError();
      const refusal = this.refusal();
      untracked(() => {
        if (message) this.error.set(message);
        if (refusal) this.ask.met(refusal, (answer) => this.post(answer));
      });
    });
  }
  private readonly printOnce = new PrintOnce();

  private fillForm(d: TransactionDetail): void {
    const value: TransactionFormValue = {
      date: d.date,
      amount: d.amount > 0 ? d.amount : null,
      accountId: d.accountId,
      categoryId: d.categoryId,
      paymentMethod: d.paymentMethod,
      supplierId: d.type === 'Income' ? d.sourceSupplierId : d.payeeSupplierId,
      supplierLabel: d.type === 'Income' ? d.sourceSupplierNameAr : d.payeeSupplierNameAr,
      familyId: d.payeeFamilyId,
      beneficiaryLabel: d.payeeFamilyNameAr,
      partyText: (d.type === 'Income' ? d.sourceText : d.payeeText) ?? '',
      reference: d.reference ?? '',
      notes: d.notes ?? '',
      fromAccountId: d.fromAccountId,
      toAccountId: d.toAccountId,
      fundId: d.fundId,
      toFundId: d.toFundId ?? null,
    };
    this.form.set(value);
    this.nothingToSave(value);
  }

  private nothingToSave(value: TransactionFormValue): void {
    this.snapshot.set(JSON.stringify(value));
    this.untouched.set(value);
  }

  protected filledByForm(patch: Partial<TransactionFormValue>): void {
    this.untouched.update((v) => ({ ...v, ...patch }));
  }

  // ─── leaving ─────────────────────────────────────────────────────────────────────────────
  private readonly leave = viewChild.required(AmsLeaveConfirm);

  /** The page's `leaveGuard` asks here too. While a draft is being saved nobody leaves. */
  mayLeave(): boolean | Promise<boolean> {
    return this.leave().mayLeave({ saving: this.busy() && this.canEdit(), changed: this.typed() });
  }

  protected async close(): Promise<void> {
    if (await this.mayLeave()) this.closed.emit();
  }

  /** «إكمال»: goes to the first empty field. */
  protected complete(): void {
    focusFormField(this.host, this.missing()[0]?.field);
  }

  /** Client checks before the `PUT` (the server re-checks every one). */
  private formProblem(f: TransactionFormValue, forSubmit: boolean): string | null {
    const type = this.editableType();
    if (!f.date) return 'التاريخ مطلوب.';
    if (f.amount !== null && !isMoney(f.amount)) return 'المبلغ رقم غير سالب بمنزلتين عشريتين على الأكثر.';
    if (type === 'Transfer' && f.fromAccountId && f.fromAccountId === f.toAccountId) return 'التحويل يحتاج حسابين مختلفين.';
    if (!f.fundId || (type === 'FundTransfer' && !f.toFundId)) return 'اختر الصندوق.';
    if (!forSubmit) return null;
    if (type === 'Transfer' ? !f.fromAccountId || !f.toAccountId : !f.accountId) return 'اختر الحساب قبل الترحيل.';
    if ((type === 'Income' || type === 'Expense') && !f.categoryId) return 'اختر البند قبل الترحيل.';
    if (!f.amount || f.amount <= 0) return 'أدخل المبلغ (أكبر من صفر) قبل الترحيل.';
    return null;
  }

  private async put(d: TransactionDetail): Promise<void> {
    const f = this.form();
    const income = d.type === 'Income';
    await firstValueFrom(
      this.api.update(d.id, {
        date: f.date,
        amount: f.amount ?? 0,
        accountId: f.accountId,
        categoryId: f.categoryId,
        paymentMethod: (f.paymentMethod as PaymentMethod | null) ?? null,
        sourceSupplierId: income ? f.supplierId : null,
        sourceText: income ? f.partyText.trim() || null : null,
        payeeSupplierId: income ? null : f.supplierId,
        payeeFamilyId: income ? null : f.familyId,
        payeeText: income ? null : f.partyText.trim() || null,
        reference: f.reference.trim() || null,
        notes: f.notes.trim() || null,
        fromAccountId: f.fromAccountId,
        toAccountId: f.toAccountId,
        fundId: this.fixedFund() === null ? f.fundId : null,
        toFundId: f.toFundId,
      }),
    );
    // Saved: the next load refills the form from the server (a failed save keeps what was typed).
    this.resetForm = true;
    this.nothingToSave(f);
  }

  /** «حفظ المسودة»: `PUT` only. */
  protected async saveDraft(): Promise<void> {
    const d = this.d();
    if (!d || !this.canEdit()) return;
    const problem = this.formProblem(this.form(), false);
    if (problem) {
      this.error.set(problem);
      return;
    }
    await this.run(async () => {
      await this.put(d);
      this.toast.show(`حُفظت المسودة ${d.number}.`, 'success');
    });
  }

  /** «ترحيل»: `PUT` when the form changed, then `submit`. A failed submit leaves the saved edits and the message. */
  protected async post(consent: FundConsent | null = null): Promise<void> {
    const d = this.d();
    if (!d || !this.canSubmit()) return;
    const editing = this.canEdit();
    if (editing) {
      const problem = this.formProblem(this.form(), true);
      if (problem) {
        this.error.set(problem);
        return;
      }
    } else if (this.missing().length) {
      return;
    }
    const save = editing && this.dirty();
    this.asksReversal.set(false);
    await this.run(
      async () => {
        if (save) await this.put(d);
        await firstValueFrom(this.api.submit(d.id, consent));
        this.toast.show(`رُحّل ${d.number}.`, 'success');
      },
      { again: (answer) => this.post(answer) },
    );
  }

  /** «تمت المراجعة»: clears the flag; the document leaves «تحتاج إجراء». */
  protected async review(): Promise<void> {
    const d = this.d();
    const step = this.reviewStep();
    if (!d || !step || this.busy()) return;
    await this.run(async () => {
      await firstValueFrom(step.route === 'collection' ? this.loansApi.reviewCollection(d.id) : this.api.review(d.id));
      this.toast.show('تمت مراجعة المستند', 'success');
    });
  }

  protected async askReason(action: ReasonAction): Promise<void> {
    const d = this.d();
    if (!d) return;
    const reverse = this.reverse();
    const posts = reverse?.kind === 'ready' && reverse.posts;
    if (action === 'cancel' ? !this.canCancel() : reverse?.kind !== 'ready') return;
    const copy = {
      cancel: ['إلغاء المستند', 'يُلغى المستند ولا يرحّل شيئًا. السبب يظهر في السجل.', 'إلغاء المستند'],
      reverse: [
        'عكس المستند',
        posts ? `يُرحَّل العكس فورًا بتاريخ اليوم ${formatDateOnly(todayCairo())}.` : 'يُنشأ مستند «عكس» بتاريخ اليوم كمسودة؛ رحّله ثم سجّل القيد الصحيح.',
        'عكس',
      ],
    }[action];
    this.reasonTitle.set(copy[0]);
    this.reasonDescription.set(copy[1]);
    this.reasonConfirm.set(copy[2]);
    const reason = await this.reasonDialog().request();
    if (!reason) return;
    if (action === 'cancel') {
      await this.run(async () => {
        await firstValueFrom(this.api.cancel(d.id, reason));
        this.nothingToSave(this.form());
        this.toast.show(`أُلغي ${d.number}.`, 'success');
      });
      return;
    }
    this.asksReversal.set(true);
    await this.sendReversal(d, reason, posts, null);
  }

  private sendReversal(d: TransactionDetail, reason: string, posts: boolean, consent: FundConsent | null): Promise<void> {
    return this.run(
      async () => {
        const { id } = await firstValueFrom(this.api.reverse(d.id, reason, consent));
        if (posts) {
          this.toast.show(`عُكس ${d.number}.`, 'success');
          return;
        }
        this.toast.show(`أُنشئ مستند العكس لـ ${d.number} كمسودة - رحّله.`, 'success');
        this.openDocument(id);
      },
      { reversing: true, again: (answer) => this.sendReversal(d, reason, posts, answer) },
    );
  }

  /** What a document posted together with this one is to it. */
  protected linkedText(d: TransactionDetail, l: LinkedDocument): string {
    const other = enumLabel('transactionType', l.type);
    const fund = l.fundNameAr ?? 'صندوق آخر';
    if (!l.isWhole) return d.type === 'Reversal' ? `${money(l.amount)} من هذا المبلغ رجعت إلى ${fund}:` : `${money(l.amount)} من هذا المبلغ جاءت من ${fund}:`;
    return d.type === 'Reversal' ? `هذا المستند جزء من ${other}:` : `هذا التحويل جزء من ${other}، ويُعكس معه:`;
  }

  /** Which fund went below zero: a payment the general fund completed took that one there. */
  protected fundBelow(d: TransactionDetail): string {
    const rest = d.type === 'Expense' ? d.linked?.find((l) => !l.isWhole) : undefined;
    return rest?.fundNameAr ?? d.fundNameAr ?? 'الصندوق';
  }

  /** The other document of a reversal: its page from the page, else the window's owner opens it. */
  protected openDocument(id: string): void {
    const page = this.onPage ? recordPageLink('transaction', id, this.has) : null;
    if (page) void this.router.navigateByUrl(page);
    else this.openOther.emit(id);
  }

  /** «طباعة»: the voucher (`app-transaction-print`, print-only) is in the window; the browser prints it, and where it can't the
   * server's PDF is printed. */
  protected printVoucher(): void {
    const id = this.d()?.id;
    if (id) setTimeout(() => this.paper.print(() => void this.exporting.print(id, { wanted: () => this.transactionId() === id })));
  }

  // ─── attachment (Draft only) ─────────────────────────────────────────────────────────────
  protected async upload(file: File): Promise<void> {
    const d = this.d();
    if (!d || !this.canEdit()) return;
    await this.run(async () => {
      await firstValueFrom(this.api.uploadAttachment(d.id, file));
      this.toast.show('رُفع المرفق.', 'success');
    });
  }

  protected async removeAttachment(): Promise<void> {
    const d = this.d();
    if (!d || !this.canEdit() || !d.hasAttachment) return;
    await this.run(async () => {
      await firstValueFrom(this.api.removeAttachment(d.id));
      this.toast.show('أُزيل المرفق.', 'success');
    });
  }

  protected async download(): Promise<void> {
    const d = this.d();
    if (!d?.hasAttachment) return;
    try {
      await this.api.downloadAttachment(d.id, d.attachmentFileName ?? `${d.number}`);
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    }
  }

  /** `again` sends the same action with the answer to a short fund. `reversing`: a refused balance shows the server's own sentence - the usual way out speaks of a draft's account. */
  private async run(action: () => Promise<void>, { reversing = false, again }: { reversing?: boolean; again?: (consent: FundConsent) => Promise<void> } = {}): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    this.ask.clear();
    try {
      await action();
      this.changed.emit();
    } catch (error: unknown) {
      if (again && this.ask.met(error, again)) {
        if (this.resetForm) this.changed.emit();
        return;
      }
      const balance = this.balanceFor(error);
      const { code, message } = transactionErrorMessage(error, this.errorDisplay, { balance });
      this.error.set(reversing && code === 'Finance.InsufficientBalance' ? financeErrorMessage(error, this.errorDisplay) : message);
      // A PUT that went through before a failed submit changed the document too.
      if (this.resetForm || code === 'Finance.AlreadyReversed' || code === 'Finance.InvalidTransition') this.changed.emit();
    } finally {
      this.detail.reload();
      this.balances.reload();
      this.history.reload();
      this.busy.set(false);
    }
  }

  /** `Finance.InsufficientBalance`: the paying account's balance, from the window's one accounts list. */
  private balanceFor(error: unknown): string | null {
    const d = this.d();
    const accountId = d?.type === 'Transfer' ? d.fromAccountId : d?.accountId;
    if (!accountId || transactionErrorMessage(error, this.errorDisplay).code !== 'Finance.InsufficientBalance') return null;
    const balance = this.balances.map().get(accountId);
    const name = this.balances.names().get(accountId);
    return balance === undefined ? null : `${money(balance)}${name ? ` (${name})` : ''}`;
  }
}
