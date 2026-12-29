import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router } from '@angular/router';
import { map } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { money, number as formatNumber } from '@core/format/format';
import { PagingQuery } from '@core/paging/paging-query';
import { openOnNewParam } from '@core/router/new-param';
import { PermissionService } from '@core/permissions/permission.service';
import type { DocType, DocumentSummary } from '@data/inventory/models/document.model';
import { DOCUMENT_ROUTES } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsIcon } from '@ui/icon/icon';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsDateRange } from '@ui/field/date-range';
import { AmsMenuButton, MenuItem } from '@ui/menu-button/menu-button';
import { AmsPagedTable } from '@ui/paged-table/paged-table';
import { AmsPill } from '@ui/pill/pill';
import { AmsCellTemplateDirective, TableColumn } from '@ui/table/table';
import { safeHttpResource } from '@util/safe-resource';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { firstValueFrom } from 'rxjs';
import { DocumentRecordWindow } from './document-record-window';
import { totalCount } from '@util/server-paging';
import {
  DOC_META,
  DOC_TYPES,
  canCreateDoc,
  docStatusPill,
  docTypeOfTab,
  docTypeText,
  primaryWarehouse,
} from '../shared/document-rules';
import { DocumentQuickCreate } from './document-quick-create';
import { AmsPhoneFilters } from '@ui/phone-filters/phone-filters';

const COLUMNS: readonly TableColumn[] = [
  { key: 'number', label: 'الرقم', stackRole: 'main' },
  { key: 'type', label: 'النوع' },
  { key: 'postingDate', label: 'التاريخ' },
  { key: 'warehouse', label: 'المخزن', hideAt: 'phone' },
  { key: 'party', label: 'الطرف / السبب', stackRole: 'wide' },
  { key: 'lineCount', label: 'البنود', numeric: true, hideAt: 'tablet' },
  { key: 'totalValue', label: 'القيمة', numeric: true },
  { key: 'status', label: 'الحالة', stackRole: 'end' },
];

const STATUS_OPTIONS: readonly FieldOption[] = [
  { value: 'Draft', label: 'مسودة' },
  { value: 'Submitted', label: 'معتمد' },
  { value: 'InTransit', label: 'في الطريق' },
  { value: 'Cancelled', label: 'ملغى' },
];

/**
 * INV3-W2 — «المستندات» (`/inventory/documents`, prototype `docsPage`): one list per tab - «الكل» (`/documents`, every type
 * the caller may view) or one of the five types (its own route). Status, a date range and a number search narrow it; the
 * header warehouse narrows it too (the server scope narrows further). A row opens the document page; «+ جديد» opens the
 * create window (FW pattern B), which opens the page with its choices.
 */
@Component({
  selector: 'app-documents-list-page',
  imports: [AmsPhoneFilters, 
    DocumentQuickCreate,
    DocumentRecordWindow,
    AmsButton,
    AmsCard,
    AmsIcon,
    AmsEmpty,
    AmsField,
    AmsDateRange,
    AmsMenuButton,
    AmsPagedTable,
    AmsPill,
    AmsCellTemplateDirective,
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
  protected readonly statusOptions = STATUS_OPTIONS;
  protected readonly statusPill = docStatusPill;
  private readonly has = (p: string) => this.permissions.has(p);

  /** The tab picks the type (`?tab=pr`); `all` (or none) lists every type the caller may view. */
  protected readonly type = toSignal(
    this.route.queryParamMap.pipe(map((q) => docTypeOfTab(q.get('tab')))),
    {
      initialValue: docTypeOfTab(this.route.snapshot.queryParamMap.get('tab')),
    },
  );

  private readonly initial = this.route.snapshot.queryParamMap;
  protected readonly status = signal<string>(
    STATUS_OPTIONS.some((o) => o.value === this.initial.get('status'))
      ? this.initial.get('status')!
      : '',
  );
  protected readonly search = signal<string>((this.initial.get('q') ?? '').trim());
  private readonly searchApplied = signal<string>(this.search());
  protected readonly from = signal<string>('');
  protected readonly to = signal<string>('');
  /** INV3-W5: a supplier's or a family's documents, opened from their pages (`?supplierId=` / `?familyId=`), shown as a
   * removable chip. */
  protected readonly supplierId = signal<string>(this.initial.get('supplierId') ?? '');
  protected readonly familyId = signal<string>(this.initial.get('familyId') ?? '');
  /** association_docs#235: an item's documents, opened from its «الحركات» (`?itemId=`), in the same chip. */
  protected readonly itemId = signal<string>(this.initial.get('itemId') ?? '');
  protected readonly partyChip = computed(() => {
    const i = this.itemId();
    if (i) return `الصنف: ${this.reference.items().get(i)?.nameAr ?? '—'}`;
    const s = this.supplierId();
    if (s) return `المورد أو المتبرع: ${this.reference.suppliers().get(s)?.nameAr ?? '—'}`;
    const f = this.familyId();
    if (f) return `الأسرة: ${this.reference.beneficiaries().get(f)?.fullNameAr ?? '—'}`;
    return null;
  });
  private searchTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly filters = computed(() => ({
    type: this.type(),
    status: this.status(),
    q: this.searchApplied(),
    from: this.from(),
    to: this.to(),
    warehouseId: this.scopeStore.selectedWarehouseId(),
    supplierId: this.supplierId(),
    familyId: this.familyId(),
    itemId: this.itemId(),
  }));

  /** API pages are 0-based (`OptionalPaging`); the total is `X-Total-Count`. */
  protected readonly paging = new PagingQuery(() => this.filters(), {
    firstPage: 0,
    ready: () => this.scopeStore.warehouseScopeLoaded(),
    total: (): number => this.total(),
  });

  protected readonly documents = safeHttpResource<readonly DocumentSummary[]>(() => {
    if (!this.scopeStore.warehouseScopeLoaded()) return undefined;
    const f = this.filters();
    const params: Record<string, string> = { ...this.paging.params() };
    if (f.status) params['status'] = f.status;
    if (f.q) params['search'] = f.q;
    if (f.from) params['from'] = f.from;
    if (f.to) params['to'] = f.to;
    if (f.warehouseId) params['warehouseId'] = f.warehouseId;
    if (f.supplierId) params['supplierId'] = f.supplierId;
    if (f.familyId) params['familyId'] = f.familyId;
    if (f.itemId) params['itemId'] = f.itemId;
    return {
      url: f.type ? `/api/inventory/${DOCUMENT_ROUTES[f.type]}` : '/api/inventory/documents',
      params,
    };
  });
  protected readonly items = computed(() => this.documents.value() ?? []);
  protected readonly total = computed(() =>
    totalCount(this.documents.headers(), this.items().length),
  );

  private readonly resolveParty = effect(() => {
    const s = this.supplierId();
    const f = this.familyId();
    const i = this.itemId();
    untracked(() => {
      if (i) this.reference.resolveItems([i]);
      if (s) this.reference.resolveSuppliers([s]);
      if (f) this.reference.resolveBeneficiaries([f]);
    });
  });

  protected clearParty(): void {
    this.supplierId.set('');
    this.familyId.set('');
    this.itemId.set('');
    void this.router.navigate([], {
      queryParams: { supplierId: null, familyId: null, itemId: null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }

  protected readonly heading = computed(() => {
    const t = this.type();
    return t ? DOC_META[t].title : 'المستندات';
  });
  protected readonly hint = computed(() => {
    const t = this.type();
    return t
      ? DOC_META[t].hint
      : 'خمسة أنواع فقط — لكل نوع عمل واحد واضح. الحالة: مسودة ← معتمد ← ملغى.';
  });

  // ─── «+ جديد» ───
  protected readonly newItems = computed<readonly MenuItem[]>(() => {
    const only = this.type();
    return DOC_TYPES.filter((t) => (!only || t === only) && canCreateDoc(t, this.has)).map((t) => ({
      id: t,
      label: `${DOC_META[t].code} · ${DOC_META[t].title}`,
      detail: DOC_META[t].hint,
      path: null,
      query: null,
    }));
  });
  protected readonly startOpen = signal(false);
  protected readonly startType = signal<DocType | null>(null);

  constructor() {
    void this.openFromQuery();
    this.scopeStore.ensureWarehouseScopeLoaded();
    // A header action or Home (`?new=1&type=…`) opens the create window for that type, once the caller's warehouses are in:
    // the window picks its warehouse as it opens.
    const wanted = this.route.snapshot.queryParamMap.get('type');
    const type = DOC_TYPES.find((t) => t === wanted) ?? this.type();
    openOnNewParam(
      () => !!type && canCreateDoc(type, this.has) && this.scopeStore.warehouseScopeSettled(),
      () => this.scopeStore.warehouseScopeSettled(),
      () => this.openStart(type!),
      ['type'],
    );
  }
  protected openStart(id: string): void {
    this.startType.set(id as DocType);
    this.startOpen.set(true);
  }

  // ─── rows ───
  protected readonly rowId = (row: DocumentSummary) => row.id;
  protected readonly typeText = docTypeText;
  protected typeCode(row: DocumentSummary): string {
    return DOC_META[row.docType].code;
  }

  protected warehouseText(row: DocumentSummary): string {
    const name = (id: string | null) =>
      id ? (this.reference.warehouses().get(id)?.nameAr ?? '—') : '—';
    if (row.docType === 'StockTransfer')
      return `${name(row.sourceWarehouseId)} ← ${name(row.targetWarehouseId)}`;
    return name(primaryWarehouse(row));
  }

  protected partyText(row: DocumentSummary): string {
    switch (row.docType) {
      case 'PurchaseReceipt':
        this.reference.resolveSuppliers(row.supplierId ? [row.supplierId] : []);
        return row.supplierId
          ? (this.reference.suppliers().get(row.supplierId)?.nameAr ?? '—')
          : '—';
      case 'StockIssue':
        if (row.issueTo === 'Sponsor') {
          this.reference.resolveSuppliers(row.supplierId ? [row.supplierId] : []);
          return `كفيل: ${(row.supplierId && this.reference.suppliers().get(row.supplierId)?.nameAr) || '—'}`;
        }
        if (row.issueTo === 'Internal')
          return row.reason ? `استخدام داخلي — ${row.reason}` : 'استخدام داخلي';
        return row.familyId
          ? (this.reference.beneficiaries().get(row.familyId)?.fullNameAr ?? '—')
          : '—';
      case 'StockTransfer':
        return row.targetWarehouseId
          ? `إلى ${this.reference.warehouses().get(row.targetWarehouseId)?.nameAr ?? '—'}`
          : '—';
      case 'StockAdjustment':
        return row.reason ?? '—';
      default:
        return 'رصيد افتتاحي';
    }
  }

  protected readonly cellText = (row: DocumentSummary, key: string): string => {
    switch (key) {
      case 'number':
        return row.number;
      case 'type':
        return `${DOC_META[row.docType].code} ${docTypeText(row)}`;
      case 'postingDate':
        return formatDateOnly(row.postingDate);
      case 'warehouse':
        return this.warehouseText(row);
      case 'party':
        return this.partyText(row);
      case 'lineCount':
        return formatNumber(row.lineCount);
      case 'totalValue':
        return row.totalValue === null ? '—' : money(row.totalValue);
      case 'status':
        return docStatusPill(row.status).label;
      default:
        return '';
    }
  };

  // ─── J (D-2): a row opens the floating record window; «فتح الصفحة كاملة» goes to the page ───
  private readonly docsApi = inject(DocumentsApiService);
  protected readonly recordOpen = signal(false);
  protected readonly recordRow = signal<DocumentSummary | null>(null);

  protected open(row: DocumentSummary): void {
    this.recordRow.set(row);
    this.recordOpen.set(true);
  }

  /** R11: `?open=<id>` or `?open=<type>:<id>` opens the record window on load (bookmarks, inbox links, old drawer URLs). */
  private async openFromQuery(): Promise<void> {
    const raw = this.route.snapshot.queryParamMap.get('open');
    if (!raw) return;
    const id = raw.includes(':') ? raw.slice(raw.indexOf(':') + 1) : raw;
    try {
      const d = await firstValueFrom(this.docsApi.getById(id));
      this.open(d.header);
    } catch {
      // Out of scope or gone: the list stays as it is (the window would only say «غير موجود»).
    }
  }

  protected onSearch(value: string): void {
    this.search.set(value);
    if (this.searchTimer) clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => this.searchApplied.set(value.trim()), 300);
  }
}
