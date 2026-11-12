import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { PaymentMethod } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { EntriesApiService } from '@data/finance/entries-api.service';
import type { EntryItem } from '@data/finance/models/entry.model';
import { money } from '@core/format/format';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { isMoney, transactionErrorMessage } from '../shared/finance-errors';
import { EditableTransactionType, TransactionForm, TransactionFormValue, emptyTransactionForm } from './transaction-form';

/**
 * W9 (prototype v3.5 `ftxnew`) — «إيراد / مصروف / تحويل جديد»: `POST /incomes`, `/expenses`, `/transfers`
 * (`Finance.Transactions.Create`; the page only offers it then, and `create()` re-checks). The document is created as a
 * Draft; the page then opens it (`?open=`) for the attachment and «إرسال للاعتماد».
 */
@Component({
  selector: 'app-transaction-create-drawer',
  imports: [AmsQuickCreate, TransactionForm],
  template: `
    <!-- FW: a floating window - the required fields first; «المزيد من التفاصيل» shows payment method, the party, notes. -->
    <ams-quick-create [open]="type() !== null" (openChange)="$event || closed.emit()" [(detailed)]="detailed" [title]="title()" saveLabel="إنشاء المسودة" [busy]="busy()" testId="transaction-create" (saved)="create()">
      @if (type(); as t) {
        <p class="hint">يُنشأ مسودة، ثم تُرسل للاعتماد. التحويلات ليست إيرادًا ولا مصروفًا.</p>
        @if (settlesEntryId()) {
          @if (settles(); as e) {
            <div class="settles-banner" data-testid="settles-banner">
              <strong>{{ t === 'Expense' ? 'يسدد' : 'يحصّل' }}: {{ e.number }} (المتبقي {{ money(e.openAmount ?? 0) }})</strong>
              <span>الجهة: {{ e.partyName ?? '—' }} — البند يُحدد تلقائيًا ({{ t === 'Expense' ? 'سداد مستحقات' : 'تحصيل مستحقات' }}).</span>
            </div>
          } @else if (settlesError(); as msg) {
            <p class="inline-error">{{ msg }}</p>
          } @else {
            <p class="hint">جارٍ تحميل المستحق…</p>
          }
        }
        <app-transaction-form [type]="t" [fundId]="formFundId()" [settling]="settlesEntryId() !== null" [compact]="!detailed()" [(value)]="form" />
        @if (error(); as msg) {
          <p class="inline-error" data-testid="transaction-create-error">{{ msg }}</p>
        }
      }
    </ams-quick-create>
  `,
  styleUrls: ['../shared/finance.scss', './transactions.scss'],
})
export class TransactionCreateDrawer {
  private readonly api = inject(TransactionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly entries = inject(EntriesApiService);
  protected readonly money = money;

  readonly type = input<EditableTransactionType | null>(null);
  /** The header fund (`null` = every fund in scope). */
  readonly fundId = input<string | null>(null);
  /** R2W6: the open entry this income / expense settles (`?settles=`), or `null`. */
  readonly settlesEntryId = input<string | null>(null);
  readonly closed = output<void>();
  readonly created = output<string>();

  protected readonly form = signal<TransactionFormValue>(emptyTransactionForm());
  protected readonly detailed = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly settles = signal<EntryItem | null>(null);
  protected readonly settlesError = signal<string | null>(null);
  /** A settlement's accounts come from the entry's own fund (`Entry.SettlementInvalid` otherwise). */
  protected readonly formFundId = computed(() => this.settles()?.fundId ?? this.fundId());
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
    effect(() => {
      const id = this.settlesEntryId();
      const open = this.type() !== null;
      untracked(() => {
        this.settles.set(null);
        this.settlesError.set(null);
        if (id && open) void this.loadSettles(id);
      });
    });
  }

  private async loadSettles(id: string): Promise<void> {
    try {
      const entry = await firstValueFrom(this.entries.get(id));
      if (this.settlesEntryId() !== id) return;
      this.settles.set(entry);
      this.form.update((f) => ({ ...f, amount: entry.openAmount, partyText: entry.partyName ?? '' }));
    } catch (error: unknown) {
      this.settlesError.set(transactionErrorMessage(error, this.errorDisplay).message);
    }
  }

  protected async create(): Promise<void> {
    const type = this.type();
    const f = this.form();
    if (!type || !this.permissions.has(FinancePermissions.Transactions.Create)) return;
    const settlesEntryId = this.settlesEntryId();
    if (settlesEntryId && !this.settles()) return;
    const problem = validate(type, f, settlesEntryId !== null);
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
                categoryId: settlesEntryId ? NO_CATEGORY : (f.categoryId ?? ''),
                paymentMethod: method,
                sourceSupplierId: settlesEntryId ? null : f.supplierId,
                sourceText: settlesEntryId ? null : f.partyText.trim() || null,
                reference,
                notes,
                kitchenId,
                seasonId,
                settlesEntryId,
              })
            : this.api.createExpense({
                date: f.date,
                amount,
                accountId: f.accountId ?? '',
                categoryId: settlesEntryId ? NO_CATEGORY : (f.categoryId ?? ''),
                paymentMethod: method,
                payeeSupplierId: settlesEntryId ? null : f.supplierId,
                payeeFamilyId: settlesEntryId ? null : f.familyId,
                payeeText: settlesEntryId ? null : f.partyText.trim() || null,
                reference,
                notes,
                kitchenId,
                seasonId,
                productionOrderId: null,
                settlesEntryId,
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

/** `CategoryId` is a non-nullable `Guid` on the command; with `SettlesEntryId` the API ignores it (forces its own). */
const NO_CATEGORY = '00000000-0000-0000-0000-000000000000';

function validate(type: EditableTransactionType, f: TransactionFormValue, settling: boolean): string | null {
  if (type === 'Transfer') {
    if (!f.fromAccountId || !f.toAccountId) return 'اختر حساب المصدر وحساب الوجهة.';
    if (f.fromAccountId === f.toAccountId) return 'التحويل يحتاج حسابين مختلفين.';
  } else {
    if (!f.accountId) return 'اختر الحساب.';
    if (!f.categoryId && !settling) return 'اختر البند.';
  }
  if (!f.date) return 'التاريخ مطلوب.';
  if (!isMoney(f.amount, false)) return 'أدخل مبلغًا أكبر من صفر بمنزلتين عشريتين على الأكثر.';
  return null;
}
