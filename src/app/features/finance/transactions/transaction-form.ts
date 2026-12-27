import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { money } from '@core/format/format';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type {
  AccountLookupItem,
  CategoryLookupItem,
} from '@data/finance/models/finance-lookup.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel } from '@util/enum-labels';
import { AccountPicker } from './account-picker';
import type { MissingField } from './document-story';
import { isPocket } from '@util/fund-tree';
import { AmsFundPicker } from '@ui/fund-picker/fund-picker';
import { fundParam } from './transaction-labels';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { AmsSupplierLookupPicker, SupplierLookupOption, SupplierLookupQuery } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { safeHttpResource } from '@util/safe-resource';

/** The document kinds a user writes (Adjustment is the reconciliation's, Reversal the workflow's). */
export type EditableTransactionType = 'Income' | 'Expense' | 'Transfer' | 'FundTransfer';

/** The form's state, shared by «جديد» and «تعديل المسودة». `supplier*` is the income's source or the expense's payee;
 * `partyText` its free-text alternative (`sourceText` / `payeeText`). */
export interface TransactionFormValue {
  date: string;
  amount: number | null;
  accountId: string | null;
  categoryId: string | null;
  paymentMethod: string | null;
  supplierId: string | null;
  supplierLabel: string | null;
  familyId: string | null;
  beneficiaryLabel: string | null;
  partyText: string;
  reference: string;
  notes: string;
  fromAccountId: string | null;
  toAccountId: string | null;
  /** Whose money it is: picked, never suggested. A transfer between funds gives from it. */
  fundId: string | null;
  toFundId: string | null;
}

export function emptyTransactionForm(): TransactionFormValue {
  return {
    date: todayCairo(),
    amount: null,
    accountId: null,
    categoryId: null,
    paymentMethod: null,
    supplierId: null,
    supplierLabel: null,
    familyId: null,
    beneficiaryLabel: null,
    partyText: '',
    reference: '',
    notes: '',
    fromAccountId: null,
    toAccountId: null,
    fundId: null,
    toFundId: null,
  };
}

/** Puts the focus in one field of the form, by its key (`missingFields`). */
export function focusFormField(root: HTMLElement, field: MissingField['field'] | undefined): void {
  root.querySelector<HTMLElement>(`[data-testid="transaction-form"] [data-field="${field}"] :is(input, select)`)?.focus();
}

/** Who the money comes from, or goes to: one of these, never two (the API refuses a supplier and a family together). */
type PartyKind = 'supplier' | 'family' | 'text';
const PARTY_KINDS: Readonly<Record<'Income' | 'Expense', readonly SegmentOption[]>> = {
  Income: [
    { value: 'supplier', label: 'كفيل أو متبرع أو مورد' },
    { value: 'text', label: 'اسم آخر' },
  ],
  Expense: [
    { value: 'supplier', label: 'مورد' },
    { value: 'family', label: 'أسرة' },
    { value: 'text', label: 'اسم آخر' },
  ],
};

/** D-FIN-22: cash needs a cash account; transfer, cheque and card a bank account; a wallet either. */
const METHODS_BY_ACCOUNT: Readonly<Record<string, readonly string[]>> = {
  Cash: ['Cash', 'MobileWallet'],
  Bank: ['BankTransfer', 'Cheque', 'Card', 'MobileWallet'],
};

/**
 * W9 (prototype v3.5 `ftxnew` + the `ftx` drawer's «تعديل المسودة»): the income / expense / transfer fields.
 *
 * - Accounts through `AccountPicker` (`GET /lookups/accounts?search`, the active ones with their balance; the lookup caps at 50
 *   rows, hence a search-select). Any account carries any fund's money.
 * - The fund is picked among the caller's running ones (`FundScopeStore`) and starts empty; the API never guesses it either, but a
 *   draft saved without one waits on the general fund. `fixedFund`: a settlement's, a loan's or a sponsorship's is its record's and is
 *   only shown. A caller who may not list the funds gets the general one, said so.
 *   «صندوق الكفالات» asks for the program too: into its pocket the money is a sponsor's, out of it the document needs a reason.
 * - A transfer keeps its money in one fund; «تحويل بين الصناديق» (`FundTransfer`) keeps it on one account and changes its fund.
 * - Categories from `GET /lookups/categories?direction&fundId`, by the document's direction and the chosen fund.
 * - The payment method is offered by the account type (D-FIN-22).
 * - The party is one of: a registered supplier, sponsor or donor (`SupplierLookupPicker`, `/api/suppliers/lookup`), a family
 *   (`GET /lookups/beneficiaries?search`, an expense only), or a free name. Choosing another kind drops the one before it.
 *
 * `ui` pickers never fetch; this feature component runs the lookups (the page is gated on `Transactions.View`, the
 * lookups' gate, and the form only renders with `Transactions.Create`, the supplier lookup's).
 */
@Component({
  selector: 'app-transaction-form',
  imports: [NgTemplateOutlet, AmsField, AmsFundPicker, AmsEntityPicker, AmsSegmented, AmsSupplierLookupPicker, AccountPicker],
  templateUrl: './transaction-form.html',
  styleUrls: ['../shared/finance.scss', './transactions.scss'],
})
export class TransactionForm {
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly referenceStore = inject(ReferenceStore);

  readonly type = input.required<EditableTransactionType>();
  /** The Draft's current accounts' names (an account outside the active lookup still shows). */
  readonly accountLabels = input<Readonly<Record<string, string>>>({});
  readonly value = model.required<TransactionFormValue>();
  /** R2W6: the document settles an entry — the API forces the category and the party, so neither is asked. */
  readonly settling = input(false);
  /** FW: the create window's quick view - the payment method and the reference wait behind «المزيد من التفاصيل». */
  readonly compact = input(false);
  /** A new document. */
  readonly creating = input(false);
  /** Not saved yet: a transfer may still become one between funds. */
  readonly mayChangeKind = input(false);
  /** The fund's name when the document's record decides it: shown, not asked. */
  readonly fixedFund = input<string | null>(null);
  /** The Draft's current funds' names (a stopped one is not among the running). */
  readonly fundLabels = input<Readonly<Record<string, string>>>({});
  /** INT: the amount belongs to the document's source (a sponsorship or a production line). */
  readonly amountLocked = input(false);
  /** Made from needs: the payee is the need's family. */
  readonly payeeLocked = input(false);
  /** «تحويل بين الصناديق» was asked for from a new transfer. */
  readonly betweenFunds = output<void>();
  /** What the form changed by itself, with nothing typed: the only category there is, a payment method the account refuses. */
  readonly filled = output<Partial<TransactionFormValue>>();

  protected readonly today = todayCairo();
  protected readonly money = money;

  // ─── accounts ────────────────────────────────────────────────────────────────────────────
  /** The chosen income/expense account's lookup row (type, balance) — from the picker, or resolved once by name for a Draft
   * being edited. */
  protected readonly selectedAccount = signal<AccountLookupItem | null>(null);

  protected accountLabel(id: string | null): string | null {
    return id ? (this.accountLabels()[id] ?? null) : null;
  }

  protected pickAccount(row: AccountLookupItem | null): void {
    this.selectedAccount.set(row);
    this.set('accountId', row?.id ?? null);
  }

  // ─── the fund ────────────────────────────────────────────────────────────────────────────
  private readonly funds = inject(FundScopeStore);
  protected readonly canPickFund = this.funds.canRead;
  /** The fund was changed here: a category it does not take is cleared, also on a Draft. */
  private readonly fundChanged = signal(false);

  protected readonly allFunds = this.funds.all;
  protected fundName(id: string | null): string | null {
    return id ? (this.fundLabels()[id] ?? null) : null;
  }
  /** Money into a program's pocket is its sponsor's; money out of one needs a reason. */
  protected readonly pocketIn = computed(() => this.type() === 'Income' && isPocket(this.allFunds(), this.value().fundId));
  protected readonly pocketOut = computed(() => (this.type() === 'Expense' || this.type() === 'FundTransfer') && isPocket(this.allFunds(), this.value().fundId));
  /** The fund as text, when it is not picked here. */
  protected readonly shownFund = computed(() => {
    const id = this.value().fundId;
    return this.fixedFund() ?? (id ? (this.fundLabels()[id] ?? '—') : 'صندوق الخير العام');
  });
  protected setFund(fundId: string | null): void {
    this.fundChanged.set(true);
    this.set('fundId', fundId || null);
  }

  private async resolveCurrentAccount(): Promise<void> {
    const v = untracked(this.value);
    const name = v.accountId ? this.accountLabels()[v.accountId] : undefined;
    if (!v.accountId || !name) return;
    try {
      const rows = await firstValueFrom(this.lookups.accounts({ search: name }));
      const row = rows.find((r) => r.id === v.accountId) ?? null;
      if (row && untracked(this.value).accountId === row.id) this.selectedAccount.set(row);
    } catch {
      // Not fatal: the payment methods then follow every account type.
    }
  }

  protected readonly direction = computed<'Income' | 'Expense'>(() => (this.type() === 'Income' ? 'Income' : 'Expense'));
  protected readonly categories = safeHttpResource<readonly CategoryLookupItem[]>(() => {
    if (this.type() === 'Transfer' || this.type() === 'FundTransfer') return undefined;
    return { url: '/api/finance/lookups/categories', params: { direction: this.direction(), ...fundParam(this.value().fundId) } };
  });
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() =>
    (this.categories.hasValue() ? this.categories.value() : []).map((c) => ({ value: c.id, label: c.nameAr })),
  );

  protected readonly methodOptions = computed<readonly FieldOption[]>(() => {
    const type = this.selectedAccount()?.type;
    const allowed = type ? (METHODS_BY_ACCOUNT[type] ?? []) : Object.values(METHODS_BY_ACCOUNT).flat();
    return [{ value: '', label: 'غير محددة' }, ...[...new Set(allowed)].map((m) => ({ value: m, label: enumLabel('paymentMethod', m) }))];
  });

  constructor() {
    queueMicrotask(() => void this.resolveCurrentAccount());
    this.funds.ensureLoaded();
    // A category the chosen fund does not take is cleared.
    effect(() => {
      if (!(this.creating() || this.fundChanged()) || !this.categories.hasValue()) return;
      const offered = this.categories.value();
      untracked(() => {
        const id = this.value().categoryId;
        if (id && !offered.some((c) => c.id === id)) this.set('categoryId', null);
      });
    });
    // A method the account type refuses is cleared.
    effect(() => {
      const account = this.selectedAccount();
      untracked(() => {
        if (!account) return;
        const v = this.value();
        const patch: Partial<TransactionFormValue> = {};
        if (v.paymentMethod && !(METHODS_BY_ACCOUNT[account.type] ?? []).includes(v.paymentMethod)) patch.paymentMethod = null;
        if (!Object.keys(patch).length) return;
        this.value.update((f) => ({ ...f, ...patch }));
        this.filled.emit(patch);
      });
    });
  }

  protected set<K extends keyof TransactionFormValue>(key: K, value: TransactionFormValue[K]): void {
    this.value.update((f) => ({ ...f, [key]: value }));
  }

  /** The select picks the only category there is by itself (`ams-field`). */
  protected setCategory(categoryId: string | null): void {
    const byItself = !this.value().categoryId && this.categoryOptions().length === 1;
    this.set('categoryId', categoryId);
    if (byItself) this.filled.emit({ categoryId });
  }

  // ─── source / payee ──────────────────────────────────────────────────────────────────────
  private readonly pickedParty = signal<PartyKind | null>(null);
  protected readonly partyKind = computed<PartyKind>(() => {
    const v = this.value();
    return this.pickedParty() ?? (v.supplierId ? 'supplier' : v.familyId ? 'family' : v.partyText ? 'text' : 'supplier');
  });
  protected readonly partyLabel = computed(() => `${this.type() === 'Income' ? 'ممن؟' : 'لمن؟'}${this.pocketIn() ? '' : ' (اختياري)'}`);
  protected readonly partyKinds = computed(() => PARTY_KINDS[this.direction()]);
  protected setPartyKind(kind: string): void {
    if (kind === this.partyKind()) return;
    this.pickedParty.set(kind as PartyKind);
    this.value.update((f) => ({ ...f, supplierId: null, supplierLabel: null, familyId: null, beneficiaryLabel: null, partyText: '' }));
  }

  private readonly supplierNames = signal<ReadonlyMap<string, string>>(new Map());
  /** `ReferenceStore.searchSuppliers`, remembering each row's name so the chosen one shows its label. */
  protected readonly searchSuppliers = async (query: SupplierLookupQuery): Promise<readonly SupplierLookupOption[]> => {
    const rows = await this.referenceStore.searchSuppliers(query);
    this.supplierNames.update((m) => new Map([...m, ...rows.map((r) => [r.id, r.nameAr] as const)]));
    return rows;
  };
  protected setSupplier(id: string | null): void {
    this.value.update((f) => ({ ...f, supplierId: id, supplierLabel: id ? (this.supplierNames().get(id) ?? f.supplierLabel) : null }));
  }

  protected readonly beneficiaryOptions = signal<readonly EntityPickerOption[]>([]);
  protected readonly beneficiaryLoading = signal(false);
  private beneficiaryRequest = 0;
  protected async searchBeneficiaries(text: string): Promise<void> {
    const mine = ++this.beneficiaryRequest;
    this.beneficiaryLoading.set(true);
    try {
      const rows = await firstValueFrom(this.lookups.beneficiaries({ search: text.trim() || null, take: 20 }));
      if (mine === this.beneficiaryRequest) {
        this.beneficiaryOptions.set(rows.map((b) => ({ id: b.id, label: `${b.fullNameAr} — ${b.number}`, disabled: !b.isActive })));
      }
    } catch {
      if (mine === this.beneficiaryRequest) this.beneficiaryOptions.set([]);
    } finally {
      if (mine === this.beneficiaryRequest) this.beneficiaryLoading.set(false);
    }
  }
  protected setBeneficiary(id: string | null): void {
    const label = id ? (this.beneficiaryOptions().find((o) => o.id === id)?.label ?? null) : null;
    this.value.update((f) => ({ ...f, familyId: id, beneficiaryLabel: label }));
  }
}
