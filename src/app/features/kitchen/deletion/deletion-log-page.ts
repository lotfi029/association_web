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
import { AmsCard } from '@ui/card/card';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsPager } from '@ui/pager/pager';
import { AmsTable, type TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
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

const ENTITY_OPTIONS: readonly FieldOption[] = [{ value: '', label: 'كل السجلات' }, ...enumOptions('kitchenDeleteEntity')];

/**
 * KW8 (BRD §19, RP-16) — «سجل الحذف»: `GET /api/kitchen/deletion-log` for the header kitchen (none = every kitchen in scope;
 * master deletes only for an org-wide reader — the API decides), filtered by record type; a row opens the entry
 * (`GET /deletion-log/{id}`): reason, who and when, the stock documents the delete cancelled, and the snapshot of the deleted
 * rows — collapsed, and only when the API sends it (null without `Kitchen.Costing.View`).
 */
@Component({
  selector: 'app-kitchen-deletion-log-page',
  imports: [AmsButton, AmsCard, AmsDrawer, AmsEmpty, AmsField, AmsPager, AmsTable],
  template: `
    <div class="dl__filters">
      <ams-field label="نوع السجل" kind="select" [options]="entityOptions" [value]="entity()" (valueChange)="entity.set($any($event) ?? '')" />
    </div>

    <ams-card [flush]="true">
      @if (log.error()) {
        <div class="dl__error" role="alert">
          <p>{{ errorText(log.error()) }}</p>
          <ams-button variant="secondary" size="sm" (click)="log.reload()">إعادة المحاولة</ams-button>
        </div>
      } @else if (log.isLoading() && !log.hasValue()) {
        <div class="dl__loading">جارٍ التحميل…</div>
      } @else if (rows().length === 0) {
        <ams-empty message="لا عمليات حذف مسجّلة." />
      } @else {
        <ams-table [columns]="columns" [rows]="page().rows" [rowId]="rowId" [cellText]="cellText" (rowClicked)="drawer.open($event.id)" />
        <ams-pager [page]="paging.page()" [pageSize]="paging.pageSize()" [totalCount]="page().totalCount" (pageChanged)="paging.changed($event)" />
      }
    </ams-card>

    <ams-drawer [open]="drawer.id() !== null" [title]="drawerTitle()" (closed)="drawer.close()">
      @if (entry.error()) {
        <p class="dl__missing">{{ errorText(entry.error()) }}</p>
      } @else if (entryData(); as e) {
        <dl class="dl__deflist">
          <dt>السجل</dt>
          <dd>{{ entityLabel(e.item.entity) }}{{ e.item.number ? ' — ' + e.item.number : '' }}</dd>
          <dt>المطبخ</dt>
          <dd>{{ kitchenName(e.item.kitchenId) }}</dd>
          <dt>الوقت</dt>
          <dd>{{ formatInstantCairo(e.item.atUtc) }}</dd>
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
    </ams-drawer>
  `,
  styles: `
    :host { display: block; }
    .dl__filters { display: grid; grid-template-columns: minmax(200px, 280px); margin-bottom: var(--s4); }
    .dl__loading { padding: var(--s8) var(--s5); text-align: center; color: var(--text-3); }
    .dl__error { padding: var(--s5); color: var(--danger); }
    .dl__missing { color: var(--text-2); }
    .dl__deflist { display: grid; grid-template-columns: max-content 1fr; gap: var(--s2) var(--s4); margin: 0; }
    .dl__deflist dt { color: var(--muted); }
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
  protected readonly entityOptions = ENTITY_OPTIONS;
  protected readonly drawer = drawerParam();
  protected readonly number = number;
  protected readonly formatInstantCairo = formatInstantCairo;

  protected readonly entity = signal('');
  protected readonly paging = new PagingQuery(() => [this.entity(), this.scope.selectedKitchenId()]);

  protected readonly log = safeHttpResource<readonly DeletionLogItem[]>(() => {
    const params: Record<string, string> = {};
    const kitchenId = this.scope.selectedKitchenId();
    if (kitchenId) params['kitchenId'] = kitchenId;
    if (this.entity()) params['entity'] = this.entity();
    return { url: '/api/kitchen/deletion-log', params };
  });
  protected readonly rows = computed(() => (this.log.hasValue() ? this.log.value() : []));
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
      return JSON.stringify(JSON.parse(json), null, 2);
    } catch {
      return json;
    }
  }

  protected errorText(error: unknown): string {
    return error instanceof HttpErrorResponse ? this.errors.messageFor(error) : 'تعذّر تحميل سجل الحذف.';
  }
}
