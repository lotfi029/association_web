import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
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
import type { MaterialQtyInput, MaterialWriteOffSummary } from '@data/kitchen/models/kv2.model';
import { ScopeStore } from '@data/reference/scope.store';
import { ENUM_LABELS, enumLabel } from '@util/enum-labels';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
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
  { key: 'reason', label: 'السبب' },
  { key: 'items', label: 'الأصناف', numeric: true },
  { key: 'sa', label: 'مستند التسوية' },
  { key: 'confirmed', label: 'أُكّد في' },
  { key: 'status', label: 'الحالة' },
];

const REASONS = ['Expired', 'Spoiled', 'Damaged', 'Other'] as const;
const REASON_OPTIONS: readonly FieldOption[] = REASONS.map((r) => ({ value: r, label: enumLabel('materialWriteOffReason', r) }));
const STATUS_OPTIONS: readonly FieldOption[] = ['Draft', 'Confirmed', 'Cancelled'].map((s) => ({ value: s, label: enumLabel('kitchenDocumentStatus', s) }));
const LINE_STATUSES = new Set(['AwaitingMaterials', 'AwaitingPurchase', 'MaterialsRejected', 'Ready', 'InProduction', 'PartiallyProduced', 'ToClose']);

/**
 * KW5 (BRD KM-4, prototype `kstore` «إتلاف المواد») — write-offs (`KMW_`): Expired / Spoiled / Damaged / Other, Draft →
 * Confirmed (posts a V3 adjustment to the central ledger) or Cancelled. A write-off may reference a production line - then
 * it counts as that line's waste. Values are null without `Kitchen.Costing.View`.
 */
@Component({
  selector: 'app-kitchen-write-offs-list',
  imports: [KitchenListShell, 
    RouterLink,
    AmsButton,
    AmsConfirmDialog,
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
        <h1>إتلاف المواد</h1>
        <p>مواد منتهية أو فاسدة أو تالفة في مخزن المطبخ: مسودة ← تأكيد (يُخصم من المخزن). إن ذُكر بند حُسب هدرًا له.</p>
      </div>
      @if (canCreate()) {
        <div class="actions">
          <ams-button variant="primary" (click)="openCreate()" data-testid="kwo-new">إتلاف جديد</ams-button>
        </div>
      }
    </div>

    <div class="filters">
      <ams-field
        label="الحالة"
        kind="select"
        [optional]="true"
        emptyLabel="كل الحالات"
        [options]="statusOptions"
        [value]="status()"
        (valueChange)="status.set($any($event) ?? '')"
      />
    </div>

    <app-kitchen-list-shell
      testId="kwo"
      searchPlaceholder="ابحث برقم الإتلاف أو البند"
      [(search)]="search"
      [chips]="chips()"
      [(chip)]="chip"
      [total]="filtered().length"
      unit="إتلاف"
    >
      @if (writeOffs.isLoading() && !writeOffs.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (writeOffs.error()) {
        <p class="inline-error" role="alert">تعذّر تحميل أذون الإتلاف. <ams-button size="sm" (click)="writeOffs.reload()">إعادة المحاولة</ams-button></p>
      } @else if (filtered().length === 0) {
        <ams-empty [message]="rows().length ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد أذون إتلاف.'" />
      } @else {
        <ams-paged-table
          label="أذون الإتلاف"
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

    <ams-dialog [open]="selected() !== null" [title]="selected() ? 'إذن الإتلاف ' + selected()!.number : ''" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="record-window" (closed)="drawer.close()">
      @if (selected(); as w) {
        <dl class="kv">
          <dt>الحالة</dt>
          <dd><ams-pill [variant]="pill(w.status).variant">{{ pill(w.status).label }}</ams-pill></dd>
          <dt>السبب</dt>
          <dd>{{ enumLabel('materialWriteOffReason', w.reason) }}</dd>
          <dt>البند</dt>
          <dd>
            @if (w.lineId) {
              @if (canOpenLine()) {<a [routerLink]="['/kitchen/lines', w.lineId]">{{ w.lineNumber ? lineNames.label(w.lineId, w.lineNumber) : 'فتح البند' }}</a>} @else {<span>{{ lineNames.label(w.lineId, w.lineNumber) }}</span>}
            } @else {
              —
            }
          </dd>
          <dt>مستند التسوية</dt>
          <dd><span class="ltr">{{ w.saDocumentNumber ?? '—' }}</span></dd>
          <dt>أُكّد في</dt>
          <dd>{{ formatInstantCairo(w.confirmedAtUtc) }}</dd>
          <dt>ملاحظات</dt>
          <dd>{{ w.notes || '—' }}</dd>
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
            @for (l of w.lines; track l.itemId) {
              <tr>
                <td>{{ l.itemNameAr ?? '—' }}</td>
                <td class="num">{{ number(l.qty) }}</td>
                <td class="num">{{ money(l.value) }}</td>
              </tr>
            }
          </tbody>
        </table>
        @if (actionError(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
        <div class="actions" style="margin-top: var(--s4)">
          @if (w.status === 'Draft' && permissions.has(P.MaterialWriteOffs.Confirm)) {
            <ams-button variant="primary" [disabled]="busy()" (click)="confirmOpen.set(true)" data-testid="kwo-confirm">تأكيد الإتلاف</ams-button>
          }
          @if (w.status === 'Draft' && permissions.has(P.MaterialWriteOffs.Create)) {
            <ams-button variant="secondary" [disabled]="busy()" (click)="cancelOpen.set(true)">إلغاء المسودة</ams-button>
          }
          @if (canDelete) {
            <ams-button variant="ghost" (click)="deleteDialog().start()">حذف</ams-button>
          }
        </div>
      }
    </ams-dialog>

    <ams-confirm-dialog
      [(open)]="confirmOpen"
      title="تأكيد الإتلاف"
      [danger]="false"
      description="تُخصم الكميات من مخزن المطبخ وتُسجَّل في دفتر المخزون."
      confirmLabel="تأكيد"
      (confirmed)="confirm()"
    />
    <ams-confirm-dialog
      [(open)]="cancelOpen"
      title="إلغاء مسودة الإتلاف"
      description="تُلغى المسودة ولا يتحرك شيء من المخزن."
      confirmLabel="إلغاء المسودة"
      (confirmed)="cancel()"
    />

    <ams-quick-create [(open)]="createOpen" title="إتلاف مواد" saveLabel="حفظ كمسودة" [busy]="busy()" (saved)="create()">
      <div class="formgrid">
        <ams-field label="السبب" kind="select" [options]="reasonOptions" [value]="reason()" (valueChange)="reason.set($any($event) ?? '')" />
        <ams-field
          label="البند"
          kind="select"
          [optional]="true"
          emptyLabel="بلا بند"
          [options]="lineOptions()"
          [value]="lineId()"
          (valueChange)="lineId.set($any($event) ?? '')"
        />
      </div>
      <h3 class="section-h">الأصناف</h3>
      @if (storeItems().length === 0) {
        <p class="muted">لا أصناف في مخزن المطبخ.</p>
      } @else {
        <app-store-item-lines [storeItems]="storeItems()" [(lines)]="lines" />
      }
      <div qcDetails>
        <ams-field kind="textarea" label="ملاحظات" [value]="notes()" (valueChange)="notes.set($any($event) ?? '')" />
      </div>
      @if (error(); as e) {
        <p class="inline-error" role="alert">{{ e }}</p>
      }
    </ams-quick-create>

    <app-kitchen-delete-dialog kind="writeOff" label="إذن الإتلاف" [id]="drawer.id()" (deleted)="onDeleted()" />
  `,
  styleUrl: './kw-tabs.scss',
})
export class WriteOffsList {
  private readonly api = inject(KitchenRunsApiService);
  private readonly production = inject(KitchenProductionApiService);
  private readonly scope = inject(ScopeStore);
  private readonly gate = inject(KitchenWriteGate);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  protected readonly permissions = inject(PermissionService);
  /** The line card is `Kitchen.Production.View` (route guard); without it the line number is plain text. */
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly P = KitchenPermissions;
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly statusOptions = STATUS_OPTIONS;
  protected readonly reasonOptions = REASON_OPTIONS;
  protected readonly enumLabel = enumLabel;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly number = number;
  protected readonly money = money;
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'writeOff');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  protected readonly status = signal('');
  private readonly kitchenId = computed(() => this.scope.selectedKitchenId());
  protected readonly canCreate = computed(
    () => !!this.kitchenId() && this.permissions.has(KitchenPermissions.MaterialWriteOffs.Create) && this.permissions.has(KitchenPermissions.Stock.View) && this.gate.canCreateFor(this.kitchenId()),
  );

  protected readonly writeOffs = safeRxResource({
    params: () => ({ kitchenId: this.kitchenId(), status: this.status() || null }),
    stream: ({ params }) => this.api.writeOffs(params),
  });
  protected readonly lineNames = inject(LineNamesStore);
  protected readonly rows = computed(() => this.writeOffs.value() ?? []);
  private readonly resolveNames = effect(() => this.lineNames.resolve(this.rows().map((r) => r.lineId)));
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly filtered = computed(() =>
    this.rows().filter((r) => (this.chip() === 'all' || r.status === this.chip()) && matchesSearch(this.search(), r.number, r.lineNumber, this.lineNames.label(r.lineId, r.lineNumber), r.saDocumentNumber, r.notes)),
  );
  protected readonly chips = computed(() =>
    statusChips(['Draft',  'Confirmed',  'Cancelled'], ENUM_LABELS.kitchenDocumentStatus, this.writeOffs.hasValue() ? countBy(this.rows(), (r) => r.status) : null, this.chip()),
  );
  protected readonly paging = new PagingQuery(() => [this.kitchenId(), this.status(), this.chip(), this.search()], {
    ready: () => this.scope.kitchenScopeLoaded(),
    total: () => this.filtered().length,
  });
  protected readonly page = computed(() => clientPage(this.filtered(), this.paging.page(), this.paging.pageSize()));
  protected readonly selected = computed(() => {
    const id = this.drawer.id();
    return id ? (this.rows().find((r) => r.id === id) ?? null) : null;
  });

  protected readonly confirmOpen = signal(false);
  protected readonly cancelOpen = signal(false);
  protected readonly actionError = signal<string | null>(null);

  // ─── create ───────────────────────────────────────────────────────────────────────────────
  protected readonly createOpen = signal(false);
  protected readonly reason = signal<string>('Expired');
  protected readonly lineId = signal('');
  protected readonly notes = signal('');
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
      .filter((l) => LINE_STATUSES.has(l.status))
      .map((l) => ({ value: l.id, label: `${l.number} — ${l.mealNameAr ?? '—'}` })),
  );

  constructor() {
    openOnNewParam(
      () => this.canCreate(),
      () => this.scope.kitchenScopeLoaded(),
      () => this.openCreate(),
    );
  }

  protected readonly rowId = (row: MaterialWriteOffSummary) => row.id;
  protected readonly cellText = (row: MaterialWriteOffSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'line':
        return this.lineNames.label(row.lineId, row.lineNumber);
      case 'reason':
        return enumLabel('materialWriteOffReason', row.reason);
      case 'items':
        return String(row.lines.length);
      case 'sa':
        return row.saDocumentNumber ?? '—';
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

  protected openCreate(): void {
    this.reason.set('Expired');
    this.lineId.set('');
    this.notes.set('');
    this.lines.set([{ itemId: '', qty: null }]);
    this.error.set(null);
    this.createOpen.set(true);
  }

  protected async create(): Promise<void> {
    const kitchenId = this.kitchenId();
    if (!kitchenId) return;
    const items = this.collect();
    if (!items) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      const { id } = await firstValueFrom(
        this.api.createWriteOff({
          kitchenId,
          lineId: this.lineId() || null,
          reason: this.reason(),
          notes: this.notes().trim() || null,
          lines: items,
        }),
      );
      this.toast.show('حُفظ إذن الإتلاف كمسودة — أكّده ليُخصم من المخزن.', 'success');
      this.createOpen.set(false);
      this.writeOffs.reload();
      this.drawer.open(id);
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الحفظ.');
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

  protected async confirm(): Promise<void> {
    await this.act((id) => this.api.confirmWriteOff(id), 'أُكّد الإتلاف.');
  }

  protected async cancel(): Promise<void> {
    await this.act((id) => this.api.cancelWriteOff(id), 'أُلغيت المسودة.');
  }

  private async act(call: (id: string) => Observable<unknown>, done: string): Promise<void> {
    const w = this.selected();
    if (!w) return;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(call(w.id));
      this.toast.show(done, 'success');
      this.writeOffs.reload();
    } catch (e) {
      this.actionError.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر تنفيذ الإجراء.');
    } finally {
      this.busy.set(false);
    }
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.writeOffs.reload();
  }
}
