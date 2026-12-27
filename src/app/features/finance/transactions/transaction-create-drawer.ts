import { Component, DestroyRef, ElementRef, Injector, afterNextRender, computed, effect, inject, input, output, signal, untracked, viewChild } from '@angular/core';
import { HttpErrorResponse } from '@angular/common/http';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { EntriesApiService } from '@data/finance/entries-api.service';
import type { EntryItem } from '@data/finance/models/entry.model';
import { FundAsk, type FundConsent } from '@data/finance/fund-short';
import type { PaymentMethod, UpdateTransactionRequest } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsEffectBox } from '@ui/effect-box/effect-box';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsFundOffer } from '@ui/fund-offer/fund-offer';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { accountBalances, documentLegs, effectLines } from '../shared/effect';
import { isMoney, transactionErrorMessage } from '../shared/finance-errors';
import { DocumentPress, type PressResult, type PressStep } from './document-press';
import { type MissingField, missingFields, pocketMissing } from './document-story';
import { TransactionDrawer } from './transaction-drawer';
import { EditableTransactionType, TransactionForm, TransactionFormValue, emptyTransactionForm, focusFormField } from './transaction-form';

const TITLES: Readonly<Record<EditableTransactionType, string>> = { Income: 'قبض جديد', Expense: 'صرف جديد', Transfer: 'تحويل جديد', FundTransfer: 'تحويل بين الصناديق' };

/** What a press could not do: what failed, the server's reason, and what is saved now. */
interface Refusal {
  readonly what: string;
  readonly why: string | null;
  readonly next: string | null;
}

/**
 * «قبض», «صرف», «تحويل» or «تحويل بين الصناديق» in one step, in the side window (`ams-quick-create placement="side"`): the short form with its file,
 * «ماذا بعد؟» from the chosen account's balance (one accounts call), and two actions:
 * - «ترحيل» (`…Submit` too): `POST /incomes|/expenses|/transfers|/fund-transfers`, the file, then `submit`, as one press (`DocumentPress`).
 *   Then this window gives way to the document's own (`app-transaction-drawer`), in the same place.
 * - «حفظ كمسودة»: the same without the submit; the window closes. It needs the date alone: what is missing is asked before
 *   «ترحيل», and a draft with no account waits on the general fund. Without `…Submit` it is the main button.
 * A fund that is short is asked about here (`FundAsk`): the answer is sent with the submit; «ليس الآن» closes and the draft stays.
 * A press that fails keeps the window and everything typed, says why and what is saved; the next press goes on from there.
 *
 * `Finance.Transactions.Create` gates the window (the page only offers it then, and `send()` re-checks). Settles mode (R2W6,
 * `?settles=`): the entry's fund, party and category are forced by the API, so an edit of that draft sends its own back.
 */
@Component({
  selector: 'app-transaction-create-drawer',
  imports: [AmsQuickCreate, TransactionForm, AmsEffectBox, AmsFileDrop, AmsFundOffer, TransactionDrawer],
  templateUrl: './transaction-create-drawer.html',
  styleUrls: ['../shared/finance.scss', './transactions.scss'],
})
export class TransactionCreateDrawer {
  private readonly api = inject(TransactionsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly entries = inject(EntriesApiService);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly injector = inject(Injector);
  private readonly destroyed = inject(DestroyRef);
  protected readonly money = money;

  /** The document to make (`null` = closed). */
  readonly type = input<EditableTransactionType | null>(null);
  /** «تحويل بين الصناديق» opened from a fund: the one it takes from. */
  readonly fromFundId = input<string | null>(null);
  /** The same, from a fund below zero: the one it feeds. */
  readonly toFundId = input<string | null>(null);
  /** R2W6: the open entry this income / expense settles (`?settles=`), or `null`. */
  readonly settlesEntryId = input<string | null>(null);
  /** The window, or the posted document's after it, was closed. */
  readonly closed = output<void>();
  /** A document was made, posted or changed: what the page lists is old. */
  readonly changed = output<void>();

  /** The posted document, shown in its own window in the place of the form. */
  protected readonly postedId = signal<string | null>(null);
  /** «تحويل بين الصناديق», chosen from inside a new transfer. */
  private readonly betweenFunds = signal(false);
  protected readonly kind = computed<EditableTransactionType | null>(() => (this.type() && this.betweenFunds() ? 'FundTransfer' : this.type()));
  protected readonly editing = computed(() => (this.postedId() ? null : this.kind()));
  protected readonly title = computed(() => {
    const t = this.kind();
    return t ? TITLES[t] : '';
  });

  protected readonly form = signal<TransactionFormValue>(emptyTransactionForm());
  protected readonly file = signal<File | null>(null);
  private readonly fields = computed(() => JSON.stringify(this.form()));
  /** The form as it opened. */
  private readonly blank = signal(emptyTransactionForm());
  private readonly document = signal(this.newDocument());
  protected readonly busy = computed(() => this.document().running());
  protected readonly dirty = computed(() => {
    const doc = this.document();
    return doc.id() ? doc.pending(this.fields(), this.file()) : this.fields() !== JSON.stringify(this.blank()) || this.file() !== null;
  });
  /** «تحويل بين الصناديق» is offered until the transfer between accounts is saved. */
  protected readonly mayChangeKind = computed(() => !this.document().id());
  protected readonly discardText = computed(() => (this.document().id() ? `${this.draftName()} محفوظة وتبقى في «الحركات». تجاهل ما لم يُحفظ بعدها؟` : 'تجاهل التغييرات؟'));
  protected readonly detailed = signal(false);
  protected readonly refused = signal<Refusal | null>(null);
  private readonly notice = viewChild<ElementRef<HTMLElement>>('notice');
  /** The fund was short: what it said, and the press to send again. */
  protected readonly ask = new FundAsk();
  private readonly funds = inject(FundScopeStore);
  protected readonly settles = signal<EntryItem | null>(null);
  protected readonly settlesError = signal<string | null>(null);
  protected readonly canSubmit = computed(() => this.permissions.has(FinancePermissions.Transactions.Submit));

  private readonly balances = accountBalances(
    () => this.type() !== null,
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
      this.type();
      untracked(() => this.reset());
    });
    // What was asked was about the document as it stood.
    effect(() => {
      this.fields();
      untracked(() => this.ask.clear());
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
    const between = this.type() === 'FundTransfer';
    const blank = { ...emptyTransactionForm(), fundId: between ? this.fromFundId() : null, toFundId: between ? this.toFundId() : null };
    this.betweenFunds.set(false);
    this.form.set(blank);
    this.blank.set(blank);
    this.file.set(null);
    this.refused.set(null);
    this.postedId.set(null);
    this.document.set(this.newDocument());
  }

  /** The same window, on what was typed: nothing is saved yet, or only as a transfer between accounts. */
  protected toBetweenFunds(): void {
    if (this.document().id()) return;
    this.betweenFunds.set(true);
    this.form.update((f) => ({ ...f, accountId: f.accountId ?? f.fromAccountId, fromAccountId: null, toAccountId: null, paymentMethod: null }));
  }

  private async loadSettles(id: string): Promise<void> {
    try {
      const entry = await firstValueFrom(this.entries.get(id));
      if (this.settlesEntryId() !== id) return;
      this.settles.set(entry);
      const forced = { amount: entry.openAmount, partyText: entry.partyName ?? '' };
      this.form.update((f) => ({ ...f, ...forced }));
      this.blank.update((f) => ({ ...f, ...forced }));
    } catch (error: unknown) {
      this.settlesError.set(transactionErrorMessage(error, this.errorDisplay).message);
    }
  }

  // ─── one press ───────────────────────────────────────────────────────────────────────────
  protected async send(post: boolean, consent: FundConsent | null = null): Promise<void> {
    const type = this.kind();
    if (!type || this.busy() || !this.permissions.has(FinancePermissions.Transactions.Create)) return;
    if (post && !this.canSubmit()) return;
    if (this.settlesEntryId() && !this.settles()) return;
    if (this.incomplete(type, post)) return;
    this.refused.set(null);
    if (!consent) this.ask.clear();
    const doc = this.document();
    const result = await doc.press({ post, fields: this.fields(), file: this.file(), consent });
    if (!result || this.destroyed.destroyed) return;
    // Before the balances are read again: the refusal names the balance it was refused for.
    if (result.kind === 'failed' && !this.ask.met(result.error, (answer) => this.send(true, answer))) this.refuse(result, post);
    if (doc.id()) {
      this.balances.reload();
      this.changed.emit();
    }
    if (result.kind === 'posted') {
      this.toast.show('رُحّل المستند.', 'success');
      this.postedId.set(result.id);
    } else if (result.kind === 'draft') {
      this.toast.show('حُفظ المستند مسودة.', 'success');
      this.closed.emit();
    }
  }

  /** What the API would refuse before it saves anything. A draft may lack all but its date. */
  private incomplete(type: EditableTransactionType, post: boolean): boolean {
    const f = this.form();
    const fundId = this.settlesEntryId() || !this.funds.canRead() ? undefined : f.fundId;
    const missing = [...missingFields({ ...f, fundId, type }), ...(post && fundId !== undefined ? pocketMissing(this.funds.all(), { ...f, type }, this.permissions.has(FinancePermissions.Funds.AllowNegative)) : [])].filter((m) => (post ? m.field !== 'categoryId' || !this.settlesEntryId() : m.field === 'date' || (type === 'FundTransfer' && (m.field === 'fundId' || m.field === 'toFundId'))));
    let what: string | null = null;
    let field: MissingField['field'] | undefined = missing[0]?.field;
    if (missing.length) what = `ينقصه قبل ${post ? 'الترحيل' : 'الحفظ'}: ${missing.map((m) => m.label).join('، ')}.`;
    else if (post ? !isMoney(f.amount, false) : f.amount !== null && !isMoney(f.amount))
      [what, field] = [`أدخل مبلغًا ${post ? 'أكبر من صفر' : 'غير سالب'} بمنزلتين عشريتين على الأكثر.`, 'amount'];
    else if (type === 'Transfer' && f.fromAccountId && f.fromAccountId === f.toAccountId) [what, field] = ['التحويل يحتاج حسابين مختلفين.', 'toAccountId'];
    if (!what) return false;
    this.refused.set({ what, why: null, next: this.document().id() ? `${this.draftName()} محفوظة كما كانت.` : null });
    focusFormField(this.host, field);
    return true;
  }

  protected notNow(): void {
    this.ask.clear();
    this.leave();
  }

  private refuse({ step, error, unsure }: Extract<PressResult, { kind: 'failed' }>, post: boolean): void {
    const draft = `${this.draftName()} محفوظة`;
    const again = post ? 'ترحيل' : 'حفظ كمسودة';
    const said: Readonly<Record<PressStep, readonly [string, string | null]>> = {
      create: ['لم يُحفظ المستند.', null],
      save: ['لم تُحفظ تعديلاتك، ولم يُرحَّل المستند.', `${draft} كما كانت قبلها. ما كتبته باقٍ هنا.`],
      file: ['لم يُرفع الملف، ولم يُرحَّل المستند.', `${draft} بلا الملف. اضغط «${again}» لنحاول مرة أخرى، أو اختر ملفًا آخر.`],
      submit: unsure
        ? ['انقطع الاتصال، ولا نعرف هل رُحّل المستند.', `${draft}. اضغط «${again}» لنتأكد أولًا: لن يُرحَّل مرتين.`]
        : ['لم يُرحَّل المستند، ولم يتحرك مال.', `${draft}. عدّل ما تريد هنا ثم اضغط «ترحيل»، أو أغلق وأكملها لاحقًا.`],
    };
    const [what, next] = said[step];
    this.refused.set({ what, why: this.reason(error), next });
    // The pressed button was disabled while it ran, so the focus is nowhere: it goes to what happened.
    afterNextRender(() => this.notice()?.nativeElement.focus(), { injector: this.injector });
  }

  private reason(error: unknown): string {
    if (error instanceof HttpErrorResponse) {
      // Every refusal has `errors`: one of a rule repeats its own code there, one of the fields names the fields.
      const problem = this.errorDisplay.problemOf(error);
      if (problem?.errors && !(problem.title in problem.errors)) return this.errorDisplay.refusalFor(error);
    }
    const f = this.form();
    const account = this.type() === 'Transfer' ? f.fromAccountId : f.accountId;
    const balance = account ? this.balances.map().get(account) : undefined;
    return transactionErrorMessage(error, this.errorDisplay, { balance: balance === undefined ? null : money(balance) }).message;
  }

  private draftName(): string {
    const number = this.document().number();
    return number ? `المسودة ${number}` : 'المسودة';
  }

  protected leave(): void {
    if (this.document().id()) this.toast.show(`بقيت ${this.draftName()} في «الحركات».`, 'success');
    this.closed.emit();
  }

  // ─── its calls ───────────────────────────────────────────────────────────────────────────
  private newDocument(): DocumentPress {
    return new DocumentPress({
      create: async () => (await firstValueFrom(this.create())).id,
      save: async (id) => firstValueFrom(this.api.update(id, await this.edited(id))),
      upload: (id, file) => firstValueFrom(this.api.uploadAttachment(id, file)),
      removeFile: (id) => firstValueFrom(this.api.removeAttachment(id)),
      submit: (id, consent) => firstValueFrom(this.api.submit(id, consent)),
      read: (id) => firstValueFrom(this.api.get(id)),
    });
  }

  private create() {
    const f = this.form();
    const settlesEntryId = this.settlesEntryId();
    const written = { date: f.date, amount: f.amount ?? 0, reference: f.reference.trim() || null, notes: f.notes.trim() || null };
    if (this.kind() === 'FundTransfer') return this.api.createFundTransfer({ ...written, accountId: f.accountId, fundId: f.fundId ?? '', toFundId: f.toFundId ?? '' });
    const common = { ...written, paymentMethod: (f.paymentMethod as PaymentMethod | null) ?? null, fundId: settlesEntryId ? null : f.fundId };
    if (this.type() === 'Transfer') return this.api.createTransfer({ ...common, fromAccountId: f.fromAccountId, toAccountId: f.toAccountId });
    const line = { ...common, accountId: f.accountId, categoryId: settlesEntryId ? null : f.categoryId, settlesEntryId };
    const supplierId = settlesEntryId ? null : f.supplierId;
    const text = settlesEntryId ? null : f.partyText.trim() || null;
    return this.type() === 'Income'
      ? this.api.createIncome({ ...line, sourceSupplierId: supplierId, sourceText: text })
      : this.api.createExpense({ ...line, payeeSupplierId: supplierId, payeeFamilyId: settlesEntryId ? null : f.familyId, payeeText: text });
  }

  /** The draft as the form has it now. A settlement keeps the category and the party the API gave it. */
  private async edited(id: string): Promise<UpdateTransactionRequest> {
    const f = this.form();
    const income = this.type() === 'Income';
    const expense = this.type() === 'Expense';
    const text = f.partyText.trim() || null;
    const forced = this.settlesEntryId() ? await firstValueFrom(this.api.get(id)) : null;
    return {
      date: f.date,
      amount: f.amount ?? 0,
      accountId: f.accountId,
      categoryId: forced ? forced.categoryId : f.categoryId,
      paymentMethod: (f.paymentMethod as PaymentMethod | null) ?? null,
      sourceSupplierId: forced ? forced.sourceSupplierId : income ? f.supplierId : null,
      sourceText: forced ? forced.sourceText : income ? text : null,
      payeeSupplierId: forced ? forced.payeeSupplierId : expense ? f.supplierId : null,
      payeeFamilyId: forced ? forced.payeeFamilyId : expense ? f.familyId : null,
      payeeText: forced ? forced.payeeText : expense ? text : null,
      reference: f.reference.trim() || null,
      notes: f.notes.trim() || null,
      fromAccountId: f.fromAccountId,
      toAccountId: f.toAccountId,
      fundId: forced ? null : f.fundId,
      toFundId: f.toFundId,
    };
  }
}
