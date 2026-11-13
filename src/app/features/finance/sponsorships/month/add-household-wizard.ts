import { Component, computed, effect, inject, input, model, output, signal, untracked, viewChild } from '@angular/core';
import { firstValueFrom, of } from 'rxjs';
import { money } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import type { NeedCategoryNode } from '@data/beneficiaries/models/need.model';
import { SponsorshipNeedsApiService } from '@data/beneficiaries/sponsorship-needs-api.service';
import { FinanceLookupsApiService } from '@data/finance/finance-lookups-api.service';
import type { FinanceBeneficiaryLookupItem } from '@data/finance/models/finance-lookup.model';
import type { CreatedSponsorship, FamilySponsorshipLine } from '@data/finance/models/sponsor-month.model';
import { SponsorMonthApiService } from '@data/finance/sponsor-month-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { formatMonth } from '@util/date';
import { isMoney } from '@util/money';
import { needLineStatusLabel, needLineStatusVariant } from '@util/sponsorship-month';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFormWizard, AmsWizardStep, WizardErrorTarget, WizardErrors, WizardStep } from '@ui/form-wizard/form-wizard';
import { AmsPill } from '@ui/pill/pill';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { MSG, currentMonthIso, monthField, monthIso, problemOf, round2 } from './spm-shared';
import { safeRxResource } from '@util/safe-resource';
import { AmsRovingRadio } from '@ui/roving/roving-radio';

/** What a host presets (`?addHousehold=1&sponsorId=&familyId=&needLineId=`, a sponsor card, the details dialog). */
export interface AddHouseholdPreset {
  readonly sponsorId?: string | null;
  readonly familyId?: string | null;
  readonly needLineId?: string | null;
}

/** «بدون بند» / a line id / the inline new line. */
const NO_LINE = '__none__';
const NEW_LINE = '__new__';
type AmountOption = 'uncovered' | 'need' | 'other';

interface NewLine {
  readonly categoryId: string;
  readonly categoryNameAr: string;
  readonly beneficiaryId: string | null;
  readonly beneficiaryNameAr: string | null;
  readonly monthlyAmount: number;
  readonly priority: 'Normal' | 'Urgent';
}

const STEPS: readonly WizardStep[] = [
  { key: 'who', title: 'الكافل والمستفيد' },
  { key: 'line', title: 'البند والمبلغ' },
  { key: 'review', title: 'المراجعة', review: true },
];

/** M7: every server code → its step and field. */
const ERROR_MAP: Readonly<Record<string, WizardErrorTarget>> = {
  'Sponsorship.SponsorNotDonor': { step: 'who', field: 'sponsor' },
  'Sponsorship.SponsorInactive': { step: 'who', field: 'sponsor' },
  'Sponsorship.SponsorNotFound': { step: 'who', field: 'sponsor' },
  'Sponsorship.BeneficiaryInactive': { step: 'who', field: 'household' },
  'Finance.BeneficiaryInactive': { step: 'who', field: 'household' },
  'Finance.BeneficiaryNotFound': { step: 'who', field: 'household' },
  'Sponsorship.NeedNotInFamily': { step: 'line', field: 'line' },
  'Sponsorship.NeedNotSponsorable': { step: 'line', field: 'line' },
  'Sponsorship.NeedClosed': { step: 'line', field: 'line' },
  'Need.NotSponsorable': { step: 'line', field: 'line' },
  'Sponsorship.MemberNotInFamily': { step: 'line', field: 'person' },
  'Sponsorship.MemberInactive': { step: 'line', field: 'person' },
  'Sponsorship.MonthBeforeStart': { step: 'line', field: 'startMonth' },
  'Finance.FundInactive': { step: 'line', field: 'fund' },
  sponsorSupplierId: { step: 'who', field: 'sponsor' },
  familyId: { step: 'who', field: 'household' },
  monthlyAmount: { step: 'line', field: 'amount' },
  startMonth: { step: 'line', field: 'startMonth' },
  endMonth: { step: 'line', field: 'endMonth' },
  fundId: { step: 'line', field: 'fund' },
  notes: { step: 'line', field: 'notes' },
  beneficiaryId: { step: 'line', field: 'person' },
  needLineId: { step: 'line', field: 'line' },
  categoryId: { step: 'line', field: 'line' },
};

/**
 * SPM (UI spec §5, plan §3.2) «إضافة مستفيد لكافل» (M6, 3 steps): sponsor + household → line and amount → review. The
 * optional inline new line («+ إضافة بند كفالة جديد», `Inventory.Beneficiaries.Update` only - M6) is created with
 * `POST /api/families/{id}/sponsorship-needs` BEFORE the sponsorship (D-9a): its line id is kept, so a retry after a
 * refused sponsorship never adds it twice. Opens on step 2 when sponsor and household are preset.
 */
@Component({
  selector: 'app-add-household-wizard',
  imports: [AmsRovingRadio, AmsButton, AmsField, AmsFormWizard, AmsWizardStep, AmsPill, AmsSupplierLookupPicker],
  templateUrl: './add-household-wizard.html',
  styleUrl: './spm-forms.scss',
})
export class AddHouseholdWizard {
  private readonly api = inject(SponsorMonthApiService);
  private readonly needsApi = inject(SponsorshipNeedsApiService);
  private readonly treeApi = inject(NeedsApiService);
  private readonly lookups = inject(FinanceLookupsApiService);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly fundScope = inject(FundScopeStore);
  private readonly permissions = inject(PermissionService);
  private readonly toast = inject(ToastBus);
  protected readonly money = money;
  protected readonly monthField = monthField;
  protected readonly formatMonth = formatMonth;
  protected readonly statusLabel = needLineStatusLabel;
  protected readonly statusVariant = needLineStatusVariant;
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;
  protected readonly steps = STEPS;
  protected readonly errorMap = ERROR_MAP;
  protected readonly NO_LINE = NO_LINE;
  protected readonly NEW_LINE = NEW_LINE;
  protected readonly priorityOptions: readonly FieldOption[] = [
    { value: 'Normal', label: 'عادي' },
    { value: 'Urgent', label: 'عاجل' },
  ];

  readonly open = model(false);
  readonly preset = input<AddHouseholdPreset | null>(null);
  /** The Finance list's «كفالة جديدة» (plan §4.3): the same form plus إلى شهر, الصندوق, الفئة and ملاحظات. */
  readonly full = input(false);
  readonly title = input('إضافة مستفيد لكافل');
  readonly saved = output<CreatedSponsorship>();
  readonly closed = output<void>();

  protected readonly wizard = viewChild(AmsFormWizard);
  protected readonly step = signal(0);
  protected readonly busy = signal(false);

  // ─── step 1 ──────────────────────────────────────────────────────────────────────────────
  protected readonly sponsorId = signal<string | null>(null);
  protected readonly family = signal<{ readonly id: string; readonly nameAr: string; readonly number: string } | null>(null);
  protected readonly searchText = signal('');
  protected readonly results = signal<readonly FinanceBeneficiaryLookupItem[]>([]);
  protected readonly counts = signal<Readonly<Record<string, number>>>({});
  protected readonly searching = signal(false);
  private searchSeq = 0;
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  // ─── step 2 ──────────────────────────────────────────────────────────────────────────────
  protected readonly lineChoice = signal<string | null>(null);
  protected readonly amountOption = signal<AmountOption>('other');
  protected readonly otherAmount = signal<number | null>(null);
  protected readonly personId = signal<string | null>(null);
  protected readonly startMonth = signal<string | null>(null);
  protected readonly newLine = signal<NewLine | null>(null);
  /** D-9a: the line already created on the server for `newLine` (a retry reuses it). */
  protected readonly createdLineId = signal<string | null>(null);
  protected readonly addingLine = signal(false);
  protected readonly draftLine = signal<{ categoryId: string; beneficiaryId: string | null; amount: number | null; priority: 'Normal' | 'Urgent' }>({
    categoryId: '',
    beneficiaryId: null,
    amount: null,
    priority: 'Normal',
  });
  protected readonly draftErrors = signal<Record<string, string>>({});

  protected readonly endMonth = signal<string | null>(null);
  protected readonly fundId = signal('');
  protected readonly categoryId = signal('');
  protected readonly notes = signal('');
  protected readonly canReadFunds = computed(() => this.fundScope.canRead());
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => this.fundScope.funds().filter((f) => f.isActive).map((f) => ({ value: f.id, label: f.nameAr })));
  private readonly categories = safeRxResource({
    params: () => (this.open() && this.full() ? { fundId: this.fundId() || null } : null),
    stream: ({ params }) => (params ? this.lookups.categories({ direction: 'Income', fundId: params.fundId }) : of([])),
  });
  protected readonly categoryChoices = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'الافتراضي (كفالات)' },
    ...(this.categories.hasValue() ? this.categories.value() : []).map((c) => ({ value: c.id, label: c.nameAr })),
  ]);

  // ─── step 3 ──────────────────────────────────────────────────────────────────────────────
  protected readonly markSponsored = signal(true);

  protected readonly canAddLine = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.Update));

  private readonly lines = safeRxResource({
    params: () => (this.open() ? (this.family()?.id ?? null) : null),
    stream: ({ params }) => (params ? this.api.familyLines(params) : of([] as readonly FamilySponsorshipLine[])),
  });
  /** The household's lines a sponsorship may take (Open / Waiting / «مكفول»). */
  protected readonly openLines = computed(() =>
    (this.lines.hasValue() ? this.lines.value() : []).filter((l) => l.status === 'Open' || l.status === 'Waiting' || l.status === 'InProgress'),
  );
  protected readonly linesLoading = computed(() => this.lines.isLoading());

  private readonly members = safeRxResource({
    params: () => (this.open() ? (this.family()?.id ?? null) : null),
    stream: ({ params }) => (params ? this.lookups.familyMembers(params) : of([])),
  });
  protected readonly memberOptions = computed<readonly FieldOption[]>(() =>
    (this.members.hasValue() ? this.members.value() : []).map((mm) => ({ value: mm.id, label: `${mm.fullNameAr} (${mm.relationAr})` })),
  );
  protected readonly headName = computed(() => (this.members.hasValue() ? this.members.value() : []).find((mm) => mm.relationAr === 'العائل')?.fullNameAr ?? '—');

  /** «نوع الكفالة»: the selectable nodes under the sponsorable roots (`isSponsorable`, plan §4.5). */
  private readonly tree = safeRxResource({
    params: () => (this.open() && this.addingLine() ? true : null),
    stream: ({ params }) => (params ? this.treeApi.pickerTree() : of([] as readonly NeedCategoryNode[])),
  });
  protected readonly categoryOptions = computed<readonly FieldOption[]>(() => {
    const out: FieldOption[] = [];
    const walk = (n: NeedCategoryNode, path: string) => {
      const label = path ? `${path} › ${n.nameAr}` : n.nameAr;
      if (n.isSelectable && n.isActive) out.push({ value: n.id, label });
      for (const c of n.children) walk(c, label);
    };
    for (const root of this.tree.hasValue() ? this.tree.value() : []) if (root.isSponsorable && root.isActive) walk(root, '');
    return out;
  });
  protected readonly treeLoaded = computed(() => this.tree.hasValue());

  protected readonly selectedLine = computed<FamilySponsorshipLine | null>(() => {
    const c = this.lineChoice();
    return c && c !== NO_LINE && c !== NEW_LINE ? (this.openLines().find((l) => l.lineId === c) ?? null) : null;
  });
  /** The need amount of the chosen line (an existing one, or the new one). */
  protected readonly needAmount = computed<number | null>(() => {
    if (this.lineChoice() === NEW_LINE) return this.newLine()?.monthlyAmount ?? null;
    return this.selectedLine()?.needAmount ?? null;
  });
  protected readonly uncovered = computed<number | null>(() => {
    if (this.lineChoice() === NEW_LINE) return this.newLine()?.monthlyAmount ?? null;
    return this.selectedLine()?.uncovered ?? null;
  });
  protected readonly amountOptions = computed(() => {
    const out: { key: AmountOption; label: string; value: number | null }[] = [];
    const need = this.needAmount();
    if (need !== null) {
      const unc = this.uncovered();
      if (unc !== null && unc > 0 && unc !== need) out.push({ key: 'uncovered', label: 'غير المغطّى من الاحتياج', value: unc });
      out.push({ key: 'need', label: 'مبلغ الاحتياج', value: need });
    }
    out.push({ key: 'other', label: 'مبلغ آخر', value: null });
    return out;
  });
  protected readonly amount = computed<number | null>(() => {
    switch (this.amountOption()) {
      case 'uncovered':
        return this.uncovered();
      case 'need':
        return this.needAmount();
      default:
        return this.otherAmount();
    }
  });
  protected readonly lineText = computed(() => {
    const c = this.lineChoice();
    if (c === NO_LINE) return 'بدون بند';
    if (c === NEW_LINE) return this.newLine() ? `${this.newLine()!.categoryNameAr} (جديد)` : '—';
    const l = this.selectedLine();
    return l ? `${l.categoryNameAr} (${money(l.needAmount)})` : '—';
  });
  protected readonly personText = computed(() => {
    const id = this.personId();
    return id ? (this.memberOptions().find((o) => o.value === id)?.label ?? '—') : 'كل الأسرة';
  });
  protected readonly sponsorName = computed(() => {
    const id = this.sponsorId();
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? 'جارٍ التحميل…') : null;
  });
  protected readonly amountDiffers = computed(() => {
    const need = this.needAmount();
    const a = this.amount();
    return need !== null && a !== null && round2(a) !== round2(need);
  });
  protected readonly hasLine = computed(() => !!this.lineChoice() && this.lineChoice() !== NO_LINE);
  protected readonly dirty = computed(() => !!this.sponsorId() || !!this.family());

  constructor() {
    this.fundScope.ensureLoaded();
    effect(() => {
      const isOpen = this.open();
      untracked(() => {
        if (!isOpen) return;
        const p = this.preset();
        this.sponsorId.set(p?.sponsorId ?? null);
        if (p?.sponsorId) this.referenceStore.resolveSuppliers([p.sponsorId]);
        this.family.set(null);
        this.searchText.set('');
        this.results.set([]);
        this.counts.set({});
        this.lineChoice.set(p?.needLineId ?? null);
        this.amountOption.set('other');
        this.otherAmount.set(null);
        this.personId.set(null);
        this.startMonth.set(currentMonthIso());
        this.newLine.set(null);
        this.createdLineId.set(null);
        this.addingLine.set(false);
        this.markSponsored.set(true);
        this.endMonth.set(null);
        this.categoryId.set('');
        this.notes.set('');
        const header = this.fundScope.selectedFundId();
        const general = this.fundScope.funds().find((fd) => fd.kind === 'General' && fd.isActive)?.id ?? '';
        this.fundId.set(header ?? general);
        this.step.set(0);
        if (p?.familyId) void this.loadPresetFamily(p.familyId, !!p.sponsorId);
      });
    });
    // A chosen line: its own amount option default (uncovered when partly covered, the need when not) and its person.
    effect(() => {
      const choice = this.lineChoice();
      const line = this.selectedLine();
      const fresh = this.newLine();
      untracked(() => {
        if (choice === NO_LINE || !choice) {
          this.amountOption.set('other');
          return;
        }
        if (choice === NEW_LINE && fresh) {
          this.amountOption.set('need');
          this.personId.set(fresh.beneficiaryId);
          return;
        }
        if (line) {
          this.amountOption.set(line.covered > 0 && line.uncovered > 0 ? 'uncovered' : line.uncovered <= 0 ? 'other' : 'need');
          this.personId.set(line.beneficiaryId);
        }
      });
    });
  }

  private async loadPresetFamily(familyId: string, toStep2: boolean): Promise<void> {
    const rows = await firstValueFrom(this.lookups.beneficiaries({ ids: [familyId] })).catch(() => [] as readonly FinanceBeneficiaryLookupItem[]);
    const row = rows[0];
    if (!row) return;
    this.family.set({ id: row.id, nameAr: row.fullNameAr, number: row.number });
    if (toStep2) this.step.set(1);
  }

  // ─── step 1: household search ─────────────────────────────────────────────────────────────
  protected typed(text: string): void {
    this.searchText.set(text);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.search(text), 300);
  }

  private async search(text: string): Promise<void> {
    const seq = ++this.searchSeq;
    const term = text.trim();
    if (!term) {
      this.results.set([]);
      return;
    }
    this.searching.set(true);
    try {
      const rows = await firstValueFrom(this.lookups.beneficiaries({ search: term, take: 20 }));
      if (seq !== this.searchSeq) return;
      this.results.set(rows);
      const counts = rows.length ? await firstValueFrom(this.api.waitingCounts(rows.map((r) => r.id))).catch(() => ({})) : {};
      if (seq === this.searchSeq) this.counts.set(counts);
    } catch {
      if (seq === this.searchSeq) this.results.set([]);
    } finally {
      if (seq === this.searchSeq) this.searching.set(false);
    }
  }

  protected pickFamily(row: FinanceBeneficiaryLookupItem): void {
    if (this.family()?.id !== row.id) {
      this.lineChoice.set(null);
      this.newLine.set(null);
      this.createdLineId.set(null);
      this.personId.set(null);
    }
    this.family.set({ id: row.id, nameAr: row.fullNameAr, number: row.number });
  }

  protected pickSponsor(id: string | null): void {
    this.sponsorId.set(id);
    if (id) this.referenceStore.resolveSuppliers([id]);
  }

  // ─── step 2 ──────────────────────────────────────────────────────────────────────────────
  protected pickLine(choice: string): void {
    this.lineChoice.set(choice);
  }

  protected startNewLine(): void {
    this.draftLine.set({ categoryId: '', beneficiaryId: null, amount: null, priority: 'Normal' });
    this.draftErrors.set({});
    this.addingLine.set(true);
  }

  protected setDraft<K extends 'categoryId' | 'beneficiaryId' | 'amount' | 'priority'>(key: K, value: unknown): void {
    this.draftLine.update((d) => ({ ...d, [key]: value }));
    if (this.draftErrors()[key]) this.draftErrors.update((e) => ({ ...e, [key]: '' }));
  }

  protected addDraftLine(): void {
    const d = this.draftLine();
    const e: Record<string, string> = {};
    if (!d.categoryId) e['categoryId'] = MSG.category;
    if (d.amount === null) e['amount'] = MSG.monthly;
    else if (d.amount <= 0) e['amount'] = MSG.positive;
    else if (!isMoney(d.amount)) e['amount'] = MSG.cents;
    this.draftErrors.set(e);
    if (Object.keys(e).length || d.amount === null) return;
    const person = d.beneficiaryId ? (this.memberOptions().find((o) => o.value === d.beneficiaryId)?.label ?? null) : null;
    this.newLine.set({
      categoryId: d.categoryId,
      categoryNameAr: this.categoryOptions().find((o) => o.value === d.categoryId)?.label ?? '—',
      beneficiaryId: d.beneficiaryId,
      beneficiaryNameAr: person,
      monthlyAmount: d.amount,
      priority: d.priority,
    });
    this.createdLineId.set(null);
    this.addingLine.set(false);
    this.lineChoice.set(NEW_LINE);
  }

  protected setOther(v: number | null): void {
    this.otherAmount.set(v);
  }

  // ─── validation and save ─────────────────────────────────────────────────────────────────
  protected readonly validate = (key: string): WizardErrors => {
    const e: Record<string, string> = {};
    if (key === 'who') {
      if (!this.sponsorId()) e['sponsor'] = MSG.sponsor;
      if (!this.family()) e['household'] = MSG.household;
    }
    if (key === 'line') {
      if (!this.lineChoice() || (this.lineChoice() === NEW_LINE && !this.newLine())) e['line'] = MSG.line;
      const a = this.amount();
      if (a === null) e['amount'] = MSG.monthly;
      else if (a <= 0) e['amount'] = MSG.positive;
      else if (!isMoney(a)) e['amount'] = MSG.cents;
      if (!this.startMonth()) e['startMonth'] = MSG.month;
      if (this.full() && this.endMonth() && this.startMonth() && this.endMonth()! < this.startMonth()!) e['endMonth'] = 'إلى شهر لا يسبق من شهر.';
      if (this.full() && this.notes().trim().length > 1000) e['notes'] = 'الملاحظات لا تتجاوز 1000 حرف.';
    }
    return e;
  };

  protected error(field: string): string | null {
    return this.wizard()?.error(field) ?? null;
  }

  protected async save(): Promise<void> {
    const f = this.family();
    const sponsorId = this.sponsorId();
    const amount = this.amount();
    const start = this.startMonth();
    if (!f || !sponsorId || amount === null || !start || this.busy()) return;
    this.busy.set(true);
    try {
      let lineId: string | null = null;
      const choice = this.lineChoice();
      if (choice === NEW_LINE) {
        lineId = this.createdLineId();
        const nl = this.newLine();
        if (!lineId && nl) {
          try {
            const res = await firstValueFrom(
              this.needsApi.add(f.id, { categoryId: nl.categoryId, beneficiaryId: nl.beneficiaryId, monthlyAmount: nl.monthlyAmount, priority: nl.priority }),
            );
            lineId = res.lineId;
            this.createdLineId.set(lineId);
            this.toast.show('تم تسجيل بند الكفالة بحالة «انتظار»', 'success');
          } catch (error: unknown) {
            const p = problemOf(error);
            this.wizard()?.applyServerError(p?.title && ERROR_MAP[p.title] ? p : { ...p, title: 'needLineId' });
            return;
          }
        }
      } else if (choice && choice !== NO_LINE) {
        lineId = choice;
      }
      const created = await firstValueFrom(
        this.api.createMonthly({
          model: 2,
          sponsorSupplierId: sponsorId,
          familyId: f.id,
          beneficiaryId: this.personId(),
          fundId: (this.full() ? this.fundId() : this.fundScope.fundIdParam()) || null,
          categoryId: this.full() ? this.categoryId() || null : null,
          monthlyAmount: round2(amount),
          startMonth: start,
          endMonth: this.full() ? this.endMonth() : null,
          needLineId: lineId,
          markNeedSponsored: !!lineId && this.markSponsored(),
          notes: this.full() ? this.notes().trim() || null : null,
        }),
      );
      this.toast.show(`تمت إضافة ${f.nameAr} إلى ${this.sponsorName() ?? ''} — ${money(amount)} شهريًا`, 'success');
      this.open.set(false);
      this.saved.emit(created);
    } catch (error: unknown) {
      this.wizard()?.applyServerError(problemOf(error));
    } finally {
      this.busy.set(false);
    }
  }

  protected setStart(v: string | null): void {
    this.startMonth.set(monthIso(v));
  }

  protected setEnd(v: string | null): void {
    this.endMonth.set(monthIso(v));
  }
}
