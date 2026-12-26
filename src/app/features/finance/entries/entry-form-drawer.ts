import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import { CategoryKindStore } from '@data/finance/category-kind.store';
import { EntriesApiService } from '@data/finance/entries-api.service';
import type { EntryInput, EntryItem } from '@data/finance/models/entry.model';
import type { CategoryLookupItem } from '@data/finance/models/finance-lookup.model';
import type { TransactionPage } from '@data/finance/models/transaction.model';
import { TransactionsApiService } from '@data/finance/transactions-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker, SupplierLookupOption, SupplierLookupQuery } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { isMoney, safeValue } from '../shared/finance-errors';
import { entryErrorMessage } from './entry-errors';
import { safeHttpResource } from '@util/safe-resource';
import { AmsRovingRadio } from '@ui/roving/roving-radio';

/** The templates a user writes here (E5 opens only from an owed-to-us amount; E7 was payroll's, gone since RAP 2026-12). */
export type EntryTemplateCode = 'Bill' | 'OwedToUs' | 'Retype' | 'Opening' | 'Forgive' | 'Free';

interface TemplateCard {
  readonly id: EntryTemplateCode;
  readonly code: string;
  readonly title: string;
  readonly example: string;
  /** E5/E6 need `Finance.Entries.Free` (the prototype's «المدير المالي فقط»). */
  readonly free: boolean;
}

/** Prototype v3 `TPL` (lines 1047-1054). */
const CARDS: readonly TemplateCard[] = [
  { id: 'Bill', code: 'E1', title: 'فاتورة وصلت ولم تُدفع بعد', example: 'مثال: فاتورة كهرباء سبتمبر 3,250 وصلت وستُدفع في أكتوبر', free: false },
  { id: 'OwedToUs', code: 'E2', title: 'مبلغ مستحق لنا', example: 'مثال: شركة النور أكدت منحة 25,000 تصل الشهر القادم', free: false },
  { id: 'Retype', code: 'E3', title: 'تصحيح نوع عملية', example: 'مثال: صيانة تكييف سُجلت «مستلزمات» والصحيح «صيانة المقر»', free: false },
  { id: 'Opening', code: 'E4', title: 'أرصدة البداية', example: 'مثال: عند بدء النظام كان علينا 8,000 لمورد الأثاث', free: false },
  { id: 'Free', code: 'E6', title: 'تسوية حرة', example: 'لما لا تغطيه القوالب — غالبًا بطلب المحاسب الخارجي', free: true },
];

/** C18: E6 never offers the asset and loan places as user-chosen (loans have their own screen; RAP 2026-12: fixed assets
 * are gone, the API still refuses the place). */
const FREE_PLACES = ['ExpenseType', 'IncomeType', 'WeOwe', 'OwedToUs', 'Opening'] as const;
const TYPE_PLACES = new Set(['ExpenseType', 'IncomeType']);
const PARTY_PLACES = new Set(['WeOwe', 'OwedToUs']);
const SYSTEM_KINDS = new Set(['LoanPayout', 'LoanRepayment', 'Settlement']);

interface FormState {
  date: string;
  amount: number | null;
  fundId: string | null;
  partySupplierId: string | null;
  partyLabel: string | null;
  partyText: string;
  fromCategoryId: string | null;
  toCategoryId: string | null;
  relatedTransactionId: string | null;
  relatedLabel: string | null;
  relatedType: 'Income' | 'Expense' | null;
  relatedFundId: string | null;
  /** E4: «مستحقات علينا» (WeOwe → Opening) or «مستحقات لنا» (Opening → OwedToUs) — C18: nothing else. */
  openingSide: 'owe' | 'due';
  fromPlace: string;
  toPlace: string;
  description: string;
  reason: string;
  reference: string;
}

function emptyState(fundId: string | null): FormState {
  return {
    date: todayCairo(),
    amount: null,
    fundId,
    partySupplierId: null,
    partyLabel: null,
    partyText: '',
    fromCategoryId: null,
    toCategoryId: null,
    relatedTransactionId: null,
    relatedLabel: null,
    relatedType: null,
    relatedFundId: null,
    openingSide: 'owe',
    fromPlace: 'WeOwe',
    toPlace: 'ExpenseType',
    description: '',
    reason: '',
    reference: '',
  };
}

/**
 * R2W6 (G6-A, prototype v3 `adj`): «تسوية جديدة». The yellow question first — «هل دخلت أو خرجت فلوس من خزينة أو بنك؟»:
 * «نعم» sends to «تسجيل حركة» (an entry never touches a cash box or a bank); «لا» shows the template cards (E1–E4 with
 * `Finance.Entries.Create`, E6 with `…Free`). E5 «إعفاء» opens only with `sourceEntryId` (an approved owed-to-us amount).
 * Every field has its ⓘ line; the sentence is `POST /entries/preview` (the API's own, shown as-is, debounced). «حفظ
 * كمسودة» = create (or `PUT` a Draft); «ترحيل» = save + the attachment + submit (posts, NOAPP). E4, E6 and E5 need the
 * attachment at submit (`Entry.AttachmentRequired`). The fund is the header fund (or a picker under «كل الصناديق»); E3 and
 * E5 take the fund of the document they start from.
 */
@Component({
  selector: 'app-entry-form-drawer',
  imports: [AmsRovingRadio, AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsSupplierLookupPicker, RouterLink],
  templateUrl: './entry-form-drawer.html',
  styleUrls: ['../shared/finance.scss', './entries.scss'],
})
export class EntryFormDrawer {
  private readonly api = inject(EntriesApiService);
  private readonly transactions = inject(TransactionsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly categoryKinds = inject(CategoryKindStore);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly money = money;
  protected readonly placeLabel = (p: string) => enumLabel('entryPlace', p);

  readonly open = input(false);
  /** A Draft being edited (its template is fixed). */
  readonly entryId = input<string | null>(null);
  /** E5: the approved owed-to-us entry to forgive. */
  readonly sourceEntryId = input<string | null>(null);
  /** The header fund (`null` = every fund in scope). */
  readonly fundId = input<string | null>(null);
  readonly closed = output<void>();
  readonly saved = output<string>();

  protected readonly canCreate = computed(() => this.permissions.has(FinancePermissions.Entries.Create));
  protected readonly canFree = computed(() => this.permissions.has(FinancePermissions.Entries.Free));
  protected readonly cards = computed(() => CARDS.filter((c) => (c.free ? this.canFree() : this.canCreate())));

  protected readonly moved = signal<'yes' | 'no' | null>(null);
  protected readonly template = signal<EntryTemplateCode | null>(null);
  protected readonly state = signal<FormState>(emptyState(null));
  protected readonly file = signal<File | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly editing = signal<EntryItem | null>(null);
  protected readonly source = signal<EntryItem | null>(null);

  protected readonly title = computed(() => (this.entryId() ? 'تعديل التسوية' : this.sourceEntryId() ? 'إعفاء من مبلغ مستحق لنا' : 'تسوية جديدة'));
  protected readonly card = computed(() => CARDS.find((c) => c.id === this.template()) ?? null);
  /** E4, E5 and E6 need the attachment before submit. */
  protected readonly attachmentRequired = computed(() => ['Opening', 'Forgive', 'Free'].includes(this.template() ?? ''));
  protected readonly needsReason = computed(() => ['Forgive', 'Free'].includes(this.template() ?? ''));

  // ─── places (for the field set) ──────────────────────────────────────────────────────────
  protected readonly places = computed<{ from: string; to: string }>(() => {
    const s = this.state();
    switch (this.template()) {
      case 'Bill':
        return { from: 'WeOwe', to: 'ExpenseType' };
      case 'OwedToUs':
        return { from: 'IncomeType', to: 'OwedToUs' };
      case 'Retype': {
        const p = s.relatedType === 'Income' ? 'IncomeType' : 'ExpenseType';
        return { from: p, to: p };
      }
      case 'Opening':
        return s.openingSide === 'owe' ? { from: 'WeOwe', to: 'Opening' } : { from: 'Opening', to: 'OwedToUs' };
      case 'Forgive':
        return { from: 'OwedToUs', to: 'ExpenseType' };
      case 'Free':
        return { from: s.fromPlace, to: s.toPlace };
      default:
        return { from: '', to: '' };
    }
  });
  protected readonly needsParty = computed(() => {
    const t = this.template();
    if (t === 'Retype' || t === 'Forgive') return false;
    const p = this.places();
    return PARTY_PLACES.has(p.from) || PARTY_PLACES.has(p.to);
  });
  protected readonly freePlaceOptions: readonly FieldOption[] = FREE_PLACES.map((p) => ({ value: p, label: enumLabel('entryPlace', p) }));
  protected readonly openingOptions: readonly FieldOption[] = [
    { value: 'owe', label: 'مستحقات علينا' },
    { value: 'due', label: 'مستحقات لنا' },
  ];

  /** The effective fund: the related document's (E3), the source entry's (E5), else the form's. */
  protected readonly effectiveFundId = computed(() => {
    const t = this.template();
    if (t === 'Retype') return this.state().relatedFundId;
    if (t === 'Forgive') return this.source()?.fundId ?? null;
    return this.state().fundId;
  });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => this.fundScope.funds().map((f) => ({ value: f.id, label: f.nameAr })));
  protected readonly fundLocked = computed(() => this.fundId() !== null);

  // ─── categories ──────────────────────────────────────────────────────────────────────────
  private readonly expenseCategories = safeHttpResource<readonly CategoryLookupItem[]>(() =>
    this.open() && this.template() && this.effectiveFundId() ? { url: '/api/finance/lookups/categories', params: { direction: 'Expense', fundId: this.effectiveFundId()! } } : undefined,
  );
  private readonly incomeCategories = safeHttpResource<readonly CategoryLookupItem[]>(() =>
    this.open() && this.template() && this.effectiveFundId() ? { url: '/api/finance/lookups/categories', params: { direction: 'Income', fundId: this.effectiveFundId()! } } : undefined,
  );
  protected categoryOptions(place: string): readonly FieldOption[] {
    const rows = place === 'IncomeType' ? safeValue(this.incomeCategories) : safeValue(this.expenseCategories);
    // A system-only kind (loan payout / repayment, settlement) is refused on an entry (`Finance.SystemCategory`): not
    // offered when the kinds are known (`Categories.View`).
    return (rows ?? []).filter((c) => !SYSTEM_KINDS.has(this.categoryKinds.kindOf(c.id) ?? '')).map((c) => ({ value: c.id, label: c.nameAr }));
  }
  protected readonly isTypePlace = (p: string) => TYPE_PLACES.has(p);

  // ─── the sentence (`POST /entries/preview`) ──────────────────────────────────────────────
  protected readonly sentence = signal<string | null>(null);
  protected readonly previewError = signal<string | null>(null);
  private previewTimer: ReturnType<typeof setTimeout> | null = null;
  private previewSeq = 0;

  constructor() {
    this.categoryKinds.ensureLoaded();
    // Reset on every opening; a Draft or an E5 source prefills.
    effect(() => {
      const open = this.open();
      const entryId = this.entryId();
      const sourceId = this.sourceEntryId();
      untracked(() => {
        this.state.set(emptyState(this.fundId()));
        this.moved.set(null);
        this.template.set(null);
        this.file.set(null);
        this.error.set(null);
        this.sentence.set(null);
        this.previewError.set(null);
        this.editing.set(null);
        this.source.set(null);
        if (!open) return;
        if (entryId) void this.loadDraft(entryId);
        else if (sourceId) void this.loadSource(sourceId);
      });
    });
    effect(() => {
      const input = this.input();
      untracked(() => this.schedulePreview(input));
    });
  }

  private async loadDraft(id: string): Promise<void> {
    try {
      const e = await firstValueFrom(this.api.get(id));
      if (this.entryId() !== id) return;
      this.editing.set(e);
      this.moved.set('no');
      this.template.set(e.template as EntryTemplateCode);
      if (e.sourceEntryId) {
        this.source.set(await firstValueFrom(this.api.get(e.sourceEntryId)));
      }
      this.state.set({
        ...emptyState(e.fundId),
        date: e.date,
        amount: e.amount,
        partySupplierId: e.partySupplierId,
        partyLabel: e.partySupplierId ? e.partyName : null,
        partyText: e.partySupplierId ? '' : (e.partyName ?? ''),
        fromCategoryId: e.fromCategoryId,
        toCategoryId: e.toCategoryId,
        relatedTransactionId: e.relatedTransactionId,
        relatedLabel: e.relatedTransactionId ? `${e.fromCategoryNameAr ?? ''}` : null,
        relatedType: e.fromPlace === 'IncomeType' ? 'Income' : 'Expense',
        relatedFundId: e.fundId,
        openingSide: e.toPlace === 'OwedToUs' ? 'due' : 'owe',
        fromPlace: e.fromPlace,
        toPlace: e.toPlace,
        description: e.description,
        reason: e.reason ?? '',
        reference: e.reference ?? '',
      });
    } catch (error: unknown) {
      this.error.set(entryErrorMessage(error, this.errorDisplay));
    }
  }

  private async loadSource(id: string): Promise<void> {
    try {
      const e = await firstValueFrom(this.api.get(id));
      if (this.sourceEntryId() !== id) return;
      this.source.set(e);
      this.moved.set('no');
      this.template.set('Forgive');
      this.state.update((s) => ({ ...s, amount: e.openAmount, fundId: e.fundId }));
    } catch (error: unknown) {
      this.error.set(entryErrorMessage(error, this.errorDisplay));
    }
  }

  protected chooseMoved(value: 'yes' | 'no'): void {
    this.moved.set(value);
  }

  protected chooseTemplate(id: EntryTemplateCode): void {
    if (this.editing()) return;
    this.template.set(id);
    this.error.set(null);
  }

  protected set<K extends keyof FormState>(key: K, value: FormState[K]): void {
    this.state.update((s) => ({ ...s, [key]: value }));
  }

  // ─── party ───────────────────────────────────────────────────────────────────────────────
  private readonly supplierNames = new Map<string, string>();
  protected readonly searchSuppliers = async (query: SupplierLookupQuery): Promise<readonly SupplierLookupOption[]> => {
    const rows = await this.referenceStore.searchSuppliers(query);
    for (const r of rows) this.supplierNames.set(r.id, r.nameAr);
    return rows;
  };
  protected setParty(id: string | null): void {
    this.state.update((s) => ({ ...s, partySupplierId: id, partyLabel: id ? (this.supplierNames.get(id) ?? s.partyLabel) : null }));
  }

  // ─── E3: the approved document to retype ─────────────────────────────────────────────────
  protected readonly relatedOptions = signal<readonly EntityPickerOption[]>([]);
  protected readonly relatedLoading = signal(false);
  private readonly relatedRows = new Map<string, { type: 'Income' | 'Expense'; fundId: string; label: string }>();
  private relatedSeq = 0;
  protected async searchRelated(text: string): Promise<void> {
    const mine = ++this.relatedSeq;
    this.relatedLoading.set(true);
    try {
      const page: TransactionPage = await firstValueFrom(
        this.transactions.list({ status: 'Approved', fundId: this.state().fundId ?? this.fundId(), search: text.trim() || null, size: 20 }),
      );
      if (mine !== this.relatedSeq) return;
      const rows = page.items.filter((t) => (t.type === 'Income' || t.type === 'Expense') && !t.reversedByTransactionId && t.categoryNameAr);
      for (const t of rows) {
        this.relatedRows.set(t.id, { type: t.type as 'Income' | 'Expense', fundId: t.fundId, label: `${t.number} — ${money(t.amount)} (${t.categoryNameAr})` });
      }
      this.relatedOptions.set(rows.map((t) => ({ id: t.id, label: this.relatedRows.get(t.id)!.label })));
    } catch {
      if (mine === this.relatedSeq) this.relatedOptions.set([]);
    } finally {
      if (mine === this.relatedSeq) this.relatedLoading.set(false);
    }
  }
  protected setRelated(id: string | null): void {
    const row = id ? this.relatedRows.get(id) : undefined;
    this.state.update((s) => ({
      ...s,
      relatedTransactionId: id,
      relatedLabel: row?.label ?? null,
      relatedType: row?.type ?? null,
      relatedFundId: row?.fundId ?? null,
      toCategoryId: null,
    }));
  }
  protected readonly canSearchRelated = computed(() => this.permissions.has(FinancePermissions.Transactions.View));

  // ─── the attachment ──────────────────────────────────────────────────────────────────────
  protected onFile(event: Event): void {
    const files = (event.target as HTMLInputElement).files;
    this.file.set(files && files.length ? files[0] : null);
  }

  // ─── the request body ────────────────────────────────────────────────────────────────────
  protected readonly input = computed<EntryInput | null>(() => {
    const t = this.template();
    const fundId = this.effectiveFundId();
    if (!this.open() || !t || !fundId) return null;
    const s = this.state();
    const p = this.places();
    const party = this.needsParty();
    return {
      template: t,
      date: s.date,
      amount: s.amount ?? 0,
      fundId,
      fromPlace: t === 'Opening' || t === 'Free' ? p.from : null,
      toPlace: t === 'Opening' || t === 'Free' ? p.to : null,
      fromCategoryId: TYPE_PLACES.has(p.from) && t !== 'Retype' && t !== 'Forgive' ? s.fromCategoryId : null,
      toCategoryId: TYPE_PLACES.has(p.to) && t !== 'Forgive' ? s.toCategoryId : null,
      partySupplierId: party ? s.partySupplierId : null,
      partyText: party && !s.partySupplierId ? s.partyText.trim() || null : null,
      relatedTransactionId: t === 'Retype' ? s.relatedTransactionId : null,
      sourceEntryId: t === 'Forgive' ? (this.source()?.id ?? null) : null,
      description: s.description.trim(),
      reason: s.reason.trim() || null,
      reference: s.reference.trim() || null,
    };
  });

  private schedulePreview(input: EntryInput | null): void {
    if (this.previewTimer !== null) clearTimeout(this.previewTimer);
    const seq = ++this.previewSeq;
    if (!input || !isMoney(input.amount, false) || !input.date) {
      this.sentence.set(null);
      this.previewError.set(null);
      return;
    }
    this.previewTimer = setTimeout(async () => {
      try {
        const r = await firstValueFrom(this.api.preview(input));
        if (seq !== this.previewSeq) return;
        this.sentence.set(r.sentence);
        this.previewError.set(null);
      } catch (error: unknown) {
        if (seq !== this.previewSeq) return;
        this.sentence.set(null);
        this.previewError.set(entryErrorMessage(error, this.errorDisplay));
      }
    }, 400);
  }

  private validate(input: EntryInput | null): string | null {
    if (!input) return this.template() ? 'اختر الصندوق.' : 'اختر القالب.';
    if (!input.date) return 'التاريخ مطلوب.';
    if (input.date > todayCairo()) return 'التاريخ لا يكون بعد اليوم.';
    if (!isMoney(input.amount, false)) return 'أدخل مبلغًا أكبر من صفر بمنزلتين عشريتين على الأكثر.';
    if (this.template() === 'Retype' && !input.relatedTransactionId) return 'اختر العملية المُرحّلة.';
    if (this.needsParty() && !input.partySupplierId && !input.partyText) return 'اذكر الطرف (المورد أو الجهة).';
    const p = this.places();
    if ((TYPE_PLACES.has(p.from) && input.fromCategoryId === null && this.template() !== 'Retype' && this.template() !== 'Forgive') || (TYPE_PLACES.has(p.to) && input.toCategoryId === null && this.template() !== 'Forgive')) {
      return 'اختر النوع.';
    }
    if (!input.description) return 'الوصف مطلوب.';
    if (this.needsReason() && !input.reason) return 'السبب مطلوب.';
    return null;
  }

  protected async save(send: boolean): Promise<void> {
    const body = this.input();
    const problem = this.validate(body);
    if (problem || !body) {
      this.error.set(problem);
      return;
    }
    if (send && this.attachmentRequired() && !this.file() && !this.editing()?.hasAttachment) {
      this.error.set('هذه التسوية تحتاج مستندًا — أرفق صورة المستند ثم رحّلها.');
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    let id = this.editing()?.id ?? null;
    try {
      if (id) await firstValueFrom(this.api.update(id, body));
      else id = (await firstValueFrom(this.api.create(body))).id;
      const file = this.file();
      if (file) await firstValueFrom(this.api.uploadAttachment(id, file));
      if (send) await firstValueFrom(this.api.submit(id));
      this.toast.show(send ? 'رُحّلت التسوية للسجل.' : 'حُفظت التسوية كمسودة.', 'success');
      this.saved.emit(id);
    } catch (error: unknown) {
      this.error.set(entryErrorMessage(error, this.errorDisplay));
      if (id && !this.editing()) {
        // The draft exists now: later saves edit it instead of creating a second one.
        try {
          this.editing.set(await firstValueFrom(this.api.get(id)));
        } catch {
          // keep the message
        }
      }
    } finally {
      this.busy.set(false);
    }
  }
}
