import { httpResource } from '@angular/common/http';
import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { rxResource } from '@angular/core/rxjs-interop';
import { of } from 'rxjs';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import type { CategoryLookupItem } from '@data/finance/models/finance-lookup.model';
import type { IntervalUnit, SponsorshipPreset, SponsorshipRequest } from '@data/finance/models/sponsorship.model';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumOptions } from '@util/enum-labels';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { isMoney, safeValue } from '../shared/finance-errors';
import { FinanceBeneficiaryPicker } from './finance-beneficiary-picker';

/** The form's editable state; the labels are the chosen sponsor's / beneficiary's names (never an id on screen). */
export interface SponsorshipFormValue {
  sponsorId: string | null;
  sponsorLabel: string | null;
  beneficiaryId: string | null;
  beneficiaryLabel: string | null;
  fundId: string;
  categoryId: string;
  amount: number | null;
  preset: SponsorshipPreset;
  intervalUnit: IntervalUnit;
  intervalCount: number | null;
  startDate: string;
  /** BS-A5: '' = open-ended (every new sponsorship). A Draft created with an end date keeps it, read-only, and resends it. */
  endDate: string;
  purpose: string;
  notes: string;
  /** FAM-W3: the sponsored member, or null = the whole family; the label is the member's own name (never an id). */
  memberId: string | null;
  memberLabel: string | null;
}

const MAX_AMOUNT = 100_000_000;

/**
 * W10 (prototype v3.5 `fspnnew`): the sponsorship's create form (the list page) and its Draft edit form (the drawer). The
 * sponsor is a donor from `GET /api/suppliers/lookup?type=Donor` (`ReferenceStore.searchSuppliers` — a vendor is never
 * offered, 409 `Sponsorship.SponsorNotDonor` otherwise), the beneficiary from the finance lookup. The fund select shows the
 * caller's active funds (`Finance.Funds.View`; hidden without it — the server then defaults to the General fund); the
 * category is an Income category of that fund, empty = the server's «كفالات». Client checks mirror the server's
 * validators (amount > 0, ≤ 100,000,000, 2 decimals; Custom needs a unit and 1–366) so their Latin-bearing messages never
 * reach the screen. BS-W5a (BS-A5): a sponsorship has no end date — it is open-ended and its schedule grows a year ahead;
 * a Draft that already has one shows it read-only and sends it back unchanged.
 */
@Component({
  selector: 'app-sponsorship-form',
  imports: [AmsButton, AmsDate, AmsField, AmsSupplierLookupPicker, FinanceBeneficiaryPicker],
  template: `
    <div class="formgrid" data-testid="sponsorship-form">
      <ams-supplier-lookup-picker
        label="الكافل"
        hint="متبرع فرد أو مؤسسة أو جهة — المورد لا يكون كافلًا"
        placeholder="ابحث عن متبرع…"
        type="Donor"
        [search]="searchSuppliers"
        [selectedLabel]="sponsorLabel()"
        [value]="form().sponsorId"
        (valueChange)="pickSponsor($event)"
      />
      <app-finance-beneficiary-picker
        label="الأسرة"
        [value]="form().beneficiaryId"
        [selectedLabel]="form().beneficiaryLabel"
        (picked)="pickBeneficiary($event)"
      />
      <div data-testid="sponsorship-member">
        @if (canPickMember()) {
          <ams-field
            label="الفرد المكفول (اختياري)"
            kind="select"
            [optional]="true"
            emptyLabel="الأسرة كلها"
            [disabled]="!form().beneficiaryId"
            [options]="memberOptions()"
            [value]="form().memberId ?? ''"
            (valueChange)="pickMember($any($event) || null)"
          />
          @if (!form().beneficiaryId) {
            <p class="hint">اختر الأسرة أولًا.</p>
          }
        } @else {
          <span class="spn-end__label">الفرد المكفول</span>
          <span>{{ form().memberLabel ?? 'الأسرة كلها' }}</span>
          <p class="hint">اختيار فرد بعينه يحتاج صلاحية عرض الأسر.</p>
        }
        @if (memberError(); as e) {
          <p class="inline-error" data-testid="sponsorship-member-error">{{ e }}</p>
        }
      </div>
      <ams-field
        label="المبلغ لكل فترة"
        kind="number"
        [step]="0.01"
        [minValue]="0"
        [value]="$any(form().amount)"
        (valueChange)="set('amount', $any($event))"
      />
      <ams-field label="الدورية" kind="select" [options]="presetOptions" [value]="form().preset" (valueChange)="set('preset', $any($event))" />
      @if (form().preset === 'Custom') {
        <ams-field
          label="مخصص: كل"
          kind="number"
          [step]="1"
          [minValue]="1"
          [maxValue]="366"
          [value]="$any(form().intervalCount)"
          (valueChange)="set('intervalCount', $any($event))"
        />
        <ams-field label="الوحدة" kind="select" [options]="unitOptions" [value]="form().intervalUnit" (valueChange)="set('intervalUnit', $any($event))" />
      }
      <ams-field label="تبدأ من" kind="date" [value]="form().startDate" (valueChange)="set('startDate', $any($event) ?? '')" />
      <div class="spn-end" data-testid="sponsorship-end">
        <span class="spn-end__label">المدة</span>
        @if (form().endDate) {
          <span>تنتهي في <ams-date [value]="form().endDate" /> (مسجّلة في المسودة)</span>
        } @else {
          <span>مفتوحة المدة — يُضاف شهر جديد تلقائيًا ليبقى الجدول سنة إلى الأمام</span>
        }
      </div>
      @if (fundScope.canRead()) {
        <ams-field label="الصندوق" kind="select" [options]="fundOptions()" [value]="form().fundId" (valueChange)="pickFund($any($event) ?? '')" />
      }
      <ams-field label="البند" kind="select" [options]="categoryOptions()" [value]="form().categoryId" (valueChange)="set('categoryId', $any($event) ?? '')" />
      <ams-field label="الغرض (اختياري)" [value]="form().purpose" (valueChange)="set('purpose', $any($event) ?? '')" />
      <ams-field label="ملاحظات (اختياري)" [value]="form().notes" (valueChange)="set('notes', $any($event) ?? '')" />
    </div>
    <p class="hint">تبدأ الكفالة مسودة، ويُولَّد جدول الاستحقاقات عند التفعيل.</p>
    @if (message(); as msg) {
      <p class="inline-error" data-testid="sponsorship-form-error">{{ msg }}</p>
    }
    <div class="form-actions">
      <ams-button variant="primary" size="sm" [disabled]="busy()" (click)="submit()">{{ submitLabel() }}</ams-button>
      @if (cancellable()) {
        <ams-button variant="ghost" size="sm" (click)="cancelled.emit()">إلغاء</ams-button>
      }
    </div>
  `,
  styleUrl: '../shared/finance.scss',
})
export class SponsorshipForm {
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly fundScope = inject(FundScopeStore);
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected readonly presetOptions: readonly FieldOption[] = enumOptions('sponsorshipPreset');
  protected readonly unitOptions: readonly FieldOption[] = enumOptions('intervalUnit');

  readonly initial = input.required<SponsorshipFormValue>();
  readonly submitLabel = input('حفظ');
  readonly busy = input(false);
  readonly error = input<string | null>(null);
  /** FAM-W3: the failed call's code — a `Sponsorship.Member*` refusal is shown under the member field, not below the form. */
  readonly errorCode = input<string | null>(null);
  readonly cancellable = input(false);
  readonly submitted = output<SponsorshipRequest>();
  readonly cancelled = output<void>();

  protected readonly form = signal<SponsorshipFormValue>({
    sponsorId: null,
    sponsorLabel: null,
    beneficiaryId: null,
    beneficiaryLabel: null,
    fundId: '',
    categoryId: '',
    amount: null,
    preset: 'Monthly',
    intervalUnit: 'Month',
    intervalCount: 1,
    startDate: '',
    endDate: '',
    purpose: '',
    notes: '',
    memberId: null,
    memberLabel: null,
  });
  private readonly localError = signal<string | null>(null);
  protected readonly memberError = computed(() => (this.errorCode()?.startsWith('Sponsorship.Member') ? this.error() : null));
  protected readonly message = computed(() => this.localError() ?? (this.memberError() ? null : this.error()));

  // ─── FAM-W3: the sponsored member ───────────────────────────────────────────────────────────
  private readonly permissions = inject(PermissionService);
  private readonly membersApi = inject(FamilyMembersApiService);
  /** The family's members are an `Inventory.Beneficiaries.View` read; without it the member is shown, never chosen, and
   * nothing is called (V1 — FAM-A6, a Finance-gated members lookup, is still missing on the API). */
  protected readonly canPickMember = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.View));
  private readonly members = rxResource({
    params: () => (this.canPickMember() ? this.form().beneficiaryId : null),
    stream: ({ params }) => (params ? this.membersApi.list(params) : of([])),
  });
  /** Active members, orphans first; a held member no longer active stays listed (the server then decides). */
  protected readonly memberOptions = computed<readonly FieldOption[]>(() => {
    const rows = (this.members.hasValue() ? this.members.value() : []).filter((m) => m.status === 'Active').sort((a, b) => Number(b.isOrphan) - Number(a.isOrphan));
    const options = rows.map((m) => ({ value: m.id, label: `${m.fullNameAr} (${m.relationAr})${m.isOrphan ? ' — يتيم' : ''}` }));
    const f = this.form();
    if (f.memberId && !options.some((o) => o.value === f.memberId)) options.unshift({ value: f.memberId, label: f.memberLabel ?? '—' });
    return options;
  });

  protected pickMember(id: string | null): void {
    const label = id ? (this.memberOptions().find((o) => o.value === id)?.label ?? null) : null;
    this.form.update((f) => ({ ...f, memberId: id, memberLabel: label }));
  }

  constructor() {
    this.fundScope.ensureLoaded();
    effect(() => {
      const initial = this.initial();
      untracked(() => {
        this.form.set({ ...initial });
        this.localError.set(null);
      });
    });
    // No fund picked yet (a create before the header scope loaded): the header's fund, else the General fund.
    effect(() => {
      const options = this.fundOptions();
      untracked(() => {
        if (this.form().fundId || options.length === 0) return;
        const general = this.fundScope.funds().find((f) => f.kind === 'General' && f.isActive)?.id;
        const selected = this.fundScope.selectedFundId();
        this.set('fundId', (selected && options.some((o) => o.value === selected) ? selected : null) ?? general ?? options[0].value);
      });
    });
  }

  protected readonly fundOptions = computed<readonly FieldOption[]>(() =>
    this.fundScope
      .funds()
      .filter((f) => f.isActive || f.id === this.form().fundId)
      .map((f) => ({ value: f.id, label: f.nameAr })),
  );

  /** Income categories of the chosen fund (`/lookups/categories?direction=Income&fundId`); empty = the server's «كفالات». */
  private readonly categories = httpResource<readonly CategoryLookupItem[]>(() => {
    const fundId = this.form().fundId;
    const params: Record<string, string> = { direction: 'Income' };
    if (fundId) params['fundId'] = fundId;
    return { url: '/api/finance/lookups/categories', params };
  });
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => {
    const rows = (safeValue(this.categories) ?? []).map((c) => ({ value: c.id, label: c.nameAr }));
    const current = this.form().categoryId;
    if (current && !rows.some((r) => r.value === current)) rows.unshift({ value: current, label: this.initial().categoryId === current ? 'البند الحالي' : '—' });
    return [{ value: '', label: 'الافتراضي (كفالات)' }, ...rows];
  });

  protected set<K extends keyof SponsorshipFormValue>(key: K, value: SponsorshipFormValue[K]): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  /** The chosen sponsor's name: the loaded one for the initial id (edit), else `ReferenceStore.suppliers()` (the lookup's
   * `ids` mode for a caller without `Suppliers.View`, resolved on pick). */
  protected readonly sponsorLabel = computed(() => {
    const f = this.form();
    if (!f.sponsorId) return null;
    if (f.sponsorLabel) return f.sponsorLabel;
    return this.referenceStore.suppliers().get(f.sponsorId)?.nameAr ?? 'جارٍ التحميل…';
  });

  protected pickSponsor(id: string | null): void {
    this.form.update((f) => ({ ...f, sponsorId: id, sponsorLabel: null }));
    if (id) this.referenceStore.resolveSuppliers([id]);
  }

  protected pickBeneficiary(row: { readonly id: string; readonly fullNameAr: string } | null): void {
    // A new family clears the member: the member belongs to the family chosen before.
    this.form.update((f) =>
      f.beneficiaryId === (row?.id ?? null) ? f : { ...f, beneficiaryId: row?.id ?? null, beneficiaryLabel: row?.fullNameAr ?? null, memberId: null, memberLabel: null },
    );
  }

  protected pickFund(fundId: string): void {
    this.form.update((f) => ({ ...f, fundId, categoryId: '' }));
  }

  protected submit(): void {
    const f = this.form();
    const error = validate(f);
    this.localError.set(error);
    if (error || !f.sponsorId || !f.beneficiaryId || f.amount === null) return;
    const custom = f.preset === 'Custom';
    this.submitted.emit({
      sponsorSupplierId: f.sponsorId,
      beneficiaryId: f.beneficiaryId,
      fundId: f.fundId || null,
      categoryId: f.categoryId || null,
      amount: f.amount,
      preset: f.preset,
      intervalUnit: custom ? f.intervalUnit : null,
      intervalCount: custom ? f.intervalCount : null,
      startDate: f.startDate,
      endDate: f.endDate || null,
      purpose: f.purpose.trim() || null,
      notes: f.notes.trim() || null,
      memberId: f.memberId,
    });
  }
}

function validate(f: SponsorshipFormValue): string | null {
  if (!f.sponsorId || !f.beneficiaryId) return 'اختر الكافل والأسرة.';
  if (!isMoney(f.amount, false)) return 'المبلغ لكل فترة أكبر من صفر، بمنزلتين عشريتين على الأكثر.';
  if (f.amount > MAX_AMOUNT) return 'المبلغ لكل فترة لا يتجاوز 100,000,000.';
  if (f.preset === 'Custom') {
    const n = f.intervalCount;
    if (n === null || !Number.isInteger(n) || n < 1 || n > 366) return 'الدورة المخصصة تحتاج عددًا صحيحًا بين 1 و366 ووحدة.';
  }
  if (!f.startDate) return 'تاريخ البداية مطلوب.';
  if (f.endDate && f.endDate < f.startDate) return 'تاريخ النهاية يجب أن يكون في تاريخ البداية أو بعده.';
  if (f.purpose.trim().length > 500) return 'الغرض لا يتجاوز 500 حرف.';
  if (f.notes.trim().length > 1000) return 'الملاحظات لا تتجاوز 1000 حرف.';
  return null;
}
