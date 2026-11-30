import { Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, formatInstantCairo, formatMonth } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { FinancePermissions } from '@core/permissions/permissions';
import type { FinanceBeneficiaryLookupItem } from '@data/finance/models/finance-lookup.model';
import type {
  ProgramDetail,
  ProgramEnrollment,
  ProgramEvent,
  ProgramItemLookup,
  ProgramSponsor,
  ProgramWarehouseLookup,
} from '@data/finance/models/program.model';
import { ProgramsApiService } from '@data/finance/programs-api.service';
import { FundScopeStore } from '@data/reference/fund-scope.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { AmsButton } from '@ui/button/button';
import { AmsDrawer, DrawerTab } from '@ui/drawer/drawer';
import { AmsEntityPicker, EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPill } from '@ui/pill/pill';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { NOT_IN_SCOPE, financeErrorMessage, safeValue } from '../shared/finance-errors';
import { FinanceBeneficiaryPicker } from '../sponsorships/finance-beneficiary-picker';
import { ProgramDue } from './program-due';
import { ProgramEntries } from './program-entries';
import { ProgramFunding } from './program-funding';
import { ProgramInsights } from './program-insights';
import { ProgramOrders } from './program-orders';
import { ProgramStatement } from './program-statement';
import { currentMonthIso, monthField, monthIso } from '../sponsorships/month/spm-shared';
import { commitmentPill, enrollmentPill, programKindText, programPill } from './program-shared';

const KIND_OPTIONS: readonly FieldOption[] = [
  { value: 'Fixed', label: 'مبلغ ثابت كل شهر' },
  { value: 'PerBeneficiary', label: 'مبلغ لكل مستفيد حسب نصيبه' },
];

const SETTLEMENT_OPTIONS: readonly FieldOption[] = [
  { value: 'ToPool', label: 'نصيبه يعود إلى رصيد البرنامج' },
  { value: 'ReduceSponsor', label: 'يقل ما يدفعه الكافل بقدر نصيبه' },
];

const ENROLLMENT_FILTERS: readonly FieldOption[] = [
  { value: '', label: 'كل الحالات' },
  { value: 'Active', label: 'نشط' },
  { value: 'Waiting', label: 'في الانتظار' },
  { value: 'Paused', label: 'موقوف' },
  { value: 'Exited', label: 'خرج' },
];

type Tab = 'info' | 'insights' | 'sponsors' | 'enrollments' | 'entries' | 'due' | 'orders' | 'funding' | 'history';

/**
 * SE-1: one program. «البرنامج» (details, edit, plan / activate / close, the fund while unlocked, the goods list);
 * «الكفلاء» (commitments: add, amend, pause, resume, end - `Programs.Manage`); «المستفيدون» (enroll, activate a waiting
 * family, pause, resume, exit with a settlement, shares - `Programs.Enroll`); «السجل». A commitment or enrollment that
 * belongs to a monthly sponsorship is shown read-only (it changes only from the sponsorship). SE-2: «بنود الدعم»
 * (`ProgramEntries`), «المستحقات» (`ProgramDue`), «أوامر الصرف» (`ProgramOrders`) and «التمويل» (`ProgramFunding`). A 404 reads
 * «غير موجود أو خارج صناديقك». SE-4: «اللوحة» (`ProgramInsights`: dashboard, forecast, WhatsApp reminders) and «كشف حساب» per
 * commitment on «الكفلاء» (`ProgramStatement`).
 */
@Component({
  selector: 'app-program-drawer',
  imports: [AmsButton, AmsDrawer, AmsEntityPicker, AmsField, AmsPill, AmsSupplierLookupPicker, FinanceBeneficiaryPicker, ProgramDue, ProgramEntries, ProgramFunding, ProgramInsights, ProgramOrders, ProgramStatement],
  templateUrl: './program-drawer.html',
  styleUrl: '../shared/finance.scss',
})
export class ProgramDrawer {
  private readonly api = inject(ProgramsApiService);
  private readonly errorDisplay = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly fundScope = inject(FundScopeStore);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  protected readonly money = money;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatMonth = formatMonth;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly monthField = monthField;
  protected readonly programPill = programPill;
  protected readonly commitmentPill = commitmentPill;
  protected readonly enrollmentPill = enrollmentPill;
  protected readonly programKindText = programKindText;
  protected readonly kindOptions = KIND_OPTIONS;
  protected readonly settlementOptions = SETTLEMENT_OPTIONS;
  protected readonly enrollmentFilters = ENROLLMENT_FILTERS;
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;

  readonly programId = input<string | null>(null);
  readonly closed = output<void>();
  readonly changed = output<void>();

  protected readonly canManage = computed(() => this.permissions.has(FinancePermissions.Programs.Manage));
  protected readonly canEnroll = computed(() => this.permissions.has(FinancePermissions.Programs.Enroll));
  protected readonly tabs: readonly DrawerTab[] = [
    { id: 'info', label: 'البرنامج' },
    { id: 'insights', label: 'اللوحة' },
    { id: 'sponsors', label: 'الكفلاء' },
    { id: 'enrollments', label: 'المستفيدون' },
    { id: 'entries', label: 'بنود الدعم' },
    { id: 'due', label: 'المستحقات' },
    { id: 'orders', label: 'أوامر الصرف' },
    { id: 'funding', label: 'التمويل' },
    { id: 'history', label: 'السجل' },
  ];
  protected readonly activeTabId = signal<string>('info');
  /** SE-4: the commitment whose statement is open on «الكفلاء». */
  protected readonly statementFor = signal<string | null>(null);
  /** SE-3: the order just prepared from «المستحقات», opened first on «أوامر الصرف». */
  protected readonly openOrderId = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  private tabUrl(tab: Tab, path: string): string | undefined {
    const id = this.programId();
    return id && this.activeTabId() === tab ? `/api/finance/programs/${id}${path}` : undefined;
  }

  protected readonly detail = safeHttpResource<ProgramDetail>(() => {
    const id = this.programId();
    return id ? `/api/finance/programs/${id}` : undefined;
  });
  protected readonly detailError = computed(() => {
    const error = this.detail.error();
    return error ? financeErrorMessage(error, this.errorDisplay) : null;
  });
  protected readonly title = computed(() => {
    const d = safeValue(this.detail);
    return d ? `${d.number} — ${d.nameAr}` : this.detail.error() ? NOT_IN_SCOPE : '';
  });
  protected readonly isClosed = computed(() => safeValue(this.detail)?.status === 'Closed');

  protected readonly sponsors = safeHttpResource<readonly ProgramSponsor[]>(() => this.tabUrl('sponsors', '/sponsors') ?? this.sharesSponsorsUrl());
  protected readonly sponsorRows = computed(() => safeValue(this.sponsors) ?? []);
  protected readonly enrollmentStatus = signal('');
  protected readonly enrollments = safeHttpResource<readonly ProgramEnrollment[]>(() => {
    const url = this.tabUrl('enrollments', '/enrollments') ?? this.tabUrl('entries', '/enrollments') ?? this.tabUrl('orders', '/enrollments');
    if (!url) return undefined;
    const status = this.enrollmentStatus();
    return status ? { url, params: { status } } : { url };
  });
  protected readonly enrollmentRows = computed(() => safeValue(this.enrollments) ?? []);
  protected readonly history = safeHttpResource<readonly ProgramEvent[]>(() => this.tabUrl('history', '/history'));
  protected readonly historyRows = computed(() => safeValue(this.history) ?? []);

  /** The shares editor (enrollments tab) needs the commitments too. */
  private sharesSponsorsUrl(): string | undefined {
    const id = this.programId();
    return id && this.activeTabId() === 'enrollments' ? `/api/finance/programs/${id}/sponsors` : undefined;
  }

  constructor() {
    effect(() => {
      this.programId();
      untracked(() => {
        this.activeTabId.set('info');
        this.openOrderId.set(null);
        this.statementFor.set(null);
        this.error.set(null);
        this.editing.set(false);
        this.closing.set(false);
        this.sponsorForm.set(null);
        this.enrollOpen.set(false);
        this.exitFor.set(null);
        this.sharesFor.set(null);
        this.enrollmentStatus.set('');
      });
    });
    effect(() => {
      this.activeTabId();
      untracked(() => this.error.set(null));
    });
  }

  /** SE-3: an order was prepared from «المستحقات» - open it on «أوامر الصرف». */
  protected showOrder(orderId: string): void {
    this.openOrderId.set(orderId);
    this.activeTabId.set('orders');
  }

  // ─── info ─────────────────────────────────────────────────────────────────────────────────
  protected readonly editing = signal(false);
  protected readonly form = signal({
    nameAr: '',
    description: '',
    startDate: '',
    endDate: '',
    supportsCash: true,
    supportsGoods: false,
    targetFamilies: null as number | null,
    monthlyBudget: null as number | null,
    notes: '',
  });
  protected readonly fundOptions = computed<readonly FieldOption[]>(() => this.fundScope.funds().map((f) => ({ value: f.id, label: f.nameAr })));

  protected startEdit(): void {
    const d = safeValue(this.detail);
    if (!d) return;
    this.form.set({
      nameAr: d.nameAr,
      description: d.description ?? '',
      startDate: d.startDate,
      endDate: d.endDate ?? '',
      supportsCash: d.supportsCash,
      supportsGoods: d.supportsGoods,
      targetFamilies: d.targetFamilies,
      monthlyBudget: d.monthlyBudget,
      notes: d.notes ?? '',
    });
    this.fundScope.ensureLoaded();
    this.error.set(null);
    this.editing.set(true);
  }

  protected setForm<K extends keyof ReturnType<typeof this.form>>(key: K, value: ReturnType<typeof this.form>[K]): void {
    this.form.update((f) => ({ ...f, [key]: value }));
  }

  protected toNumber(value: unknown): number | null {
    if (value === null || value === undefined || value === '') return null;
    const n = Number(value);
    return Number.isNaN(n) ? null : n;
  }

  protected async save(): Promise<void> {
    const d = safeValue(this.detail);
    const f = this.form();
    if (!d) return;
    if (!f.nameAr.trim() || !f.startDate) {
      this.error.set('الاسم وتاريخ البدء مطلوبان.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(
        this.api.update(d.id, {
          nameAr: f.nameAr.trim(),
          description: f.description.trim() || null,
          startDate: f.startDate,
          endDate: f.endDate || null,
          supportsCash: f.supportsCash,
          supportsGoods: f.supportsGoods,
          allowsCashSubstitution: d.allowsCashSubstitution,
          leadTimeDays: d.leadTimeDays,
          targetFamilies: f.targetFamilies,
          monthlyBudget: f.monthlyBudget,
          eligibleCaseTypeIds: d.eligibleCaseTypeIds,
          eligiblePriorityIds: d.eligiblePriorityIds,
          maxMonthlyIncome: d.maxMonthlyIncome,
          notes: f.notes.trim() || null,
        }),
      );
      this.toast.show('حُفظ البرنامج.', 'success');
      this.editing.set(false);
    });
  }

  protected async changeFund(fundId: string | null): Promise<void> {
    const d = safeValue(this.detail);
    if (!d || !fundId || fundId === d.fundId) return;
    await this.run(async () => {
      await firstValueFrom(this.api.changeFund(d.id, fundId));
      this.toast.show('نُقل البرنامج إلى الصندوق.', 'success');
    });
  }

  protected readonly closing = signal(false);
  protected readonly closeReason = signal('');

  protected async transition(action: 'plan' | 'activate' | 'close'): Promise<void> {
    const d = safeValue(this.detail);
    if (!d) return;
    if (action === 'close' && this.closeReason().trim().length < 3) {
      this.error.set('اكتب سبب الإغلاق.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.transition(d.id, action, action === 'close' ? this.closeReason().trim() : null));
      this.toast.show(action === 'plan' ? 'البرنامج مخطط.' : action === 'activate' ? 'فُعّل البرنامج.' : 'أُغلق البرنامج.', 'success');
      this.closing.set(false);
      this.closeReason.set('');
    });
  }

  // goods list
  protected readonly itemOptions = signal<readonly EntityPickerOption[]>([]);
  protected readonly itemLoading = signal(false);
  protected readonly newItemId = signal<string | null>(null);
  protected readonly newItemLabel = signal<string | null>(null);
  protected readonly newWarehouseId = signal<string | null>(null);
  protected readonly newPrice = signal<number | null>(null);
  private readonly warehouseList = signal<readonly ProgramWarehouseLookup[] | null>(null);
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => (this.warehouseList() ?? []).map((w) => ({ value: w.id, label: w.nameAr })));
  private itemRequest = 0;
  private itemRows: readonly ProgramItemLookup[] = [];

  protected async searchItems(query: string): Promise<void> {
    if (this.warehouseList() === null) {
      firstValueFrom(this.api.warehouses())
        .then((rows) => this.warehouseList.set(rows))
        .catch(() => this.warehouseList.set([]));
    }
    const no = ++this.itemRequest;
    this.itemLoading.set(true);
    try {
      const rows = await firstValueFrom(this.api.items({ search: query }));
      if (no !== this.itemRequest) return;
      this.itemRows = rows;
      this.itemOptions.set(rows.map((r) => ({ id: r.id, label: r.sku ? `${r.nameAr} — ${r.sku}` : r.nameAr, disabled: !r.isActive })));
    } catch {
      if (no === this.itemRequest) this.itemOptions.set([]);
    } finally {
      if (no === this.itemRequest) this.itemLoading.set(false);
    }
  }

  protected pickItem(id: string | null): void {
    this.newItemId.set(id);
    this.newItemLabel.set(id ? (this.itemRows.find((r) => r.id === id)?.nameAr ?? null) : null);
  }

  protected async addItem(): Promise<void> {
    const d = safeValue(this.detail);
    const itemId = this.newItemId();
    const warehouseId = this.newWarehouseId();
    if (!d || !itemId || !warehouseId) {
      this.error.set('اختر الصنف والمخزن.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.addItem(d.id, itemId, warehouseId, this.newPrice()));
      this.toast.show('أُضيف الصنف.', 'success');
      this.newItemId.set(null);
      this.newItemLabel.set(null);
      this.newPrice.set(null);
    });
  }

  protected async removeItem(rowId: string): Promise<void> {
    const d = safeValue(this.detail);
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.removeItem(d.id, rowId));
      this.toast.show('أُزيل الصنف.', 'success');
    });
  }

  // ─── sponsors ─────────────────────────────────────────────────────────────────────────────
  /** `null` = closed; `id: null` = a new commitment, else the commitment being amended. */
  protected readonly sponsorForm = signal<{
    readonly id: string | null;
    readonly sponsorId: string | null;
    readonly kind: string;
    readonly amount: number | null;
    readonly startMonth: string | null;
    readonly endMonth: string | null;
    readonly earmarked: boolean;
    readonly notes: string;
  } | null>(null);
  protected readonly sponsorLabel = computed(() => {
    const id = this.sponsorForm()?.sponsorId;
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? null) : null;
  });

  protected newSponsor(): void {
    this.error.set(null);
    this.sponsorForm.set({ id: null, sponsorId: null, kind: 'Fixed', amount: null, startMonth: currentMonthIso(), endMonth: null, earmarked: false, notes: '' });
  }

  protected amendSponsor(s: ProgramSponsor): void {
    this.error.set(null);
    this.sponsorForm.set({ id: s.id, sponsorId: s.sponsorSupplierId, kind: s.kind, amount: s.monthlyAmount, startMonth: s.startMonth, endMonth: s.endMonth, earmarked: s.isEarmarked, notes: s.notes ?? '' });
  }

  protected setSponsorForm(patch: Partial<NonNullable<ReturnType<typeof this.sponsorForm>>>): void {
    this.sponsorForm.update((f) => (f ? { ...f, ...patch } : f));
  }

  protected setSponsorMonth(key: 'startMonth' | 'endMonth', value: string | null): void {
    this.setSponsorForm({ [key]: monthIso(value) });
  }

  protected async saveSponsor(): Promise<void> {
    const d = safeValue(this.detail);
    const f = this.sponsorForm();
    if (!d || !f) return;
    if (!f.sponsorId || !f.amount || f.amount <= 0 || !f.startMonth) {
      this.error.set('اختر الكافل واكتب المبلغ الشهري وشهر البدء.');
      return;
    }
    const body = { monthlyAmount: f.amount, startMonth: f.startMonth, endMonth: f.endMonth, isEarmarked: f.earmarked, notes: f.notes.trim() || null };
    await this.run(async () => {
      if (f.id) {
        await firstValueFrom(this.api.amendSponsor(d.id, f.id, body));
        this.toast.show('عُدّل الالتزام.', 'success');
      } else {
        await firstValueFrom(this.api.addSponsor(d.id, { ...body, sponsorSupplierId: f.sponsorId!, kind: f.kind }));
        this.toast.show('أُضيف الكافل.', 'success');
      }
      this.sponsorForm.set(null);
      this.sponsors.reload();
    });
  }

  protected readonly endMonthFor = signal<string | null>(null);
  protected readonly endMonthValue = signal<string | null>(null);

  protected async sponsorAction(s: ProgramSponsor, action: 'pause' | 'resume' | 'end'): Promise<void> {
    const d = safeValue(this.detail);
    if (!d) return;
    if (action === 'end' && this.endMonthFor() !== s.id) {
      this.endMonthFor.set(s.id);
      this.endMonthValue.set(currentMonthIso());
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.sponsorAction(d.id, s.id, action, action === 'end' ? this.endMonthValue() : null));
      this.toast.show(action === 'pause' ? 'أُوقف الالتزام.' : action === 'resume' ? 'استُؤنف الالتزام.' : 'انتهى الالتزام.', 'success');
      this.endMonthFor.set(null);
      this.sponsors.reload();
    });
  }

  // ─── enrollments ──────────────────────────────────────────────────────────────────────────
  protected readonly enrollOpen = signal(false);
  protected readonly enrollFamily = signal<FinanceBeneficiaryLookupItem | null>(null);
  protected readonly enrollWaiting = signal(false);
  protected readonly enrollNotes = signal('');

  protected openEnroll(): void {
    this.error.set(null);
    this.enrollFamily.set(null);
    this.enrollWaiting.set(false);
    this.enrollNotes.set('');
    this.enrollOpen.set(true);
  }

  protected async enroll(): Promise<void> {
    const d = safeValue(this.detail);
    const family = this.enrollFamily();
    if (!d || !family) {
      this.error.set('اختر المستفيد.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.enroll(d.id, { familyId: family.id, beneficiaryId: null, needLineId: null, waiting: this.enrollWaiting(), notes: this.enrollNotes().trim() || null, shares: null }));
      this.toast.show(this.enrollWaiting() ? 'أُضيف إلى قائمة الانتظار.' : 'سُجّل المستفيد في البرنامج.', 'success');
      this.enrollOpen.set(false);
      this.enrollments.reload();
    });
  }

  protected async enrollmentAction(e: ProgramEnrollment, action: 'activate' | 'pause' | 'resume'): Promise<void> {
    const d = safeValue(this.detail);
    if (!d) return;
    await this.run(async () => {
      await firstValueFrom(this.api.enrollmentAction(d.id, e.id, action));
      this.toast.show(action === 'activate' ? 'فُعّل التسجيل.' : action === 'pause' ? 'أُوقف التسجيل.' : 'استُؤنف التسجيل.', 'success');
      this.enrollments.reload();
    });
  }

  protected readonly exitFor = signal<string | null>(null);
  protected readonly exitReason = signal('');
  protected readonly exitSettlement = signal<'ToPool' | 'ReduceSponsor'>('ToPool');

  protected openExit(e: ProgramEnrollment): void {
    this.error.set(null);
    this.exitReason.set('');
    this.exitSettlement.set('ToPool');
    this.exitFor.set(e.id);
  }

  protected async exit(e: ProgramEnrollment): Promise<void> {
    const d = safeValue(this.detail);
    if (!d) return;
    if (this.exitReason().trim().length < 3) {
      this.error.set('اكتب سبب الخروج.');
      return;
    }
    await this.run(async () => {
      await firstValueFrom(this.api.exit(d.id, e.id, this.exitReason().trim(), this.exitSettlement()));
      this.toast.show('خرج المستفيد من البرنامج.', 'success');
      this.exitFor.set(null);
      this.enrollments.reload();
    });
  }

  /** Shares editor: commitment id → percent text. */
  protected readonly sharesFor = signal<string | null>(null);
  protected readonly shareValues = signal<Readonly<Record<string, number | null>>>({});
  protected readonly shareSponsors = computed(() => this.sponsorRows().filter((s) => s.status !== 'Ended' && !s.sponsorshipId));
  protected readonly shareTotal = computed(() => Object.values(this.shareValues()).reduce<number>((sum, v) => sum + (v ?? 0), 0));

  protected openShares(e: ProgramEnrollment): void {
    const values: Record<string, number | null> = {};
    for (const s of e.shares) values[s.programSponsorId] = s.percent;
    this.shareValues.set(values);
    this.error.set(null);
    this.sharesFor.set(e.id);
  }

  protected setShare(sponsorId: string, value: unknown): void {
    this.shareValues.update((v) => ({ ...v, [sponsorId]: this.toNumber(value) }));
  }

  protected async saveShares(e: ProgramEnrollment): Promise<void> {
    const d = safeValue(this.detail);
    if (!d) return;
    if (this.shareTotal() > 100) {
      this.error.set('مجموع الأنصبة لا يتجاوز 100٪.');
      return;
    }
    const shares = Object.entries(this.shareValues())
      .filter(([, p]) => p !== null && p > 0)
      .map(([programSponsorId, percent]) => ({ programSponsorId, percent: percent! }));
    await this.run(async () => {
      await firstValueFrom(this.api.setShares(d.id, e.id, shares));
      this.toast.show('حُفظت الأنصبة.', 'success');
      this.sharesFor.set(null);
      this.enrollments.reload();
      this.sponsors.reload();
    });
  }

  protected sharesText(e: ProgramEnrollment): string {
    return e.shares.length === 0 ? '—' : e.shares.map((s) => `${s.sponsorNameAr} ${number(s.percent)}٪`).join('، ');
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.error.set(null);
    try {
      await action();
      this.detail.reload();
      if (this.activeTabId() === 'history') this.history.reload();
      this.changed.emit();
    } catch (error: unknown) {
      this.error.set(financeErrorMessage(error, this.errorDisplay));
    } finally {
      this.busy.set(false);
    }
  }

  protected enrollmentDate(e: ProgramEnrollment): string {
    return formatDateOnly(e.exitedOn ?? e.joinedOn ?? e.waitingSince);
  }
}
