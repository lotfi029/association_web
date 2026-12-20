import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { AmsEffectBox } from '@ui/effect-box/effect-box';
import { accountBalances, documentLegs, effectLines } from '../shared/effect';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { PaymentMethod } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { EntriesApiService } from '@data/finance/entries-api.service';
import type { EntryItem } from '@data/finance/models/entry.model';
import { money } from '@core/format/format';
import { ToastBus } from '@util/toast-bus';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { isMoney, transactionErrorMessage } from '../shared/finance-errors';
import { EditableTransactionType, TransactionForm, TransactionFormValue, emptyTransactionForm } from './transaction-form';

/** What the create window hands back: the new Draft, and the submit's error when «ترحيل الآن» created it but could not post
 * it (the page then opens that Draft's record window with the message). */
export interface CreatedTransaction {
  readonly id: string;
  readonly postError: string | null;
}

const KINDS: readonly { readonly id: EditableTransactionType; readonly label: string }[] = [
  { id: 'Income', label: 'قبض' },
  { id: 'Expense', label: 'صرف' },
  { id: 'Transfer', label: 'تحويل' },
];
const TITLES: Readonly<Record<EditableTransactionType, string>> = { Income: 'قبض تبرع أو إيراد', Expense: 'صرف مصروف', Transfer: 'تحويل بين حسابين' };

/**
 * FRD create window (CreateC) — «قبض / صرف / تحويل» in the side window (`ams-quick-create placement="side"`): the type
 * switch at the top, the required fields first («المزيد من التفاصيل» shows the party, payment method and reference),
 * «ماذا بعد؟» from the chosen account's balance (one accounts call), and two actions:
 * - «ترحيل الآن» (`…Submit` too): `POST /incomes|/expenses|/transfers`, then `submit`. If the submit fails the Draft
 *   exists: `created` carries its id and the message, and the page opens its record window with it - nothing is lost.
 * - «حفظ كمسودة»: the create only.
 * `Finance.Transactions.Create` gates the window (the page only offers it then, and `create()` re-checks). Settles mode
 * (R2W6, `?settles=`) is kept: the entry's party and category are forced by the API.
 */
@Component({
  selector: 'app-transaction-create-drawer',
  imports: [AmsQuickCreate, TransactionForm, AmsEffectBox],
  template: `
    <ams-quick-create
      placement="side"
      formKey="tx"
      [open]="type() !== null"
      (openChange)="$event || closed.emit()"
      [(detailed)]="detailed"
      subtitle="حركة جديدة"
      [title]="title()"
      saveLabel="حفظ كمسودة"
      [secondLabel]="canSubmit() ? 'ترحيل الآن' : null"
      [busy]="busy()"
      [dirty]="dirty()"
      testId="transaction-create"
      (saved)="create(false)"
      (second)="create(true)"
    >
      @if (kind(); as t) {
        @if (!settlesEntryId()) {
          <div class="kind-switch" role="group" aria-label="نوع الحركة" data-testid="tx-kind-switch">
            @for (k of kinds; track k.id) {
              <button type="button" class="kind-switch__btn" [class.kind-switch__btn--on]="t === k.id" [attr.aria-pressed]="t === k.id" (click)="switchKind(k.id)">{{ k.label }}</button>
            }
          </div>
        }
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
        @if (effectView(); as e) {
          <ams-effect-box [sentence]="e.sentence" [figures]="e.figures" />
        }
        @if (error(); as msg) {
          <p class="inline-error" data-testid="transaction-create-error" role="alert">{{ msg }}</p>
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
  protected readonly kinds = KINDS;

  /** The type the window opens with (`null` = closed); the switch at the top changes it in place. */
  readonly type = input<EditableTransactionType | null>(null);
  /** The header fund (`null` = every fund in scope). */
  readonly fundId = input<string | null>(null);
  /** R2W6: the open entry this income / expense settles (`?settles=`), or `null`. */
  readonly settlesEntryId = input<string | null>(null);
  readonly closed = output<void>();
  readonly created = output<CreatedTransaction>();

  protected readonly kind = signal<EditableTransactionType | null>(null);
  protected readonly form = signal<TransactionFormValue>(emptyTransactionForm());
  private readonly blank = signal(JSON.stringify(emptyTransactionForm()));
  protected readonly dirty = computed(() => JSON.stringify(this.form()) !== this.blank());
  protected readonly detailed = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly settles = signal<EntryItem | null>(null);
  protected readonly settlesError = signal<string | null>(null);
  protected readonly canSubmit = computed(() => this.permissions.has(FinancePermissions.Transactions.Submit));
  /** A settlement's accounts come from the entry's own fund (`Entry.SettlementInvalid` otherwise). */
  protected readonly formFundId = computed(() => this.settles()?.fundId ?? this.fundId());
  protected readonly title = computed(() => {
    const t = this.kind();
    return t ? TITLES[t] : '';
  });

  private readonly balances = accountBalances(
    () => null,
    () => this.kind() !== null,
  );
  protected readonly effectView = computed(() => {
    const t = this.kind();
    if (!t) return null;
    const f = this.form();
    const names = this.balances.names();
    const name = (id: string | null) => (id ? (names.get(id) ?? null) : null);
    const legs = documentLegs({
      type: t,
      accountId: f.accountId,
      accountNameAr: name(f.accountId),
      fromAccountId: f.fromAccountId,
      fromAccountNameAr: name(f.fromAccountId),
      toAccountId: f.toAccountId,
      toAccountNameAr: name(f.toAccountId),
    });
    return effectLines(legs, f.amount, this.balances.map());
  });

  constructor() {
    effect(() => {
      const t = this.type();
      untracked(() => {
        this.kind.set(t);
        this.reset();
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

  private reset(): void {
    const blank = emptyTransactionForm();
    this.form.set(blank);
    this.blank.set(JSON.stringify(blank));
    this.error.set(null);
  }

  /** The switch keeps what was typed that still applies (amount, date, statement, reference). */
  protected switchKind(next: EditableTransactionType): void {
    if (next === this.kind()) return;
    const f = this.form();
    this.kind.set(next);
    this.form.set({ ...emptyTransactionForm(), date: f.date, amount: f.amount, notes: f.notes, reference: f.reference });
    this.error.set(null);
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

  protected async create(post: boolean): Promise<void> {
    const type = this.kind();
    const f = this.form();
    if (!type || !this.permissions.has(FinancePermissions.Transactions.Create)) return;
    if (post && !this.canSubmit()) return;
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
    this.busy.set(true);
    this.error.set(null);
    let id: string;
    try {
      ({ id } = await firstValueFrom(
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
                settlesEntryId,
              }),
      ));
    } catch (error: unknown) {
      this.error.set(transactionErrorMessage(error, this.errorDisplay).message);
      this.busy.set(false);
      return;
    }
    let postError: string | null = null;
    if (post) {
      try {
        await firstValueFrom(this.api.submit(id));
        this.toast.show('أُنشئت الحركة ورُحّلت.', 'success');
      } catch (error: unknown) {
        postError = transactionErrorMessage(error, this.errorDisplay).message;
        this.toast.show('حُفظت المسودة ولم تُرحَّل.', 'danger');
      }
    } else {
      this.toast.show('حُفظت المسودة.', 'success');
    }
    this.busy.set(false);
    this.blank.set(JSON.stringify(this.form()));
    this.created.emit({ id, postError });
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
