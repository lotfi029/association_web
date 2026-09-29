import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { PaymentMethod } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { isMoney, transactionErrorMessage } from '../shared/finance-errors';
import { EditableTransactionType, TransactionForm, TransactionFormValue, emptyTransactionForm } from './transaction-form';

/**
 * W9 (prototype v3.5 `ftxnew`) — «إيراد / مصروف / تحويل جديد»: `POST /incomes`, `/expenses`, `/transfers`
 * (`Finance.Transactions.Create`; the page only offers it then, and `create()` re-checks). The document is created as a
 * Draft; the page then opens it (`?open=`) for the attachment and «إرسال للاعتماد».
 */
@Component({
  selector: 'app-transaction-create-drawer',
  imports: [AmsButton, AmsDrawer, TransactionForm],
  template: `
    <ams-drawer [open]="type() !== null" [title]="title()" (closed)="closed.emit()">
      @if (type(); as t) {
        <p class="hint">يُنشأ مسودة، ثم تُرسل للاعتماد. التحويلات ليست إيرادًا ولا مصروفًا.</p>
        <app-transaction-form [type]="t" [fundId]="fundId()" [(value)]="form" />
        <div class="form-actions">
          <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="create()">إنشاء المسودة</ams-button>
          <ams-button variant="ghost" size="sm" (click)="closed.emit()">إغلاق</ams-button>
        </div>
        @if (error(); as msg) {
          <p class="inline-error" data-testid="transaction-create-error">{{ msg }}</p>
        }
      }
    </ams-drawer>
  `,
  styleUrls: ['../shared/finance.scss', './transactions.scss'],
})
export class TransactionCreateDrawer {
  private readonly api = inject(TransactionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);

  readonly type = input<EditableTransactionType | null>(null);
  /** The header fund (`null` = every fund in scope). */
  readonly fundId = input<string | null>(null);
  readonly closed = output<void>();
  readonly created = output<string>();

  protected readonly form = signal<TransactionFormValue>(emptyTransactionForm());
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly title = computed(() => {
    const t = this.type();
    return t ? `${enumLabel('transactionType', t)} جديد` : '';
  });

  constructor() {
    effect(() => {
      this.type();
      untracked(() => {
        this.form.set(emptyTransactionForm());
        this.error.set(null);
      });
    });
  }

  protected async create(): Promise<void> {
    const type = this.type();
    const f = this.form();
    if (!type || !this.permissions.has(FinancePermissions.Transactions.Create)) return;
    const problem = validate(type, f);
    if (problem) {
      this.error.set(problem);
      return;
    }
    const amount = f.amount ?? 0;
    const method = (f.paymentMethod as PaymentMethod | null) ?? null;
    const reference = f.reference.trim() || null;
    const notes = f.notes.trim() || null;
    const kitchenId = f.kitchenId;
    const seasonId = f.kitchenId ? f.seasonId : null;
    this.busy.set(true);
    this.error.set(null);
    try {
      const { id } = await firstValueFrom(
        type === 'Transfer'
          ? this.api.createTransfer({ date: f.date, amount, fromAccountId: f.fromAccountId ?? '', toAccountId: f.toAccountId ?? '', paymentMethod: method, reference, notes })
          : type === 'Income'
            ? this.api.createIncome({
                date: f.date,
                amount,
                accountId: f.accountId ?? '',
                categoryId: f.categoryId ?? '',
                paymentMethod: method,
                sourceSupplierId: f.supplierId,
                sourceText: f.partyText.trim() || null,
                reference,
                notes,
                kitchenId,
                seasonId,
              })
            : this.api.createExpense({
                date: f.date,
                amount,
                accountId: f.accountId ?? '',
                categoryId: f.categoryId ?? '',
                paymentMethod: method,
                payeeSupplierId: f.supplierId,
                payeeBeneficiaryId: f.beneficiaryId,
                payeeText: f.partyText.trim() || null,
                reference,
                notes,
                kitchenId,
                seasonId,
                productionOrderId: null,
              }),
      );
      this.toast.show('أُنشئت المسودة.', 'success');
      this.created.emit(id);
    } catch (error: unknown) {
      this.error.set(transactionErrorMessage(error, this.errorDisplay).message);
    } finally {
      this.busy.set(false);
    }
  }
}

function validate(type: EditableTransactionType, f: TransactionFormValue): string | null {
  if (type === 'Transfer') {
    if (!f.fromAccountId || !f.toAccountId) return 'اختر حساب المصدر وحساب الوجهة.';
    if (f.fromAccountId === f.toAccountId) return 'التحويل يحتاج حسابين مختلفين.';
  } else {
    if (!f.accountId) return 'اختر الحساب.';
    if (!f.categoryId) return 'اختر البند.';
  }
  if (!f.date) return 'التاريخ مطلوب.';
  if (!isMoney(f.amount, false)) return 'أدخل مبلغًا أكبر من صفر بمنزلتين عشريتين على الأكثر.';
  return null;
}
