import { Component, computed, DestroyRef, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { PAGE_PARAM, PagingQuery } from '@core/paging/paging-query';
import { PermissionService } from '@core/permissions/permission.service';
import { openOnNewParam } from '@core/router/new-param';
import { injectDocumentsExport } from '@data/exports/documents-export';
import type { DocAction, DocStatus, DocType, DocumentSummary } from '@data/inventory/models/document.model';
import { DOCUMENT_ROUTES } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsFacetChips } from '@ui/facet-panel/facet-chips';
import type { FacetGroup, FacetSelection } from '@ui/facet-panel/facet.model';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsField, type FieldOption } from '@ui/field/field';
import { AmsListFrame, type ReadyList } from '@ui/list-frame/list-frame';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsPageFrame } from '@ui/page-frame/page-frame';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsCellTemplateDirective, type TableColumn } from '@ui/table/table';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { safeHttpResource } from '@util/safe-resource';
import { totalCount } from '@util/server-paging';
import { DraftWindow } from '../draft/draft-window';
import { DOC_META, DOC_TYPES, canCreateDoc, docStatusPill, docTitle, docTypeOfTab, docWait, itemsText, primaryWarehouse } from '../shared/document-rules';
import { FamilyPicker } from '../shared/pickers';
import { DocumentWindow } from '../window/document-window';
import { addressOf, type DocumentFilters, type DocumentList, NO_FILTERS, onList, readFilters, wireOf } from './document-filters';

const COLUMNS: readonly TableColumn[] = [
  { key: 'document', label: 'المستند', stackRole: 'main' },
  { key: 'warehouse', label: 'المخزن', stackRole: 'wide' },
  { key: 'items', label: 'الأصناف', drops: 1 },
  { key: 'date', label: 'التاريخ', drops: 2 },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
  { key: 'wait', label: 'يحتاج إلى', stackRole: 'action' },
];

/** One filter in use, as its chip says it. */
interface Chosen {
  readonly key: Exclude<keyof DocumentFilters, 'list' | 'q'>;
  readonly label: string;
  readonly text: string;
}

/**
 * «المستندات» (association_docs#237): one list per tab, «الكل» (`/documents`, every type the reader may view) or one of the five
 * types (its own route), on the shared list layout. Each tab opens on «تنتظر إجراء» (`waiting=true`: drafts and transfers on their
 * way) beside «الكل»; the status, the dates, the warehouse, the supplier and the family are in «تصفية», and everything chosen is in
 * the address (`document-filters.ts`). The warehouse in the header, when one is picked, narrows both lists.
 *
 * The last column says what a document waits for, with the reader's own step (`docWait`; the server sends the reason and the
 * step). A row and its button open the document's window (`?open=<id>`), where its effect on the balance shows before it is
 * finished; «استلام» of a transfer opens its receipt there, and «إكمال البيانات» the draft's form.
 * `?new=1&type=` (the page's «مستند جديد», Home) opens the window a document is typed and finished in (`../draft`).
 */
@Component({
  selector: 'app-documents-list-page',
  imports: [
    AmsButton, AmsCellTemplateDirective, AmsDateRange, AmsDialog, AmsFacetChips, AmsField, AmsListFrame, AmsMenuButton, AmsPagedTable, AmsPageFrame, AmsPill,
    AmsSupplierLookupPicker, DocumentWindow, DraftWindow, FamilyPicker,
  ],
  templateUrl: './documents-list.html',
  styleUrl: './documents-list.scss',
})
export class DocumentsListPage {
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);
  protected readonly scopeStore = inject(ScopeStore);
  protected readonly columns = COLUMNS;
  protected readonly statusPill = docStatusPill;
  protected readonly docWait = docWait;
  protected readonly statusOptions: readonly FieldOption[] = [{ value: '', label: 'كل الحالات' }, ...enumOptions('stockDocStatus')];
  private readonly has = (p: string): boolean => this.permissions.has(p);

  // ─── the tab and the filters, from the address ───────────────────────────────────────────────────────────────────────
  private readonly query = toSignal(this.route.queryParamMap, { initialValue: this.route.snapshot.queryParamMap });
  /** The tab picks the type (`?tab=pr`); `all` (or none) is every type the reader may view. */
  protected readonly type = computed(() => docTypeOfTab(this.query().get('tab')));
  protected readonly filters = computed(() => readFilters(this.query()), { equal: (a, b) => JSON.stringify(a) === JSON.stringify(b) });
  protected readonly filtersOpen = signal(false);
  protected readonly heading = computed(() => {
    const type = this.type();
    return type ? DOC_META[type].title : 'المستندات';
  });

  /** What was asked for last: two changes in one press (the two days of a calendar shortcut) are one, for the address
   * follows only later and the second would be built on filters that lack the first. */
  private readonly wanted = linkedSignal(() => this.filters());
  /** Everything is written at once, back on page 1: a second navigation would cancel the one before it. */
  protected change(changes: Partial<DocumentFilters>): void {
    this.go({ ...this.wanted(), ...changes });
  }
  private go(filters: DocumentFilters): void {
    this.wanted.set(filters);
    void this.router.navigate([], { relativeTo: this.route, queryParams: { ...addressOf(filters), [PAGE_PARAM]: null }, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected setStatus(value: string | null): void {
    this.change({ status: (value ?? '') as DocStatus | '' });
  }
  protected pick(list: DocumentList): void {
    this.go(onList(this.filters(), list));
  }
  protected showAll(): void {
    this.go({ ...NO_FILTERS, list: 'all' });
  }

  /** What is in the search box; the address has what is searched for once the typing stops. */
  protected readonly searchText = linkedSignal(() => this.filters().q);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;
  protected onSearch(value: string): void {
    this.searchText.set(value);
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.change({ q: value.trim() }), 300);
  }

  // ─── the two lists ───────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly url = computed(() => {
    const type = this.type();
    return type ? `/api/inventory/${DOCUMENT_ROUTES[type]}` : '/api/inventory/documents';
  });
  private readonly headerId = computed(() => this.scopeStore.selectedWarehouseId());
  protected readonly headerWarehouse = computed(() => {
    const id = this.headerId();
    return id ? this.warehouseName(id) : null;
  });
  private wire(filters: DocumentFilters): Record<string, string> {
    const header = this.headerId();
    return { ...wireOf(filters), ...(header ? { warehouseId: header } : {}) };
  }

  /** API pages are 0-based (`OptionalPaging`); the total is `X-Total-Count`. */
  protected readonly paging = new PagingQuery(() => [this.type(), this.filters(), this.headerId()], {
    firstPage: 0,
    ready: () => this.scopeStore.warehouseScopeLoaded(),
    total: (): number => this.total(),
    fit: true,
  });
  protected readonly documents = safeHttpResource<readonly DocumentSummary[]>(() => {
    if (!this.scopeStore.warehouseScopeLoaded() || !this.paging.sizeReady()) return undefined;
    return { url: this.url(), params: { ...this.wire(this.filters()), ...this.paging.params() } };
  });
  protected readonly items = computed(() => (this.documents.hasValue() ? this.documents.value() : []));
  protected readonly total = computed(() => totalCount(this.documents.headers(), this.items().length));

  /** The other list is only counted. */
  private readonly otherList = computed<DocumentList>(() => (this.filters().list === 'waiting' ? 'all' : 'waiting'));
  private readonly other = safeHttpResource<readonly DocumentSummary[]>(() => {
    if (!this.scopeStore.warehouseScopeLoaded()) return undefined;
    return { url: this.url(), params: { ...this.wire(onList(this.filters(), this.otherList())), page: '0', pageSize: '1' } };
  });
  protected readonly lists = computed<readonly ReadyList<DocumentList>[]>(() => {
    const shown = this.filters().list;
    const count = (list: DocumentList): number | null => {
      const read = list === shown ? this.documents : this.other;
      return read.hasValue() ? totalCount(read.headers(), read.value().length) : null;
    };
    return ([['waiting', 'تنتظر إجراء'], ['all', 'الكل']] as const).map(([key, label]) => ({ key, label, count: count(key), on: key === shown }));
  });
  /** The documents wait for the reader's warehouses, so a failed read of those is the list's own failure (association_docs#324). */
  protected readonly failed = computed(() => this.scopeStore.warehouseScopeError() || !!this.documents.error());
  protected readonly loading = computed(
    () => !this.scopeStore.warehouseScopeError() && (!this.scopeStore.warehouseScopeLoaded() || this.documents.isLoading() || !this.paging.sizeReady()),
  );
  protected retry(): void {
    if (this.scopeStore.warehouseScopeError()) this.scopeStore.ensureWarehouseScopeLoaded();
    else this.documents.reload();
  }
  protected reload(): void {
    this.documents.reload();
    this.other.reload();
  }

  protected readonly narrowed = computed(() => this.chosen().length > 0 || this.filters().q !== '');
  protected readonly empty = computed(() => {
    if (this.narrowed()) return 'لا مستند بهذا البحث أو التصفية.';
    return this.filters().list === 'waiting' ? 'لا شيء ينتظر إجراء. المستندات المنفَّذة في «الكل».' : 'لا مستندات بعد.';
  });

  // ─── «تصفية» ─────────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => [
    { value: '', label: 'كل المخازن' },
    ...this.scopeStore.warehouseScope().warehouses.map((w) => ({ value: w.id, label: w.nameAr })),
  ]);
  /** A supplier or a family is offered where such a document can be, and where a link brought one. */
  protected readonly hasSupplier = computed(() => {
    const type = this.type();
    return !!this.filters().supplierId || (this.reference.canLookupSuppliers() && (!type || type === 'PurchaseReceipt'));
  });
  protected readonly hasFamily = computed(() => {
    const type = this.type();
    return !!this.filters().familyId || (this.reference.canNameBeneficiaries() && (!type || type === 'StockIssue'));
  });

  protected readonly chosen = computed<readonly Chosen[]>(() => {
    const f = this.filters();
    const out: Chosen[] = [];
    const add = (key: Chosen['key'], label: string, text: () => string): void => {
      if (f[key]) out.push({ key, label, text: text() });
    };
    add('status', 'الحالة', () => enumLabel('stockDocStatus', f.status));
    if (!this.headerId()) add('warehouseId', 'المخزن', () => this.warehouseName(f.warehouseId));
    add('from', 'من تاريخ', () => formatDateOnly(f.from));
    add('to', 'إلى تاريخ', () => formatDateOnly(f.to));
    add('supplierId', 'المورد أو المتبرع', () => this.supplierName(f.supplierId));
    add('familyId', 'الأسرة', () => this.familyName(f.familyId));
    add('itemId', 'الصنف', () => this.reference.items().get(f.itemId)?.nameAr ?? '—');
    return out;
  });
  protected readonly chosenGroups = computed<readonly FacetGroup[]>(() => this.chosen().map((c) => ({ key: c.key, label: c.label, options: [{ value: c.key, label: c.text }] })));
  protected readonly chosenSelection = computed<FacetSelection>(() => Object.fromEntries(this.chosen().map((c) => [c.key, [c.key]])));
  /** Only the filters `kept` names stay; the list on screen stays too. */
  protected keepChosen(kept: FacetSelection): void {
    const gone = this.chosen().filter((c) => !kept[c.key]?.length).map((c) => [c.key, '']);
    this.change(Object.fromEntries(gone) as Partial<DocumentFilters>);
  }

  // ─── «مستند جديد» ────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly startOpen = signal(false);
  protected readonly startType = signal<DocType | null>(null);

  /** The new document takes the place of the window it was typed in. */
  protected made(id: string): void {
    this.open(id);
    this.reload();
  }

  constructor() {
    this.scopeStore.ensureWarehouseScopeLoaded();
    // The page's menu or Home (`?new=1&type=…`) opens the window of that type, once the reader's warehouses are in: it picks its
    // warehouse as it opens.
    const wanted = this.route.snapshot.queryParamMap.get('type');
    const type = DOC_TYPES.find((t) => t === wanted) ?? this.type();
    openOnNewParam(
      () => !!type && canCreateDoc(type, this.has) && this.scopeStore.warehouseScopeSettled(),
      () => this.scopeStore.warehouseScopeSettled(),
      () => {
        this.startType.set(type);
        this.startOpen.set(true);
      },
      ['type'],
    );
    effect(() => {
      const { supplierId, familyId, itemId } = this.filters();
      const rows = this.items();
      const ids = (more: string, of: (d: DocumentSummary) => string | null): string[] => [...new Set([more, ...rows.map(of)].filter((id): id is string => !!id))];
      untracked(() => {
        const suppliers = ids(supplierId, (d) => d.supplierId);
        const families = ids(familyId, (d) => d.familyId);
        if (suppliers.length) this.reference.resolveSuppliers(suppliers);
        if (families.length) this.reference.resolveBeneficiaries(families);
        if (itemId) this.reference.resolveItems([itemId]);
      });
    });
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  // ─── the rows ────────────────────────────────────────────────────────────────────────────────────────────────────────
  private warehouseName(id: string | null): string {
    return (id && this.reference.warehouses().get(id)?.nameAr) || '—';
  }
  protected supplierName(id: string): string {
    return this.reference.suppliers().get(id)?.nameAr ?? '—';
  }
  private familyName(id: string): string {
    return this.reference.beneficiaries().get(id)?.fullNameAr ?? '—';
  }
  protected title(d: DocumentSummary): string {
    return docTitle(d, { warehouse: (id) => this.warehouseName(id), supplier: (id) => this.supplierName(id), family: (id) => this.familyName(id) });
  }

  /** The documents chosen for one file: of the rows on screen only. */
  protected readonly exporting = injectDocumentsExport('documents');
  protected readonly selected = linkedSignal<unknown, ReadonlySet<string>>({ source: () => [this.type(), this.filters(), this.headerId(), this.paging.page(), this.paging.pageSize()], computation: () => new Set() });

  protected readonly rowId = (d: DocumentSummary): string => d.id;
  protected readonly cellText = (d: DocumentSummary, key: string): string => {
    switch (key) {
      case 'document':
        return `${this.title(d)} · ${d.number}`;
      case 'warehouse':
        return d.docType === 'StockTransfer' ? `${this.warehouseName(d.sourceWarehouseId)} إلى ${this.warehouseName(d.targetWarehouseId)}` : this.warehouseName(primaryWarehouse(d));
      case 'items':
        return itemsText(d.lineCount);
      case 'date':
        return formatDateOnly(d.postingDate);
      case 'status':
        return docStatusPill(d.status).label;
      default:
        return '';
    }
  };

  // ─── the document's window ───────────────────────────────────────────────────────────────────────────────────────────
  /** `?open=<id>`, or `?open=<type>:<id>` of an old link. */
  protected readonly openId = toSignal(this.route.queryParamMap.pipe(map((q) => q.get('open')?.split(':').at(-1) || null)), {
    initialValue: this.route.snapshot.queryParamMap.get('open')?.split(':').at(-1) || null,
  });
  /** `?do=receive`: a transfer opens at its receipt, once (its button here, or a notification). */
  protected readonly receiving = computed(() => this.query().get('do') === 'receive');
  private showing(queryParams: { readonly open?: string | null; readonly do: 'receive' | null }): void {
    void this.router.navigate([], { relativeTo: this.route, queryParams, queryParamsHandling: 'merge', replaceUrl: true });
  }

  protected open(id: string): void {
    this.showing({ open: id, do: null });
  }
  protected receiveOpened(): void {
    this.showing({ do: null });
  }
  protected start(d: DocumentSummary, action: DocAction): void {
    if (action === 'edit') {
      void this.router.navigate(['/inventory/documents', d.id], { queryParams: { edit: '1' } });
      return;
    }
    this.showing({ open: d.id, do: action === 'receive' ? 'receive' : null });
  }
  protected close(): void {
    this.showing({ open: null, do: null });
  }
}
