import { PrintOnce } from '../shared/print-once';
import { Component, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { recordPageLink } from '@core/nav/record-pages';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions } from '@core/permissions/permissions';
import type { PaymentMethod, TransactionDetail, TransactionHistoryItem } from '@data/finance/models/transaction.model';
import { LoansApiService } from '@data/finance/loans-api.service';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerChip } from '@ui/drawer/drawer';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsEffectBox } from '@ui/effect-box/effect-box';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { NOT_IN_SCOPE, financeErrorMessage, isMoney, safeValue, transactionErrorMessage } from '../shared/finance-errors';
import { accountBalances, documentLegs, effectLines, rowSign, signedMoney, type LegDoc } from '../shared/effect';
import { isWaiting, lacksPostingData, reviewRoute } from '../shared/next-step';
import { EditableTransactionType, TransactionForm, TransactionFormValue, emptyTransactionForm } from './transaction-form';
import { auditLine, statusPill, typePill } from './transaction-labels';
import { TransactionLinksChips } from '../shared/transaction-links';
import { TransactionPrint } from './transaction-print';
import { safeHttpResource } from '@util/safe-resource';

type ReasonAction = 'cancel' | 'reverse';

/**
 * FRD record window (RecordC / SheetC) — one money document as ONE form, no edit toggle and no steps:
 * `GET /transactions/{id}` (`Finance.Transactions.View`; a 404 is «غير موجود أو خارج صناديقك»).
 *
 * - The header band: chips (type, status, «لم تُرحَّل بعد» on a waiting document), the statement as the title, one meta
 *   line (number · date · account · creator) and the signed amount.
 * - A Draft the caller may edit (`…Create`, their own or a system-generated one) is the editable form. «ترحيل» = `PUT`
 *   when the form changed, then `submit` (`…Submit`): when the submit fails, the edits stay saved and the server's
 *   Arabic message shows. «حفظ المسودة» = `PUT`. «إلغاء المستند» (`…Cancel`) asks a reason.
 * - A PendingApproval document left from before NOAPP: read-only (`PUT` is Draft-only), with «ترحيل» and «إلغاء المستند».
 * - A posted document: the same layout read-only, «طباعة» and «عكس المستند» (`…Reverse`: a Draft reversal dated today).
 *   Flagged for review, its note offers «تمت المراجعة» (`reviewRoute`: a loan collection's route or any other document's).
 * - «ماذا بعد؟» before a post follows the document's legs (`shared/effect.ts`), with the balances of ONE accounts call.
 * - «عرض سجل التغييرات» shows the history in place (`GET /transactions/{id}/history`).
 * - Kept: `lockedBy` (amount and fund read-only), the system-draft note, party lines, reversal links, the attachment,
 *   the W9 way-out errors (`Finance.InsufficientBalance` adds the balance).
 * - `print` (the register's «طباعة المستند»): once loaded, the voucher prints from here.
 */
@Component({
  selector: 'app-transaction-drawer',
  imports: [
    AmsNeedChips,AmsButton, AmsDrawer, AmsEffectBox, AmsFileDrop, AmsPill, AmsReasonDialog, TransactionForm, RouterLink, TransactionLinksChips, TransactionPrint],
  templateUrl: './transaction-drawer.html',
  styleUrls: ['../shared/finance.scss', './transactions.scss'],
})
export class TransactionDrawer {
  private readonly api = inject(TransactionsApiService);
  private readonly loansApi = inject(LoansApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  /** SFW «فتح كصفحة»: the record's page, for a caller who may open it - the same list tab guard as its route (R2, SFW-FIX-4). */
  protected readonly pageLink = computed(() => recordPageLink('transaction', this.transactionId(), (p) => this.permissions.has(p)));
  /** INV3-W5: the receipt opens on the inventory document page for a reader of purchase receipts. */
  protected readonly canOpenReceipt = computed(() => this.permissions.has(InventoryPermissions.StockEntries.View));
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly typePill = typePill;
  protected readonly statusPill = statusPill;
  protected readonly auditLine = auditLine;

  readonly transactionId = input<string | null>(null);
  /** FRD: print the voucher once the document is loaded (the register's «طباعة المستند»). */
  readonly print = input(false);
  /** FRD: an error to show on opening (a create whose «ترحيل الآن» failed opens its Draft here with the message). */
  readonly initialError = input<string | null>(null);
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

  protected readonly detail = safeHttpResource<TransactionDetail>(() => {
    const id = this.transactionId();
    return id ? `/api/finance/transactions/${id}` : undefined;
  });
  protected readonly detailError = computed(() => {
    const error = this.detail.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly d = computed(() => safeValue(this.detail));

  protected readonly history = safeHttpResource<readonly TransactionHistoryItem[]>(() => {
    const id = this.transactionId();
    return id && this.showHistory() ? `/api/finance/transactions/${id}/history` : undefined;
  });
  protected readonly historyRows = computed(() => safeValue(this.history) ?? []);

  /** A reversal's original, for its legs (inverted) in «ماذا بعد؟». */
  private readonly original = safeHttpResource<TransactionDetail>(() => {
    const d = this.d();
    return d && d.type === 'Reversal' && isWaiting(d.status) && d.reversesTransactionId ? `/api/finance/transactions/${d.reversesTransactionId}` : undefined;
  });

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
    return t === 'Income' || t === 'Expense' || t === 'Transfer' ? t : null;
  });
  /** Only a Draft is edited (`PUT` is Draft-only); a PendingApproval left from before NOAPP is read-only. */
  protected readonly canEdit = computed(() => {
    const d = this.d();
    return !!d && d.status === 'Draft' && this.editableType() !== null && this.has(FinancePermissions.Transactions.Create) && (this.isOwn() || d.isSystemGenerated);
  });
  /** NOAPP: submit posts in one step; a document left PendingApproval from before gets the same action. */
  protected readonly canSubmit = computed(() => this.waiting() && this.has(FinancePermissions.Transactions.Submit));
  protected readonly canCancel = computed(() => this.waiting() && this.has(FinancePermissions.Transactions.Cancel));
  protected readonly canReverse = computed(() => {
    const d = this.d();
    return !!d && d.status === 'Approved' && !d.reversedByTransactionId && d.type !== 'Reversal' && this.has(FinancePermissions.Transactions.Reverse);
  });
  /** «تمت المراجعة»: the review call this posted, flagged document takes, or null (nothing to clear, or not allowed). */
  protected readonly reviewStep = computed(() => {
    const d = this.d();
    return d ? reviewRoute(d, this.has) : null;
  });

  /** What the waiting document still lacks before a post (a vendor-receipt draft's account, category and amount). */
  protected readonly missing = computed<readonly string[]>(() => {
    const d = this.d();
    if (!d || !isWaiting(d.status) || !lacksPostingData(d)) return [];
    const out: string[] = [];
    if (d.type === 'Income' || d.type === 'Expense') {
      if (!d.accountId) out.push('الحساب');
      if (!d.categoryId) out.push('البند');
    }
    if (d.type === 'Transfer' && (!d.fromAccountId || !d.toAccountId)) out.push('الحسابين');
    if (!(d.amount > 0)) out.push('المبلغ');
    return out;
  });

  protected readonly partyLabel = computed(() => (this.d()?.type === 'Income' ? 'الطرف (المصدر)' : 'الطرف (المستفيد)'));
  protected readonly party = computed(() => {
    const d = this.d();
    if (!d) return '';
    if (d.type === 'Income') return d.sourceSupplierNameAr ?? d.sourceText ?? '';
    return d.payeeSupplierNameAr ?? d.payeeFamilyNameAr ?? d.payeeText ?? '';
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
    const chips: DrawerChip[] = [
      { label: typePill(d.type).label, tone: typePill(d.type).variant },
      { label: statusPill(d.status).label, tone: statusPill(d.status).variant },
    ];
    if (isWaiting(d.status)) chips.push({ label: enumLabel('frdState', 'NotPosted'), tone: 'warning' });
    else if (d.reversedByTransactionId) chips.push({ label: 'معكوس', tone: 'archived' });
    return chips;
  });
  protected readonly meta = computed(() => {
    const d = this.d();
    if (!d) return null;
    const account = d.type === 'Transfer' ? `${d.fromAccountNameAr ?? '—'} ← ${d.toAccountNameAr ?? '—'}` : (d.accountNameAr ?? 'الحساب لم يُحدَّد');
    const by = d.createdByNameAr ? `أنشأها ${d.createdByNameAr}` : d.isSystemGenerated ? 'آلي' : null;
    return [d.number, formatDateOnly(d.date), `المصدر: ${enumLabel('transactionSource', d.source)}`, account, by].filter(Boolean).join(' · ');
  });
  protected readonly figure = computed(() => {
    const d = this.d();
    if (!d) return '';
    return d.amount > 0 ? signedMoney(d.amount, rowSign(d.type, d.adjustmentSign)) : 'لم يُحدَّد';
  });
  protected readonly figureTone = computed(() => {
    const d = this.d();
    const sign = d ? rowSign(d.type, d.adjustmentSign) : 0;
    return sign > 0 ? 'in' : sign < 0 ? 'out' : 'move';
  });

  // ─── the form ────────────────────────────────────────────────────────────────────────────
  protected readonly form = signal<TransactionFormValue>(emptyTransactionForm());
  private readonly snapshot = signal('');
  protected readonly dirty = computed(() => this.canEdit() && JSON.stringify(this.form()) !== this.snapshot());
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

  // ─── «ماذا بعد؟» ─────────────────────────────────────────────────────────────────────────
  private readonly balances = accountBalances(
    () => null,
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
    const original = safeValue(this.original) ?? null;
    const amount = f ? f.amount : d.amount;
    return effectLines(documentLegs(doc, original), amount, this.balances.map());
  });

  constructor() {
    effect(() => {
      this.transactionId();
      untracked(() => {
        this.showHistory.set(false);
        this.error.set(this.initialError());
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
          this.formFor = d.id;
          this.resetForm = false;
        }
      });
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
      untracked(() => {
        if (message) this.error.set(message);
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
    };
    this.form.set(value);
    this.snapshot.set(JSON.stringify(value));
  }

  /** Client checks before the `PUT` (the server re-checks every one). */
  private formProblem(f: TransactionFormValue, forSubmit: boolean): string | null {
    const type = this.editableType();
    if (!f.date) return 'التاريخ مطلوب.';
    if (f.amount !== null && !isMoney(f.amount)) return 'المبلغ رقم غير سالب بمنزلتين عشريتين على الأكثر.';
    if (type === 'Transfer' && f.fromAccountId && f.fromAccountId === f.toAccountId) return 'التحويل يحتاج حسابين مختلفين.';
    if (!forSubmit) return null;
    if (type === 'Transfer' ? !f.fromAccountId || !f.toAccountId : !f.accountId) return 'اختر الحساب قبل الترحيل.';
    if (type !== 'Transfer' && !f.categoryId) return 'اختر البند قبل الترحيل.';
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
      }),
    );
    // Saved: the next load refills the form from the server (a failed save keeps what was typed).
    this.resetForm = true;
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
  protected async post(): Promise<void> {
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
      this.error.set(`أكمل ${this.missing().join(' و')} قبل الترحيل.`);
      return;
    }
    const save = editing && this.dirty();
    await this.run(async () => {
      if (save) await this.put(d);
      await firstValueFrom(this.api.submit(d.id));
      this.toast.show(`رُحّل ${d.number}.`, 'success');
    });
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
    const allowed = action === 'cancel' ? this.canCancel() : this.canReverse();
    if (!allowed) return;
    const copy = {
      cancel: ['إلغاء المستند', 'يُلغى المستند ولا يرحّل شيئًا. السبب يظهر في السجل.', 'إلغاء المستند'],
      reverse: ['عكس المستند', 'يُنشأ مستند «عكس» بتاريخ اليوم كمسودة؛ رحّله ثم سجّل القيد الصحيح.', 'عكس المستند'],
    }[action];
    this.reasonTitle.set(copy[0]);
    this.reasonDescription.set(copy[1]);
    this.reasonConfirm.set(copy[2]);
    const reason = await this.reasonDialog().request();
    if (!reason) return;
    await this.run(async () => {
      if (action === 'cancel') {
        await firstValueFrom(this.api.cancel(d.id, reason));
        this.toast.show(`أُلغي ${d.number}.`, 'success');
      } else {
        const { id } = await firstValueFrom(this.api.reverse(d.id, reason));
        this.toast.show(`أُنشئ مستند العكس لـ ${d.number} كمسودة - رحّله.`, 'success');
        this.openOther.emit(id);
      }
    });
  }

  /** «طباعة»: the voucher (`app-transaction-print`, print-only) is in the window; the browser prints it. */
  protected printVoucher(): void {
    setTimeout(() => window.print());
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

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.changed.emit();
    } catch (error: unknown) {
      const balance = this.balanceFor(error);
      const { code, message } = transactionErrorMessage(error, this.errorDisplay, { balance });
      this.error.set(message);
      // A PUT that went through before a failed submit changed the document too.
      if (this.resetForm || code === 'Finance.AlreadyReversed' || code === 'Finance.InvalidTransition') this.changed.emit();
    } finally {
      this.detail.reload();
      this.balances.reload();
      if (this.showHistory()) this.history.reload();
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
