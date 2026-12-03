import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { formatInstantCairo } from '@core/date/date';
import { money, number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { MealBatchSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ENUM_LABELS } from '@util/enum-labels';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, TableColumn } from '@ui/table/table';
import { AmsUseBy } from '@ui/use-by/use-by';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { kitchenPill } from '../shared/kitchen-pill';
import { LineNamesStore } from '@data/kitchen/line-names.store';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الدفعة' },
  { key: 'meal', label: 'الوجبة' },
  { key: 'line', label: 'البند' },
  { key: 'produced', label: 'أُنتج', numeric: true },
  { key: 'distributed', label: 'صُرف', numeric: true },
  { key: 'wasted', label: 'هُدر', numeric: true },
  { key: 'remaining', label: 'المتبقي', numeric: true },
  { key: 'useBy', label: 'الصلاحية' },
  { key: 'status', label: 'الحالة' },
];

const STATUS_ORDER = ['Available', 'Expired', 'Depleted'];
const EXPIRING_OPTIONS: readonly FieldOption[] = [6, 12, 24, 48].map((h) => ({ value: String(h), label: `خلال ${h} ساعة` }));

/**
 * KW6 (BRD MB-1..MB-8, prototype `meals` «الوجبات الجاهزة») — one meal batch per confirmed run. Filters: status, meal and
 * «تنتهي خلال». The countdown runs to the batch's use-by; the drawer (`?open=`) shows MB-8 (produced = distributed + wasted
 * + remaining), the unit cost («—» without `Kitchen.Costing.View`), «هدر» (opens a meal waste for this batch) and the kitchen
 * delete dialog (`Kitchen.MealWaste.Delete`).
 */
@Component({
  selector: 'app-kitchen-meal-batches-list',
  imports: [
    RouterLink,
    AmsButton,
    AmsDialog,
    AmsEmpty,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsTable,
    AmsUseBy,
    AmsCellTemplateDirective,
    KitchenDeleteDialog,
    KitchenListShell,
  ],
  template: `
    <div class="pagehead">
      <div>
        <h1>الوجبات الجاهزة</h1>
        <p>دفعة لكل تشغيل مؤكد. تُصرف بالأقرب انتهاءً أولًا؛ المنتهية لا تُصرف ويهدرها النظام تلقائيًا.</p>
      </div>
    </div>

    <app-kitchen-list-shell
      testId="batches"
      searchPlaceholder="ابحث برقم الدفعة أو الوجبة أو البند"
      [(search)]="search"
      [kpis]="kpis()"
      [chips]="chips()"
      [(chip)]="chip"
      [hasFilters]="true"
      [filtersChosen]="(mealId() ? 1 : 0) + (expiring() ? 1 : 0)"
      [total]="filtered().length"
      unit="دفعة"
      (cleared)="mealId.set(''); expiring.set('')"
    >
      <div shellFilters>
        <ams-field
          label="الوجبة"
          kind="select"
          [optional]="true"
          emptyLabel="كل الوجبات"
          [options]="mealOptions()"
          [value]="mealId()"
          (valueChange)="mealId.set($any($event) ?? '')"
        />
        <ams-field
          label="تنتهي"
          kind="select"
          [optional]="true"
          emptyLabel="في أي وقت"
          [options]="expiringOptions"
          [value]="expiring()"
          (valueChange)="expiring.set($any($event) ?? '')"
        />
      </div>
    @if (batches.isLoading() && !batches.hasValue()) {
      <div class="loading">جارٍ التحميل…</div>
    } @else if (batches.error()) {
      <p class="inline-error" role="alert">تعذّر تحميل الدفعات. <ams-button size="sm" (click)="batches.reload()">إعادة المحاولة</ams-button></p>
    } @else if (filtered().length === 0) {
      <ams-empty [message]="rows().length ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد دفعات وجبات.'" />
    } @else {
      @if (open().length) {
        <ams-paged-table
          label="دفعات الوجبات"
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
          (rowClicked)="drawer.open($event.id)"
        >
          <ng-template amsCellTemplate="number" let-row><span class="ltr">{{ row.number }}</span></ng-template>
          <ng-template amsCellTemplate="useBy" let-row><ams-use-by [useBy]="row.useByUtc" /></ng-template>
          <ng-template amsCellTemplate="remaining" let-row><strong dir="ltr">{{ number(row.remaining) }}</strong></ng-template>
          <ng-template amsCellTemplate="status" let-row>
            @if (canDistribute()) {
              <ams-button size="sm" variant="secondary" (click)="$event.stopPropagation(); distribute()" [attr.data-testid]="'kmb-give-' + row.number">صرف</ams-button>
            } @else {
              <ams-pill [variant]="pill(row.status).variant">{{ pill(row.status).label }}</ams-pill>
            }
          </ng-template>
        </ams-paged-table>
      } @else {
        <ams-empty message="لا دفعات متاحة للصرف الآن." />
      }
      @if (done().length) {
        <details class="done-group" data-testid="kmb-done">
          <summary>منتهية ونافدة (<span dir="ltr">{{ done().length }}</span>)</summary>
          <ams-table label="دفعات منتهية ونافدة" [stack]="true" [columns]="columns" [rows]="done()" [rowId]="rowId" [cellText]="cellText" (rowClicked)="drawer.open($event.id)">
            <ng-template amsCellTemplate="number" let-row><span class="ltr">{{ row.number }}</span></ng-template>
            <ng-template amsCellTemplate="useBy" let-row>{{ row.status === 'Depleted' ? '—' : formatInstantCairo(row.useByUtc) }}</ng-template>
            <ng-template amsCellTemplate="status" let-row>
              <ams-pill [variant]="pill(row.status).variant">{{ pill(row.status).label }}</ams-pill>
            </ng-template>
          </ams-table>
        </details>
      }
    }
    </app-kitchen-list-shell>

    <ams-dialog [open]="selected() !== null" [title]="selected() ? 'دفعة ' + selected()!.number : ''" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="record-window" (closed)="drawer.close()">
      @if (selected(); as b) {
        <dl class="kv">
          <dt>الوجبة</dt>
          <dd>{{ b.mealNameAr ?? '—' }}</dd>
          <dt>الحالة</dt>
          <dd><ams-pill [variant]="pill(b.status).variant">{{ pill(b.status).label }}</ams-pill></dd>
          <dt>البند</dt>
          <dd>@if (canOpenLine()) {<a [routerLink]="['/kitchen/lines', b.lineId]">{{ b.lineNumber ? lineNames.label(b.lineId, b.lineNumber) : 'فتح البند' }}</a>} @else {<span>{{ lineNames.label(b.lineId, b.lineNumber) }}</span>}</dd>
          <dt>الراعي</dt>
          <dd>{{ sponsorName(b.sponsorSupplierId) }}</dd>
          <dt>وقت الإنتاج</dt>
          <dd>{{ formatInstantCairo(b.producedAtUtc) }}</dd>
          <dt>صالحة حتى</dt>
          <dd>{{ formatInstantCairo(b.useByUtc) }}</dd>
          <dt>المواد للحصة</dt>
          <dd>{{ money(b.materialsUnitCost) }}</dd>
          <dt>تكاليف أخرى للحصة</dt>
          <dd>{{ money(b.otherUnitCost) }}</dd>
          <dt>تكلفة الحصة</dt>
          <dd>{{ money(b.unitCost) }}</dd>
        </dl>
        <h3 class="section-h">ميزان الدفعة</h3>
        <table class="lines">
          <tbody>
            <tr><td>أُنتج</td><td class="num">{{ number(b.produced) }}</td></tr>
            <tr><td>صُرف</td><td class="num">{{ number(b.distributed) }}</td></tr>
            <tr><td>هُدر</td><td class="num">{{ number(b.wasted) }}</td></tr>
            <tr><td>المتبقي</td><td class="num">{{ number(b.remaining) }}</td></tr>
          </tbody>
        </table>
        @if (b.produced !== b.distributed + b.wasted + b.remaining) {
          <p class="note note--danger">الميزان لا يتطابق: المنتج لا يساوي المصروف + الهدر + المتبقي.</p>
        }
        <div class="actions" style="margin-top: var(--s4)">
          @if (b.status === 'Available' && b.remaining > 0 && canDistribute()) {
            <ams-button (click)="distribute()" data-testid="kmb-give">صرف</ams-button>
          }
          @if (b.remaining > 0 && permissions.has(P.MealWaste.Create)) {
            <ams-button variant="secondary" (click)="waste(b)" data-testid="kmb-waste">هدر من الدفعة</ams-button>
          }
          @if (canDelete) {
            <ams-button variant="ghost" (click)="deleteDialog().start()">حذف</ams-button>
          }
        </div>
      }
    </ams-dialog>

    <app-kitchen-delete-dialog kind="batch" label="دفعة الوجبات" [id]="drawer.id()" (deleted)="onDeleted()" />
  `,
  styles: `
    .done-group {
      margin-top: var(--s4);
      color: var(--text-2);
    }
    .done-group summary {
      cursor: pointer;
      padding: var(--s2) 0;
      font-weight: 600;
    }
    .done-group[open] summary {
      margin-bottom: var(--s2);
    }
  `,
  styleUrl: '../store/kw-tabs.scss',
})
export class MealBatchesList {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly scope = inject(ScopeStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  /** The line card is `Kitchen.Production.View` (route guard); without it the line number is plain text. */
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly P = KitchenPermissions;
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly expiringOptions = EXPIRING_OPTIONS;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly number = number;
  protected readonly money = money;
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'batch');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly mealId = signal('');
  protected readonly expiring = signal('');
  private readonly kitchenId = computed(() => this.scope.selectedKitchenId());

  protected readonly batches = safeRxResource({
    params: () => ({
      kitchenId: this.kitchenId(),
      status: null,
      mealId: this.mealId() || null,
      expiringWithinHours: this.expiring() ? Number(this.expiring()) : null,
    }),
    stream: ({ params }) => this.api.batches(params),
  });
  protected readonly lineNames = inject(LineNamesStore);
  protected readonly rows = computed(() => this.batches.value() ?? []);
  private readonly resolveNames = effect(() => this.lineNames.resolve(this.rows().map((r) => r.lineId)));
  /** The meals the kitchen has batches of (names from the batches themselves - no meal-list read needed). */
  private readonly knownMeals = signal<ReadonlyMap<string, string>>(new Map());
  protected readonly mealOptions = computed<readonly FieldOption[]>(() =>
    [...this.knownMeals()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'ar')),
  );
  protected readonly filtered = computed(() =>
    this.rows().filter((r) => (this.chip() === 'all' || r.status === this.chip()) && matchesSearch(this.search(), r.number, r.mealNameAr, r.lineNumber, this.lineNames.label(r.lineId, r.lineNumber))),
  );
  protected readonly chips = computed(() =>
    statusChips(STATUS_ORDER, ENUM_LABELS.mealBatchStatus, this.batches.hasValue() ? countBy(this.rows(), (r) => r.status) : null, this.chip()),
  );
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const open = this.rows().filter((r) => r.status === 'Available');
    const soon = open.filter((r) => r.hoursLeft <= 24);
    return [
      { key: 'available', label: 'حصص متاحة', value: number(open.reduce((a, r) => a + r.remaining, 0)) },
      { key: 'batches', label: 'دفعات متاحة', value: number(open.length) },
      { key: 'soon', label: 'تنتهي خلال 24 ساعة', value: number(soon.length), tone: soon.length ? 'warn' : null },
    ];
  });
  /** Ready meals A: the batches that can still be given, nearest use-by first (the order dispatch draws them in). */
  protected readonly open = computed(() =>
    this.filtered()
      .filter((r) => r.status === 'Available')
      .slice()
      .sort((a, b) => a.useByUtc.localeCompare(b.useByUtc) || a.number.localeCompare(b.number)),
  );
  /** Expired and depleted batches: history, shown muted under the open ones. */
  protected readonly done = computed(() =>
    this.filtered()
      .filter((r) => r.status !== 'Available')
      .slice()
      .sort((a, b) => b.useByUtc.localeCompare(a.useByUtc)),
  );
  protected readonly canDistribute = computed(() => this.permissions.has(KitchenPermissions.MealDistributions.Create));
  protected readonly paging = new PagingQuery(() => [this.kitchenId(), this.chip(), this.search(), this.mealId(), this.expiring()], {
    ready: () => this.scope.kitchenScopeLoaded(),
    total: () => this.open().length,
  });
  protected readonly page = computed(() => clientPage(this.open(), this.paging.page(), this.paging.pageSize()));
  protected readonly selected = computed(() => {
    const id = this.drawer.id();
    return id ? (this.rows().find((r) => r.id === id) ?? null) : null;
  });

  constructor() {
    effect(() => {
      const rows = this.rows();
      const known = new Map(this.knownMeals());
      let changed = false;
      for (const r of rows) {
        if (!known.has(r.mealId) && r.mealNameAr) {
          known.set(r.mealId, r.mealNameAr);
          changed = true;
        }
      }
      if (changed) this.knownMeals.set(known);
      this.referenceStore.resolveSuppliers(rows.map((r) => r.sponsorSupplierId).filter((id): id is string => !!id));
    });
  }

  protected readonly rowId = (row: MealBatchSummary) => row.id;
  protected readonly cellText = (row: MealBatchSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'meal':
        return row.mealNameAr ?? '—';
      case 'line':
        return this.lineNames.label(row.lineId, row.lineNumber);
      case 'produced':
        return number(row.produced);
      case 'distributed':
        return number(row.distributed);
      case 'wasted':
        return number(row.wasted);
      case 'remaining':
        return number(row.remaining);
      case 'useBy':
        return formatInstantCairo(row.useByUtc);
      case 'status':
        return this.pill(row.status).label;
      default:
        return '';
    }
  };

  protected pill(status: string) {
    return kitchenPill('mealBatchStatus', status);
  }

  protected sponsorName(id: string | null): string {
    return id ? (this.referenceStore.suppliers().get(id)?.nameAr ?? '—') : '—';
  }

  /** «صرف»: the distributions tab's own create window (dispatch picks batches nearest use-by first). */
  protected distribute(): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { tab: 'distributions', new: '1', open: null }, queryParamsHandling: 'merge' });
  }

  /** «هدر» from a batch: the meal-waste tab's own create form, preset to this batch. */
  protected waste(b: MealBatchSummary): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams: { tab: 'waste', new: '1', batch: b.id, open: null }, queryParamsHandling: 'merge' });
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.batches.reload();
  }
}
