import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { MaterialRequestSummary } from '@data/kitchen/models/kv2.model';
import type { SeasonSummary } from '@data/kitchen/models/season.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { ToastBus } from '@util/toast-bus';
import { ENUM_LABELS, enumLabel } from '@util/enum-labels';
import { safeHttpResource, safeRxResource } from '@util/safe-resource';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { KitchenDeleteDialog } from '../shared/kitchen-delete-dialog';
import { kitchenPill } from '../shared/kitchen-pill';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'line', label: 'البند' },
  { key: 'source', label: 'من المخزن' },
  { key: 'neededBy', label: 'مطلوب بحلول' },
  { key: 'transfer', label: 'التحويل' },
  { key: 'po', label: 'أمر الشراء' },
  { key: 'status', label: 'الحالة' },
];

const STATUS_ORDER = ['Draft', 'Submitted', 'PartiallyFulfilled', 'Fulfilled', 'Rejected', 'Cancelled', 'Closed'];

/**
 * KW5 (BRD SU-2..SU-5, prototype `supply`) — «طلبات المواد»: the kitchen's asks per production line (`KMR_`), each with its
 * V3 transfer (number + status) and its purchase order (number + status) as the contract carries them. The drawer (`?open=`)
 * shows the lines (transfer qty / received, purchase qty / received), «إلغاء» only while the transfer is still a Draft and
 * the PO absent / Draft / Cancelled (else the server's `Request.PurchaseLive` sentence), and the kitchen delete dialog.
 */
@Component({
  selector: 'app-kitchen-material-requests-list',
  imports: [KitchenListShell, 
    RouterLink,
    AmsButton,
    AmsDialog,
    AmsEmpty,
    AmsField,
    AmsPagedTable,
    AmsPill,
    AmsReasonDialog,
    AmsCellTemplateDirective,
    KitchenDeleteDialog,
  ],
  template: `
    <div class="pagehead">
      <div>
        <h1>طلبات المواد</h1>
        <p>طلب المطبخ لمواد بند إنتاج: يُنشئ تحويلًا من المخزن (يصل بعد استلامه في المطبخ) وأمر شراء لما ينقص.</p>
      </div>
    </div>

    <app-kitchen-list-shell
      testId="kmr"
      searchPlaceholder="ابحث برقم الطلب أو البند أو التحويل أو أمر الشراء"
      [(search)]="search"
      [chips]="chips()"
      [(chip)]="chip"
      [total]="filtered().length"
      unit="طلب"
      [hasFilters]="seasonOptions().length > 0"
      [filtersChosen]="seasonId() ? 1 : 0"
      (cleared)="seasonId.set('')"
    >
      <div shellFilters>
        <ams-field
          label="الموسم"
          kind="select"
          [optional]="true"
          emptyLabel="كل المواسم"
          [options]="seasonOptions()"
          [value]="seasonId()"
          (valueChange)="seasonId.set($any($event) ?? '')"
        />
      </div>
      @if (requests.isLoading() && !requests.hasValue()) {
        <div class="loading">جارٍ التحميل…</div>
      } @else if (requests.error()) {
        <p class="inline-error" role="alert">تعذّر تحميل طلبات المواد. <ams-button size="sm" (click)="requests.reload()">إعادة المحاولة</ams-button></p>
      } @else if (filtered().length === 0) {
        <ams-empty [message]="rows().length ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد طلبات مواد.'" />
      } @else {
        <ams-paged-table
          label="طلبات المواد"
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

    <ams-dialog [open]="selected() !== null" [title]="selected() ? 'طلب المواد ' + selected()!.number : ''" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="record-window" (closed)="drawer.close()">
      @if (selected(); as r) {
        <dl class="kv">
          <dt>البند</dt>
          <dd>
            @if (r.lineId) {
              @if (canOpenLine()) {<a [routerLink]="['/kitchen/lines', r.lineId]" class="ltr">{{ r.lineNumber ?? 'فتح البند' }}</a>} @else {<span class="ltr">{{ r.lineNumber ?? '—' }}</span>}
            } @else {
              —
            }
          </dd>
          <dt>الحالة</dt>
          <dd><ams-pill [variant]="pill(r.status).variant">{{ pill(r.status).label }}</ams-pill></dd>
          <dt>من المخزن</dt>
          <dd>{{ warehouseName(r.sourceWarehouseId) }}</dd>
          <dt>مطلوب بحلول</dt>
          <dd>{{ formatDateOnly(r.neededBy) }}</dd>
          <dt>التحويل</dt>
          <dd>
            @if (r.transferDocumentNumber) {
              <span class="ltr">{{ r.transferDocumentNumber }}</span> — {{ enumLabel('kitchenTransferStatus', r.transferStatus) }}
            } @else {
              —
            }
          </dd>
          <dt>أمر الشراء</dt>
          <dd>
            @if (r.purchaseOrderNumber) {
              <span class="ltr">{{ r.purchaseOrderNumber }}</span> — {{ poStatus(r.purchaseOrderStatus) }}
            } @else {
              —
            }
          </dd>
          <dt>تاريخ التوريد المطلوب للشراء</dt>
          <dd>{{ formatDateOnly(r.requestedDeliveryDate) }}</dd>
          @if (r.rejectReason) {
            <dt>سبب الرفض</dt>
            <dd>{{ r.rejectReason }}</dd>
          }
        </dl>

        <h3 class="section-h">المواد</h3>
        <table class="lines">
          <thead>
            <tr>
              <th>الصنف</th>
              <th class="num">بالتحويل</th>
              <th class="num">استُلم</th>
              <th class="num">بالشراء</th>
              <th class="num">استُلم من الشراء</th>
            </tr>
          </thead>
          <tbody>
            @for (l of r.lines; track l.itemId) {
              <tr>
                <td>{{ l.itemNameAr ?? '—' }}</td>
                <td class="num">{{ number(l.transferQty) }}</td>
                <td class="num">{{ number(l.receivedQty) }}</td>
                <td class="num">{{ number(l.purchaseQty) }}</td>
                <td class="num">{{ number(l.purchaseReceivedQty) }}</td>
              </tr>
            }
          </tbody>
        </table>

        @if (cancelBlock(r); as why) {
          <p class="note">{{ why }}</p>
        }
        @if (error(); as e) {
          <p class="inline-error" role="alert">{{ e }}</p>
        }
        <div class="actions" style="margin-top: var(--s4)">
          @if (canCancel(r)) {
            <ams-button variant="danger" [disabled]="busy()" (click)="cancelOpen.set(true)" data-testid="kmr-cancel">إلغاء الطلب</ams-button>
          }
          @if (canDelete) {
            <ams-button variant="ghost" (click)="deleteDialog().start()">حذف</ams-button>
          }
        </div>
      }
    </ams-dialog>

    <ams-reason-dialog
      [(open)]="cancelOpen"
      title="إلغاء طلب المواد"
      description="يُلغى التحويل الذي لم يُرسل بعد، ويتوقف احتساب أمر الشراء غير المُرسل."
      confirmLabel="إلغاء الطلب"
      (confirmed)="cancel($event)"
    />
    <app-kitchen-delete-dialog kind="materialRequest" label="طلب المواد" [id]="drawer.id()" (deleted)="onDeleted()" />
  `,
  styleUrl: '../store/kw-tabs.scss',
})
export class MaterialRequestsList {
  private readonly api = inject(KitchenProductionApiService);
  private readonly scope = inject(ScopeStore);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  /** The line card is `Kitchen.Production.View` (route guard); without it the line number is plain text. */
  protected readonly canOpenLine = computed(() => this.permissions.has(KitchenPermissions.Production.View));
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly drawer = drawerParam();
  protected readonly columns = COLUMNS;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly number = number;
  protected readonly enumLabel = enumLabel;
  protected readonly canDelete = KitchenDeleteDialog.allowed(this.permissions, 'materialRequest');
  protected readonly deleteDialog = viewChild.required(KitchenDeleteDialog);

  protected readonly seasonId = signal('');
  private readonly kitchenId = computed(() => this.scope.selectedKitchenId());

  private readonly seasons = safeHttpResource<readonly SeasonSummary[]>(() => {
    const k = this.kitchenId();
    return k && this.permissions.has(KitchenPermissions.Seasons.View) ? `/api/kitchen/seasons?kitchenId=${k}` : undefined;
  });
  protected readonly seasonOptions = computed<readonly FieldOption[]>(() =>
    (this.seasons.value() ?? []).map((s) => ({ value: s.id, label: s.nameAr })),
  );

  protected readonly requests = safeRxResource({
    params: () => ({ kitchenId: this.kitchenId(), seasonId: this.kitchenId() ? this.seasonId() || null : null, status: null }),
    stream: ({ params }) => this.api.materialRequests(params),
  });
  protected readonly rows = computed(() => this.requests.value() ?? []);
  protected readonly search = signal('');
  protected readonly chip = signal('all');
  protected readonly filtered = computed(() =>
    this.rows().filter((r) => (this.chip() === 'all' || r.status === this.chip()) && matchesSearch(this.search(), r.number, r.lineNumber, r.transferDocumentNumber, r.purchaseOrderNumber)),
  );
  protected readonly chips = computed(() =>
    statusChips(STATUS_ORDER, ENUM_LABELS.kitchenMaterialRequestStatus, this.requests.hasValue() ? countBy(this.rows(), (r) => r.status) : null, this.chip()),
  );
  protected readonly paging = new PagingQuery(() => [this.kitchenId(), this.seasonId(), this.chip(), this.search()], {
    ready: () => this.scope.kitchenScopeLoaded(),
    total: () => this.filtered().length,
  });
  protected readonly page = computed(() => clientPage(this.filtered(), this.paging.page(), this.paging.pageSize()));
  protected readonly selected = computed(() => {
    const id = this.drawer.id();
    return id ? (this.rows().find((r) => r.id === id) ?? null) : null;
  });

  protected readonly cancelOpen = signal(false);
  protected readonly busy = signal(false);
  protected readonly error = signal<string | null>(null);

  constructor() {
    effect(() => this.referenceStore.resolveWarehouses(this.rows().map((r) => r.sourceWarehouseId)));
    effect(() => {
      this.drawer.id();
      this.error.set(null);
    });
  }

  protected readonly rowId = (row: MaterialRequestSummary) => row.id;
  protected readonly cellText = (row: MaterialRequestSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'line':
        return row.lineNumber ?? '—';
      case 'source':
        return this.warehouseName(row.sourceWarehouseId);
      case 'neededBy':
        return formatDateOnly(row.neededBy);
      case 'transfer':
        return row.transferDocumentNumber ? `${row.transferDocumentNumber} — ${enumLabel('kitchenTransferStatus', row.transferStatus)}` : '—';
      case 'po':
        return row.purchaseOrderNumber ? `${row.purchaseOrderNumber} — ${this.poStatus(row.purchaseOrderStatus)}` : '—';
      case 'status':
        return this.pill(row.status).label;
      default:
        return '';
    }
  };

  protected pill(status: string) {
    return kitchenPill('kitchenMaterialRequestStatus', status);
  }

  protected poStatus(status: string | null): string {
    return status ? docStatusPill(status).label : '—';
  }

  protected warehouseName(id: string | null): string {
    return id ? (this.referenceStore.warehouses().get(id)?.nameAr ?? '—') : '—';
  }

  /** SU-3 / KV2-RV: cancellable only while nothing is on its way. */
  private stoppable(r: MaterialRequestSummary): boolean {
    const transferOk = !r.transferStatus || r.transferStatus === 'Draft' || r.transferStatus === 'Cancelled';
    const poOk = !r.purchaseOrderStatus || r.purchaseOrderStatus === 'Draft' || r.purchaseOrderStatus === 'Cancelled';
    return transferOk && poOk;
  }

  protected canCancel(r: MaterialRequestSummary): boolean {
    return (
      this.permissions.has(KitchenPermissions.MaterialRequests.Cancel) &&
      (r.status === 'Draft' || r.status === 'Submitted') &&
      this.stoppable(r)
    );
  }

  protected cancelBlock(r: MaterialRequestSummary): string | null {
    if (!(r.status === 'Draft' || r.status === 'Submitted') || !this.permissions.has(KitchenPermissions.MaterialRequests.Cancel)) return null;
    if (r.purchaseOrderStatus && r.purchaseOrderStatus !== 'Draft' && r.purchaseOrderStatus !== 'Cancelled')
      return 'أُرسل أمر الشراء للمورد — لا يمكن إلغاء الطلب الآن.';
    if (r.transferStatus && r.transferStatus !== 'Draft' && r.transferStatus !== 'Cancelled')
      return 'أُرسل التحويل من المخزن — لا يمكن إلغاء الطلب الآن.';
    return null;
  }

  protected async cancel(reason: string): Promise<void> {
    const r = this.selected();
    if (!r) return;
    this.busy.set(true);
    this.error.set(null);
    try {
      await firstValueFrom(this.api.cancelMaterialRequest(r.id, { reason: reason.trim() || null }));
      this.toast.show('أُلغي طلب المواد.', 'success');
      this.requests.reload();
    } catch (e) {
      this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الإلغاء.');
    } finally {
      this.busy.set(false);
    }
  }

  protected onDeleted(): void {
    this.drawer.close();
    this.requests.reload();
  }
}
