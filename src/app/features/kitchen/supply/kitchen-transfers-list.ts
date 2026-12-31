import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, linkedSignal, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { KitchenProductionApiService } from '@data/kitchen/kitchen-production-api.service';
import type { KitchenTransferItem, ReceivedTransferItem, ReceiveTransferLine } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { hasThreeDecimals } from '@util/quantity';
import { RecordCalls } from '@util/record-calls';
import { ToastBus } from '@util/toast-bus';
import { safeRxResource } from '@util/safe-resource';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEntryRow } from '@ui/entry-row/entry-row';
import { AmsField } from '@ui/field/field';
import { AmsListFrame } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { kitchenPill } from '../shared/kitchen-pill';
import { countBy, matchesSearch, statusLists } from '../shared/kitchen-list-shell';
import { ENUM_LABELS } from '@util/enum-labels';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'رقم التحويل', stackRole: 'main' },
  { key: 'request', label: 'طلب المواد' },
  { key: 'line', label: 'البند' },
  { key: 'source', label: 'من المخزن' },
  { key: 'dispatched', label: 'أُرسل في' },
  { key: 'received', label: 'استُلم في' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

const ITEM_COLUMNS: readonly TableColumn[] = [
  { key: 'item', label: 'الصنف', stackRole: 'main' },
  { key: 'sent', label: 'المرسَل', numeric: true },
  { key: 'received', label: 'المستلَم', numeric: true },
  { key: 'rate', label: 'السعر', numeric: true },
  { key: 'lost', label: 'فاقد الطريق', numeric: true },
  { key: 'lostValue', label: 'قيمة الفاقد', numeric: true },
];

const TRANSFER_STATUSES = ['InTransit', 'Submitted', 'Draft', 'Cancelled'];

/**
 * KW5 (BRD SU-2, prototype `supply` «الاستلام من المخزن») — the V3 two-step transfers into the kitchen store. A transfer
 * «في الطريق» is received in its own window (`Kitchen.Deliveries.Receive`): each line once, the received quantity defaults to
 * what was sent, a shortfall needs a reason (the rest is transit loss). Rates and the transit-loss value are null without
 * `Kitchen.Costing.View` - «—».
 */
@Component({
  selector: 'app-kitchen-kitchen-transfers-list',
  imports: [RouterLink, AmsDialog, AmsEntryRow, AmsField, AmsListFrame, AmsMenuButton, AmsPagedTable, AmsPill, AmsCellTemplateDirective, AmsTable],
  template: `
    <ams-list-frame
      heading="الاستلام من المخزن"
      testId="ktr"
      searchLabel="بحث"
      searchPlaceholder="ابحث برقم التحويل أو الطلب أو البند"
      [search]="search()"
      [lists]="lists()"
      [loading]="transfers.isLoading()"
      [failed]="!!transfers.error()"
      [rowCount]="page().rows.length"
      errorMessage="تعذّر تحميل التحويلات."
      [emptyTitle]="chip() === 'InTransit' && !search() ? 'لا تحويلات بانتظار الاستلام.' : all().length ? 'لا نتائج لهذه الفلاتر.' : 'لا توجد تحويلات.'"
      (searchTyped)="search.set($event.trim())"
      (listPicked)="chip.set($event)"
      (retried)="transfers.reload()"
      (fitRows)="paging.fitTo($event)"
    >
      <span listSummary>تحويلات المخزن إلى مخزن المطبخ. لا تُستخدم المواد إلا بعد استلامها هنا؛ النقص يحتاج سببًا ويُسجَّل فاقدًا في الطريق.</span>
      <ams-paged-table
        label="التحويلات إلى المطبخ"
        [asList]="true"
        [stack]="true"
        [customizable]="false"
        [columns]="columns"
        [rows]="page().rows"
        [selectable]="true"
        [(selectedIds)]="chosen"
        [rowId]="rowId"
        [cellText]="cellText"
        [page]="paging.page()"
        [pageSize]="paging.pageSize()"
        [totalCount]="page().totalCount"
        [fitSize]="paging.fitSize()"
        [fitting]="paging.fitting()"
        (pageChanged)="paging.changed($event)"
        (rowClicked)="drawer.open($event.documentId)"
      >
        <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="ktr-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(chosen(), $event)" />
        <ng-template amsCellTemplate="number" let-row><strong class="ams-cell--whole"><bdi dir="ltr">{{ row.number }}</bdi></strong></ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="pill(row.status).variant">{{ pill(row.status).label }}</ams-pill>
        </ng-template>
      </ams-paged-table>
    </ams-list-frame>

    <ams-dialog
      [open]="selected() !== null"
      [title]="selected() ? 'التحويل ' + selected()!.number : ''"
      size="lg"
      [showSave]="receivable()"
      saveLabel="تأكيد الاستلام"
      cancelLabel="إغلاق"
      [busy]="busy()"
      testId="record-window"
      (saved)="receive()"
      (closed)="drawer.close()"
    >
      @if (selected(); as t) {
        <dl class="kv">
          <dt>الحالة</dt>
          <dd><ams-pill [variant]="pill(t.status).variant">{{ pill(t.status).label }}</ams-pill></dd>
          <dt>طلب المواد</dt>
          <dd><span class="ltr">{{ t.materialRequestNumber }}</span></dd>
          <dt>البند</dt>
          <dd>
            @if (t.lineId) {
              @if (canOpenLine()) {<a [routerLink]="['/kitchen/lines', t.lineId]" class="ltr">{{ t.lineNumber ?? 'فتح البند' }}</a>} @else {<span class="ltr">{{ t.lineNumber ?? '—' }}</span>}
            } @else {
              —
            }
          </dd>
          <dt>من المخزن</dt>
          <dd>{{ warehouseName(t.sourceWarehouseId) }}</dd>
          <dt>أُرسل في</dt>
          <dd>{{ formatInstantCairo(t.dispatchedAtUtc) }}</dd>
          <dt>استُلم في</dt>
          <dd>{{ formatInstantCairo(t.receivedAtUtc) }}</dd>
          @if (t.shortfallReason) {
            <dt>سبب النقص</dt>
            <dd>{{ t.shortfallReason }}</dd>
          }
        </dl>
        @if (receivable()) {
          <h3 class="section-h">الاستلام في المطبخ</h3>
          @for (l of t.lines; track l.documentLineId) {
            <ams-entry-row [name]="itemName(l.itemId)" [note]="'المرسَل ' + number(l.sentQty) + ' · السعر ' + money(l.rate)">
              <ams-field
                kind="number"
                label="المستلَم"
                [minValue]="0"
                [maxValue]="l.sentQty"
                [step]="0.001"
                [disabled]="busy()"
                [value]="qtyOf(l)"
                (valueChange)="setQty(l.documentLineId, $event)"
              />
            </ams-entry-row>
          }
          @if (isShort()) {
            <ams-field kind="textarea" label="سبب النقص" [disabled]="busy()" [value]="shortfallReason()" (valueChange)="shortfallReason.set($event)" />
          }
          @if (error(); as e) {
            <p class="inline-error" role="alert">{{ e }}</p>
          }
        } @else {
          <ams-table label="الأصناف" [stack]="true" [customizable]="false" [interactiveRows]="false" [columns]="itemColumns" [rows]="t.lines" [rowId]="itemRowId" [cellText]="itemText" />
        }
      }
      @if (selected(); as t) {
        <div amsDialogFooter class="danger">
          <ams-menu-button label="تصدير" icon="download" variant="secondary" testId="ktr-export-one" [items]="exportingOne.items()" [disabled]="exportingOne.busy()" (selected)="exportingOne.run([t.documentId], $event)" />
        </div>
      }
    </ams-dialog>
  `,
  styleUrl: '../store/kw-tabs.scss',
})
export class KitchenTransfersList {
  private readonly api = inject(KitchenProductionApiService);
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

  /** «بانتظار الاستلام» (InTransit) is the default chip: the page's job is receiving. */
  protected readonly chip = signal('InTransit');
  protected readonly search = signal('');
  protected readonly transfers = safeRxResource({
    params: () => ({}),
    stream: ({ params }) => this.api.transfers(params),
  });
  protected readonly all = computed(() => this.transfers.value() ?? []);
  protected readonly rows = computed(() =>
    this.all().filter(
      (t) => (this.chip() === 'all' || t.status === this.chip()) && matchesSearch(this.search(), t.number, t.materialRequestNumber, t.lineNumber),
    ),
  );
  protected readonly lists = computed(() =>
    statusLists(TRANSFER_STATUSES, ENUM_LABELS.kitchenTransferStatus, this.transfers.hasValue() ? countBy(this.all(), (t) => t.status) : null, this.chip()),
  );
  protected readonly paging = new PagingQuery(() => [this.chip(), this.search()], {
    total: () => this.rows().length,
    fit: true,
  });
  /** What is ticked: it goes with the rows, so another page, search or filter drops it. */
  protected readonly chosen = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.chip(), this.search(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('kitchen-transfers');
  protected readonly exportingOne = injectDocumentsExport('kitchen-transfers', true);
  protected readonly page = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));
  protected readonly selected = computed(() => {
    const id = this.drawer.id();
    return id ? (this.all().find((t) => t.documentId === id) ?? null) : null;
  });

  protected readonly receivable = computed(() => this.selected()?.status === 'InTransit' && this.permissions.has(KitchenPermissions.Deliveries.Receive));
  /** What was typed, per line; the rest is as sent. Another transfer starts afresh. */
  private readonly qtys = linkedSignal<string | null, Readonly<Record<string, number | null>>>({ source: () => this.drawer.id(), computation: () => ({}) });
  protected readonly shortfallReason = linkedSignal<string | null, string>({ source: () => this.drawer.id(), computation: () => '' });
  protected readonly error = linkedSignal<string | null, string | null>({ source: () => this.drawer.id(), computation: () => null });
  private readonly calls = new RecordCalls(() => this.drawer.id());
  protected readonly busy = this.calls.busy;
  protected readonly isShort = computed(() => (this.selected()?.lines ?? []).some((l) => (this.qtyOf(l) ?? 0) < l.sentQty));

  constructor() {
    effect(() => {
      const rows = this.all();
      this.referenceStore.resolveWarehouses(rows.map((t) => t.sourceWarehouseId).filter((id): id is string => !!id));
      this.referenceStore.resolveItems(rows.flatMap((t) => t.lines.map((l) => l.itemId)));
    });
  }

  protected readonly rowId = (row: KitchenTransferItem) => row.documentId;
  protected readonly cellText = (row: KitchenTransferItem, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'request':
        return row.materialRequestNumber;
      case 'line':
        return row.lineNumber ?? '—';
      case 'source':
        return this.warehouseName(row.sourceWarehouseId);
      case 'dispatched':
        return formatInstantCairo(row.dispatchedAtUtc);
      case 'received':
        return formatInstantCairo(row.receivedAtUtc);
      case 'status':
        return this.pill(row.status).label;
      default:
        return '';
    }
  };

  protected readonly itemColumns = ITEM_COLUMNS;
  protected readonly itemRowId = (l: ReceivedTransferItem): string => l.documentLineId;
  protected readonly itemText = (l: ReceivedTransferItem, key: string): string => {
    switch (key) {
      case 'item':
        return this.itemName(l.itemId);
      case 'sent':
        return number(l.sentQty);
      case 'received':
        return this.selected()?.receivedAtUtc ? number(l.receivedQty) : '—';
      case 'rate':
        return money(l.rate);
      case 'lost':
        return number(l.transitLossQty);
      case 'lostValue':
        return money(l.transitLossValue);
      default:
        return '';
    }
  };

  protected pill(status: string) {
    return kitchenPill('kitchenTransferStatus', status);
  }

  protected warehouseName(id: string | null): string {
    return id ? (this.referenceStore.warehouses().get(id)?.nameAr ?? '—') : '—';
  }

  protected itemName(id: string): string {
    return this.referenceStore.items().get(id)?.nameAr ?? '—';
  }

  protected qtyOf(line: ReceivedTransferItem): number | null {
    const typed = this.qtys()[line.documentLineId];
    return typed === undefined ? line.sentQty : typed;
  }

  protected setQty(lineId: string, value: number | null): void {
    this.qtys.update((q) => ({ ...q, [lineId]: value }));
    this.error.set(null);
  }

  protected async receive(): Promise<void> {
    const t = this.selected();
    if (!t) return;
    const lines: ReceiveTransferLine[] = [];
    for (const l of t.lines) {
      const q = this.qtyOf(l);
      if (q === null || q < 0 || q > l.sentQty || !hasThreeDecimals(q)) {
        this.error.set(`الكمية المستلمة من «${this.itemName(l.itemId)}» بين 0 والمرسَل، بثلاث خانات عشرية على الأكثر.`);
        return;
      }
      lines.push({ documentLineId: l.documentLineId, receivedQty: q });
    }
    if (this.isShort() && !this.shortfallReason().trim()) {
      this.error.set('اكتب سبب النقص.');
      return;
    }
    const request = { lines, shortfallReason: this.isShort() ? this.shortfallReason().trim() : null };
    await this.calls.run(async (here) => {
      this.error.set(null);
      try {
        const result = await firstValueFrom(this.api.receiveTransfer(t.documentId, request));
        this.toast.show(`استُلم التحويل ${result.number} في المطبخ.`, 'success');
        this.transfers.reload();
      } catch (e) {
        if (here()) this.error.set(e instanceof HttpErrorResponse ? this.errors.messageFor(e) : 'تعذّر الاستلام.');
      }
    });
  }
}
