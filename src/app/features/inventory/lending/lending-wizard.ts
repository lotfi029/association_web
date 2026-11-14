import { HttpErrorResponse } from '@angular/common/http';
import {
  Component,
  computed,
  effect,
  inject,
  model,
  output,
  signal,
  untracked,
  viewChild,
} from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { addDays, formatDateOnly, todayCairo } from '@util/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { InventoryPermissions } from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import { NeedsApiService } from '@data/beneficiaries/needs-api.service';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import type { NeedLine } from '@data/beneficiaries/models/need.model';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type {
  FamilyLendingSummary,
  LendableUnitSummary,
  LendingPeriodDefault,
} from '@data/inventory/models/lending.model';
import type { BeneficiarySummary } from '@data/reference/models/master-data.model';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDate } from '@ui/date/date';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import {
  AmsFormWizard,
  AmsWizardStep,
  WizardErrorTarget,
  WizardErrors,
  WizardProblem,
  WizardStep,
} from '@ui/form-wizard/form-wizard';
import { AmsPill } from '@ui/pill/pill';

const STEPS: readonly WizardStep[] = [
  { key: 'target', title: 'المستفيد' },
  { key: 'units', title: 'الأجهزة' },
  { key: 'period', title: 'الغرض والمدة' },
  { key: 'pledge', title: 'الإقرار', optional: true },
  { key: 'review', title: 'مراجعة وتسليم', review: true },
];

/** M7: the API's error codes → the step that fixes them. */
const ERROR_MAP: Readonly<Record<string, WizardErrorTarget>> = {
  'Lending.FamilyNotFound': { step: 'target', field: 'family' },
  'Lending.FamilyInactive': { step: 'target', field: 'family' },
  'Lending.MemberNotInFamily': { step: 'target', field: 'member' },
  'Lending.MemberInactive': { step: 'target', field: 'member' },
  'Lending.NeedLineNotFound': { step: 'target', field: 'needLine' },
  'Lending.NeedLineClosed': { step: 'target', field: 'needLine' },
  'Lending.Empty': { step: 'units', field: 'units' },
  'Lending.UnitNotAvailable': { step: 'units', field: 'units' },
  'Lending.UnitDamaged': { step: 'units', field: 'units' },
  'Lending.UnitAlreadyOnLending': { step: 'units', field: 'units' },
  'Lending.NotMainWarehouse': { step: 'units', field: 'warehouse' },
  'Lending.InvalidPeriod': { step: 'period', field: 'expected' },
  'Lending.InvalidLentOn': { step: 'period', field: 'lentOn' },
  'Lending.HistoricalNotPermitted': { step: 'period', field: 'lentOn' },
  'Lending.PledgeRequired': { step: 'pledge', field: 'pledge' },
  purpose: { step: 'period', field: 'purpose' },
  receiverName: { step: 'period', field: 'receiver' },
};

function problemOf(error: unknown): WizardProblem | null {
  if (!(error instanceof HttpErrorResponse) || !error.error || typeof error.error !== 'object')
    return null;
  const b = error.error as { title?: unknown; detail?: unknown; errors?: unknown };
  return {
    title: typeof b.title === 'string' ? b.title : null,
    detail: typeof b.detail === 'string' ? b.detail : null,
    errors:
      b.errors && typeof b.errors === 'object'
        ? (b.errors as Record<string, readonly string[]>)
        : null,
  };
}

/**
 * LR W2 «إعارة جديدة» (plan §11, M6): المستفيد › الأجهزة › الغرض والمدة › الإقرار › مراجعة وتسليم. Presets from the URL
 * (`?familyId&memberId&needLineId`, the beneficiary pages' «إعارة» action). The household's «سجل الالتزام» strip comes from
 * `/api/families/{id}/lendings/summary`. A suspended household is allowed with a warning (R3); an inactive one is refused.
 * «حفظ» creates the lending; with «التسليم الآن» it also uploads the signed pledge and hands the units over - if the handover
 * is refused, the draft stays and opens on its page.
 */
@Component({
  selector: 'app-lending-wizard',
  imports: [AmsDate, AmsField, AmsFileDrop, AmsFormWizard, AmsWizardStep, AmsPill],
  templateUrl: './lending-wizard.html',
  styleUrl: './lending.scss',
})
export class LendingWizard {
  private readonly api = inject(LendingApiService);
  private readonly families = inject(BeneficiariesApiService);
  private readonly members = inject(FamilyMembersApiService);
  private readonly needs = inject(NeedsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly permissions = inject(PermissionService);
  protected readonly scope = inject(ScopeStore);

  readonly open = model(false);
  readonly created = output<string>();

  protected readonly steps = STEPS;
  protected readonly errorMap = ERROR_MAP;
  protected readonly step = signal(0);
  protected readonly busy = signal(false);
  protected readonly wizard = viewChild(AmsFormWizard);
  protected readonly formatDate = formatDateOnly;
  protected readonly today = todayCairo();
  protected readonly canHistorical =
    this.permissions.has(InventoryPermissions.Lending.Manage) &&
    this.permissions.has(InventoryPermissions.Retirement.Approve);

  // ─── step 1: the household, member, need line ───
  protected readonly familySearch = signal('');
  protected readonly familyResults = signal<readonly BeneficiarySummary[]>([]);
  protected readonly family = signal<BeneficiarySummary | null>(null);
  protected readonly memberList = signal<readonly FamilyMemberDto[]>([]);
  protected readonly memberId = signal('');
  protected readonly lineList = signal<
    readonly (NeedLine & { readonly beneficiaryId: string | null; readonly rootAr: string })[]
  >([]);
  protected readonly needLineId = signal('');
  protected readonly summary = signal<FamilyLendingSummary | null>(null);

  protected readonly memberOptions = computed<readonly FieldOption[]>(() =>
    this.memberList()
      .filter((m) => m.status === 'Active')
      .map((m) => ({ value: m.id, label: `${m.fullNameAr} — ${m.relationAr}` })),
  );
  protected readonly lineOptions = computed<readonly FieldOption[]>(() =>
    this.lineList()
      .filter((l) => !this.memberId() || !l.beneficiaryId || l.beneficiaryId === this.memberId())
      .map((l) => ({ value: l.id, label: `${l.rootAr} › ${l.categoryAr} (${l.statusAr})` })),
  );

  // ─── step 2: the warehouse and units ───
  protected readonly warehouseId = signal('');
  protected readonly unitSearch = signal('');
  protected readonly unitResults = signal<readonly LendableUnitSummary[]>([]);
  protected readonly picked = signal<readonly LendableUnitSummary[]>([]);
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .warehouseScope()
      .warehouses.filter(
        (w) => w.isActive && !w.isKitchenStore && this.scope.canOperateWarehouse(w.id),
      )
      .map((w) => ({ value: w.id, label: w.nameAr })),
  );

  // ─── step 3: purpose and period ───
  protected readonly purpose = signal('');
  protected readonly periodType = signal<'Fixed' | 'Open'>('Fixed');
  protected readonly lentOn = signal(todayCairo());
  protected readonly expected = signal('');
  protected readonly receiverName = signal('');
  protected readonly receiverNationalId = signal('');
  protected readonly receiverPhone = signal('');
  protected readonly notes = signal('');
  protected readonly historical = signal(false);
  protected readonly periodDefault = signal<LendingPeriodDefault | null>(null);
  protected readonly periodOptions: readonly FieldOption[] = [
    { value: 'Fixed', label: 'مدة محددة' },
    { value: 'Open', label: 'مفتوحة حتى الإرجاع' },
  ];

  // ─── step 4: the pledge ───
  protected readonly handNow = signal(true);
  protected readonly pledgeFile = signal<File | null>(null);

  protected readonly dirty = computed(
    () => !!this.family() || this.picked().length > 0 || !!this.purpose(),
  );
  protected readonly familyStatus = computed(() => this.family()?.status ?? null);

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => this.reset());
    });
    let timer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      const text = this.familySearch().trim();
      clearTimeout(timer);
      if (!this.open() || text.length < 2) {
        untracked(() => this.familyResults.set([]));
        return;
      }
      timer = setTimeout(() => void this.searchFamilies(text), 300);
    });
    // LR-FIX-1: debounced like the household search; a slower earlier answer never replaces a newer one.
    let unitTimer: ReturnType<typeof setTimeout> | undefined;
    effect(() => {
      const wh = this.warehouseId();
      const text = this.unitSearch();
      clearTimeout(unitTimer);
      if (!this.open() || !wh) return;
      unitTimer = setTimeout(() => void this.searchUnits(wh, text), 300);
    });
  }

  private reset(): void {
    this.step.set(0);
    this.familySearch.set('');
    this.familyResults.set([]);
    this.family.set(null);
    this.memberList.set([]);
    this.memberId.set('');
    this.lineList.set([]);
    this.needLineId.set('');
    this.summary.set(null);
    this.picked.set([]);
    this.unitSearch.set('');
    this.purpose.set('');
    this.periodType.set('Fixed');
    this.lentOn.set(todayCairo());
    this.expected.set('');
    this.receiverName.set('');
    this.receiverNationalId.set('');
    this.receiverPhone.set('');
    this.notes.set('');
    this.historical.set(false);
    this.periodDefault.set(null);
    this.handNow.set(true);
    this.pledgeFile.set(null);
    const selected = this.scope.selectedWarehouseId();
    this.warehouseId.set(
      selected && this.warehouseOptions().some((o) => o.value === selected)
        ? selected
        : (this.warehouseOptions()[0]?.value ?? ''),
    );
    const q = this.route.snapshot.queryParamMap;
    const familyId = q.get('familyId');
    if (familyId) {
      void this.presetFamily(familyId, q.get('memberId'), q.get('needLineId'));
      // RVF-LOW (W7): the household preset is used once - dropped from the URL, so a reload starts an empty wizard.
      void this.router.navigate([], {
        relativeTo: this.route,
        queryParams: { familyId: null, memberId: null, needLineId: null },
        queryParamsHandling: 'merge',
        replaceUrl: true,
      });
    }
  }

  private async presetFamily(
    familyId: string,
    memberId: string | null,
    needLineId: string | null,
  ): Promise<void> {
    try {
      const f = await firstValueFrom(this.families.get(familyId));
      await this.pickFamily(f);
      if (memberId && this.memberList().some((m) => m.id === memberId)) this.memberId.set(memberId);
      if (needLineId && this.lineList().some((l) => l.id === needLineId)) this.pickLine(needLineId);
    } catch (e) {
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  private familySeq = 0;
  private unitSeq = 0;

  /** LR-FIX-1: the families list reads `searchText` (FamilyQueryBinder); `search` was ignored and returned the first 10. */
  private async searchFamilies(text: string): Promise<void> {
    const seq = ++this.familySeq;
    try {
      const page = await firstValueFrom(
        this.families.pageWith({ searchText: text, page: 0, pageSize: 10 }),
      );
      if (seq === this.familySeq) this.familyResults.set(page.items);
    } catch {
      if (seq === this.familySeq) this.familyResults.set([]);
    }
  }

  protected async pickFamily(f: BeneficiarySummary): Promise<void> {
    this.family.set(f);
    this.familyResults.set([]);
    this.memberId.set('');
    this.needLineId.set('');
    if (!this.receiverName()) this.receiverName.set(f.head?.fullNameAr ?? f.nameAr);
    if (!this.receiverPhone() && f.phone) this.receiverPhone.set(f.phone);
    const [members, needs, summary] = await Promise.all([
      firstValueFrom(this.members.list(f.id)).catch(() => [] as readonly FamilyMemberDto[]),
      firstValueFrom(this.needs.familyNeeds(f.id)).catch(() => []),
      firstValueFrom(this.api.familySummary(f.id)).catch(() => null),
    ]);
    this.memberList.set(members);
    this.lineList.set(
      needs.flatMap((n) =>
        n.lines
          .filter((l) => l.status === 'Open' || l.status === 'Waiting' || l.status === 'InProgress')
          .map((l) => ({ ...l, beneficiaryId: n.beneficiaryId, rootAr: n.rootAr })),
      ),
    );
    this.summary.set(summary);
  }

  protected pickLine(id: string): void {
    this.needLineId.set(id);
    const line = this.lineList().find((l) => l.id === id);
    if (line?.beneficiaryId && !this.memberId()) this.memberId.set(line.beneficiaryId);
    // LR-FIX-1 (D15): the purpose is never prefilled from the need line - a medical category must not reach a free-text field.
  }

  private async searchUnits(warehouseId: string, text: string): Promise<void> {
    const seq = ++this.unitSeq;
    try {
      const page = await firstValueFrom(
        this.api.units({
          warehouseId,
          status: 'Available',
          search: text.trim() || null,
          page: 0,
          pageSize: 50,
        }),
      );
      if (seq === this.unitSeq) this.unitResults.set(page.items);
    } catch {
      if (seq === this.unitSeq) this.unitResults.set([]);
    }
  }

  protected isPicked(u: LendableUnitSummary): boolean {
    return this.picked().some((p) => p.id === u.id);
  }

  protected toggleUnit(u: LendableUnitSummary, on: boolean): void {
    this.picked.update((list) =>
      on ? [...list.filter((p) => p.id !== u.id), u] : list.filter((p) => p.id !== u.id),
    );
    void this.loadPeriodDefault();
  }

  protected changeWarehouse(id: string): void {
    this.warehouseId.set(id);
    this.picked.set([]);
  }

  private async loadPeriodDefault(): Promise<void> {
    const ids = [...new Set(this.picked().map((u) => u.productId))];
    if (!ids.length) {
      this.periodDefault.set(null);
      return;
    }
    try {
      const d = await firstValueFrom(this.api.periodDefault(ids));
      this.periodDefault.set(d);
      if (!this.expected() && this.periodType() === 'Fixed')
        this.expected.set(addDays(this.lentOn(), d.days));
    } catch {
      this.periodDefault.set(null);
    }
  }

  protected setHistorical(on: boolean): void {
    this.historical.set(on);
    if (!on) this.lentOn.set(todayCairo());
  }

  protected readonly validate = (key: string): WizardErrors => {
    const e: Record<string, string> = {};
    switch (key) {
      case 'target':
        if (!this.family()) e['family'] = 'اختر المستفيد.';
        else if (this.family()!.status === 'Inactive')
          e['family'] = 'المستفيد غير نشط ولا تُسجَّل له إعارة.';
        break;
      case 'units':
        if (!this.warehouseId()) e['warehouse'] = 'اختر المخزن.';
        if (!this.picked().length) e['units'] = 'اختر جهازًا واحدًا على الأقل.';
        break;
      case 'period':
        if (this.purpose().trim().length < 2) e['purpose'] = 'اكتب الغرض.';
        if (this.receiverName().trim().length < 2) e['receiver'] = 'اكتب اسم المستلم.';
        if (!this.historical()) this.lentOn.set(this.today);
        if (!this.lentOn()) e['lentOn'] = 'اختر تاريخ الإعارة.';
        else if (this.lentOn() > this.today) e['lentOn'] = 'تاريخ الإعارة لا يكون بعد اليوم.';
        if (this.periodType() === 'Fixed') {
          if (!this.expected()) e['expected'] = 'اختر تاريخ الإرجاع المتوقع.';
          else if (this.expected() < this.lentOn())
            e['expected'] = 'تاريخ الإرجاع لا يسبق تاريخ الإعارة.';
          else if (!this.historical() && this.expected() < this.today)
            e['expected'] = 'تاريخ الإرجاع المتوقع مضى.';
        }
        break;
      case 'pledge':
        if (
          this.handNow() &&
          !this.historical() &&
          this.periodDefault()?.pledgeRequired &&
          !this.pledgeFile()
        )
          e['pledge'] = 'ارفع الإقرار الموقّع، أو احفظ مسودة واطبع الإقرار أولًا.';
        break;
    }
    return e;
  };

  protected async save(): Promise<void> {
    const f = this.family();
    if (!f) return;
    this.busy.set(true);
    let createdId: string | null = null;
    try {
      const res = await firstValueFrom(
        this.api.create({
          familyId: f.id,
          beneficiaryId: this.memberId() || null,
          needLineId: this.needLineId() || null,
          warehouseId: this.warehouseId(),
          purpose: this.purpose().trim(),
          periodType: this.periodType(),
          lentOn: this.lentOn() || null,
          expectedReturnDate: this.periodType() === 'Fixed' ? this.expected() || null : null,
          receiverName: this.receiverName().trim(),
          receiverNationalId: this.receiverNationalId().trim() || null,
          receiverPhone: this.receiverPhone().trim() || null,
          isHistorical: this.historical(),
          notes: this.notes().trim() || null,
          unitIds: this.picked().map((u) => u.id),
        }),
      );
      createdId = res.id;
      for (const w of res.warnings) this.toast.show(w, 'info');
      if (this.handNow()) {
        if (this.pledgeFile())
          await firstValueFrom(this.api.uploadPledge(res.id, this.pledgeFile()!));
        await firstValueFrom(this.api.handOver(res.id, this.lentOn() || null));
        this.toast.show(`سُلِّمت الإعارة ${res.number}`, 'success');
      } else {
        this.toast.show(`حُفظت مسودة الإعارة ${res.number}`, 'success');
      }
      this.open.set(false);
      this.created.emit(res.id);
    } catch (e) {
      if (createdId) {
        this.errors.toastFor(e as HttpErrorResponse);
        this.toast.show('حُفظت الإعارة مسودة — أكمل التسليم من صفحتها.', 'info');
        this.open.set(false);
        this.created.emit(createdId);
      } else {
        this.wizard()?.applyServerError(problemOf(e));
      }
    } finally {
      this.busy.set(false);
    }
  }
}
