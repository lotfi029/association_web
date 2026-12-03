import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenMastersApiService } from '@data/kitchen/kitchen-masters-api.service';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { MealDistributionSummary, NewMealDistributionLine } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ENUM_LABELS, enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenWriteGate } from '../shared/kitchen-write-gate';
import { FamilyPicker } from './family-picker';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { KitchenRecordWindow } from '../shared/kitchen-record-window';
import { MealDistributionPage } from './meal-distribution-page';
import { recipientText } from './recipient-text';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'mode', label: 'النوع' },
  { key: 'recipient', label: 'إلى' },
  { key: 'planned', label: 'التاريخ المخطط' },
  { key: 'qty', label: 'مطلوب / مصروف / مسلَّم', numeric: true },
  { key: 'status', label: 'الحالة' },
];

const MODES = ['Beneficiaries', 'Sponsor', 'Destination', 'Bulk'] as const;
const MODE_OPTIONS: readonly FieldOption[] = MODES.map((m) => ({ value: m, label: enumLabel('mealDistributionMode', m) }));
const STATUS_ORDER = ['Draft', 'Approved', 'Dispatched', 'Delivered', 'Cancelled'];

interface DraftLine {
  readonly mealId: string;
  readonly familyId: string | null;
  readonly familyLabel: string | null;
  readonly supplierId: string | null;
  readonly supplierLabel: string | null;
  readonly quantity: number | null;
  readonly overrideBatchId: string;
}

const EMPTY_LINE: DraftLine = { mealId: '', familyId: null, familyLabel: null, supplierId: null, supplierLabel: null, quantity: null, overrideBatchId: '' };

/**
 * KW6 (BRD MD-1..MD-7, prototype `meals` «صرف الوجبات») — meal distributions (`KMD_`), Draft → Approved → Dispatched →
 * Delivered, or Cancelled. «صرف وجبات» (`Kitchen.MealDistributions.Create`, `?new=1`) asks the mode (مستفيدون: a family per
 * line; كفلاء ومتبرعون: a donor per line, never a vendor; جهة صرف: a destination; صرف عام: a recipient note), the planned date and the lines (meal + servings; an
 * explicit batch only with `Kitchen.MealDistributions.OverrideBatch`). A row opens `/kitchen/meal-distributions/:id`.
 */
@Component({
  selector: 'app-kitchen-meal-distributions-list',
  imports: [KitchenRecordWindow, MealDistributionPage, KitchenListShell, AmsButton, AmsEmpty, AmsField, AmsPagedTable, AmsPill, AmsQuickCreate, AmsCellTemplateDirective, FamilyPicker, AmsSupplierLookupPicker],
  template: `
    <div class="pagehead">
      <div>
        <h1>صرف الوجبات</h1>
        <p>صرف الوجبات الجاهزة لمستفيدين أو لكفلاء ومتبرعين أو لجهة أو صرف عام: مسودة ← اعتماد ← صرف (تُخصم الدفعات بالأقرب انتهاءً) ← تسليم.</p>
      </div>
      @if (canCreate()) {
        <div class="actions">
          <ams-button variant="primary" (click)="openCreate()" data-testid="kmd-new">صرف وجبات</ams-button>
        </div>
      }
    </div>

    <app-kitchen-list-shell
      testId="kmd"
      searchPlaceholder="ابحث برقم الصرف أو الجهة أو المستلم"
      [(search)]="search"
      [kpis]="kpis()"
      [chips]="chips()"
      [(chip)]="chip"
      [hasFilters]="true"
      [filtersChosen]="mode() ? 1 : 0"
      [total]="filtered().length"
      unit="صرف"
      (cleared)="mode.set('')"
    >
      <div shellFilters>
        <ams-field
          label="النوع"
          kind="select"
          [optional]="true"
          emptyLabel="كل الأنواع"
          [options]="modeOptions"
          [value]="mode()"
          (valueChange)="mode.set($any($event) ?? '')"
        />
      </div>
      @if (distributions.isLoading() && !distributions.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (distributions.error()) {
        <p class="inline-error" role="alert">تعذّر تحميل الصرف. <ams-button size="sm" (click)="distributions.reload()">إعادة المحاولة</ams-button></p>
      } @else if (filtered().length === 0) {
        <ams-empty [message]="rows().length ? 'لا نتائج لهذه الفلاتر.' : 'لا يوجد صرف وجبات.'" />
      } @else {
        <ams-paged-table
          label="صرف الوجبات"
          [stack]="true"
          [customizable]="false"
          [columns]="columns"
          [rows]="page().rows"
          [rowId]="rowId"
          [cellText]="cellText"
          [page]="paging.page()"
          [pageSize]="paging.pageSize()"
          [totalCount]="page().totalCount"
          (pageChanged)="paging.changed($event)"
          (rowClicked)="openRecord($event.id)"
        >
          <ng-template amsCellTemplate="number" let-row><span class="ltr">{{ row.number }}</span></ng-template>
          <ng-template amsCellTemplate="status" let-row>
            <ams-pill [variant]="pill(row.status).variant">{{ pill(row.status).label }}</ams-pill>
          </ng-template>
        </ams-paged-table>
      }
    </app-kitchen-list-shell>

    <ams-quick-create [(open)]="createOpen" title="صرف وجبات" saveLabel="حفظ كمسودة" [busy]="busy()" (saved)="create()">
      <div class="formgrid">
        @if (!headerKitchen()) {
          <ams-field label="المطبخ" kind="select" [options]="kitchenOptions()" [value]="kitchenId()" (valueChange)="kitchenId.set($any($event) ?? '')" />
        }
        <ams-field label="النوع" kind="select" [options]="modeOptions" [value]="formMode()" (valueChange)="setMode($any($event) ?? 'Beneficiaries')" />
        <ams-field label="التاريخ المخطط" kind="date" [value]="plannedDate()" (valueChange)="plannedDate.set($any($event) ?? '')" />
        @if (formMode() === 'Destination') {
          <ams-field label="جهة الصرف" kind="select" [options]="destinationOptions()" [value]="destinationId()" (valueChange)="destinationId.set($any($event) ?? '')" />
        }
        @if (formMode() === 'Bulk') {
          <ams-field class="full" label="المستلم (نص)" [value]="recipientNote()" (valueChange)="recipientNote.set($any($event) ?? '')" />
        }
      </div>

      <h3 class="section-h">السطور</h3>
      @for (l of lines(); track $index; let i = $index) {
        <div class="formgrid" style="margin-bottom: var(--s3)">
          <ams-field
            [label]="'الوجبة ' + (i + 1)"
            kind="select"
            [options]="mealOptions()"
            [value]="l.mealId"
            (valueChange)="patchLine(i, { mealId: $any($event) ?? '', overrideBatchId: '' })"
          />
          @if (formMode() === 'Beneficiaries') {
            <app-family-picker
              [label]="'الأسرة ' + (i + 1)"
              [value]="l.familyId"
              [selectedLabel]="l.familyLabel"
              (valueChange)="patchLine(i, { familyId: $event })"
              (selectedLabelChange)="patchLine(i, { familyLabel: $event })"
            />
          }
          @if (formMode() === 'Sponsor') {
            <ams-supplier-lookup-picker
              [label]="'الكفيل / المتبرع ' + (i + 1)"
              type="Donor"
              placeholder="ابحث عن كفيل أو متبرع…"
              [search]="searchSuppliers"
              [selectedLabel]="l.supplierLabel"
              [value]="l.supplierId"
              (valueChange)="pickSupplier(i, $event)"
            />
          }
          <ams-field
            [label]="'الحصص ' + (i + 1)"
            kind="number"
            [minValue]="1"
            [step]="1"
            [value]="l.quantity"
            (valueChange)="patchLine(i, { quantity: toNumber($event) })"
          />
          @if (canOverride()) {
            <ams-field
              [label]="'دفعة محددة ' + (i + 1)"
              kind="select"
              [optional]="true"
              emptyLabel="الأقرب انتهاءً (تلقائي)"
              [options]="batchOptions(l.mealId)"
              [value]="l.overrideBatchId"
              (valueChange)="patchLine(i, { overrideBatchId: $any($event) ?? '' })"
            />
          }
          <div class="actions">
            <ams-button variant="ghost" size="sm" [disabled]="lines().length === 1" (click)="removeLine(i)">حذف السطر</ams-button>
          </div>
        </div>
      }
      <ams-button variant="secondary" size="sm" (click)="addLine()">+ سطر</ams-button>

      <div qcDetails>
        @if (formMode() !== 'Bulk') {
          <ams-field kind="textarea" label="ملاحظة للمستلم" [value]="recipientNote()" (valueChange)="recipientNote.set($any($event) ?? '')" />
        }
      </div>
      @if (error(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>
    <app-kitchen-record-window [recordId]="openId()" title="الصرف" route="/kitchen/meal-distributions" (closed)="closeRecord()">
      @if (openId(); as rid) {
        <app-kitchen-meal-distribution-page [recordId]="rid" (left)="closeRecord()" />
      }
    </app-kitchen-record-window>
  `,
  styleUrl: '../store/kw-tabs.scss',
})
export class MealDistributionsList {
  /** K-R3 (record A): the row opened in its floating window. */
  protected readonly openId = signal<string | null>(null);
  protected openRecord(id: string): void {
    this.openId.set(id);
  }
  protected closeRecord(): void {
    this.openId.set(null);
    this.distributions.reload();
  }
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly masters = inject(KitchenMastersApiService);
  private readonly scope = inject(ScopeStore);
  private readonly gate = inject(KitchenWriteGate);
  private readonly router = inject(Router);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly referenceStore = inject(ReferenceStore);
  private readonly permissions = inject(PermissionService);
  protected readonly columns = COLUMNS;
  protected readonly modeOptions = MODE_OPTIONS;
  protected readonly searchSuppliers = this.referenceStore.searchSuppliers;

  protected readonly chip = signal('all');
  protected readonly search = signal('');
  protected readonly mode = signal('');
  protected readonly headerKitchen = computed(() => this.scope.selectedKitchenId());
  protected readonly canCreate = computed(
    () => this.permissions.has(KitchenPermissions.MealDistributions.Create) && this.gate.canCreateFor(this.headerKitchen()),
  );
  protected readonly canOverride = computed(
    () => this.permissions.has(KitchenPermissions.MealDistributions.OverrideBatch) && this.permissions.has(KitchenPermissions.Stock.View),
  );

  protected readonly distributions = safeRxResource({
    params: () => ({ kitchenId: this.headerKitchen(), status: null, mode: this.mode() || null }),
    stream: ({ params }) => this.api.distributions(params),
  });
  protected readonly rows = computed(() => this.distributions.value() ?? []);
  protected readonly filtered = computed(() =>
    this.rows().filter(
      (r) => (this.chip() === 'all' || r.status === this.chip()) && matchesSearch(this.search(), r.number, r.destinationNameAr, r.recipientNote, r.receiverName),
    ),
  );
  protected readonly chips = computed(() =>
    statusChips(STATUS_ORDER, ENUM_LABELS.mealDistributionStatus, this.distributions.hasValue() ? countBy(this.rows(), (r) => r.status) : null, this.chip()),
  );
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const rows = this.rows();
    const open = rows.filter((r) => r.status === 'Draft' || r.status === 'Approved');
    const today = todayCairo();
    return [
      { key: 'open', label: 'بانتظار الصرف', value: number(open.length), tone: open.length ? 'accent' : null },
      { key: 'transit', label: 'مصروف لم يُسلَّم', value: number(rows.filter((r) => r.status === 'Dispatched').length) },
      { key: 'today', label: 'مخطط اليوم', value: number(rows.filter((r) => r.plannedDate === today && r.status !== 'Cancelled').length) },
      { key: 'delivered', label: 'حصص مسلَّمة', value: number(rows.reduce((a, r) => a + (r.delivered ?? 0), 0)) },
    ];
  });
  protected readonly paging = new PagingQuery(() => [this.headerKitchen(), this.chip(), this.mode(), this.search()], {
    ready: () => this.scope.kitchenScopeLoaded(),
    total: () => this.filtered().length,
  });
  protected readonly page = computed(() => clientPage(this.filtered(), this.paging.page(), this.paging.pageSize()));

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly createOpen = signal(false);
  protected readonly kitchenId = signal('');
  protected readonly formMode = signal<string>('Beneficiaries');
  protected readonly plannedDate = signal('');
  protected readonly destinationId = signal('');
  protected readonly recipientNote = signal('');
  protected readonly lines = signal<readonly DraftLine[]>([EMPTY_LINE]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);
  private readonly formKitchen = computed(() => this.headerKitchen() ?? (this.kitchenId() || null));

  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() =>
    this.scope
      .kitchenScope()
      .kitchens.filter((k) => k.isActive && this.scope.canOperateKitchen(k.id))
      .map((k) => ({ value: k.id, label: k.nameAr })),
  );
  private readonly destinations = safeRxResource({
    params: () => (this.createOpen() && this.permissions.has(KitchenPermissions.Destinations.View) ? true : undefined),
    stream: ({ params }) => (params ? this.masters.destinations() : of([])),
  });
  protected readonly destinationOptions = computed<readonly FieldOption[]>(() =>
    (this.destinations.value() ?? [])
      .filter((d) => d.isActive)
      .map((d) => ({ value: d.id, label: `${d.nameAr} (${enumLabel('destinationType', d.type)})` })),
  );
  /** Available batches of the kitchen: the meals that can be served now, and the batches an override may name. */
  private readonly batches = safeRxResource({
    params: () => {
      const k = this.formKitchen();
      return this.createOpen() && k && this.permissions.has(KitchenPermissions.Stock.View) ? { kitchenId: k, status: 'Available' } : undefined;
    },
    stream: ({ params }) => this.api.batches(params),
  });
  protected readonly mealOptions = computed<readonly FieldOption[]>(() => {
    const options = new Map<string, string>();
    if (this.permissions.has(KitchenPermissions.Meals.View)) {
      for (const m of this.referenceStore.activeMeals().values()) options.set(m.id, m.nameAr);
    }
    for (const b of this.batches.value() ?? []) if (!options.has(b.mealId) && b.mealNameAr) options.set(b.mealId, b.mealNameAr);
    const available = new Map<string, number>();
    for (const b of this.batches.value() ?? []) available.set(b.mealId, (available.get(b.mealId) ?? 0) + b.remaining);
    return [...options]
      .map(([value, name]) => ({ value, label: available.has(value) ? `${name} (متاح ${number(available.get(value))})` : name }))
      .sort((a, b) => a.label.localeCompare(b.label, 'ar'));
  });

  constructor() {
    openOnNewParam(
      () => this.canCreate(),
      () => this.scope.kitchenScopeLoaded(),
      () => this.openCreate(),
    );
  }

  protected readonly rowId = (row: MealDistributionSummary) => row.id;
  protected readonly cellText = (row: MealDistributionSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'mode':
        return enumLabel('mealDistributionMode', row.mode);
      case 'recipient':
        return recipientText(row);
      case 'planned':
        return formatDateOnly(row.plannedDate);
      case 'qty':
        return `${number(row.requested)} / ${number(row.dispatched)} / ${number(row.delivered)}`;
      case 'status':
        return this.pill(row.status).label;
      default:
        return '';
    }
  };

  protected pill(status: string) {
    return kitchenPill('mealDistributionStatus', status);
  }

  protected openPage(id: string): void {
    void this.router.navigate(['/kitchen/meal-distributions', id]);
  }

  protected batchOptions(mealId: string): readonly FieldOption[] {
    return (this.batches.value() ?? [])
      .filter((b) => b.mealId === mealId && b.remaining > 0)
      .map((b) => ({ value: b.id, label: `${b.number} (متبقٍ ${number(b.remaining)})` }));
  }

  protected toNumber(value: string | number | null): number | null {
    const n = value === null || value === '' ? null : Number(value);
    return n !== null && Number.isFinite(n) ? n : null;
  }

  protected setMode(mode: string): void {
    this.formMode.set(mode);
    if (mode !== 'Beneficiaries') this.lines.update((ls) => ls.map((l) => ({ ...l, familyId: null, familyLabel: null })));
    if (mode !== 'Sponsor') this.lines.update((ls) => ls.map((l) => ({ ...l, supplierId: null, supplierLabel: null })));
  }

  protected patchLine(i: number, patch: Partial<DraftLine>): void {
    this.lines.update((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));
  }

  /** The picker's row label, kept beside the id so the chosen donor stays named. */
  protected async pickSupplier(i: number, id: string | null): Promise<void> {
    this.patchLine(i, { supplierId: id, supplierLabel: null });
    if (!id) return;
    const rows = await this.referenceStore.searchSuppliers({ search: '', type: 'Donor' }).catch(() => []);
    const row = rows.find((r) => r.id === id) ?? this.referenceStore.suppliers().get(id);
    if (row) this.patchLine(i, { supplierLabel: row.nameAr });
  }

  protected addLine(): void {
    this.lines.update((ls) => [...ls, EMPTY_LINE]);
  }

  protected removeLine(i: number): void {
    this.lines.update((ls) => ls.filter((_, j) => j !== i));
  }

  protected openCreate(): void {
    this.kitchenId.set(this.headerKitchen() ?? this.kitchenOptions()[0]?.value ?? '');
    this.formMode.set('Beneficiaries');
    this.plannedDate.set(todayCairo());
    this.destinationId.set('');
    this.recipientNote.set('');
    this.lines.set([EMPTY_LINE]);
    this.error.set(null);
    this.createOpen.set(true);
  }

  protected async create(): Promise<void> {
    const kitchenId = this.formKitchen();
    if (!kitchenId) {
      this.error.set('اختر المطبخ.');
      return;
    }
    if (!this.plannedDate()) {
      this.error.set('اختر التاريخ المخطط.');
      return;
    }
    const mode = this.formMode();
    if (mode === 'Destination' && !this.destinationId()) {
      this.error.set('اختر جهة الصرف.');
      return;
    }
    if (mode === 'Bulk' && !this.recipientNote().trim()) {
      this.error.set('اكتب المستلم في الصرف العام.');
      return;
    }
    const lines: NewMealDistributionLine[] = [];
    for (const [i, l] of this.lines().entries()) {
      if (!l.mealId) {
        this.error.set(`اختر وجبة السطر ${i + 1}.`);
        return;
      }
      if (mode === 'Beneficiaries' && !l.familyId) {
        this.error.set(`اختر أسرة السطر ${i + 1}.`);
        return;
      }
      if (mode === 'Sponsor' && !l.supplierId) {
        this.error.set(`اختر الكفيل أو المتبرع للسطر ${i + 1}.`);
        return;
      }
      if (l.quantity === null || !Number.isInteger(l.quantity) || l.quantity < 1) {
        this.error.set(`حصص السطر ${i + 1} عدد صحيح أكبر من صفر.`);
        return;
      }
      lines.push({
        mealId: l.mealId,
        familyId: mode === 'Beneficiaries' ? l.familyId : null,
        supplierId: mode === 'Sponsor' ? l.supplierId : null,
        quantity: l.quantity,
        overrideBatchId: this.canOverride() && l.overrideBatchId ? l.overrideBatchId : null,
      });
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.createDistribution({
          kitchenId,
          seasonId: null,
          mode,
          destinationId: mode === 'Destination' ? this.destinationId() : null,
          recipientNote: this.recipientNote().trim() || null,
          plannedDate: this.plannedDate(),
          lines,
        }),
      );
      this.toast.show('حُفظ الصرف كمسودة.', 'success');
      this.createOpen.set(false);
      this.distributions.reload();
      this.openPage(id);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
    } finally {
      this.busy.set(false);
    }
  }
}
