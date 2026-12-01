import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { clientPage } from '@core/paging/client-page';
import { drawerParam } from '@core/router/drawer-param';
import type { DeletionLogEntry, DeletionLogItem } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsPager } from '@ui/pager/pager';
import { AmsTable, type TableColumn } from '@ui/table/table';
import { ENUM_LABELS, enumLabel } from '@util/enum-labels';
import type { KpiItem } from '@ui/kpi-row/kpi-row';
import { formatDateOnly } from '@util/date';
import { KitchenListShell, countBy, matchesSearch, statusChips } from '../shared/kitchen-list-shell';
import { safeHttpResource } from '@util/safe-resource';

/** An org-wide master delete (meal, recipe version, category, destination) has no kitchen. */
const NO_KITCHEN = '00000000-0000-0000-0000-000000000000';

const COLUMNS: readonly TableColumn[] = [
  { key: 'at', label: 'الوقت' },
  { key: 'entity', label: 'السجل' },
  { key: 'number', label: 'الرقم' },
  { key: 'kitchen', label: 'المطبخ' },
  { key: 'reason', label: 'السبب' },
  { key: 'rows', label: 'السجلات المحذوفة' },
  { key: 'by', label: 'بواسطة' },
];

/**
 * KW8 (BRD §19, RP-16) — «سجل الحذف»: `GET /api/kitchen/deletion-log` for the header kitchen (none = every kitchen in scope;
 * master deletes only for an org-wide reader — the API decides), filtered by record type; a row opens the entry
 * (`GET /deletion-log/{id}`): reason, who and when, the stock documents the delete cancelled, and the snapshot of the deleted
 * rows — collapsed, and only when the API sends it (null without `Kitchen.Costing.View`).
 */
@Component({
  selector: 'app-kitchen-deletion-log-page',
  imports: [AmsButton, AmsDate, AmsDialog, AmsEmpty, AmsPager, AmsTable, KitchenListShell],
  template: `
    <app-kitchen-list-shell
      testId="kdel"
      searchPlaceholder="ابحث برقم السجل أو السبب"
      [(search)]="search"
      [kpis]="kpis()"
      [chips]="chips()"
      chipsLabel="نوع السجل"
      [(chip)]="chip"
      [total]="rows().length"
      unit="عملية حذف"
    >
      @if (log.error()) {
        <div class="dl__error" role="alert">
          <p>{{ errorText(log.error()) }}</p>
          <ams-button variant="secondary" size="sm" (click)="log.reload()">إعادة المحاولة</ams-button>
        </div>
      } @else if (log.isLoading() && !log.hasValue()) {
        <div class="dl__loading">جارٍ التحميل…</div>
      } @else if (rows().length === 0) {
        <ams-empty [message]="all().length ? 'لا نتائج لهذه الفلاتر.' : 'لا عمليات حذف مسجّلة.'" />
      } @else {
        <ams-table label="سجل الحذف" [stack]="true" [columns]="columns" [rows]="page().rows" [rowId]="rowId" [cellText]="cellText" (rowClicked)="drawer.open($event.id)" />
        <ams-pager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="page().totalCount" (pageChanged)="paging.changed($event)" />
      }
    </app-kitchen-list-shell>

    <ams-dialog [open]="drawer.id() !== null" [title]="drawerTitle()" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="record-window" (closed)="drawer.close()">
      @if (entry.error()) {
        <p class="dl__missing">{{ errorText(entry.error()) }}</p>
      } @else if (entryData(); as e) {
        <dl class="dl__deflist">
          <dt>السجل</dt>
          <dd>{{ entityLabel(e.item.entity) }}{{ e.item.number ? ' — ' + e.item.number : '' }}</dd>
          <dt>المطبخ</dt>
          <dd>{{ kitchenName(e.item.kitchenId) }}</dd>
          <dt>الوقت</dt>
          <dd><ams-date [value]="e.item.atUtc" [time]="true" /></dd>
          <dt>بواسطة</dt>
          <dd>{{ employeeName(e.item.employeeId) }}</dd>
          <dt>السبب</dt>
          <dd>{{ e.item.reason }}</dd>
          <dt>السجلات المحذوفة</dt>
          <dd>{{ number(e.item.rowCount) }}</dd>
          <dt>مستندات المخزن الملغاة</dt>
          <dd>
            @if (cancelledDocs(e.item).length === 0) {
              —
            } @else {
              <ul class="dl__docs">
                @for (d of cancelledDocs(e.item); track d) {
                  <li dir="ltr">{{ d }}</li>
                }
              </ul>
            }
          </dd>
        </dl>
        @if (e.snapshotJson) {
          <details class="dl__snapshot">
            <summary>نسخة السجلات المحذوفة</summary>
            <pre dir="ltr">{{ prettySnapshot(e.snapshotJson) }}</pre>
          </details>
        }
      } @else if (drawer.id()) {
        <div class="dl__loading">جارٍ التحميل…</div>
      }
    </ams-dialog>
  `,
  styles: `
    :host { display: block; }
    .dl__loading { padding: var(--s8) var(--s5); text-align: center; color: var(--text-3); }
    .dl__error { padding: var(--s5); color: var(--danger); }
    .dl__missing { color: var(--text-2); }
    .dl__deflist { display: grid; grid-template-columns: max-content 1fr; gap: var(--s2) var(--s4); margin: 0; }
    .dl__deflist dt { color: var(--text-2); }
    .dl__deflist dd { margin: 0; }
    .dl__docs { margin: 0; padding-inline-start: var(--s5); }
    .dl__snapshot { margin-top: var(--s4); border: 1px solid var(--border); border-radius: var(--r-sm); padding: var(--s2) var(--s3); }
    .dl__snapshot pre { max-height: 360px; overflow: auto; font-size: var(--fs-sm); white-space: pre-wrap; word-break: break-all; }
  `,
})
export class DeletionLogPage {
  private readonly scope = inject(ScopeStore);
  private readonly errors = inject(ErrorDisplayService);
  protected readonly referenceStore = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();
  protected readonly number = number;
  protected readonly formatInstantCairo = formatInstantCairo;

  protected readonly chip = signal('all');
  protected readonly search = signal('');
  protected readonly paging = new PagingQuery(() => [this.chip(), this.search(), this.scope.selectedKitchenId()]);

  protected readonly log = safeHttpResource<readonly DeletionLogItem[]>(() => {
    const params: Record<string, string> = {};
    const kitchenId = this.scope.selectedKitchenId();
    if (kitchenId) params['kitchenId'] = kitchenId;
    return { url: '/api/kitchen/deletion-log', params };
  });
  protected readonly all = computed(() => (this.log.hasValue() ? this.log.value() : []));
  protected readonly rows = computed(() =>
    this.all().filter((r) => (this.chip() === 'all' || r.entity === this.chip()) && matchesSearch(this.search(), r.number, r.reason)),
  );
  protected readonly chips = computed(() =>
    statusChips(Object.keys(ENUM_LABELS.kitchenDeleteEntity), ENUM_LABELS.kitchenDeleteEntity, this.log.hasValue() ? countBy(this.all(), (r) => r.entity) : null, this.chip()),
  );
  protected readonly kpis = computed<readonly KpiItem[]>(() => {
    const rows = this.all();
    const since = Date.now() - 30 * 24 * 3600 * 1000;
    return [
      { key: 'all', label: 'عمليات الحذف', value: number(rows.length) },
      { key: 'recent', label: 'آخر 30 يومًا', value: number(rows.filter((r) => Date.parse(r.atUtc) >= since).length) },
      { key: 'rows', label: 'السجلات المحذوفة', value: number(rows.reduce((a, r) => a + r.rowCount, 0)) },
    ];
  });
  protected readonly page = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));

  protected readonly entry = safeHttpResource<DeletionLogEntry>(() => {
    const id = this.drawer.id();
    return id ? `/api/kitchen/deletion-log/${id}` : undefined;
  });
  protected readonly entryData = computed(() => (this.entry.hasValue() ? this.entry.value() : null));
  protected readonly drawerTitle = computed(() => {
    const e = this.entryData();
    return e ? `حذف ${this.entityLabel(e.item.entity)}` : 'سجل الحذف';
  });

  constructor() {
    // R1: the deleting employees resolve through the kitchen lookups.
    effect(() => {
      const ids = [...new Set(this.rows().map((r) => r.employeeId).filter((id): id is string => !!id))];
      if (ids.length > 0) this.referenceStore.resolveEmployeeNames(ids);
    });
  }

  protected readonly rowId = (row: DeletionLogItem) => row.id;
  protected readonly cellText = (row: DeletionLogItem, key: string): string => {
    switch (key) {
      case 'at':
        return formatInstantCairo(row.atUtc);
      case 'entity':
        return this.entityLabel(row.entity);
      case 'number':
        return row.number ?? '—';
      case 'kitchen':
        return this.kitchenName(row.kitchenId);
      case 'reason':
        return row.reason;
      case 'rows':
        return number(row.rowCount);
      case 'by':
        return this.employeeName(row.employeeId);
      default:
        return '';
    }
  };

  protected entityLabel(entity: string): string {
    return enumLabel('kitchenDeleteEntity', entity);
  }

  protected kitchenName(id: string): string {
    if (id === NO_KITCHEN) return 'بيانات أساسية (كل المطابخ)';
    return this.referenceStore.kitchens().get(id)?.nameAr ?? '—';
  }

  protected employeeName(id: string | null): string {
    if (!id) return '—';
    return this.referenceStore.employeeNames().get(id)?.fullNameAr ?? '—';
  }

  protected cancelledDocs(item: DeletionLogItem): readonly string[] {
    return (item.cancelledInvDocs ?? '')
      .split(',')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
  }

  protected prettySnapshot(json: string): string {
    try {
      // J-O6: dates read as dd/mm/yyyy (instants Cairo local), never raw ISO.
      return JSON.stringify(JSON.parse(json), (_key, value: unknown) => (typeof value === 'string' ? readableDate(value) : value), 2);
    } catch {
      return json;
    }
  }

  protected errorText(error: unknown): string {
    return error instanceof HttpErrorResponse ? this.errors.messageFor(error) : 'تعذّر تحميل سجل الحذف.';
  }
}

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/;

/** A snapshot value that is an ISO date or instant, shown the way every other date is. */
function readableDate(value: string): string {
  if (DATE_ONLY.test(value)) return formatDateOnly(value);
  if (INSTANT.test(value)) return formatInstantCairo(value);
  return value;
}
