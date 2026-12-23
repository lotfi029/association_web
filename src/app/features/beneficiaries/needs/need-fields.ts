import { Component, computed, effect, inject, input, model, signal, untracked } from '@angular/core';
import { toObservable, toSignal } from '@angular/core/rxjs-interop';
import { catchError, of, switchMap } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions, InventoryPermissions } from '@core/permissions/permissions';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import type { NeedCategoryNode, NeedDto, NeedInput, NeedPriority, NeedType } from '@data/beneficiaries/models/need.model';
import { FinanceNamesStore } from '@data/reference/finance-names.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { arabicIncludes } from '@util/arabic-normalize';
import { enumOptions } from '@util/enum-labels';
import { NeedCategoryPicker } from './need-category-picker';

/** API N3 (S2): the seeded expense category for needs (`FinanceSeeder`). */
export const NEED_AID_CODE = 'NEED-AID';

/** The form's state for one need (create, edit, one block of the expense conversion). '' is "none". */
export interface NeedDraft {
  readonly beneficiaryId: string;
  readonly type: NeedType;
  readonly categoryId: string;
  readonly itemId: string;
  readonly quantity: number | null;
  readonly warehouseId: string;
  readonly receiverName: string;
  readonly receiverNationalId: string;
  readonly receiverPhone: string;
  readonly periodType: string;
  readonly amount: number | null;
  readonly accountId: string;
  readonly expenseCategoryId: string;
  readonly description: string;
  readonly priority: NeedPriority;
  readonly neededBy: string;
  readonly notes: string;
}

export const EMPTY_NEED_DRAFT: NeedDraft = {
  beneficiaryId: '', type: 'Inventory', categoryId: '', itemId: '', quantity: 1, warehouseId: '', receiverName: '',
  receiverNationalId: '', receiverPhone: '', periodType: 'Open', amount: null, accountId: '', expenseCategoryId: '',
  description: '', priority: 'Normal', neededBy: '', notes: '',
};

/** A stored need → the form (an edit). A hidden amount stays null: sending it back null keeps the stored one (04). */
export function draftOf(n: NeedDto): NeedDraft {
  return {
    beneficiaryId: n.beneficiaryId ?? '', type: n.kind === 'Finance' ? 'Finance' : 'Inventory', categoryId: n.categoryId,
    itemId: n.itemId ?? '', quantity: n.quantity, warehouseId: n.warehouseId ?? '', receiverName: n.receiverName ?? '',
    receiverNationalId: n.receiverNationalId ?? '', receiverPhone: n.receiverPhone ?? '', periodType: n.periodType ?? 'Open',
    amount: n.amount, accountId: n.accountId ?? '', expenseCategoryId: n.expenseCategoryId ?? '', description: n.description ?? '',
    priority: n.priority, neededBy: n.neededBy ?? '', notes: n.notes ?? '',
  };
}

/** A new need like this one. A needed-by date already past is left out: the new need would start overdue. */
export function copyDraftOf(n: NeedDto, today: string): NeedDraft {
  const d = draftOf(n);
  return d.neededBy && d.neededBy < today ? { ...d, neededBy: '' } : d;
}

const text = (v: string): string | null => (v.trim() ? v.trim() : null);

/** The form → `NeedInput`. Only the chosen type's fields go out; the server picks Issue or Lending from the item. */
export function inputOf(d: NeedDraft, lendable: boolean): NeedInput {
  const inv = d.type === 'Inventory';
  const lend = inv && lendable;
  return {
    beneficiaryId: d.beneficiaryId || null,
    categoryId: d.categoryId,
    kind: d.type,
    itemId: inv ? d.itemId || null : null,
    quantity: inv ? d.quantity : null,
    warehouseId: inv ? d.warehouseId || null : null,
    receiverName: lend ? text(d.receiverName) : null,
    receiverNationalId: lend ? text(d.receiverNationalId) : null,
    receiverPhone: lend ? text(d.receiverPhone) : null,
    periodType: lend ? d.periodType || null : null,
    amount: inv ? null : d.amount,
    accountId: inv ? null : d.accountId || null,
    expenseCategoryId: inv ? null : d.expenseCategoryId || null,
    description: text(d.description),
    priority: d.priority,
    neededBy: d.neededBy || null,
    notes: text(d.notes),
  };
}

/** The client-side checks the API repeats (`NeedInputValidator`), keyed by field, in Arabic. */
export function draftErrors(d: NeedDraft, opts: { readonly amountHidden: boolean }): Readonly<Record<string, string>> {
  const e: Record<string, string> = {};
  if (!d.categoryId) e['categoryId'] = 'اختر التصنيف.';
  if (d.type === 'Inventory') {
    if (!d.itemId) e['itemId'] = 'اختر الصنف.';
    if (d.quantity === null || !(d.quantity > 0)) e['quantity'] = 'الكمية رقم موجب.';
  } else if (!opts.amountHidden && (d.amount === null || !(d.amount > 0))) {
    e['amount'] = 'المبلغ رقم موجب.';
  }
  return e;
}

const TAKE = 30;

/**
 * NWF (05 `need-create`): the need's own fields, one component for the create / edit window and each block of the
 * expense conversion (`expense-to-needs`). Required first: الفرد أو الأسرة, النوع (مخزني / مالي), التصنيف, then the
 * inventory fields (الصنف + الكمية + المخزن; a lendable item is a «إعارة» and also asks المستلم and المدة) or the finance
 * ones (المبلغ + الحساب + بند المصروف). Each picker shows only to whom its source admits: the items list needs
 * `Products.View`, the warehouses `Warehouses.View`, the account and the expense item `Finance.Transactions.View`.
 * An empty warehouse, account or expense item is filled by the server with the default (`GET /api/needs/defaults`), so the
 * form shows the default without writing it into the draft; without the permission it shows by name, read-only.
 */
@Component({
  selector: 'app-need-fields',
  imports: [AmsEntityPicker, AmsField, AmsSegmented, NeedCategoryPicker],
  template: `
    @let d = draft();
    @if (showPerson()) {
      <ams-field
        label="لمن"
        kind="select"
        [disabled]="disabled()"
        [options]="personOptions()"
        [value]="d.beneficiaryId"
        (valueChange)="patch({ beneficiaryId: $event ?? '' })"
        data-testid="need-person"
      />
    }
    <ams-segmented label="النوع" [options]="typeOptions" [value]="d.type" [disabled]="disabled() || typeLocked()" (valueChange)="setType($event)" data-testid="need-type" />
    <app-need-category-picker
      [tree]="tree()"
      [person]="person()"
      [disabled]="disabled()"
      [error]="errors()['categoryId'] ?? null"
      [value]="d.categoryId"
      (valueChange)="patch({ categoryId: $event })"
    />
    @if (d.type === 'Inventory') {
      @if (canPickItems()) {
        <ams-entity-picker
          label="الصنف"
          placeholder="ابحث عن صنف بالاسم أو الكود…"
          [disabled]="disabled()"
          [options]="itemOptions()"
          [selectedLabel]="itemLabel()"
          [value]="d.itemId || null"
          (valueChange)="setItem($event)"
          (searchChanged)="itemQuery.set($event)"
          data-testid="need-item"
        />
        @if (errors()['itemId']; as msg) {
          <p class="inline-error" role="alert">{{ msg }}</p>
        }
      } @else {
        <p class="muted need-hint" data-testid="need-item-locked">الصنف: {{ itemLabel() ?? '—' }} · اختيار الصنف يحتاج صلاحية عرض الأصناف.</p>
      }
      <div class="need-grid">
        <ams-field
          [label]="unitName() ? 'الكمية (' + unitName() + ')' : 'الكمية'"
          kind="number"
          [step]="0.001"
          [minValue]="0"
          [disabled]="disabled()"
          [value]="d.quantity"
          [error]="errors()['quantity'] ?? null"
          (valueChange)="patch({ quantity: $event })"
          data-testid="need-quantity"
        />
        @if (canPickWarehouse()) {
          <ams-field
            label="المخزن"
            kind="select"
            [optional]="!defaults()?.warehouseId"
            emptyLabel="تلقائي (الأكثر رصيدًا)"
            [disabled]="disabled()"
            [options]="warehouseOptions()"
            [value]="warehouseId()"
            (valueChange)="patch({ warehouseId: $event ?? '' })"
            data-testid="need-warehouse"
          />
        }
      </div>
      @if (!canPickWarehouse() && !d.warehouseId && defaults()?.warehouseNameAr; as name) {
        <p class="muted need-hint" data-testid="need-warehouse-default">المخزن: {{ name }} (الافتراضي).</p>
      }
      @if (lendable()) {
        <p class="muted need-hint" data-testid="need-lending-hint">الصنف قابل للإعارة: يُنفَّذ الاحتياج إعارةً للمستلم.</p>
        <div class="need-grid">
          <ams-field label="المستلم" [optional]="true" [disabled]="disabled()" [value]="d.receiverName" (valueChange)="patch({ receiverName: $event ?? '' })" data-testid="need-receiver" />
          <ams-field label="الرقم القومي للمستلم" [optional]="true" [disabled]="disabled()" [value]="d.receiverNationalId" (valueChange)="patch({ receiverNationalId: $event ?? '' })" />
          <ams-field label="هاتف المستلم" [optional]="true" [disabled]="disabled()" [value]="d.receiverPhone" (valueChange)="patch({ receiverPhone: $event ?? '' })" />
          <ams-field label="المدة" kind="select" [disabled]="disabled()" [options]="periodOptions" [value]="d.periodType" (valueChange)="patch({ periodType: $event ?? 'Open' })" data-testid="need-period" />
        </div>
      }
    } @else {
      @if (amountHidden()) {
        <p class="muted need-hint" data-testid="need-amount-hidden">المبلغ: — (يظهر لمن لديه صلاحية الحركات المالية؛ يبقى كما هو)</p>
      } @else {
        <ams-field
          label="المبلغ (جنيه)"
          kind="number"
          [step]="0.01"
          [minValue]="0"
          [disabled]="disabled()"
          [value]="d.amount"
          [error]="errors()['amount'] ?? null"
          (valueChange)="patch({ amount: $event })"
          data-testid="need-amount"
        />
      }
      @if (money()) {
        <ams-entity-picker
          label="الحساب"
          placeholder="ابحث باسم الحساب أو رقمه…"
          [disabled]="disabled()"
          [loading]="accountsLoading()"
          [options]="accountOptions()"
          [selectedLabel]="accountLabel()"
          [value]="accountId() || null"
          (valueChange)="patch({ accountId: $event ?? '' })"
          (searchChanged)="accountQuery.set($event)"
          data-testid="need-account"
        />
        <ams-field
          label="بند المصروف"
          kind="select"
          [optional]="true"
          [disabled]="disabled()"
          [options]="expenseCategoryOptions()"
          [value]="d.expenseCategoryId"
          (valueChange)="patch({ expenseCategoryId: $event ?? '' })"
          data-testid="need-expense-category"
        />
      } @else {
        <p class="muted need-hint" data-testid="need-account-fixed">الحساب: {{ accountLabel() ?? 'لم يُحدَّد حساب افتراضي؛ يبقى الاحتياج بانتظار المالية' }}</p>
        @if (!d.expenseCategoryId && defaults()?.expenseCategoryNameAr; as name) {
          <p class="muted need-hint" data-testid="need-expense-category-fixed">بند المصروف: {{ name }}</p>
        }
      }
    }
    @if (showPriority()) {
      <ams-field label="الأولوية" kind="select" [disabled]="disabled()" [options]="priorityOptions" [value]="d.priority" (valueChange)="patch({ priority: $event ?? 'Normal' })" data-testid="need-priority" />
    }
  `,
  styles: `
    :host {
      display: grid;
      gap: var(--s3);
    }
    .need-grid {
      display: grid;
      grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
      gap: var(--s3);
    }
    .need-hint {
      margin: 0;
      font-size: var(--fs-sm);
    }
  `,
})
export class NeedFields {
  private readonly permissions = inject(PermissionService);
  private readonly reference = inject(ReferenceStore);
  private readonly financeNames = inject(FinanceNamesStore);
  private readonly lookups = inject(FinanceLookupsApiService);

  /** The defaults the server fills an empty field with; unreadable = the form just shows none. */
  protected readonly defaults = toSignal(inject(NeedsApiService).defaults().pipe(catchError(() => of(null))), { initialValue: null });
  protected readonly warehouseId = computed(() => this.draft().warehouseId || (this.defaults()?.warehouseId ?? ''));
  protected readonly accountId = computed(() => this.draft().accountId || (this.defaults()?.accountId ?? ''));

  readonly draft = model.required<NeedDraft>();
  readonly people = input<readonly FamilyMemberDto[]>([]);
  readonly tree = input<readonly NeedCategoryNode[]>([]);
  readonly errors = input<Readonly<Record<string, string>>>({});
  readonly disabled = input(false);
  readonly showPerson = input(true);
  readonly showPriority = input(false);
  /** An edit never changes the type (the server keeps the kind fixed at create). */
  readonly typeLocked = input(false);
  /** An edit of a finance need whose amount the caller can't read: null goes back and keeps the stored amount. */
  readonly amountUnreadable = input(false);

  protected readonly typeOptions: readonly SegmentOption[] = enumOptions('needType');
  protected readonly priorityOptions: readonly FieldOption[] = enumOptions('needPriority');
  protected readonly periodOptions: readonly FieldOption[] = enumOptions('lendingPeriodType');

  protected readonly canPickItems = computed(() => this.permissions.has(InventoryPermissions.Products.View));
  protected readonly canPickWarehouse = computed(() => this.permissions.has(InventoryPermissions.Warehouses.View));
  protected readonly money = computed(() => this.permissions.has(FinancePermissions.Transactions.View));
  protected readonly amountHidden = computed(() => !this.money() && this.amountUnreadable());

  protected readonly person = computed(() => this.people().find((p) => p.id === this.draft().beneficiaryId) ?? null);
  protected readonly personOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'الأسرة كلها' },
    ...this.people()
      .filter((p) => p.status === 'Active' || p.id === this.draft().beneficiaryId)
      .map((p) => ({ value: p.id, label: `${p.fullNameAr} (${p.relationAr})` })),
  ]);

  protected readonly itemQuery = signal('');
  protected readonly itemOptions = computed<readonly EntityPickerOption[]>(() => {
    const q = this.itemQuery().trim();
    const out: EntityPickerOption[] = [];
    for (const item of this.reference.activeItems().values()) {
      if (q && !arabicIncludes(item.nameAr, q) && !item.code.toUpperCase().includes(q.toUpperCase())) continue;
      out.push({ id: item.id, label: `${item.nameAr}${item.code ? ` · ${item.code}` : ''}${item.isLendable ? ' · إعارة' : ''}` });
      if (out.length >= TAKE) break;
    }
    return out;
  });
  private readonly item = computed(() => (this.draft().itemId ? (this.reference.items().get(this.draft().itemId) ?? null) : null));
  /** The item's name: the store's, else the stored need's (an edit by a caller without the items list). */
  readonly knownItemName = input<string | null>(null);
  readonly knownUnitName = input<string | null>(null);
  readonly knownLendable = input<boolean | null>(null);
  protected readonly itemLabel = computed(() => this.item()?.nameAr ?? (this.draft().itemId ? (this.knownItemName() ?? '—') : null));
  protected readonly unitName = computed(() => this.item()?.unitNameAr || this.knownUnitName() || '');
  /** Whether the chosen item is lendable (the need becomes a «إعارة»). */
  readonly lendable = computed(() => this.item()?.isLendable ?? (this.draft().itemId ? (this.knownLendable() ?? false) : false));

  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => {
    const out: FieldOption[] = [...this.reference.activeWarehouses().values()].map((w) => ({ value: w.id, label: w.nameAr }));
    const current = this.warehouseId();
    const known = current === this.defaults()?.warehouseId ? this.defaults()?.warehouseNameAr : null;
    if (current && !out.some((o) => o.value === current)) out.unshift({ value: current, label: this.reference.warehouses().get(current)?.nameAr ?? known ?? '—' });
    return out;
  });

  protected readonly accountQuery = signal('');
  protected readonly accountsLoading = signal(false);
  private readonly accountRows = toSignal(
    toObservable(computed(() => (this.money() && this.draft().type === 'Finance' ? this.accountQuery().trim() : null))).pipe(
      switchMap((search) => {
        if (search === null) return of([]);
        this.accountsLoading.set(true);
        return this.lookups.accounts({ search: search || null }).pipe(catchError(() => of([])));
      }),
    ),
    { initialValue: [] },
  );
  private readonly accountsDone = effect(() => {
    this.accountRows();
    untracked(() => this.accountsLoading.set(false));
  });
  protected readonly accountOptions = computed<readonly EntityPickerOption[]>(() =>
    this.accountRows().map((a) => ({ id: a.id, label: `${a.nameAr} — ${a.fundNameAr}` })),
  );
  protected readonly accountLabel = computed(() => {
    const id = this.accountId();
    if (!id) return null;
    if (id === this.defaults()?.accountId) return this.defaults()?.accountNameAr ?? '—';
    const row = this.accountRows().find((a) => a.id === id) ?? this.financeNames.accounts().get(id);
    return row ? row.nameAr : '—';
  });

  private readonly expenseCategories = toSignal(
    toObservable(computed(() => this.money() && this.draft().type === 'Finance')).pipe(
      switchMap((on) => (on ? this.lookups.categories({ direction: 'Expense' }).pipe(catchError(() => of([]))) : of([]))),
    ),
    { initialValue: [] },
  );
  protected readonly expenseCategoryOptions = computed<readonly FieldOption[]>(() => {
    const out: FieldOption[] = this.expenseCategories().map((c) => ({ value: c.id, label: c.nameAr }));
    const current = this.draft().expenseCategoryId;
    if (current && !out.some((o) => o.value === current)) out.unshift({ value: current, label: this.financeNames.categories().get(current)?.nameAr ?? '—' });
    return out;
  });

  /** N5 (S2): a new money need starts on «مساعدات احتياجات الأسر» (`NEED-AID`) once the categories arrive; the user may
   * change it, and an edit (type locked) is never filled. */
  private readonly needAidDefault = effect(() => {
    const aid = this.expenseCategories().find((c) => c.code === NEED_AID_CODE);
    if (!aid || this.typeLocked()) return;
    untracked(() => {
      const d = this.draft();
      if (d.type === 'Finance' && !d.expenseCategoryId) this.patch({ expenseCategoryId: aid.id });
    });
  });

  protected patch(p: Partial<NeedDraft>): void {
    this.draft.update((d) => ({ ...d, ...p }));
  }

  protected setType(type: string): void {
    if (type === 'Inventory' || type === 'Finance') this.patch({ type: type satisfies NeedType });
  }

  /** A lendable item fills the receiver with the family head when it is still empty (the server does the same on create). */
  protected setItem(id: string | null): void {
    const item = id ? this.reference.items().get(id) : undefined;
    const d = this.draft();
    const head = this.people().find((p) => p.isHead && p.status === 'Active');
    const fill = item?.isLendable && !d.receiverName.trim() && head;
    this.patch({
      itemId: id ?? '',
      ...(fill ? { receiverName: head.fullNameAr, receiverNationalId: head.nationalId ?? '', receiverPhone: head.phone ?? '' } : {}),
    });
  }
}
