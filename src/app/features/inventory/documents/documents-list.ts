import { PagingQuery } from '@core/paging/paging-query';
import { httpResource } from '@angular/common/http';
import { Component, computed, inject, signal } from '@angular/core';
import { Router } from '@angular/router';
import { formatDateOnly } from '@core/date/date';
import { number } from '@core/format/format';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsCard } from '@ui/card/card';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { docStatusPill } from '@ui/status-flow/status-flow';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { INVENTORY_DOC_KINDS } from './inventory-document-page';

/** DA-1 `InventoryDocumentRow` / `InventoryDocumentPage` (association_api `Inventory.Contracts/Documents`). */
interface DocRow {
  readonly type: string;
  readonly id: string;
  readonly number: string;
  readonly status: string;
  readonly date: string;
  readonly warehouseId: string;
  readonly warehouseNameAr: string | null;
  readonly counterpartyId: string | null;
  readonly counterpartyNameAr: string | null;
  readonly lineCount: number;
  readonly totalQuantity: number;
  readonly createdAtUtc: string;
}
interface DocPage {
  readonly items: readonly DocRow[];
  readonly totalCount: number;
  readonly page: number;
  readonly size: number;
  readonly types: readonly string[];
}

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم' },
  { key: 'type', label: 'النوع' },
  { key: 'party', label: 'الطرف' },
  { key: 'warehouse', label: 'المخزن' },
  { key: 'date', label: 'التاريخ' },
  { key: 'lines', label: 'البنود' },
  { key: 'status', label: 'الحالة' },
];

/**
 * D8 (design v2 InvDocs + DA-1): «كل المستندات» — every inventory document kind the caller may read, in one list paged on
 * the server (`GET /api/inventory/documents`): the header warehouse (or the main warehouses), a type and a status
 * filter, «المسودات فقط», the number search and a date range. A row opens its InvDoc page. Only the kinds the API
 * returns in `types` are offered (each behind its own list's View permission).
 */
@Component({
  selector: 'app-inventory-documents-list',
  imports: [AmsCard, AmsCellTemplateDirective, AmsEmpty, AmsDateRange, AmsField, AmsPagedTable, AmsPill],
  templateUrl: './documents-list.html',
  styleUrl: './documents-list.scss',
})
export class InventoryDocumentsListPage {
  private readonly router = inject(Router);
  private readonly scope = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly kinds = INVENTORY_DOC_KINDS;

  protected readonly type = signal('');
  protected readonly status = signal('');
  protected readonly search = signal('');
  protected readonly from = signal('');
  protected readonly to = signal('');
  /** UIA-P: page and size in the URL (1-based on the wire, `size`); a filter change goes back to page 1. */
  protected readonly paging = new PagingQuery(() => [this.type(), this.status(), this.search().trim(), this.from(), this.to(), this.scope.selectedWarehouseId()], { firstPage: 1, ready: () => this.scope.warehouseScopeLoaded(), total: (): number => this.total() });
  protected readonly page = this.paging.page;
  protected readonly pageSize = this.paging.pageSize;

  protected readonly result = httpResource<DocPage>(() => {
    if (!this.scope.warehouseScopeLoaded()) return undefined;
    const params: Record<string, string | number> = { page: this.page(), size: this.pageSize() };
    const wh = this.scope.selectedWarehouseId();
    if (wh) params['warehouseId'] = wh;
    if (this.type()) params['type'] = this.type();
    if (this.status()) params['status'] = this.status();
    if (this.search().trim()) params['search'] = this.search().trim();
    if (this.from()) params['from'] = this.from();
    if (this.to()) params['to'] = this.to();
    return { url: '/api/inventory/documents', params };
  });

  protected readonly rows = computed(() => (this.result.hasValue() ? this.result.value().items : []));
  protected readonly total = computed(() => (this.result.hasValue() ? this.result.value().totalCount : 0));
  protected readonly typeOptions = computed(() => [
    { value: '', label: 'كل الأنواع' },
    ...(this.result.hasValue() ? this.result.value().types : []).map((t) => ({ value: t, label: this.kinds[t]?.label ?? t })),
  ]);
  protected readonly statusOptions = [
    { value: '', label: 'كل الحالات' },
    ...['Draft', 'Confirmed', 'Dispatched', 'Received', 'Cancelled'].map((v) => ({ value: v, label: docStatusPill(v).label })),
  ];
  protected readonly draftsOnly = computed(() => this.status() === 'Draft');

  protected set(target: { set(v: string): void }, value: unknown): void {
    target.set(String(value ?? ''));
  }

  protected toggleDrafts(): void {
    this.status.set(this.draftsOnly() ? '' : 'Draft');
  }

  protected clear(): void {
    for (const s of [this.type, this.status, this.search, this.from, this.to]) s.set('');
  }

  protected onPage(e: { readonly page: number; readonly pageSize: number }): void {
    this.paging.changed(e);
  }

  protected open(row: DocRow): void {
    void this.router.navigate(['/inventory/documents', row.type, row.id]);
  }

  protected readonly rowId = (r: DocRow) => `${r.type}:${r.id}`;
  protected readonly statusPill = docStatusPill;
  protected readonly cellText = (r: DocRow, key: string): string => {
    switch (key) {
      case 'number':
        return r.number;
      case 'type':
        return this.kinds[r.type]?.label ?? r.type;
      case 'party':
        return r.counterpartyNameAr ?? '—';
      case 'warehouse':
        return r.warehouseNameAr ?? '—';
      case 'date':
        return formatDateOnly(r.date);
      case 'lines':
        return number(r.lineCount);
      case 'status':
        return docStatusPill(r.status).label;
      default:
        return '';
    }
  };
}
