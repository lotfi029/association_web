import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, linkedSignal, signal, viewChild } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { KitchenPermissions } from '@core/permissions/permissions';
import { drawerParam } from '@core/router/drawer-param';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import { KitchenRunsApiService } from '@data/kitchen/kitchen-runs-api.service';
import { LineNamesStore } from '@data/kitchen/line-names.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, AmsTable, type TableColumn } from '@ui/table/table';
import { arabicIncludes } from '@util/arabic-normalize';
import { enumLabel } from '@util/enum-labels';
import { isolate } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { kitchenPill } from '../shared/kitchen-pill';
import { itemsText, OUT_KIND_LABELS, type OutKind, type OutRow, outRows, quantityText } from './material-out';
import { MaterialOutCreate, type MaterialOutSaved } from './material-out-create';
import { MaterialOutWindow } from './material-out-window';

/** The keys are the values of `?part=`: the old addresses of the two lists name their kind there. */
type ListKey = 'all' | 'returns' | 'write-offs' | 'waiting';
const LISTS: readonly { readonly key: ListKey; readonly label: string; readonly empty: string; readonly holds: (r: Pick<OutRow, 'kind' | 'status'>) => boolean }[] = [
  { key: 'all', label: 'الكل', empty: 'لم يخرج شيء من المخزن بعد.', holds: () => true },
  { key: 'returns', label: OUT_KIND_LABELS.return, empty: 'لا توجد مرتجعات.', holds: (r) => r.kind === 'return' },
  { key: 'write-offs', label: OUT_KIND_LABELS.writeOff, empty: 'لا يوجد إتلاف.', holds: (r) => r.kind === 'writeOff' },
  { key: 'waiting', label: 'تنتظر التأكيد', empty: 'لا شيء ينتظر التأكيد.', holds: (r) => r.status === 'Draft' },
];

const COLUMNS: readonly TableColumn[] = [
  { key: 'items', label: 'الصنف', stackRole: 'main' },
  { key: 'kind', label: 'النوع' },
  { key: 'quantity', label: 'الكمية' },
  { key: 'reason', label: 'السبب' },
  { key: 'line', label: 'البند', hideAt: 'drawer' },
  { key: 'confirmed', label: 'أُكّد في', hideAt: 'tablet' },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'action', label: 'الإجراء', stackRole: 'action' },
];

const STATUSES: readonly FieldOption[] = ['Draft', 'Confirmed', 'Cancelled'].map((value) => ({ value, label: enumLabel('kitchenDocumentStatus', value) }));

/** The most records the API sends of each kind (`Materials.cs`, `Take(500)`). */
const READ_LIMIT = 500;

/**
 * «الصادر» (association_docs#98): what left the kitchen store, returns to another warehouse and write-offs, in one list. Each
 * kind is read only by who may see it. A draft write-off is confirmed in its window (`?open=<id>`), which asks once; «تأكيد» on
 * its row opens the window on that question. A refusal is said there too. What a production line gives back to the shared
 * stock («إرجاع للمخزن») leaves no return record, so it is not here; a return that names a line went to another warehouse
 * like any other.
 */
@Component({
  selector: 'app-kitchen-material-out-list',
  imports: [AmsButton, AmsCellTemplateDirective, AmsDialog, AmsField, AmsListFrame, AmsMenuButton, AmsPageFrame, AmsPager, AmsPill, AmsTable, MaterialOutCreate, MaterialOutWindow],
  template: `
    <ams-page-frame>
    <ams-list-frame
      heading="الصادر"
      testId="material-out"
      searchLabel="بحث"
      searchPlaceholder="ابحث بالصنف أو الرقم أو البند"
      [search]="search()"
      [hasFilters]="true"
      [filtersChosen]="status() ? 1 : 0"
      [lists]="lists()"
      [loading]="loading()"
      [failed]="failed()"
      [rowCount]="page().rows.length"
      errorMessage="تعذّر تحميل الصادر."
      [emptyTitle]="empty()"
      (searchTyped)="search.set($event.trim())"
      (filtersOpened)="filtersOpen.set(true)"
      (listPicked)="pick($event)"
      (retried)="reload()"
      (fitRows)="paging.fitTo($event)"
    >
      @if (full()) {
        <span listSummary>يعرض آخر {{ limit }} سجل من كل نوع.</span>
      }
      @if (kinds().length) {
        <ams-button listCreate variant="primary" (click)="create().start(kindOfList())" data-testid="material-out-new">صادر جديد</ams-button>
      }
      <ams-table label="الصادر" [asList]="true" [stack]="true" [customizable]="false" [columns]="columns" [rows]="page().rows" [selectable]="true" [(selectedIds)]="chosen" [rowId]="rowId" [cellText]="cellText" (rowClicked)="drawer.open($event.id)">
        <ams-menu-button amsTableBulkActions label="تصدير" icon="download" variant="secondary" testId="material-out-export" [items]="exporting.items()" [disabled]="exporting.busy()" (selected)="exporting.run(chosen(), $event)" />
        <ng-template amsCellTemplate="items" let-row>
          @let items = itemsText(row.lines);
          <strong class="ams-row__name" [title]="items">{{ items }}</strong>
          <span class="ams-row__sub"><bdi dir="ltr">{{ row.number }}</bdi></span>
        </ng-template>
        <ng-template amsCellTemplate="kind" let-row>
          <span class="ams-cell">{{ kindLabel(row) }}</span>
          @if (row.kind === 'return') {
            @let to = 'إلى ' + warehouse(row);
            <span class="ams-row__sub" [title]="to">{{ to }}</span>
          }
        </ng-template>
        <ng-template amsCellTemplate="status" let-row>
          <ams-pill [variant]="pill(row.status).variant">{{ pill(row.status).label }}</ams-pill>
        </ng-template>
        <ng-template amsCellTemplate="action" let-row>
          @if (canConfirm(row)) {
            <ams-button [disabled]="busy()" (click)="askAbout(row)" [attr.data-testid]="'material-out-confirm-' + row.number">تأكيد</ams-button>
          }
        </ng-template>
      </ams-table>
      <ams-pager listPager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="page().totalCount" [fitSize]="paging.fitSize()" [fitting]="paging.fitting()" (pageChanged)="paging.changed($event)" />
    </ams-list-frame>
    </ams-page-frame>

    <ams-dialog [(open)]="filtersOpen" title="تصفية" [showSave]="false" testId="material-out-filters">
      <ams-field label="الحالة" kind="select" [optional]="true" emptyLabel="كل الحالات" [options]="statuses" [value]="status()" (valueChange)="status.set($event ?? '')" />
    </ams-dialog>
    <app-material-out-create [kinds]="kinds()" (saved)="onSaved($event)" (unsure)="reload()" />
    <app-material-out-window
      [outId]="drawer.id()"
      [row]="selected()"
      [loading]="loading()"
      [busy]="busy()"
      [canConfirm]="canConfirm(selected())"
      [asking]="asking()"
      [refusal]="refusalShown()"
      (closed)="close()"
      (asked)="$event ? askAbout(selected()) : askedAbout.set(null)"
      (confirmed)="confirm(selected())"
      (cancelled)="cancel(selected())"
      (deleted)="onDeleted()"
    />
  `,
  styleUrl: '../shared/kitchen-records.scss',
})
export class MaterialOutList {
  private readonly api = inject(KitchenRunsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly reference = inject(ReferenceStore);
  private readonly lineNames = inject(LineNamesStore);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  protected readonly drawer = drawerParam();

  protected readonly columns = COLUMNS;
  protected readonly statuses = STATUSES;
  protected readonly limit = READ_LIMIT;
  protected readonly itemsText = itemsText;

  // ─── the two reads ───
  private readonly seesReturns = computed(() => this.permissions.has(KitchenPermissions.MaterialReturns.View));
  private readonly seesWriteOffs = computed(() => this.permissions.has(KitchenPermissions.MaterialWriteOffs.View));
  private readonly returns = safeRxResource({ params: () => (this.seesReturns() ? {} : undefined), stream: () => this.api.returns() });
  private readonly writeOffs = safeRxResource({ params: () => (this.seesWriteOffs() ? {} : undefined), stream: () => this.api.writeOffs() });
  protected readonly loading = computed(() => this.returns.isLoading() || this.writeOffs.isLoading());
  /** One read missing is a failure: half a list would pass for the whole. */
  protected readonly failed = computed(() => !!this.returns.error() || !!this.writeOffs.error());
  private readonly known = computed(() => (!this.seesReturns() || this.returns.hasValue()) && (!this.seesWriteOffs() || this.writeOffs.hasValue()));
  private readonly all = computed(() =>
    this.known() ? outRows(this.returns.hasValue() ? this.returns.value() : [], this.writeOffs.hasValue() ? this.writeOffs.value() : []) : [],
  );
  protected readonly full = computed(() => (['return', 'writeOff'] as const).some((kind) => this.all().filter((r) => r.kind === kind).length >= READ_LIMIT));

  // ─── the list ───
  private readonly part = drawerParam('part');
  /** Who sees one kind has no list for each kind, and returns alone never wait. */
  private readonly offered = computed(() => {
    if (this.seesReturns() && this.seesWriteOffs()) return LISTS;
    return this.seesWriteOffs() ? LISTS.filter((l) => l.key === 'all' || l.key === 'waiting') : LISTS.slice(0, 1);
  });
  private readonly picked = computed(() => this.offered().find((l) => l.key === this.part.id()) ?? LISTS[0]);
  protected readonly lists = computed<readonly ReadyList<ListKey>[]>(() => {
    const offered = this.offered();
    if (offered.length === 1) return [];
    return offered.map(({ key, label, holds }) => ({ key, label, on: key === this.picked().key, count: this.known() ? this.all().filter(holds).length : null }));
  });
  protected readonly search = signal('');
  protected readonly status = signal('');
  protected readonly filtersOpen = signal(false);
  private readonly shown = computed(() =>
    this.all().filter((r) => this.picked().holds(r) && (!this.status() || r.status === this.status()) && arabicIncludes(this.wordsOf(r), this.search())),
  );
  protected readonly empty = computed(() => (this.search() || this.status() ? 'لا يوجد صادر بهذا البحث.' : this.picked().empty));
  protected readonly paging = new PagingQuery(() => [this.picked().key, this.search(), this.status()], { total: () => this.shown().length, fit: true });
  /** What is ticked: it goes with the rows, so another page, search or filter drops it. */
  protected readonly chosen = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.picked().key, this.search(), this.status(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });
  protected readonly exporting = injectDocumentsExport('material-out');
  protected readonly page = computed(() => clientPage(this.shown(), this.paging.page(), this.paging.pageSize()));
  protected readonly selected = computed(() => this.all().find((r) => r.id === this.drawer.id()) ?? null);

  constructor() {
    effect(() => this.lineNames.resolve(this.all().map((r) => r.lineId)));
    effect(() => this.reference.resolveWarehouses([...new Set(this.all().flatMap((r) => (r.warehouseId ? [r.warehouseId] : [])))]));
    openOnNewParam(
      () => this.kinds().some((k) => k === (this.kindOfList() ?? k)),
      () => true,
      () => this.create().start(this.kindOfList()),
    );
  }

  protected pick(key: ListKey): void {
    if (key === 'all') this.part.close();
    else this.part.open(key);
  }

  private wordsOf(r: OutRow): string {
    const line = r.lineId ? `${this.lineNames.label(r.lineId, r.lineNumber)} ${r.lineNumber ?? ''}` : '';
    const warehouse = r.warehouseId ? this.warehouse(r) : '';
    return [r.number, ...r.lines.map((l) => l.itemNameAr), r.reason, r.notes, r.documentNumber, line, warehouse].join(' ');
  }

  protected readonly rowId = (r: OutRow): string => r.id;
  protected readonly cellText = (r: OutRow, key: string): string => {
    switch (key) {
      case 'quantity':
        return quantityText(r.lines);
      case 'reason':
        return r.reason;
      case 'line':
        return r.lineId ? this.lineNames.label(r.lineId, r.lineNumber) : '—';
      case 'confirmed':
        return formatInstantCairo(r.confirmedAtUtc);
      default:
        return '';
    }
  };
  protected warehouse(r: OutRow): string {
    return this.reference.warehouses().get(r.warehouseId ?? '')?.nameAr ?? '—';
  }
  protected kindLabel(r: OutRow): string {
    return OUT_KIND_LABELS[r.kind];
  }
  protected pill(status: string) {
    return kitchenPill('kitchenDocumentStatus', status);
  }

  // ─── «صادر جديد» ───
  protected readonly create = viewChild.required(MaterialOutCreate);
  /** The kinds the person may make. Both take their items from the store, and a record is shown only by its own read. */
  protected readonly kinds = computed<readonly OutKind[]>(() => {
    if (!this.permissions.has(KitchenPermissions.Stock.View)) return [];
    const kinds: OutKind[] = [];
    if (this.seesReturns() && this.permissions.has(KitchenPermissions.MaterialReturns.Confirm)) kinds.push('return');
    if (this.seesWriteOffs() && this.permissions.has(KitchenPermissions.MaterialWriteOffs.Create)) kinds.push('writeOff');
    return kinds;
  });
  /** The kind the address names, even one the person may not see: a link to it must not open the other. */
  protected kindOfList(): OutKind | null {
    const part = this.part.id();
    if (part === 'returns') return 'return';
    return part === 'write-offs' ? 'writeOff' : null;
  }
  /** Shows the new record in its window, over a list that holds it. */
  protected onSaved({ id, kind }: MaterialOutSaved): void {
    this.toast.show(kind === 'return' ? 'حُفظ المرتجع وخرج من مخزن المطبخ.' : 'حُفظت مسودة الإتلاف. لا يُخصم شيء قبل تأكيدها.', 'success');
    this.reload();
    const holds = this.picked().holds({ kind, status: kind === 'return' ? 'Confirmed' : 'Draft' });
    void this.router.navigate([], { relativeTo: this.route, queryParams: { open: id, ...(holds ? {} : { part: null }) }, queryParamsHandling: 'merge' });
  }

  // ─── the steps of a draft write-off ───
  private readonly sending = signal(false);
  /** Until the list has read a step's answer, its row still shows the draft: nothing is sent twice. */
  protected readonly busy = computed(() => this.sending() || this.writeOffs.isLoading());
  private readonly refusal = signal<{ readonly id: string; readonly text: string } | null>(null);
  protected readonly refusalShown = computed(() => (this.refusal()?.id === this.drawer.id() ? (this.refusal()?.text ?? null) : null));

  protected canConfirm(r: OutRow | null): boolean {
    return r?.kind === 'writeOff' && r.status === 'Draft' && this.permissions.has(KitchenPermissions.MaterialWriteOffs.Confirm);
  }
  /** The write-off its window asks about. Another record in the window, or none, takes the question away. */
  protected readonly askedAbout = linkedSignal<string | null, string | null>({
    source: () => this.drawer.id(),
    computation: (open, before) => (before?.value === open ? open : null),
  });
  protected readonly asking = computed(() => this.askedAbout() === this.drawer.id() && this.canConfirm(this.selected()));
  /** Sends nothing: the window opens on the question, or asks it where it is. */
  protected askAbout(r: OutRow | null): void {
    if (!r || this.busy()) return;
    this.refusal.set(null);
    this.askedAbout.set(r.id);
    if (this.drawer.id() !== r.id) this.drawer.open(r.id);
  }
  protected async confirm(r: OutRow | null): Promise<void> {
    if (!this.asking()) return;
    return this.send(r, (id) => this.api.confirmWriteOff(id), 'أُكّد الإتلاف وخُصم من المخزن.');
  }
  protected cancel(r: OutRow | null): Promise<void> {
    return this.send(r, (id) => this.api.cancelWriteOff(id), 'أُلغيت المسودة.');
  }

  private async send(r: OutRow | null, call: (id: string) => Observable<unknown>, done: string): Promise<void> {
    if (!r || this.busy()) return;
    this.sending.set(true);
    this.refusal.set(null);
    try {
      await firstValueFrom(call(r.id));
      this.toast.show(done, 'success');
    } catch (e) {
      const text = e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر تنفيذ الإجراء.';
      this.refusal.set({ id: r.id, text });
      if (this.askedAbout() === r.id) this.askedAbout.set(null);
      // Its own window says why, unless another record is open there now.
      if (!this.drawer.id()) this.drawer.open(r.id);
      else if (this.drawer.id() !== r.id) this.toast.show(`${isolate(r.number)}: ${text}`, 'danger');
    } finally {
      this.sending.set(false);
      // Read again whatever the answer: a lost answer may still have been done.
      this.writeOffs.reload();
    }
  }

  protected close(): void {
    this.refusal.set(null);
    this.drawer.close();
  }
  protected onDeleted(): void {
    this.close();
    this.reload();
  }
  protected reload(): void {
    this.returns.reload();
    this.writeOffs.reload();
  }
}
