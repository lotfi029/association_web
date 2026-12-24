import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal } from '@angular/core';
import { formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PagingQuery } from '@core/paging/paging-query';
import { drawerParam } from '@core/router/drawer-param';
import type { DeletionLogEntry, DeletionLogItem } from '@data/kitchen/models/kv2.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { formatDateOnly } from '@util/date';
import { ENUM_LABELS, enumLabel } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { countBy, matchesSearch } from '../shared/kitchen-list-shell';

const COLUMNS: readonly TableColumn[] = [
  { key: 'entity', label: 'السجل', stackRole: 'main' },
  { key: 'reason', label: 'السبب', stackRole: 'wide' },
  { key: 'rows', label: 'السجلات المحذوفة' },
  { key: 'by', label: 'حذفه' },
  { key: 'at', label: 'الوقت' },
];

const MONTH_MS = 30 * 24 * 3600 * 1000;

/**
 * «سجل الحذف» (association_docs#101): what was deleted in the kitchen, why, by whom and when (`GET /api/kitchen/deletion-log`,
 * `Kitchen.Settings.View`), found by number or reason and narrowed to one kind of record. A row opens its window (`?open=<id>`):
 * the stock documents the delete cancelled, and the snapshot of the deleted rows, collapsed, and only when the API sends it
 * (null without `Kitchen.Costing.View`).
 */
@Component({
  selector: 'app-kitchen-deletion-log-page',
  imports: [AmsCard, AmsCellTemplateDirective, AmsDate, AmsDialog, AmsEmpty, AmsField, AmsLoadError, AmsLoading, AmsPagedTable],
  styleUrl: '../settings/section-list.scss',
  template: `
    <ams-card [flush]="true" heading="سجل الحذف" [subheading]="summary()">
      @if (log.hasValue()) {
        <div class="find">
          <ams-field label="بحث" placeholder="ابحث برقم السجل أو السبب" [value]="search()" (valueChange)="search.set($event ?? '')" />
          <ams-field label="نوع السجل" kind="select" [optional]="true" emptyLabel="كل الأنواع" [options]="kinds()" [value]="kind()" (valueChange)="kind.set($event ?? '')" />
        </div>
        @if (rows().length) {
          <div class="rows">
            <ams-paged-table
              label="سجل الحذف"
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
              <ng-template amsCellTemplate="entity" let-row>
                <div class="record">
                  <strong>{{ cellText(row, 'entity') }}</strong>
                  <span><bdi dir="ltr">{{ row.number ?? '—' }}</bdi></span>
                </div>
              </ng-template>
            </ams-paged-table>
          </div>
        } @else {
          <ams-empty [message]="all().length ? 'لا نتائج للبحث.' : 'لا عمليات حذف مسجّلة.'" />
        }
      } @else if (log.error()) {
        <ams-load-error [message]="errorText(log.error())" hint="" (retried)="log.reload()" />
      } @else {
        <ams-loading />
      }
    </ams-card>

    <ams-dialog [open]="drawer.id() !== null" [title]="drawerTitle()" size="lg" [showSave]="false" cancelLabel="إغلاق" testId="record-window" (closed)="drawer.close()">
      @if (entry.error()) {
        <p>{{ errorText(entry.error()) }}</p>
      } @else if (entry.value(); as e) {
        <dl class="facts">
          <dt>السجل</dt>
          <dd>{{ cellText(e.item, 'entity') }} <bdi dir="ltr">{{ e.item.number ?? '' }}</bdi></dd>
          <dt>السبب</dt>
          <dd>{{ e.item.reason }}</dd>
          <dt>حذفه</dt>
          <dd>{{ cellText(e.item, 'by') }}</dd>
          <dt>الوقت</dt>
          <dd><ams-date [value]="e.item.atUtc" [time]="true" /></dd>
          <dt>السجلات المحذوفة</dt>
          <dd>{{ cellText(e.item, 'rows') }}</dd>
          <dt>مستندات المخزن الملغاة</dt>
          <dd>
            @if (cancelledDocs(e.item); as docs) {
              <ul>
                @for (d of docs; track d) {
                  <li><bdi dir="ltr">{{ d }}</bdi></li>
                }
              </ul>
            } @else {
              —
            }
          </dd>
        </dl>
        @if (e.snapshotJson) {
          <details class="snapshot">
            <summary>نسخة السجلات المحذوفة</summary>
            <pre dir="ltr">{{ prettySnapshot(e.snapshotJson) }}</pre>
          </details>
        }
      } @else if (drawer.id()) {
        <ams-loading />
      }
    </ams-dialog>
  `,
})
export class DeletionLogPage {
  private readonly errors = inject(ErrorDisplayService);
  private readonly reference = inject(ReferenceStore);
  protected readonly columns = COLUMNS;
  protected readonly drawer = drawerParam();

  protected readonly log = safeHttpResource<readonly DeletionLogItem[]>(() => '/api/kitchen/deletion-log');
  protected readonly all = computed(() => this.log.value() ?? []);
  /** The counts of the whole log, in one line. */
  protected readonly summary = computed(() => {
    const rows = this.all();
    if (!rows.length) return '';
    const since = Date.now() - MONTH_MS;
    const recent = rows.filter((r) => Date.parse(r.atUtc) >= since).length;
    return `عمليات الحذف: ${number(rows.length)} · آخر 30 يومًا: ${number(recent)} · السجلات المحذوفة: ${number(rows.reduce((n, r) => n + r.rowCount, 0))}`;
  });

  protected readonly search = signal('');
  protected readonly kind = signal('');
  /** Only the kinds the log holds, each with its count. */
  protected readonly kinds = computed<readonly FieldOption[]>(() => {
    const counts = countBy(this.all(), (r) => r.entity);
    const order = Object.keys(ENUM_LABELS.kitchenDeleteEntity);
    return Object.keys(counts)
      .sort((a, b) => order.indexOf(a) - order.indexOf(b))
      .map((value) => ({ value, label: `${enumLabel('kitchenDeleteEntity', value)} (${number(counts[value])})` }));
  });
  protected readonly rows = computed(() =>
    this.all().filter((r) => (!this.kind() || r.entity === this.kind()) && matchesSearch(this.search().trim(), r.number, r.reason)),
  );
  protected readonly paging = new PagingQuery(() => [this.kind(), this.search()], { total: () => this.rows().length });
  protected readonly page = computed(() => clientPage(this.rows(), this.paging.page(), this.paging.pageSize()));

  protected readonly entry = safeHttpResource<DeletionLogEntry>(() => {
    const id = this.drawer.id();
    return id ? `/api/kitchen/deletion-log/${id}` : undefined;
  });
  protected readonly drawerTitle = computed(() => {
    const e = this.entry.value();
    return e ? `حذف ${enumLabel('kitchenDeleteEntity', e.item.entity)}` : 'سجل الحذف';
  });

  constructor() {
    // R1: the deleting employees resolve through the kitchen lookups.
    effect(() => {
      const ids = [...new Set(this.all().flatMap((r) => (r.employeeId ? [r.employeeId] : [])))];
      if (ids.length) this.reference.resolveEmployeeNames(ids);
    });
  }

  protected readonly rowId = (row: DeletionLogItem): string => row.id;
  protected readonly cellText = (row: DeletionLogItem, key: string): string => {
    switch (key) {
      case 'entity':
        return enumLabel('kitchenDeleteEntity', row.entity);
      case 'reason':
        return row.reason;
      case 'rows':
        return number(row.rowCount);
      case 'by':
        return (row.employeeId && this.reference.employeeNames().get(row.employeeId)?.fullNameAr) || '—';
      case 'at':
        return formatInstantCairo(row.atUtc);
      default:
        return '';
    }
  };

  /** The numbers of the stock documents the delete cancelled; null when there are none. */
  protected cancelledDocs(item: DeletionLogItem): readonly string[] | null {
    const docs = (item.cancelledInvDocs ?? '').split(',').flatMap((s) => s.trim() || []);
    return docs.length ? docs : null;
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
