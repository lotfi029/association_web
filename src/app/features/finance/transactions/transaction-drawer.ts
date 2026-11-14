import {
  Component,
  computed,
  effect,
  inject,
  input,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions } from '@core/permissions/permissions';
import { CategoryKindStore } from '@data/finance/category-kind.store';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type {
  PaymentMethod,
  TransactionDetail,
  TransactionHistoryItem,
} from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsStatusFlow } from '@ui/status-flow/status-flow';
import {
  NOT_IN_SCOPE,
  TRANSACTION_EDIT_CODES,
  financeErrorMessage,
  isMoney,
  safeValue,
  transactionErrorMessage,
} from '../shared/finance-errors';
import {
  EditableTransactionType,
  TransactionForm,
  TransactionFormValue,
  emptyTransactionForm,
} from './transaction-form';
import { auditLine, statusPill, typePill } from './transaction-labels';
import { TransactionLinksChips } from '../shared/transaction-links';
import { safeHttpResource } from '@util/safe-resource';

const FLOW = ['Draft', 'PendingApproval', 'Approved'] as const;
type ReasonAction = 'cancel' | 'reject' | 'reverse';

/**
 * W9 (prototype v3.5 `ftx` drawer) — one money document: `GET /transactions/{id}` (`Finance.Transactions.View`; a 404 is
 * «غير موجود أو خارج صناديقك»). Tabs «المستند» and «السجل» (`GET /transactions/{id}/history`, status changes + audit).
 *
 * - The status flow, the needs-review reason as a banner, the reversal links (`reversesNumber` / `reversedByNumber`
 *   open that document in place), `hasAttachment` with download.
 * - A Draft the caller may edit (`…Create`, their own or a system-generated one): «تعديل المسودة» (`PUT`, the shared
 *   `TransactionForm`) and the attachment (upload / remove, Draft only).
 * - A vendor-receipt draft (`isSystemGenerated`, maybe no account, `amount: 0`) opens straight in the form, and
 *   «إرسال للاعتماد» stays off until the account (and the category) is picked and the amount is above zero.
 * - Workflow by permission and state, each call gated (never a 403): submit (`…Submit`), approve / reject {reason}
 *   (`…Approve`), cancel {reason} (`…Cancel`, Draft or PendingApproval), reverse {reason} (`…Reverse`, Approved,
 *   not already reversed, not itself a reversal).
 * - The W9 codes answer with a way out (`TRANSACTION_WAY_OUT`); `Finance.InsufficientBalance` adds the account balance.
 */
@Component({
  selector: 'app-transaction-drawer',
  imports: [
    AmsButton,
    AmsDrawer,
    AmsFileDrop,
    AmsPill,
    AmsReasonDialog,
    AmsStatusFlow,
    TransactionForm,
    RouterLink,
    TransactionLinksChips,
  ],
  templateUrl: './transaction-drawer.html',
  styleUrls: ['../shared/finance.scss', './transactions.scss'],
})
export class TransactionDrawer {
  private readonly api = inject(TransactionsApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  /** INV3-W5: the receipt opens on the inventory document page for a reader of purchase receipts. */
  protected readonly canOpenReceipt = computed(() =>
    this.permissions.has(InventoryPermissions.StockEntries.View),
  );
  protected readonly money = money;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly typePill = typePill;
  protected readonly statusPill = statusPill;
  protected readonly auditLine = auditLine;
  protected readonly flow = FLOW;

  readonly transactionId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();
  /** A reversal link: the page opens that document (`?open=`). */
  readonly openOther = output<string>();

  private readonly reasonDialog = viewChild.required(AmsReasonDialog);
  protected readonly reasonTitle = signal('');
  protected readonly reasonDescription = signal('');
  protected readonly reasonConfirm = signal('تأكيد');

  protected readonly activeTabId = signal('info');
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
  protected readonly title = computed(() => {
    const d = this.d();
    if (d) return `${d.number} · ${enumLabel('transactionType', d.type)}`;
    return this.detail.error() ? NOT_IN_SCOPE : '';
  });
  protected readonly tabs = computed<readonly DrawerTab[]>(() =>
    this.d()
      ? [
          { id: 'info', label: 'المستند' },
          { id: 'hist', label: 'السجل' },
        ]
      : [],
  );

  protected readonly history = safeHttpResource<readonly TransactionHistoryItem[]>(() => {
    const id = this.transactionId();
    return id && this.activeTabId() === 'hist'
      ? `/api/finance/transactions/${id}/history`
      : undefined;
  });
  protected readonly historyRows = computed(() => safeValue(this.history) ?? []);

  // ─── permissions × state ────────────────────────────────────────────────────────────────
  private readonly has = (p: string) => this.permissions.has(p);
  protected readonly isOwn = computed(() => {
    const d = this.d();
    return !!d && d.createdBy !== null && d.createdBy === this.permissions.employeeId();
  });
  protected readonly editableType = computed<EditableTransactionType | null>(() => {
    const t = this.d()?.type;
    return t === 'Income' || t === 'Expense' || t === 'Transfer' ? t : null;
  });
  protected readonly canEdit = computed(() => {
    const d = this.d();
    return (
      !!d &&
      d.status === 'Draft' &&
      this.editableType() !== null &&
      this.has(FinancePermissions.Transactions.Create) &&
      (this.isOwn() || d.isSystemGenerated)
    );
  });
  protected readonly canSubmit = computed(
    () => this.d()?.status === 'Draft' && this.has(FinancePermissions.Transactions.Submit),
  );
  protected readonly canCancel = computed(() => {
    const s = this.d()?.status;
    return (
      (s === 'Draft' || s === 'PendingApproval') && this.has(FinancePermissions.Transactions.Cancel)
    );
  });
  protected readonly canApprove = computed(
    () =>
      this.d()?.status === 'PendingApproval' && this.has(FinancePermissions.Transactions.Approve),
  );
  /** R2W7 (C13): an approved, unreversed expense of a category of kind «شراء أصل» → «سجّل الأصل» (Assets.Manage). The
   * kind comes from `CategoryKindStore` (Categories.View) — without it the link is simply not offered. */
  private readonly categoryKinds = inject(CategoryKindStore);
  protected readonly canRegisterAsset = computed(() => {
    const d = this.d();
    return (
      !!d &&
      d.type === 'Expense' &&
      d.status === 'Approved' &&
      !d.reversedByTransactionId &&
      this.categoryKinds.kindOf(d.categoryId) === 'AssetPurchase' &&
      this.permissions.has(FinancePermissions.Assets.Manage)
    );
  });

  protected readonly canReverse = computed(() => {
    const d = this.d();
    return (
      !!d &&
      d.status === 'Approved' &&
      !d.reversedByTransactionId &&
      d.type !== 'Reversal' &&
      this.has(FinancePermissions.Transactions.Reverse)
    );
  });

  /** What the Draft still lacks before Submit (the vendor-receipt draft's account and amount). */
  protected readonly missing = computed<readonly string[]>(() => {
    const d = this.d();
    if (!d || d.status !== 'Draft') return [];
    const out: string[] = [];
    if (d.type === 'Income' || d.type === 'Expense') {
      if (!d.accountId) out.push('الحساب');
      if (!d.categoryId) out.push('البند');
    }
    if (d.type === 'Transfer' && (!d.fromAccountId || !d.toAccountId)) out.push('الحسابين');
    if (!(d.amount > 0)) out.push('المبلغ');
    return out;
  });

  protected readonly partyLabel = computed(() =>
    this.d()?.type === 'Income' ? 'المصدر' : 'المستفيد من الصرف',
  );
  protected readonly party = computed(() => {
    const d = this.d();
    if (!d) return '';
    if (d.type === 'Income') return d.sourceSupplierNameAr ?? d.sourceText ?? '';
    return d.payeeSupplierNameAr ?? d.payeeBeneficiaryNameAr ?? d.payeeText ?? '';
  });

  // ─── edit ────────────────────────────────────────────────────────────────────────────────
  protected readonly editing = signal(false);
  protected readonly form = signal<TransactionFormValue>(emptyTransactionForm());
  protected readonly accountLabels = computed<Readonly<Record<string, string>>>(() => {
    const d = this.d();
    const labels: Record<string, string> = {};
    if (d?.accountId && d.accountNameAr) labels[d.accountId] = d.accountNameAr;
    if (d?.fromAccountId && d.fromAccountNameAr) labels[d.fromAccountId] = d.fromAccountNameAr;
    if (d?.toAccountId && d.toAccountNameAr) labels[d.toAccountId] = d.toAccountNameAr;
    return labels;
  });

  constructor() {
    this.categoryKinds.ensureLoaded();
    effect(() => {
      this.transactionId();
      untracked(() => {
        this.activeTabId.set('info');
        this.error.set(null);
        this.editing.set(false);
      });
    });
    // A system draft that still lacks its account or amount opens in the form (the accountant's job on it).
    effect(() => {
      const d = this.d();
      untracked(() => {
        if (
          d &&
          d.isSystemGenerated &&
          this.canEdit() &&
          this.missing().length > 0 &&
          !this.editing()
        )
          this.startEdit();
      });
    });
  }

  protected startEdit(): void {
    const d = this.d();
    if (!d) return;
    const supplierId = d.type === 'Income' ? d.sourceSupplierId : d.payeeSupplierId;
    const supplierLabel = d.type === 'Income' ? d.sourceSupplierNameAr : d.payeeSupplierNameAr;
    this.form.set({
      date: d.date,
      amount: d.amount > 0 ? d.amount : null,
      accountId: d.accountId,
      categoryId: d.categoryId,
      paymentMethod: d.paymentMethod,
      supplierId,
      supplierLabel,
      familyId: d.payeeFamilyId,
      beneficiaryLabel: d.payeeBeneficiaryNameAr,
      partyText: (d.type === 'Income' ? d.sourceText : d.payeeText) ?? '',
      reference: d.reference ?? '',
      notes: d.notes ?? '',
      kitchenId: d.kitchenId,
      seasonId: d.seasonId,
      fromAccountId: d.fromAccountId,
      toAccountId: d.toAccountId,
    });
    this.error.set(null);
    this.editing.set(true);
  }

  /** Client checks before the `PUT` (the server re-checks every one). */
  private formProblem(f: TransactionFormValue, forSubmit: boolean): string | null {
    const type = this.editableType();
    if (!f.date) return 'التاريخ مطلوب.';
    if (f.amount !== null && !isMoney(f.amount))
      return 'المبلغ رقم غير سالب بمنزلتين عشريتين على الأكثر.';
    if (type === 'Transfer' && f.fromAccountId && f.fromAccountId === f.toAccountId)
      return 'التحويل يحتاج حسابين مختلفين.';
    if (!forSubmit) return null;
    if (type === 'Transfer' ? !f.fromAccountId || !f.toAccountId : !f.accountId)
      return 'اختر الحساب قبل الإرسال للاعتماد.';
    if (type !== 'Transfer' && !f.categoryId) return 'اختر البند قبل الإرسال للاعتماد.';
    if (!f.amount || f.amount <= 0) return 'أدخل المبلغ (أكبر من صفر) قبل الإرسال للاعتماد.';
    return null;
  }

  protected async save(thenSubmit = false): Promise<void> {
    const d = this.d();
    const f = this.form();
    if (!d || !this.canEdit()) return;
    const problem = this.formProblem(f, thenSubmit);
    if (problem) {
      this.error.set(problem);
      return;
    }
    const income = d.type === 'Income';
    await this.run(async () => {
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
          kitchenId: f.kitchenId,
          seasonId: f.kitchenId ? f.seasonId : null,
          fromAccountId: f.fromAccountId,
          toAccountId: f.toAccountId,
        }),
      );
      this.editing.set(false);
      if (thenSubmit && this.has(FinancePermissions.Transactions.Submit)) {
        await firstValueFrom(this.api.submit(d.id));
        this.toast.show(`حُفظت المسودة ${d.number} وأُرسلت للاعتماد.`, 'success');
      } else {
        this.toast.show(`حُفظت المسودة ${d.number}.`, 'success');
      }
    });
  }

  // ─── workflow ────────────────────────────────────────────────────────────────────────────
  protected async submit(): Promise<void> {
    const d = this.d();
    if (!d || !this.canSubmit()) return;
    if (this.missing().length) {
      this.error.set(`أكمل ${this.missing().join(' و')} في المسودة قبل الإرسال للاعتماد.`);
      if (this.canEdit()) this.startEdit();
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.submit(d.id));
      this.toast.show(`أُرسل ${d.number} للاعتماد.`, 'success');
    });
  }

  protected async approve(): Promise<void> {
    const d = this.d();
    if (!d || !this.canApprove()) return;
    await this.run(async () => {
      await firstValueFrom(this.api.approve(d.id));
      this.toast.show(`اعتُمد ${d.number} ورُحّل للسجل.`, 'success');
    });
  }

  protected async askReason(action: ReasonAction): Promise<void> {
    const d = this.d();
    if (!d) return;
    const allowed =
      action === 'reject'
        ? this.canApprove()
        : action === 'cancel'
          ? this.canCancel()
          : this.canReverse();
    if (!allowed) return;
    const copy = {
      cancel: [
        'إلغاء المستند',
        'يُلغى المستند ولا يرحّل شيئًا. السبب يظهر في السجل.',
        'إلغاء المستند',
      ],
      reject: ['رفض المستند', 'يعود القرار لمن أنشأه بالسبب المكتوب.', 'رفض'],
      reverse: [
        'عكس المستند',
        'يُنشأ مستند «عكس» بتاريخ اليوم بانتظار الاعتماد؛ ثم سجّل القيد الصحيح.',
        'عكس المستند',
      ],
    }[action];
    this.reasonTitle.set(copy[0]);
    this.reasonDescription.set(copy[1]);
    this.reasonConfirm.set(copy[2]);
    // RVF (H2): reversing a sponsor payment cancels the «خصم من الرصيد» credits its money paid - say which, before asking.
    if (action === 'reverse' && d.type === 'Income') {
      try {
        const impact = await firstValueFrom(this.api.sponsorReversalImpact(d.id));
        if (impact.creditsToCancel.length > 0) {
          const lines = impact.creditsToCancel
            .map((c) => `${c.monthAr} (${money(c.amount)})`)
            .join('، ');
          this.reasonDescription.set(
            `${copy[1]} سيُلغى «خصم من الرصيد» لشهر: ${lines}، ويعود الشهر غير مدفوع.`,
          );
        }
      } catch {
        // the warning is advisory - the approval decides again on the server
      }
    }
    const reason = await this.reasonDialog().request();
    if (!reason) return;
    await this.run(async () => {
      if (action === 'cancel') {
        await firstValueFrom(this.api.cancel(d.id, reason));
        this.toast.show(`أُلغي ${d.number}.`, 'success');
      } else if (action === 'reject') {
        await firstValueFrom(this.api.reject(d.id, reason));
        this.toast.show(`رُفض ${d.number}.`, 'success');
      } else {
        const { id } = await firstValueFrom(this.api.reverse(d.id, reason));
        this.toast.show(`أُنشئ مستند العكس لـ ${d.number} بانتظار الاعتماد.`, 'success');
        this.openOther.emit(id);
      }
    });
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
      const balance = await this.balanceFor(error);
      const { code, message } = transactionErrorMessage(error, this.errorDisplay, { balance });
      this.error.set(message);
      if (code && TRANSACTION_EDIT_CODES.has(code) && this.canEdit() && !this.editing())
        this.startEdit();
      if (code === 'Finance.AlreadyReversed' || code === 'Finance.InvalidTransition')
        this.changed.emit();
    } finally {
      this.detail.reload();
      if (this.activeTabId() === 'hist') this.history.reload();
      this.busy.set(false);
    }
  }

  /** `Finance.InsufficientBalance`: the paying account's current balance (from the accounts lookup), for the message. */
  private async balanceFor(error: unknown): Promise<string | null> {
    const d = this.d();
    const accountId = d?.type === 'Transfer' ? d.fromAccountId : d?.accountId;
    if (
      !accountId ||
      transactionErrorMessage(error, this.errorDisplay).code !== 'Finance.InsufficientBalance'
    )
      return null;
    try {
      const name = d?.type === 'Transfer' ? d.fromAccountNameAr : d?.accountNameAr;
      const rows = await firstValueFrom(
        this.lookups.accounts({ fundId: d?.fundId, search: name ?? null }),
      );
      const row = rows.find((a) => a.id === accountId);
      return row ? `${money(row.balance)} (${row.nameAr})` : null;
    } catch {
      return null;
    }
  }
}
