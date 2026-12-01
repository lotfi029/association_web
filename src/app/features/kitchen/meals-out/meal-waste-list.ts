import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenMealsOutApiService } from '@data/kitchen/kitchen-meals-out-api.service';
import type { MealWasteSummary } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ENUM_LABELS, enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { KitchenWriteGate } from '../shared/kitchen-write-gate';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'batch', label: 'الدفعة' },
  { key: 'quantity', label: 'الحصص', numeric: true },
  { key: 'reason', label: 'السبب' },
  { key: 'source', label: 'المصدر' },
  { key: 'by', label: 'سجّله' },
  { key: 'created', label: 'التاريخ' },
];

const REASONS = ['Expired', 'Spoiled', 'Leftover', 'Other'];
const REASON_OPTIONS: readonly FieldOption[] = REASONS.map((r) => ({ value: r, label: enumLabel('mealWasteReason', r) }));

/**
 * KW6 (BRD MB-6, MB-7, prototype `meals` «هدر الوجبات») — meal waste (`KMX_`): by hand from a batch (Expired / Spoiled /
 * Leftover / Other, never more than the batch has), by the expiry job, or a delivery shortfall. «هدر جديد» (and «هدر من
 * الدفعة» on a batch, `?new=1&batch=`) opens the quick-create form; the drawer (`?open=`) holds the kitchen delete dialog.
 */
@Component({
  selector: 'app-kitchen-meal-waste-list',
  imports: [RouterLink, KitchenListShell, AmsButton, AmsDialog, AmsEmpty, AmsField, AmsPagedTable, AmsQuickCreate, AmsCellTemplateDirective, KitchenDeleteDialog],
  template: `
    <div class="pagehead">
      <div>
        <h1>هدر الوجبات</h1>
        <p>حصص هُدرت من دفعة: يدويًا، أو تلقائيًا عند انتهاء الصلاحية، أو نقصًا عند التسليم.</p>
      </div>
      @if (canCreate()) {
        <div class="actions">
          <ams-button variant="primary" (click)="openCreate(null)" data-testid="kmx-new">هدر جديد</ams-button>
        </div>
      }
    </div>

    <app-kitchen-list-shell
      testId="waste"
      searchPlaceholder="ابحث برقم الهدر أو الدفعة"
      [(search)]="search"
      [kpis]="kpis()"
      [chips]="chips()"
      chipsLabel="السبب"
      [(chip)]="chip"
      [total]="filtered().length"
      unit="هدر"
    >
      @if (waste.isLoading() && !waste.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (waste.error()) {
        <p class="inline-error" role="alert">تعذّر تحميل الهدر. <ams-button size="sm" (click)="waste.reload()">إعادة المحاولة</ams-button></p>
      } @else if (filtered().length === 0) {
        <ams-empty [message]="rows().length ? 'لا نتائج لهذه الفلاتر.' : 'لا يوجد هدر مسجّل.'" />
      } @else {
        <ams-paged-table
          label="هدر الوجبات"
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
        </ams-paged-table>
      }
    </app-kitchen-list-shell>

    <ams-dialog [open]="selected() !== null" [title]="selected() ? 'هدر ' + selected()!.number : ''" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="record-window" (closed)="drawer.close()">
      @if (selected(); as w) {
        <dl class="kv">
          <dt>الدفعة</dt>
          <dd><span class="ltr">{{ w.batchNumber ?? '—' }}</span></dd>
          <dt>الحصص</dt>
          <dd>{{ number(w.quantity) }}</dd>
          <dt>السبب</dt>
          <dd>{{ enumLabel('mealWasteReason', w.reason) }}</dd>
          <dt>المصدر</dt>
          <dd>
            @if (w.sourceDistributionId) {
              <a [routerLink]="['/kitchen/meal-distributions', w.sourceDistributionId]">نقص عند تسليم صرف</a>
            } @else {
              {{ sourceText(w) }}
            }
          </dd>
          <dt>البند</dt>
          <dd>
            @if (w.lineId) {
              @if (canOpenLine()) {<a [routerLink]="['/kitchen/lines', w.lineId]">فتح البند</a>} @else {<span>بند الإنتاج</span>}
            } @else {
              —
            }
          </dd>
          <dt>سجّله</dt>
          <dd>{{ employeeName(w.employeeId) }}</dd>
          <dt>التاريخ</dt>
          <dd>{{ formatInstantCairo(w.createdAtUtc) }}</dd>
          <dt>ملاحظات</dt>
          <dd>{{ w.notes || '—' }}</dd>
        </dl>
        @if (canDelete) {
          <div class="actions">
            <ams-button variant="ghost" (click)="deleteDialog().start()">حذف</ams-button>
          </div>
        }
      }
    </ams-dialog>

    <ams-quick-create [(open)]="createOpen" title="هدر وجبات" saveLabel="تسجيل الهدر" [busy]="busy()" (saved)="create()">
      <div class="formgrid">
        <ams-field label="الدفعة" kind="select" [options]="batchOptions()" [value]="batchId()" (valueChange)="batchId.set($any($event) ?? '')" />
        <ams-field
          label="عدد الحصص"
          kind="number"
          [minValue]="1"
          [maxValue]="maxQty()"
          [step]="1"
          [value]="quantity()"
          (valueChange)="setQuantity($event)"
        />
        <ams-field label="السبب" kind="select" [options]="reasonOptions" [value]="reason()" (valueChange)="reason.set($any($event) ?? 'Spoiled')" />
      </div>
      <div qcDetails>
        <ams-field kind="textarea" label="ملاحظات" [value]="notes()" (valueChange)="notes.set($any($event) ?? '')" />
      </div>
      @if (error(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>

    <app-kitchen-delete-dialog kind="waste" label="الهدر" [id]="drawer.id()" (deleted)="onDeleted()" />
  `,
  styleUrl: '../store/kw-tabs.scss',
})
export class MealWasteList {
  private readonly api = inject(KitchenMealsOutApiService);
  private readonly scope = inject(ScopeStore);
  private readonly gate = inject(KitchenWriteGate);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly referenceStore = inject(ReferenceStore);
  protected readonly permissions = inject(PermissionService);
  /** The line card is `Kitchen.Production.View` (route guard); without it the line number is plain text. */
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly reasonOptions = REASON_OPTIONS;
  protected readonly enumLabel = enumLabel;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly number = number;
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'waste');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  private readonly kitchenId = computed(() => this.scope.selectedKitchenId());
  /** A batch belongs to one kitchen; «كل المطابخ» still lets the form pick any batch in scope (the server checks it). */
  protected readonly canCreate = computed(() => this.permissions.has(KitchenPermissions.MealWaste.Create) && this.gate.canCreateFor(this.kitchenId()));

  protected readonly waste = safeRxResource({
    params: () => ({ kitchenId: this.kitchenId() }),
    stream: ({ params }) => this.api.waste(params),
  });
  protected readonly rows = computed(() => this.waste.value() ?? []);
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly filtered = computed(() =>
    this.rows().filter((r) => (this.chip() === 'all' || r.reason === this.chip()) && matchesSearch(this.search(), r.number, r.batchNumber)),
  );
  protected readonly chips = computed(() =>
    statusChips(REASONS, ENUM_LABELS.mealWasteReason, this.waste.hasValue() ? countBy(this.rows(), (r) => r.reason) : null, this.chip()),
  );
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const rows = this.rows();
    return [
      { key: 'records', label: 'سجلات الهدر', value: number(rows.length) },
      { key: 'servings', label: 'الحصص المهدرة', value: number(rows.reduce((a, r) => a + r.quantity, 0)), tone: rows.length ? 'warn' : null },
      { key: 'auto', label: 'تلقائي (انتهاء الصلاحية)', value: number(rows.filter((r) => !r.employeeId && !r.sourceDistributionId).length) },
    ];
  });
  protected readonly paging = new PagingQuery(() => [this.kitchenId(), this.chip(), this.search()], {
    ready: () => this.scope.kitchenScopeLoaded(),
    total: () => this.filtered().length,
  });
  protected readonly page = computed(() => clientPage(this.filtered(), this.paging.page(), this.paging.pageSize()));
  protected readonly selected = computed(() => {
    const id = this.drawer.id();
    return id ? (this.rows().find((r) => r.id === id) ?? null) : null;
  });

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly createOpen = signal(false);
  protected readonly batchId = signal('');
  protected readonly quantity = signal<number | null>(null);
  protected readonly reason = signal('Spoiled');
  protected readonly notes = signal('');
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly batches = safeRxResource({
    params: () => (this.createOpen() && this.permissions.has(KitchenPermissions.Stock.View) ? { kitchenId: this.kitchenId() } : undefined), // Available and Expired: the API accepts waste on an expired batch
    stream: ({ params }) => this.api.batches(params),
  });
  protected readonly batchOptions = computed<readonly FieldOption[]>(() =>
    (this.batches.value() ?? [])
      .filter((b) => b.remaining > 0)
      .map((b) => ({ value: b.id, label: `${b.number} — ${b.mealNameAr ?? '—'} (متبقٍ ${number(b.remaining)})` })),
  );
  protected readonly maxQty = computed(() => (this.batches.value() ?? []).find((b) => b.id === this.batchId())?.remaining ?? null);

  constructor() {
    const presetBatch = inject(ActivatedRoute).snapshot.queryParamMap.get('batch');
    effect(() => this.referenceStore.resolveEmployeeNames(this.rows().map((r) => r.employeeId).filter((id): id is string => !!id)));
    openOnNewParam(
      () => this.canCreate(),
      () => this.scope.kitchenScopeLoaded(),
      () => this.openCreate(presetBatch),
      ['batch'],
    );
  }

  protected readonly rowId = (row: MealWasteSummary) => row.id;
  protected readonly cellText = (row: MealWasteSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'batch':
        return row.batchNumber ?? '—';
      case 'quantity':
        return number(row.quantity);
      case 'reason':
        return enumLabel('mealWasteReason', row.reason);
      case 'source':
        return this.sourceText(row);
      case 'by':
        return this.employeeName(row.employeeId);
      case 'created':
        return formatInstantCairo(row.createdAtUtc);
      default:
        return '';
    }
  };

  protected sourceText(w: MealWasteSummary): string {
    if (w.sourceDistributionId) return 'نقص عند التسليم';
    return w.employeeId ? 'يدوي' : 'تلقائي (انتهاء الصلاحية)';
  }

  protected employeeName(id: string | null): string {
    return id ? (this.referenceStore.employeeNames().get(id)?.fullNameAr ?? '—') : 'النظام';
  }

  protected setQuantity(value: string | number | null): void {
    const n = value === null || value === '' ? null : Number(value);
    this.quantity.set(n !== null && Number.isFinite(n) ? n : null);
  }

  protected openCreate(batchId: string | null): void {
    this.batchId.set(batchId ?? '');
    this.quantity.set(null);
    this.reason.set('Spoiled');
    this.notes.set('');
    this.error.set(null);
    this.createOpen.set(true);
  }

  protected async create(): Promise<void> {
    const q = this.quantity();
    if (!this.batchId()) {
      this.error.set('اختر الدفعة.');
      return;
    }
    if (q === null || !Number.isInteger(q) || q < 1) {
      this.error.set('عدد الحصص عدد صحيح أكبر من صفر.');
      return;
    }
    const max = this.maxQty();
    if (max !== null && q > max) {
      this.error.set(`المتبقي في الدفعة ${number(max)} حصة فقط.`);
      return;
    }
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.createWaste({ mealBatchId: this.batchId(), quantity: q, reason: this.reason(), notes: this.notes().trim() || null }));
      this.toast.show('سُجّل الهدر.', 'success');
      this.createOpen.set(false);
      this.waste.reload();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تسجيل الهدر.');
    } finally {
      this.busy.set(false);
    }
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.waste.reload();
  }
}
