import { HttpErrorResponse } from '@angular/common/http';
import { afterNextRender, Component, computed, effect, ElementRef, inject, Injector, input, linkedSignal, model, output, signal, untracked } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { mayBeDone, NO_ANSWER, noAnswer } from '@core/errors/lost-answer';
import { PermissionService } from '@core/permissions/permission.service';
import { BeneficiariesPermissions } from '@core/permissions/permissions';
import { BeneficiariesApiService } from '@data/beneficiaries/beneficiaries-api.service';
import { FamilyMembersApiService } from '@data/beneficiaries/family-members-api.service';
import { LendingApiService } from '@data/inventory/lending-api.service';
import type { LendableUnitSummary, LendingCreated, LendingPeriodDefault, PeriodType } from '@data/inventory/models/lending.model';
import type { BeneficiarySummary } from '@data/reference/models/master-data.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCheckList, type CheckListOption } from '@ui/check-list/check-list';
import { AmsEntityPicker, type EntityPickerOption } from '@ui/entity-picker/entity-picker';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsFigureRow, type RowFigure } from '@ui/figure-row/figure-row';
import { AmsLoadError } from '@ui/load-state/load-state';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsSegmented, type SegmentOption } from '@ui/segmented/segmented';
import { AmsSupplierLookupPicker, type SupplierLookupQuery } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { addDays, isolate, todayCairo } from '@util/date';
import { checkedOf, showFirstProblem } from '@util/dom';
import { enumOptions } from '@util/enum-labels';
import { latestSearch } from '@util/latest-search';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { ItemPicker } from '../documents/shared/pickers';
import { CONDITION_OPTIONS, lendingWarehouses } from './lending-shared';
import { PledgeField } from './pledge-field';

/** The family, and its member, that a link opens the window with. */
export interface LendingPreset {
  readonly familyId: string | null;
  readonly memberId: string | null;
}

/** What came of a save. `refusal`: the loan is kept as a draft, and why it was not handed over. */
export interface LendingSaved {
  readonly id: string;
  readonly refusal: string | null;
}

/** What is typed. `null` = not touched: the window fills it from the family or from the settings. */
interface Typed {
  /** `old` is «قرض قائم»: devices that were with the family before the system. */
  readonly mode: 'new' | 'old';
  readonly memberId: string;
  readonly warehouseId: string | null;
  /** Of `new`: the devices that leave. */
  readonly devices: readonly LendableUnitSummary[];
  /** Of `old`: the item, how many of it, and what is known of them. */
  readonly itemId: string | null;
  readonly count: number | null;
  readonly condition: string;
  readonly serials: string;
  readonly supplierId: string | null;
  /** Handed over on an earlier day and written now. */
  readonly historical: boolean;
  readonly lentOn: string;
  readonly periodType: PeriodType;
  readonly due: string | null;
  readonly purpose: string;
  readonly receiver: string | null;
  readonly phone: string | null;
  readonly nationalId: string;
  readonly notes: string;
}
const empty = (): Typed => ({
  mode: 'new', memberId: '', warehouseId: null, devices: [], itemId: null, count: 1, condition: 'Good', serials: '', supplierId: null, historical: false, lentOn: todayCairo(),
  periodType: 'Fixed', due: null, purpose: '', receiver: null, phone: null, nationalId: '', notes: '',
});
const MODES: readonly SegmentOption[] = [
  { value: 'new', label: 'تسليم من المخزن' },
  { value: 'old', label: 'قرض قائم' },
];

type Field = 'family' | 'warehouse' | 'devices' | 'count' | 'serials' | 'lentOn' | 'due' | 'purpose' | 'receiver' | 'pledge';
/** A sentence for each field that is not filled right. */
type Wrong = Readonly<Partial<Record<Field, string>>>;
/** The field a refusal of the server is about, by its code. */
const REFUSED_AT: Readonly<Record<string, Field>> = {
  'Lending.FamilyNotFound': 'family', 'Lending.FamilyInactive': 'family', 'Lending.MemberNotInFamily': 'family', 'Lending.MemberInactive': 'family',
  'Lending.UnitNotAvailable': 'devices', 'Lending.UnitDamaged': 'devices', 'LendableUnit.NotFound': 'devices', 'LendableUnit.ProductNotLendable': 'devices',
  'Lending.NotMainWarehouse': 'warehouse', 'Lending.InvalidPeriod': 'due', 'Lending.InvalidLentOn': 'lentOn',
};

const nameOf = (f: BeneficiarySummary): string => `${f.nameAr} (${isolate(f.familyNumber)})`;

/**
 * «إعارة جديدة» (association_docs#244), one window: the family and its member, the devices of a warehouse, the period, the receiver and the signed
 * pledge. «تسليم» is up to three calls: save, attach, hand over. «قرض قائم» is a choice in it: devices that were with the family before the system,
 * written in one call that moves no stock. The gate (`Inventory.Lending.Manage`) is the caller's button.
 */
@Component({
  selector: 'app-lending-create',
  imports: [AmsCheckList, AmsEntityPicker, AmsField, AmsFigureRow, AmsLoadError, AmsQuickCreate, AmsSegmented, AmsSupplierLookupPicker, ItemPicker, PledgeField],
  template: `
    <ams-quick-create
      [(open)]="open"
      title="إعارة جديدة"
      formKey="lending"
      testId="lnd-create"
      [secondLabel]="isOld() ? null : 'تسليم'"
      [saveLabel]="recorded() ? 'رفع الإقرار' : isOld() ? 'تسجيل القرض' : 'حفظ كمسودة'"
      [fullOnPhone]="true"
      [showMore]="!recorded()"
      [busy]="busy()"
      [dirty]="touched() && !recorded()"
      (second)="save(true)"
      (saved)="save(false)"
      (closed)="left()"
    >
      @if (!recorded()) {
      <ams-segmented label="نوع الإعارة" [options]="modes" [value]="typed().mode" (valueChange)="setMode($event)" />
      @if (isOld()) {
        <p class="hint">أجهزة كانت لدى الأسرة قبل تسجيلها في النظام. لا يتحرك الرصيد.</p>
      }

      <section aria-label="الأسرة">
        <h3>الأسرة</h3>
        @if (!seesFamilies()) {
          <p class="note">لا يمكن اختيار أسرة: يلزمك إذن الاطلاع على الأسر.</p>
        }
        <ams-entity-picker
          label="الأسرة"
          [disabled]="!seesFamilies()"
          placeholder="ابحث بالاسم أو الرقم"
          [options]="familyOptions()"
          [loading]="families.searching()"
          [failure]="families.failure()"
          [selectedLabel]="familyLabel()"
          [value]="family()?.id ?? null"
          (searchChanged)="findFamilies($event)"
          (valueChange)="pickFamily($event)"
        />
        @if (wrong().family; as said) {
          <p class="refusal" role="alert">{{ said }}</p>
        }
        @if (family(); as f) {
          @if (f.status === 'Suspended') {
            <p class="note">الأسرة موقوفة. راجع حالتها قبل التسليم.</p>
          }
          @if (record.value()?.overdueUnits) {
            <p class="note">لديها أجهزة فات موعدها ولم تُعَد.</p>
          }
          <ams-figure-row label="سجل الأسرة في الإعارة" [figures]="figures()" />
          <ams-field label="الفرد (اختياري)" kind="select" [optional]="true" emptyLabel="الأسرة كلها" [options]="memberOptions()" [value]="typed().memberId" (valueChange)="edit({ memberId: $event ?? '' })" />
        }
      </section>

      <section aria-label="الأجهزة">
        <h3>الأجهزة</h3>
        @if (isOld()) {
          <app-item-picker label="الصنف" [lendableOnly]="true" [value]="typed().itemId" (valueChange)="edit({ itemId: $event })" />
          <div class="pair">
            <ams-field label="عدد الأجهزة" kind="number" [minValue]="1" [maxValue]="50" [step]="1" [error]="wrong().count ?? null" [value]="typed().count" (valueChange)="edit({ count: $event })" />
            <ams-field label="الحالة الآن" kind="select" [options]="conditions" [value]="typed().condition" (valueChange)="edit({ condition: $event ?? 'Good' })" />
          </div>
        }
        <ams-field [label]="isOld() ? 'المخزن الذي تعود إليه' : 'من مخزن'" kind="select" [error]="wrong().warehouse ?? null" [options]="warehouses()" [value]="warehouse()" (valueChange)="edit({ warehouseId: $event, devices: [] })" />
        @if (!isOld()) {
          <ams-field label="ابحث في الأجهزة" placeholder="رقم الجهاز أو الرقم التسلسلي أو الصنف" [maxChars]="100" [value]="unitText()" (valueChange)="findUnits($event ?? '')" />
          @if (units.error()) {
            <ams-load-error message="تعذّر تحميل الأجهزة." (retried)="units.reload()" />
          } @else {
            <ams-check-list label="الأجهزة المتاحة" [options]="unitOptions()" [searchAt]="50" [max]="50" [first]="6" [emptyText]="noUnits()" [summary]="chosenUnits()" [value]="picked()" (valueChange)="pickUnits($event)" />
            @if (moreUnits(); as said) {
              <p class="hint">{{ said }}</p>
            }
          }
        }
        @if (wrong().devices; as said) {
          <p class="refusal" role="alert">{{ said }}</p>
        }
      </section>

      <section aria-label="المدة والتسليم">
        <h3>المدة والتسليم</h3>
        @if (isOld()) {
          <ams-field label="تاريخ الإعارة" kind="date" [maxDate]="today" [error]="wrong().lentOn ?? null" [value]="typed().lentOn" (valueChange)="edit({ lentOn: $event ?? '' })" />
        }
        <ams-segmented label="المدة" [options]="periods" [value]="typed().periodType" (valueChange)="setPeriod($event)" />
        @if (typed().periodType === 'Fixed') {
          <ams-field label="موعد الإرجاع" kind="date" [minDate]="lentOn() || null" [error]="wrong().due ?? null" [value]="due()" (valueChange)="edit({ due: $event ?? '' })" />
        }
        <ams-field label="سبب الإعارة" [maxChars]="500" [error]="wrong().purpose ?? null" [value]="typed().purpose" (valueChange)="edit({ purpose: $event ?? '' })" />
        <div class="pair">
          <ams-field label="اسم المستلم" [maxChars]="150" [error]="wrong().receiver ?? null" [value]="receiver()" (valueChange)="edit({ receiver: $event ?? '' })" />
          <ams-field label="هاتف المستلم (اختياري)" kind="tel" [maxChars]="30" [value]="phone()" (valueChange)="edit({ phone: $event ?? '' })" />
        </div>
      </section>
      }
      <section aria-label="الإقرار">
        <app-pledge-field [disabled]="busy()" [required]="pledgeRequired()" [error]="pledge() ? null : (wrong().pledge ?? null)" (picked)="pledge.set($event)" />
      </section>

      <div qcDetails class="details">
        @if (!recorded()) {
          @if (isOld()) {
            <!-- The first field here takes the focus: a picker would open its list over the next one. -->
            <ams-field label="الأرقام التسلسلية (اختياري)" hint="رقم لكل جهاز، كل رقم في سطر." kind="textarea" [error]="wrong().serials ?? null" [value]="typed().serials" (valueChange)="edit({ serials: $event ?? '' })" />
            @if (canPickDonor()) {
              <ams-supplier-lookup-picker label="المتبرع (اختياري)" placeholder="ابحث بالاسم" [search]="searchDonors" [selectedLabel]="donor()" [value]="typed().supplierId" (valueChange)="edit({ supplierId: $event })" />
            }
          } @else {
            <label class="tick"><input type="checkbox" [checked]="typed().historical" (change)="edit({ historical: checkedOf($event) })" /> إعارة سابقة، سُلِّمت قبل اليوم</label>
            @if (typed().historical) {
              <ams-field label="تاريخ الإعارة" kind="date" [maxDate]="today" [error]="wrong().lentOn ?? null" [value]="typed().lentOn" (valueChange)="edit({ lentOn: $event ?? '' })" />
            }
          }
          <ams-field label="الرقم القومي للمستلم (اختياري)" [maxChars]="20" [value]="typed().nationalId" (valueChange)="edit({ nationalId: $event ?? '' })" />
          <ams-field label="ملاحظات (اختياري)" kind="textarea" [maxChars]="1000" [value]="typed().notes" (valueChange)="edit({ notes: $event ?? '' })" />
        }
      </div>

      @if (error(); as said) {
        <p class="refusal" role="alert">{{ said }}</p>
      }
    </ams-quick-create>
  `,
  styles: `
    section, .details { display: grid; gap: var(--s3); min-width: 0; }
    section { padding-top: var(--s4); border-top: 1px solid var(--border); }
    h3, p { margin: 0; }
    h3 { color: var(--heading); font-size: var(--fs-body); font-weight: 700; }
    .pair { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: var(--s3); }
    .tick { display: flex; align-items: center; gap: var(--s3); min-height: var(--ctl-h-touch); cursor: pointer; }
    .tick input { flex: none; width: 18px; height: 18px; margin: 0; accent-color: var(--accent); }
    .hint { color: var(--text-2); }
    .note { padding: var(--s3) var(--s4); border: 1px solid var(--warning-bd); border-radius: var(--r-btn); background: var(--warning-bg); color: var(--warning); }
    .refusal { color: var(--danger); }
  `,
})
export class LendingCreate {
  private readonly api = inject(LendingApiService);
  private readonly familiesApi = inject(BeneficiariesApiService);
  private readonly membersApi = inject(FamilyMembersApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly scope = inject(ScopeStore);
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly injector = inject(Injector);

  readonly open = model(false);
  readonly preset = input<LendingPreset | null>(null);
  readonly created = output<LendingSaved>();

  protected readonly checkedOf = checkedOf;
  protected readonly today = todayCairo();
  protected readonly periods = enumOptions('lendingPeriodType');
  protected readonly modes = MODES;
  protected readonly conditions = CONDITION_OPTIONS;

  protected readonly typed = signal<Typed>(empty());
  protected readonly touched = signal(false);
  protected readonly pledge = signal<File | null>(null);
  protected readonly busy = signal(false);
  protected readonly wrong = signal<Wrong>({});
  /** A refusal that belongs to no field. */
  protected readonly error = signal<string | null>(null);
  /** An existing loan that is written, whose paper could not be sent: only the paper is left to do here. */
  protected readonly recorded = signal<LendingCreated | null>(null);
  protected readonly isOld = computed(() => this.typed().mode === 'old');

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
    effect(() => {
      if (this.open()) untracked(() => this.reset());
    });
  }

  private reset(): void {
    this.typed.set(empty());
    this.touched.set(false);
    this.pledge.set(null);
    this.error.set(null);
    this.wrong.set({});
    this.recorded.set(null);
    this.family.set(null);
    this.families.clear();
    clearTimeout(this.searchTimer);
    this.unitText.set('');
    this.unitSearch.set('');
    const { familyId, memberId } = this.preset() ?? {};
    if (familyId && this.seesFamilies()) void this.start(familyId, memberId ?? '');
  }

  protected edit(change: Partial<Typed>): void {
    this.typed.update((t) => ({ ...t, ...change }));
    this.touched.set(true);
    // A field takes its own sentence away as it is typed in; the pickers do not.
    if ('devices' in change || 'itemId' in change) this.wrong.update((w) => ({ ...w, devices: undefined }));
  }

  /** What was already with a family is usually open; what is handed over now has a date. */
  protected setMode(mode: string): void {
    const old = mode === 'old';
    this.typed.update((t) => ({ ...t, mode: old ? 'old' : 'new', periodType: old ? 'Open' : 'Fixed' }));
    this.wrong.set({});
    this.error.set(null);
  }

  // ─── the family, and who receives for it ──────────────────────────────────────────────────
  protected readonly seesFamilies = computed(() => this.permissions.has(BeneficiariesPermissions.Beneficiaries.View));
  protected readonly family = signal<BeneficiarySummary | null>(null);
  protected readonly families = latestSearch<BeneficiarySummary>(async (text) => (await firstValueFrom(this.familiesApi.pageWith({ searchText: text, page: 0, pageSize: 10 }))).items);
  protected readonly familyOptions = computed<readonly EntityPickerOption[]>(() => 
    this.families.found().map((f) => (f.status === 'Inactive' ? { id: f.id, label: `${nameOf(f)} — غير نشطة`, disabled: true } : { id: f.id, label: nameOf(f) })),
  );
  protected readonly familyLabel = computed(() => {
    const f = this.family();
    return f && nameOf(f);
  });
  protected findFamilies(text: string): void {
    if (text.trim()) void this.families.search(text.trim());
    else this.families.clear();
  }
  /** The member and the receiver belong to the family: another one starts them again. */
  protected pickFamily(id: string | null): void {
    this.family.set(this.families.found().find((f) => f.id === id) ?? null);
    this.edit({ memberId: '', receiver: null, phone: null });
    this.wrong.update((w) => ({ ...w, family: undefined }));
  }
  private async start(familyId: string, memberId: string): Promise<void> {
    try {
      const family = await firstValueFrom(this.familiesApi.get(familyId));
      if (this.family()) return; // chosen meanwhile
      this.family.set(family);
      this.typed.update((t) => ({ ...t, memberId }));
    } catch (e) {
      this.errors.toastFor(e as HttpErrorResponse);
    }
  }

  private readonly members = safeRxResource({ params: () => this.family()?.id, stream: ({ params }) => this.membersApi.list(params) });
  protected readonly memberOptions = computed<readonly FieldOption[]>(() =>
    (this.members.value() ?? []).filter((m) => m.status === 'Active').map((m) => ({ value: m.id, label: `${m.fullNameAr} — ${m.relationAr}` })),
  );
  protected readonly receiver = computed(() => this.typed().receiver ?? this.family()?.head?.fullNameAr ?? this.family()?.nameAr ?? '');
  protected readonly phone = computed(() => this.typed().phone ?? this.family()?.phone ?? '');

  /** What the family has now, and how it kept its earlier loans. */
  protected readonly record = safeRxResource({ params: () => this.family()?.id, stream: ({ params }) => this.api.familySummary(params) });
  protected readonly figures = computed((): readonly RowFigure[] => {
    const r = this.record.value();
    return [
      { key: 'open', label: 'لديها الآن', value: r?.openUnits ?? null },
      { key: 'late', label: 'متأخرة', value: r?.overdueUnits ?? null, tone: 'danger' },
      { key: 'on-time', label: 'أُعيدت في موعدها', value: r?.returnedOnTime ?? null },
      { key: 'returned-late', label: 'أُعيدت متأخرة', value: r?.returnedLate ?? null },
      { key: 'lost', label: 'فُقدت', value: r?.lost ?? null, tone: 'danger' },
      { key: 'damaged', label: 'أُعيدت تالفة', value: r?.returnedDamaged ?? null, tone: 'warning' },
    ];
  });

  // ─── the devices ──────────────────────────────────────────────────────────────────────────
  protected readonly warehouses = computed(() => lendingWarehouses(this.scope));
  protected readonly warehouse = computed(() => {
    const all = this.warehouses();
    const wanted = this.typed().warehouseId ?? this.scope.selectedWarehouseId();
    return (all.find((w) => w.value === wanted) ?? all[0])?.value ?? '';
  });
  protected readonly unitText = signal('');
  private readonly unitSearch = signal('');
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected findUnits(text: string): void {
    this.unitText.set(text);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.unitSearch.set(text.trim()), 300);
  }
  protected readonly units = safeRxResource({
    params: () => (this.open() && !this.isOld() && this.warehouse() ? { warehouseId: this.warehouse(), status: 'Available', search: this.unitSearch(), page: 0, pageSize: 50 } : undefined),
    stream: ({ params }) => this.api.units(params),
  });
  protected readonly unitOptions = computed<readonly CheckListOption[]>(() =>
    (this.units.value()?.items ?? []).map((u) => ({
      value: u.id,
      label: u.productNameAr,
      codes: u.serialNumber ? [u.unitNumber, u.serialNumber] : [u.unitNumber],
      note: u.conditionAr,
      // The server refuses it.
      ...(u.condition === 'Damaged' ? { disabled: true, mark: 'لا يُعار' } : {}),
    })),
  );
  protected readonly noUnits = computed(() => (this.units.isLoading() ? 'جارٍ التحميل…' : this.unitSearch() ? 'لا جهاز بهذا البحث.' : 'لا أجهزة متاحة في هذا المخزن.'));
  protected readonly moreUnits = computed(() => {
    const found = this.units.value();
    return found && found.totalCount > found.items.length ? `يظهر ${found.items.length} من ${found.totalCount}. ابحث لتصل إلى الباقي.` : null;
  });
  /** By name: a search may have put them out of sight. */
  protected readonly chosenUnits = computed(() => {
    const names = this.typed().devices.map((u) => `${u.productNameAr} ${isolate(u.unitNumber)}`);
    return names.length ? `المختار: ${names.join('، ')}` : 'لم تختر جهازًا بعد.';
  });
  protected readonly picked = computed(() => this.typed().devices.map((u) => u.id));
  protected pickUnits(ids: readonly string[]): void {
    const known = [...this.typed().devices, ...(this.units.value()?.items ?? [])];
    this.edit({ devices: ids.flatMap((id) => known.find((u) => u.id === id) ?? []) });
  }

  // ─── who gave the devices of an existing loan ─────────────────────────────────────────────
  protected readonly canPickDonor = this.reference.canLookupSuppliers;
  private readonly donors = new Map<string, string>();
  protected readonly donor = computed(() => this.donors.get(this.typed().supplierId ?? '') ?? null);
  protected readonly searchDonors = async (query: SupplierLookupQuery) => {
    const found = await this.reference.searchSuppliers(query);
    for (const s of found) this.donors.set(s.id, s.nameAr);
    return found;
  };
  private readonly serials = computed(() => this.typed().serials.split(/[\n,]/).map((s) => s.trim()).filter(Boolean));

  // ─── the period ───────────────────────────────────────────────────────────────────────────
  private readonly defaults = safeRxResource({
    params: () => {
      if (!this.open()) return undefined;
      const { itemId, devices } = this.typed();
      return this.isOld() ? (itemId ? [itemId] : []) : [...new Set(devices.map((u) => u.productId))];
    },
    stream: ({ params }) => this.api.periodDefault(params),
  });
  /** The usual period of these devices and whether the pledge is needed; the last answer stands while the next one is on its way. */
  private readonly asks = linkedSignal<LendingPeriodDefault | undefined, LendingPeriodDefault | undefined>({
    source: () => this.defaults.value(),
    computation: (now, before) => now ?? before?.value,
  });
  /** It left before today: an existing loan, or one of an earlier day. The server asks for no pledge then. */
  private readonly isPast = computed(() => this.isOld() || this.typed().historical);
  protected readonly lentOn = computed(() => (this.isPast() ? this.typed().lentOn : this.today));
  protected readonly due = computed(() => {
    const days = this.asks()?.days;
    return this.typed().due ?? (days && this.lentOn() ? addDays(this.lentOn(), days) : '');
  });
  protected readonly pledgeRequired = computed(() => !this.isPast() && !!this.asks()?.pledgeRequired);
  protected setPeriod(value: string): void {
    this.edit({ periodType: value as PeriodType });
  }

  // ─── saving ───────────────────────────────────────────────────────────────────────────────
  /** What is still missing, by its field. */
  private check(handOver: boolean): Wrong {
    const t = this.typed();
    const wrong: Partial<Record<Field, string>> = {};
    if (!this.family()) wrong.family = 'اختر الأسرة.';
    else if (this.family()?.status === 'Inactive') wrong.family = 'الأسرة غير نشطة، ولا تُسجَّل لها إعارة.';
    if (!this.warehouse()) wrong.warehouse = 'اختر المخزن.';
    if (this.isOld()) {
      const count = t.count ?? 0;
      if (!t.itemId) wrong.devices = 'اختر الصنف.';
      if (!Number.isInteger(count) || count < 1 || count > 50) wrong.count = 'عدد الأجهزة من 1 إلى 50.';
      if (this.serials().length && this.serials().length !== count) wrong.serials = 'اكتب رقمًا لكل جهاز، أو اترك الأرقام فارغة.';
    } else if (!t.devices.length) wrong.devices = 'اختر جهازًا واحدًا على الأقل.';
    if (!this.lentOn()) wrong.lentOn = 'اكتب تاريخ الإعارة، اليوم أو قبله.';
    if (t.periodType === 'Fixed' && !this.due()) wrong.due = `اكتب موعد الإرجاع، ${this.isPast() ? 'يوم الإعارة' : 'اليوم'} أو بعده.`;
    if (!t.purpose.trim()) wrong.purpose = 'اكتب سبب الإعارة.';
    if (!this.receiver().trim()) wrong.receiver = 'اكتب اسم المستلم.';
    if (handOver && this.pledgeRequired() && !this.pledge()) wrong.pledge = 'ارفع الإقرار الموقّع قبل التسليم، أو احفظ مسودة لطباعته وتوقيعه.';
    return wrong;
  }

  protected async save(handOver: boolean): Promise<void> {
    if (this.busy()) return;
    const recorded = this.recorded();
    this.error.set(null);
    this.wrong.set(recorded ? (this.pledge() ? {} : { pledge: 'اختر الملف أولًا.' }) : this.check(handOver));
    if (!Object.keys(this.wrong()).length) {
      this.busy.set(true);
      try {
        await (recorded ? this.attach(recorded) : this.isOld() ? this.register() : this.lend(handOver));
      } finally {
        this.busy.set(false);
      }
    }
    // Still open: something was refused.
    if (this.open()) afterNextRender({ read: () => showFirstProblem(this.host.nativeElement) }, { injector: this.injector });
  }

  /** What both kinds of loan say. */
  private both() {
    const t = this.typed();
    return {
      familyId: this.family()?.id ?? '',
      beneficiaryId: t.memberId || null,
      warehouseId: this.warehouse(),
      purpose: t.purpose.trim(),
      periodType: t.periodType,
      lentOn: this.lentOn(),
      expectedReturnDate: t.periodType === 'Fixed' ? this.due() : null,
      receiverName: this.receiver().trim(),
      receiverNationalId: t.nationalId.trim() || null,
      receiverPhone: this.phone().trim() || null,
      notes: t.notes.trim() || null,
    };
  }

  /** «تسليم» or «حفظ كمسودة». Refused after the loan was written: it stays a draft, and its own window says why. */
  private async lend(handOver: boolean): Promise<void> {
    const pledge = this.pledge();
    const command = { ...this.both(), isHistorical: this.typed().historical, unitIds: this.picked() };
    let made: LendingCreated | null = null;
    try {
      made = await firstValueFrom(this.api.create(command));
      if (pledge) await firstValueFrom(this.api.uploadPledge(made.id, pledge));
      if (handOver) await firstValueFrom(this.api.handOver(made.id, command.lentOn));
      this.finish(made, handOver ? 'سُلِّمت الإعارة' : 'حُفظت مسودة الإعارة');
    } catch (e) {
      if (!made) return this.refuse(e as HttpErrorResponse);
      const kept = handOver ? 'حُفظت الإعارة مسودة ولم تُسلَّم.' : 'حُفظت الإعارة مسودة، ولم يُرفع الإقرار.';
      this.leave({ id: made.id, refusal: noAnswer(e) ? mayBeDone(handOver ? 'التسليم تم' : 'الإقرار رُفع') : `${kept} ${this.errors.refusalFor(e as HttpErrorResponse)}` });
    }
  }

  /** «تسجيل القرض»: one call, and then its paper. */
  private async register(): Promise<void> {
    const { itemId, supplierId, count, condition } = this.typed();
    const serialNumbers = this.serials().length ? this.serials() : null;
    let made: LendingCreated;
    try {
      made = await firstValueFrom(this.api.createOpeningLending({ ...this.both(), productId: itemId ?? '', supplierId, count: count ?? 0, serialNumbers, condition, unitValue: null }));
    } catch (e) {
      return this.refuse(e as HttpErrorResponse);
    }
    await this.attach(made);
  }

  /** The paper of a loan that is written: when it could not be sent, only that is tried again here. */
  private async attach(loan: LendingCreated): Promise<void> {
    const pledge = this.pledge();
    try {
      if (pledge) await firstValueFrom(this.api.uploadPledge(loan.id, pledge));
      this.finish(loan, 'سُجِّل القرض القائم');
    } catch (e) {
      this.recorded.set(loan);
      this.error.set(`سُجِّل القرض ${isolate(loan.number)}، ولم يُرفع الإقرار. ${this.errors.refusalFor(e as HttpErrorResponse)}`);
    }
  }

  private finish(loan: LendingCreated, done: string): void {
    this.toast.show(`${done} ${isolate(loan.number)}`, 'success');
    for (const warning of loan.warnings) this.toast.show(warning, 'info');
    this.leave({ id: loan.id, refusal: null });
  }
  private leave(saved: LendingSaved): void {
    this.open.set(false);
    this.created.emit(saved);
  }
  /** Closed with the paper left out: the loan is written all the same. */
  protected left(): void {
    const loan = this.recorded();
    if (loan) this.created.emit({ id: loan.id, refusal: null });
  }

  /** Beside the field it is about, when there is one on screen. */
  private refuse(e: HttpErrorResponse): void {
    if (noAnswer(e)) return this.error.set(`${NO_ANSWER}، وقد تكون الإعارة حُفظت. راجع «الإعارات» قبل المحاولة مرة أخرى.`);
    const said = this.errors.refusalFor(e);
    const field = REFUSED_AT[this.errors.problemOf(e)?.title ?? ''];
    if (field && (field !== 'lentOn' || this.isPast())) this.wrong.set({ [field]: said });
    else this.error.set(said);
  }
}
