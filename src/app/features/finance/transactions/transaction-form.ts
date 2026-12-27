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
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel } from '@util/enum-labels';
import { AccountPicker } from './account-picker';
import type { MissingField } from './document-story';
import { fundParam } from './transaction-labels';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { AmsSupplierLookupPicker, SupplierLookupOption, SupplierLookupQuery } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { safeHttpResource } from '@util/safe-resource';

/** The three document kinds a user writes (Adjustment is the reconciliation's, Reversal the workflow's). */
export type EditableTransactionType = 'Income' | 'Expense' | 'Transfer';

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
 * - Accounts through `AccountPicker` (`GET /lookups/accounts?fundId&search`, the active, in-scope ones with their
 *   balance; the lookup caps at 50 rows, hence a search-select): `fundId` is the document's own fund on an edit, and the
 *   entry's on a settlement; a transfer searches every in-scope account (between two funds = funding).
 * - `creating`: an account still belongs to one fund, so the fund is shown, never asked. An income starts on the general
 *   fund (found by its kind) and lists its accounts first; an expense has none until its account is chosen.
 * - Categories from `GET /lookups/categories?direction&fundId`, by the document's direction and the chosen account's fund.
 * - The payment method is offered by the account type (D-FIN-22).
 * - The party is one of: a registered supplier, sponsor or donor (`SupplierLookupPicker`, `/api/suppliers/lookup`), a family
 *   (`GET /lookups/beneficiaries?search`, an expense only), or a free name. Choosing another kind drops the one before it.
 *
 * `ui` pickers never fetch; this feature component runs the lookups (the page is gated on `Transactions.View`, the
 * lookups' gate, and the form only renders with `Transactions.Create`, the supplier lookup's).
 */
@Component({
  selector: 'app-transaction-form',
  imports: [NgTemplateOutlet, AmsField, AmsEntityPicker, AmsSegmented, AmsSupplierLookupPicker, AccountPicker],
  templateUrl: './transaction-form.html',
  styleUrls: ['../shared/finance.scss', './transactions.scss'],
})
export class TransactionForm {
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly referenceStore = inject(ReferenceStore);

  readonly type = input.required<EditableTransactionType>();
  /** The fund the accounts are listed from (`null` = every fund in scope). */
  readonly fundId = input<string | null>(null);
  /** The Draft's current accounts' names (an account outside the active lookup still shows). */
  readonly accountLabels = input<Readonly<Record<string, string>>>({});
  readonly value = model.required<TransactionFormValue>();
  /** R2W6: the document settles an entry — the API forces the category and the party, so neither is asked. */
  readonly settling = input(false);
  /** FW: the create window's quick view - the payment method and the reference wait behind «المزيد من التفاصيل». */
  readonly compact = input(false);
  /** A new document: the fund is shown under its account. */
  readonly creating = input(false);
  /** This fund's accounts are offered first (a new income of its own: the general fund's). */
  readonly firstFundId = input<string | null>(null);
  /** The fund's name when it is known before the account (a settlement: its entry's). */
  readonly fundNameAr = input<string | null>(null);
  /** INT: the amount belongs to the document's source (a sponsorship or a production line). */
  readonly amountLocked = input(false);
  /** Made from needs: the payee is the need's family. */
  readonly payeeLocked = input(false);
  /** What the form changed by itself, with nothing typed: the only category there is, a payment method the account refuses. */
  readonly filled = output<Partial<TransactionFormValue>>();

  protected readonly today = todayCairo();
  protected readonly money = money;

  // ─── accounts ────────────────────────────────────────────────────────────────────────────
  /** The chosen income/expense account's lookup row (fund, fund kind, type, balance) — from the picker, or resolved once
   * by name for a Draft being edited. */
  protected readonly selectedAccount = signal<AccountLookupItem | null>(null);
  protected readonly accountFundId = computed(() => (this.type() === 'Transfer' ? null : this.fundId()));

  protected accountLabel(id: string | null): string | null {
    return id ? (this.accountLabels()[id] ?? null) : null;
  }

  /** The general fund, as the accounts name it: a caller who cannot see it simply has none. */
  private readonly general = signal<AccountLookupItem | null>(null);
  protected noteGeneral(rows: readonly AccountLookupItem[]): void {
    const row = rows.find((r) => r.fundKind === 'General');
    if (row && !this.general()) this.general.set(row);
  }
  /** The fund a new income starts on. */
  private readonly startFund = computed(() => (this.creating() && this.type() === 'Income' && !this.settling() ? this.general() : null));
  protected readonly offeredFirst = computed(() => this.startFund()?.fundId ?? this.firstFundId());
  protected readonly fundShown = computed(() => this.selectedAccount()?.fundNameAr ?? this.fundNameAr() ?? this.startFund()?.fundNameAr ?? null);
  protected readonly fundHint = computed(() => {
    if (this.selectedAccount()) return 'صندوق الحساب الذي اخترته.';
    if (this.fundNameAr()) return 'صندوق المستحق.';
    return this.fundShown() ? 'حساباته أولًا في القائمة، ويمكنك اختيار حساب من صندوق آخر.' : null;
  });
  /** The fund known before any account: the entry's or the document's, else the one an income starts on. */
  private readonly knownFundId = computed(() => this.fundId() ?? this.startFund()?.fundId ?? null);

  protected pickAccount(row: AccountLookupItem | null): void {
    // A category belongs to a fund: keep it while the fund stays (the Draft's own fund when no account was known yet).
    const previousFund = this.selectedAccountFund ?? this.knownFundId();
    this.selectedAccount.set(row);
    this.value.update((f) => ({ ...f, accountId: row?.id ?? null, categoryId: row && previousFund && row.fundId !== previousFund ? null : f.categoryId }));
    this.selectedAccountFund = row?.fundId ?? null;
  }
  private selectedAccountFund: string | null = null;

  // ─── a transfer's two funds ──────────────────────────────────────────────────────────────
  protected readonly fromAccount = signal<AccountLookupItem | null>(null);
  protected readonly toAccount = signal<AccountLookupItem | null>(null);
  protected pickFrom(row: AccountLookupItem | null): void {
    this.fromAccount.set(row);
    this.set('fromAccountId', row?.id ?? null);
  }
  protected pickTo(row: AccountLookupItem | null): void {
    this.toAccount.set(row);
    this.set('toAccountId', row?.id ?? null);
  }
  protected readonly transferNote = computed(() => {
    const from = this.fromAccount();
    const to = this.toAccount();
    if (!this.creating() || !from || !to) return null;
    return from.fundId === to.fundId
      ? `يبقى المال في «${from.fundNameAr}»، ويتغير مكانه فقط.`
      : `ينقل هذا التحويل المال بين صندوقين: من «${from.fundNameAr}» إلى «${to.fundNameAr}».`;
  });

  private async resolveCurrentAccount(): Promise<void> {
    const v = untracked(this.value);
    const name = v.accountId ? this.accountLabels()[v.accountId] : undefined;
    if (!v.accountId || !name) return;
    try {
      const rows = await firstValueFrom(this.lookups.accounts({ fundId: this.fundId(), search: name }));
      const row = rows.find((r) => r.id === v.accountId) ?? null;
      if (row && untracked(this.value).accountId === row.id) {
        this.selectedAccount.set(row);
        this.selectedAccountFund = row.fundId;
      }
    } catch {
      // Not fatal: the payment methods then follow every account type.
    }
  }

  protected readonly direction = computed<'Income' | 'Expense'>(() => (this.type() === 'Income' ? 'Income' : 'Expense'));
  protected readonly categories = safeHttpResource<readonly CategoryLookupItem[]>(() => {
    if (this.type() === 'Transfer') return undefined;
    const fundId = this.selectedAccount()?.fundId ?? this.knownFundId();
    return { url: '/api/finance/lookups/categories', params: { direction: this.direction(), ...fundParam(fundId) } };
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
    // «تغيير الصندوق»: the account known so far was the old fund's, so the next one chosen is not a change of fund.
    let fundBefore: string | null | undefined;
    effect(() => {
      const fundId = this.fundId();
      const moved = fundBefore !== undefined && fundBefore !== fundId;
      fundBefore = fundId;
      if (!moved) return;
      this.selectedAccount.set(null);
      this.selectedAccountFund = null;
    });
    // A new document's category, chosen before its account: cleared when the account's fund does not take it.
    effect(() => {
      if (!this.creating() || !this.categories.hasValue()) return;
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
