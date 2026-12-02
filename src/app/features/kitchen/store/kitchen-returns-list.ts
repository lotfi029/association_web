import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, of } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import type { KitchenReturnSummary, MaterialQtyInput } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ReferenceLookupsApiService } from '@data/reference/services/reference-lookups-api.service';
import { ENUM_LABELS } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';
import { KitchenWriteGate } from '../shared/kitchen-write-gate';
import { StoreItemLine, StoreItemLines, validQty } from './store-item-lines';
import { LineNamesStore } from '@data/kitchen/line-names.store';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'line', label: 'البند' },
  { key: 'target', label: 'إلى المخزن' },
  { key: 'transfer', label: 'التحويل' },
  { key: 'items', label: 'الأصناف', numeric: true },
  { key: 'confirmed', label: 'التاريخ' },
  { key: 'status', label: 'الحالة' },
];

/** Lines a return may come from: anything approved (not a Draft, not cancelled). */
const RETURNABLE_LINE = new Set(['AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected', 'Ready', 'InProduction', 'PartiallyProduced', 'ToClose', 'Produced', 'ClosedShort']);

/**
 * KW5 (BRD KM-2, KM-3, prototype `kstore` «مرتجعات للمخزن») — kitchen returns to a main warehouse by V3 transfer: (a) from a
 * production line (subtracted from its materials balance, capped by the server at received − consumed − wasted − returned),
 * or (b) a general return from the shared stock (no line). The target is an ACTIVE MAIN warehouse only (the server answers
 * 409 `KitchenStock.ReturnTargetInvalid` otherwise). Items are offered from the kitchen store; values are null without
 * `Kitchen.Costing.View`.
 */
@Component({
  selector: 'app-kitchen-kitchen-returns-list',
  imports: [KitchenListShell, 
    RouterLink,
    AmsButton,
    AmsDialog,
    AmsEmpty,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsQuickCreate,
    AmsCellTemplateDirective,
    KitchenDeleteDialog,
    StoreItemLines,
  ],
  template: `
    <div class="pagehead">
      <div>
        <h1>مرتجعات للمخزن</h1>
        <p>إرجاع مواد من مخزن المطبخ إلى مخزن رئيسي بتحويل: من بند إنتاج (يُخصم من رصيد مواده) أو مرتجع عام من المخزون المشترك.</p>
      </div>
      @if (canCreate()) {
        <div class="actions">
          <ams-button variant="primary" (click)="openCreate()" data-testid="kret-new">مرتجع جديد</ams-button>
        </div>
      }
    </div>

    <app-kitchen-list-shell
      testId="kret"
      searchPlaceholder="ابحث برقم المرتجع أو البند أو التحويل"
      [(search)]="search"
      [chips]="chips()"
      [(chip)]="chip"
      [total]="filtered().length"
      unit="مرتجع"
    >
      @if (returns.isLoading() && !returns.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (returns.error()) {
        <p class="inline-error" role="alert">تعذّر تحميل المرتجعات. <ams-button size="sm" (click)="returns.reload()">إعادة المحاولة</ams-button></p>
      } @else if (filtered().length === 0) {
        <ams-empty [message]="rows().length ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد مرتجعات.'" />
      } @else {
        <ams-paged-table
          label="المرتجعات"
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
          <ng-template amsCellTemplate="status" let-row>
            <ams-pill [variant]="pill(row.status).variant">{{ pill(row.status).label }}</ams-pill>
          </ng-template>
        </ams-paged-table>
      }
    </app-kitchen-list-shell>

    <ams-dialog [open]="selected() !== null" [title]="selected() ? 'المرتجع ' + selected()!.number : ''" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="record-window" (closed)="drawer.close()">
      @if (selected(); as r) {
        <dl class="kv">
          <dt>الحالة</dt>
          <dd><ams-pill [variant]="pill(r.status).variant">{{ pill(r.status).label }}</ams-pill></dd>
          <dt>البند</dt>
          <dd>
            @if (r.lineId) {
              @if (canOpenLine()) {<a [routerLink]="['/kitchen/lines', r.lineId]">{{ r.lineNumber ? lineNames.label(r.lineId, r.lineNumber) : 'فتح البند' }}</a>} @else {<span>{{ lineNames.label(r.lineId, r.lineNumber) }}</span>}
            } @else {
              مرتجع عام
            }
          </dd>
          <dt>إلى المخزن</dt>
          <dd>{{ warehouseName(r.targetWarehouseId) }}</dd>
          <dt>التحويل</dt>
          <dd><span class="ltr">{{ r.transferDocumentNumber ?? '—' }}</span></dd>
          <dt>التاريخ</dt>
          <dd>{{ formatInstantCairo(r.confirmedAtUtc) }}</dd>
          <dt>السبب</dt>
          <dd>{{ r.reason || '—' }}</dd>
        </dl>
        <table class="lines">
          <thead>
            <tr>
              <th>الصنف</th>
              <th class="num">الكمية</th>
              <th class="num">القيمة</th>
            </tr>
          </thead>
          <tbody>
            @for (l of r.lines; track l.itemId) {
              <tr>
                <td>{{ l.itemNameAr ?? '—' }}</td>
                <td class="num">{{ number(l.qty) }}</td>
                <td class="num">{{ money(l.value) }}</td>
              </tr>
            }
          </tbody>
        </table>
        @if (canDelete) {
          <div class="actions" style="margin-top: var(--s4)">
            <ams-button variant="ghost" (click)="deleteDialog().start()">حذف</ams-button>
          </div>
        }
      }
    </ams-dialog>

    <ams-quick-create [(open)]="createOpen" title="مرتجع جديد للمخزن" saveLabel="إرسال المرتجع" [busy]="busy()" (saved)="create()">
      <div class="formgrid">
        <ams-field
          label="البند"
          kind="select"
          [optional]="true"
          emptyLabel="مرتجع عام (من المشترك)"
          [options]="lineOptions()"
          [value]="lineId()"
          (valueChange)="lineId.set($any($event) ?? '')"
        />
        <ams-field
          label="إلى المخزن"
          kind="select"
          [options]="targetOptions()"
          [value]="targetId()"
          (valueChange)="targetId.set($any($event) ?? '')"
        />
      </div>
      <h3 class="section-h">الأصناف</h3>
      @if (storeItems().length === 0) {
        <p class="muted">لا أصناف في مخزن المطبخ.</p>
      } @else {
        <app-store-item-lines [storeItems]="storeItems()" [(lines)]="lines" />
      }
      <div qcDetails>
        <ams-field kind="textarea" label="السبب" [value]="reason()" (valueChange)="reason.set($any($event) ?? '')" />
      </div>
      @if (error(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>

    <app-kitchen-delete-dialog kind="return" label="المرتجع" [id]="drawer.id()" (deleted)="onDeleted()" />
  `,
  styleUrl: './kw-tabs.scss',
})
export class KitchenReturnsList {
  private readonly api = inject(KitchenRunsApiService);
  private readonly production = inject(KitchenProductionApiService);
  private readonly lookups = inject(ReferenceLookupsApiService);
  private readonly scope = inject(ScopeStore);
  private readonly gate = inject(KitchenWriteGate);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  /** The line card is `Kitchen.Production.View` (route guard); without it the line number is plain text. */
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly number = number;
  protected readonly money = money;
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'return');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  private readonly kitchenId = computed(() => this.scope.selectedKitchenId());
  protected readonly canCreate = computed(
    () => !!this.kitchenId() && this.permissions.has(KitchenPermissions.MaterialReturns.Confirm) && this.permissions.has(KitchenPermissions.Stock.View) && this.gate.canCreateFor(this.kitchenId()),
  );

  protected readonly returns = safeRxResource({
    params: () => ({ kitchenId: this.kitchenId() }),
    stream: ({ params }) => this.api.returns(params),
  });
  protected readonly lineNames = inject(LineNamesStore);
  protected readonly rows = computed(() => this.returns.value() ?? []);
  private readonly resolveNames = effect(() => this.lineNames.resolve(this.rows().map((r) => r.lineId)));
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly filtered = computed(() =>
    this.rows().filter((r) => (this.chip() === 'all' || r.status === this.chip()) && matchesSearch(this.search(), r.number, r.lineNumber, this.lineNames.label(r.lineId, r.lineNumber), r.transferDocumentNumber, r.reason)),
  );
  protected readonly chips = computed(() =>
    statusChips(['Draft',  'Confirmed',  'Cancelled'], ENUM_LABELS.kitchenDocumentStatus, this.returns.hasValue() ? countBy(this.rows(), (r) => r.status) : null, this.chip()),
  );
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
  protected readonly lineId = signal('');
  protected readonly targetId = signal('');
  protected readonly reason = signal('');
  protected readonly lines = signal<readonly StoreItemLine[]>([{ itemId: '', qty: null }]);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  private readonly store = safeRxResource({
    params: () => (this.createOpen() && this.kitchenId() ? this.kitchenId()! : undefined),
    stream: ({ params }) => this.production.store(params),
  });
  protected readonly storeItems = computed(() => this.store.value()?.items ?? []);
  private readonly kitchenLines = safeRxResource({
    params: () => (this.createOpen() && this.kitchenId() && this.permissions.has(KitchenPermissions.Production.View) ? this.kitchenId()! : undefined),
    stream: ({ params }) => this.production.lines({ kitchenId: params }),
  });
  protected readonly lineOptions = computed<readonly FieldOption[]>(() =>
    (this.kitchenLines.value() ?? [])
      .filter((l) => RETURNABLE_LINE.has(l.status))
      .map((l) => ({ value: l.id, label: `${l.displayNameAr ?? l.mealNameAr ?? '—'} (${l.number})` })),
  );
  private readonly targets = safeRxResource({
    params: () => (this.createOpen() && this.permissions.has(KitchenPermissions.Kitchens.View) ? true : undefined),
    stream: ({ params }) => (params ? this.lookups.kitchenWarehouses() : of([])),
  });
  /** The lookup lists main warehouses only (default kind); the server accepts an active one only. */
  protected readonly targetOptions = computed<readonly FieldOption[]>(() =>
    (this.targets.value() ?? []).filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.nameAr })),
  );

  constructor() {
    effect(() => this.referenceStore.resolveWarehouses(this.rows().map((r) => r.targetWarehouseId)));
    openOnNewParam(
      () => this.canCreate(),
      () => this.scope.kitchenScopeLoaded(),
      () => this.openCreate(),
    );
  }

  protected readonly rowId = (row: KitchenReturnSummary) => row.id;
  protected readonly cellText = (row: KitchenReturnSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'line':
        return row.lineId ? this.lineNames.label(row.lineId, row.lineNumber) : 'مرتجع عام';
      case 'target':
        return this.warehouseName(row.targetWarehouseId);
      case 'transfer':
        return row.transferDocumentNumber ?? '—';
      case 'items':
        return String(row.lines.length);
      case 'confirmed':
        return formatInstantCairo(row.confirmedAtUtc);
      case 'status':
        return this.pill(row.status).label;
      default:
        return '';
    }
  };

  protected pill(status: string) {
    return kitchenPill('kitchenDocumentStatus', status);
  }

  protected warehouseName(id: string | null): string {
    return id ? (this.referenceStore.warehouses().get(id)?.nameAr ?? '—') : '—';
  }

  protected openCreate(): void {
    this.lineId.set('');
    this.targetId.set('');
    this.reason.set('');
    this.lines.set([{ itemId: '', qty: null }]);
    this.error.set(null);
    this.createOpen.set(true);
  }

  protected async create(): Promise<void> {
    const kitchenId = this.kitchenId();
    if (!kitchenId) return;
    if (!this.targetId()) {
      this.error.set('اختر المخزن الرئيسي الذي يُرجع إليه.');
      return;
    }
    const items = this.collect();
    if (!items) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const r = await firstValueFrom(
        this.api.createReturn({
          kitchenId,
          lineId: this.lineId() || null,
          targetWarehouseId: this.targetId(),
          reason: this.reason().trim() || null,
          lines: items,
        }),
      );
      this.toast.show(`أُنشئ المرتجع ${r.number}.`, 'success');
      this.createOpen.set(false);
      this.returns.reload();
      this.drawer.open(r.id);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر إنشاء المرتجع.');
    } finally {
      this.busy.set(false);
    }
  }

  private collect(): MaterialQtyInput[] | null {
    const out: MaterialQtyInput[] = [];
    const seen = new Set<string>();
    for (const l of this.lines()) {
      if (!l.itemId) {
        this.error.set('اختر صنف كل سطر.');
        return null;
      }
      if (seen.has(l.itemId)) {
        this.error.set('كل صنف مرة واحدة.');
        return null;
      }
      seen.add(l.itemId);
      if (!validQty(l.qty)) {
        this.error.set('الكمية أكبر من صفر، بثلاث خانات عشرية على الأكثر.');
        return null;
      }
      out.push({ itemId: l.itemId, qty: l.qty });
    }
    if (!out.length) {
      this.error.set('أضف صنفًا واحدًا على الأقل.');
      return null;
    }
    return out;
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.returns.reload();
  }
}
