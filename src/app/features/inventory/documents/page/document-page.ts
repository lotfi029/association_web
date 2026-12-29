import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { withParsedBlobError } from '@core/http/blob-error';
import { downloadFile } from '@core/http/download';
import { money, number as formatNumber } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { ItemsApiService } from '@data/inventory/items-api.service';
import { LendingApiService } from '@data/inventory/lending-api.service';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import type {
  DocAction,
  DocumentAttachment,
  DocType,
  DocumentDetail,
  DocumentHeaderInput,
  DocumentLineInput,
  DocumentPreview,
  IssueTo,
  ReceiptKind,
} from '@data/inventory/models/document.model';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsCard } from '@ui/card/card';
import { AmsCheckList, type CheckListOption } from '@ui/check-list/check-list';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { ToastBus } from '@util/toast-bus';
import {
  ACTION_LABELS,
  ADJUSTMENT_REASONS,
  ATTACHMENT_KINDS,
  DOC_GATES,
  DOC_META,
  type ReceiveRow,
  attachmentKindText,
  canCreateDoc,
  docStatusPill,
  docTypeText,
  flowSteps,
  isDocType,
  parseSerials,
  poRemaining,
  receiveProblem,
  serialsProblem,
  warehouseFields,
} from '../shared/document-rules';
import { FamilyPicker, ItemPicker } from '../shared/pickers';

/** One editable line. Fields the screen doesn't edit yet (a PO line, a return's source line, serials, picked units)
 * ride along from the loaded document, so a save never drops them. */
interface LineRow {
  readonly key: number;
  readonly itemId: string | null;
  readonly uomId: string | null;
  readonly qty: number | null;
  readonly rate: number | null;
  readonly countedQty: number | null;
  readonly notes: string;
  readonly systemQty: number | null;
  readonly returnAgainstLineId: string | null;
  readonly purchaseOrderLineId: string | null;
  readonly serialNumbers: readonly string[] | null;
  readonly autoNumber: boolean;
  readonly unitIds: readonly string[] | null;
}

const EMPTY_HEADER: DocumentHeaderInput = {
  postingDate: '',
  sourceWarehouseId: null,
  targetWarehouseId: null,
  receiptKind: null,
  supplierId: null,
  issueTo: null,
  familyId: null,
  beneficiaryId: null,
  purchaseOrderId: null,
  reason: null,
  referenceNumber: null,
  notes: null,
};

/** The two 409 titles a concurrent write answers with (`inv3-baseline.ts` `concurrency`). */
const CONFLICT_TITLES = ['Conflict', 'Concurrency.Conflict', 'Doc.Stale'];

/**
 * INV3-W2 — one page for every V3 document (`/inventory/documents/:id`, `/inventory/documents/new?type=`): the prototype's
 * document drawer as a page. The flow, the header (per type), the lines (any unit with a conversion; stored in the stock
 * unit), «الأثر على المخزون» (the API's preview after each save) and the actions - drawn only from `allowedActions`.
 * WC7: lines save on «حفظ» and after leaving the lines (debounced), never per keystroke; a 409 reloads the page.
 * WC8: a 404 reads «المستند غير موجود أو خارج صلاحياتك» (also where a pre-V3 id lands).
 */
@Component({
  selector: 'app-document-page',
  imports: [
    RouterLink,
    AmsButton,
    AmsNeedChips,
    AmsCard,
    AmsCheckList,
    AmsConfirmDialog,
    AmsDialog,
    AmsField,
    AmsFileDrop,
    AmsIcon,
    AmsPill,
    AmsReasonDialog,
    AmsSupplierLookupPicker,
    FamilyPicker,
    ItemPicker,
  ],
  templateUrl: './document-page.html',
  styleUrl: './document-page.scss',
})
export class DocumentPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(DocumentsApiService);
  private readonly itemsApi = inject(ItemsApiService);
  private readonly lendingApi = inject(LendingApiService);
  private readonly poApi = inject(PurchaseOrdersApiService);
  private readonly http = inject(HttpClient);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);
  private readonly scope = inject(ScopeStore);
  protected readonly formatNumber = formatNumber;
  protected readonly money = money;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly actionLabels = ACTION_LABELS;
  protected readonly today = todayCairo();
  private readonly has = (p: string) => this.permissions.has(p);

  /** `null` = a new document (`/new`). */
  private readonly docId = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });

  // ─── state ───
  protected readonly doc = signal<DocumentDetail | null>(null);
  protected readonly type = signal<DocType>('PurchaseReceipt');
  protected readonly header = signal<DocumentHeaderInput>(EMPTY_HEADER);
  protected readonly lines = signal<readonly LineRow[]>([]);
  protected readonly preview = signal<DocumentPreview | null>(null);
  protected readonly loadError = signal<string | null>(null);
  protected readonly formError = signal<string | null>(null);
  protected readonly fieldMessages = signal<readonly string[]>([]);
  protected readonly busy = signal(false);
  protected readonly dirty = signal(false);
  protected readonly loading = signal(true);
  protected readonly confirmDelete = signal(false);
  protected readonly cancelOpen = signal(false);

  // ─── W2b: ST receive ───
  protected readonly receiveOpen = signal(false);
  protected readonly receiveRows = signal<readonly (ReceiveRow & { readonly itemId: string; readonly unit: string })[]>([]);
  protected readonly shortfallReason = signal('');
  protected readonly receiveError = signal<string | null>(null);

  // ─── W2b: SA load lines ───
  protected readonly loadOpen = signal(false);
  protected readonly loadMode = signal<'all' | 'group' | 'items'>('all');
  protected readonly loadGroupId = signal<string | null>(null);
  protected readonly loadItemIds = signal<readonly string[]>([]);
  protected readonly loadLinesError = signal<string | null>(null);

  // ─── W2b: ST lending units ───
  protected readonly unitPickKey = signal<number | null>(null);
  protected readonly unitPickOptions = signal<readonly CheckListOption[]>([]);
  protected readonly unitPickValue = signal<readonly string[]>([]);
  protected readonly unitPickError = signal<string | null>(null);

  // ─── W2b: attachments ───
  protected readonly attachKind = signal('Other');
  protected readonly attachments = computed<readonly DocumentAttachment[]>(() => this.doc()?.attachments ?? []);
  protected readonly attachmentKinds = ATTACHMENT_KINDS;
  protected readonly attachmentKindText = attachmentKindText;
  protected readonly downloadingId = signal<string | null>(null);
  private keySeq = 0;
  private saveTimer: ReturnType<typeof setTimeout> | null = null;
  /** Drops a load that a newer navigation overtook (RVF-LOW: a reused view). */
  private loadSeq = 0;

  /** Units a line may use, per item (`/items/{id}/uoms`), loaded on first use. */
  private readonly uomsByItem = signal<ReadonlyMap<string, readonly ResolvableUom[]>>(new Map());

  protected readonly isNew = computed(() => this.docId() === null || this.docId() === 'new');
  protected readonly status = computed(() => this.doc()?.header.status ?? 'Draft');
  protected readonly actions = computed<ReadonlySet<DocAction>>(() => new Set(this.doc()?.allowedActions ?? []));
  protected readonly editable = computed(() => (this.isNew() ? canCreateDoc(this.type(), this.has) : this.actions().has('edit')));
  /** Made from a need: who receives what is the need's (the API answers 409 `Need.DocumentLocked`); the warehouse, the
   * date and the notes stay open. */
  protected readonly needLocked = computed(() => this.status() === 'Draft' && !!this.doc()?.needs?.length);
  protected readonly linesEditable = computed(() => this.editable() && !this.needLocked());
  protected readonly fields = computed(() => warehouseFields(this.type()));
  protected readonly meta = computed(() => DOC_META[this.type()]);
  protected readonly statusPill = computed(() => docStatusPill(this.status()));
  protected readonly steps = computed(() => flowSteps(this.doc()?.twoStep ?? false));
  protected readonly stepIndex = computed(() => this.steps().findIndex((s) => s.status === this.status()));
  protected readonly isAdjustment = computed(() => this.type() === 'StockAdjustment');
  protected readonly hasRate = computed(() => this.type() === 'OpeningBalance' || this.type() === 'PurchaseReceipt');
  protected readonly isReturn = computed(() => this.doc()?.header.isReturn ?? false);
  protected readonly typeText = computed(() => {
    const d = this.doc();
    return d ? docTypeText(d.header) : this.meta().title;
  });

  /** The buttons, in order, from `allowedActions` only (`edit` is the page itself). */
  protected readonly actionButtons = computed<readonly DocAction[]>(() =>
    (['submit', 'dispatch', 'receive', 'return', 'amend', 'cancel', 'delete'] as const).filter((a) => this.actions().has(a)),
  );

  /** Upload while Draft (the API refuses otherwise), with the type's attach permission. */
  protected readonly canAttach = computed(() => !!this.doc() && this.status() === 'Draft' && this.has(DOC_GATES[this.type()].attach));
  protected readonly canLoadLines = computed(() => this.isAdjustment() && this.editable());
  protected readonly canPickUnits = computed(() => this.has('Inventory.Lending.View'));

  // ─── header options ───
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => {
    const scoped = this.scope.warehouseScope().warehouses.filter((w) => w.isActive && w.canOperate && !w.isKitchenStore);
    const own = scoped.map((w) => ({ value: w.id, label: w.nameAr }));
    // A loaded document keeps its own warehouse in the list even when the caller can't pick it again.
    const h = this.header();
    for (const id of [h.sourceWarehouseId, h.targetWarehouseId]) {
      if (id && !own.some((o) => o.value === id)) own.push({ value: id, label: this.reference.warehouses().get(id)?.nameAr ?? '—' });
    }
    return own;
  });
  protected readonly targetOptions = computed<readonly FieldOption[]>(() =>
    [...this.reference.activeWarehouses().values()]
      .filter((w) => w.id !== this.header().sourceWarehouseId)
      .map((w) => ({ value: w.id, label: `${w.nameAr}${w.requireReceiving ? ' · يتطلب الاستلام' : ''}` })),
  );
  protected readonly kindOptions: readonly FieldOption[] = [
    { value: 'Donation', label: 'تبرع عيني' },
    { value: 'Purchase', label: 'شراء' },
  ];
  /** SPN-R: «كفيل» only on an issue the sponsorship engine made for a sponsor - never offered as a new choice. */
  protected readonly issueToOptions = computed<readonly FieldOption[]>(() => [
    { value: 'Family', label: 'أسرة' },
    { value: 'Internal', label: 'استخدام داخلي' },
    ...(this.header().issueTo === 'Sponsor' ? [{ value: 'Sponsor', label: 'كفيل' }] : []),
  ]);
  protected readonly sponsorName = computed(() => {
    const id = this.header().supplierId;
    if (!id) return '—';
    this.reference.resolveSuppliers([id]);
    return this.reference.suppliers().get(id)?.nameAr ?? '—';
  });
  protected readonly reasonOptions = computed<readonly FieldOption[]>(() => {
    const r = this.header().reason;
    const list = ADJUSTMENT_REASONS.map((x) => ({ value: x, label: x }));
    return r && !ADJUSTMENT_REASONS.includes(r) ? [...list, { value: r, label: r }] : list;
  });

  protected readonly searchSuppliers = this.reference.searchSuppliers;
  protected readonly searchNonVendors: typeof this.reference.searchSuppliers = async (query) =>
    (await this.reference.searchSuppliers({ ...query, type: undefined })).filter((r) => r.supplierType !== 'Vendor');
  protected readonly supplierLabel = computed(() => {
    const id = this.header().supplierId;
    if (id) this.reference.resolveSuppliers([id]);
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : null;
  });

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
    effect(() => {
      const id = this.docId();
      untracked(() => void this.load(id));
    });
    // R1: every line item and the preview's items resolve to names.
    effect(() => {
      const ids = [...this.lines().map((l) => l.itemId), ...(this.preview()?.rows.map((r) => r.itemId) ?? [])].filter((x): x is string => !!x);
      untracked(() => this.reference.resolveItems(ids));
    });
  }

  // ─── load ───
  private async load(id: string | null): Promise<void> {
    const seq = ++this.loadSeq;
    this.loadError.set(null);
    this.formError.set(null);
    this.fieldMessages.set([]);
    this.preview.set(null);
    this.dirty.set(false);
    if (id === null || id === 'new') {
      this.startNew();
      this.loading.set(false);
      return;
    }
    this.loading.set(true);
    try {
      const doc = await firstValueFrom(this.api.getById(id));
      if (seq !== this.loadSeq) return;
      this.applyDoc(doc);
      if (doc.header.status === 'Draft' || doc.header.status === 'InTransit') void this.refreshPreview();
    } catch (error: unknown) {
      if (seq !== this.loadSeq) return;
      this.doc.set(null);
      this.loadError.set(
        error instanceof HttpErrorResponse && (error.status === 404 || error.status === 403)
          ? 'المستند غير موجود أو خارج صلاحياتك.'
          : 'تعذّر تحميل المستند.',
      );
    } finally {
      if (seq === this.loadSeq) this.loading.set(false);
    }
  }

  /** `/new?type=…` - the create window's choices (or another screen's link) prefill the header. */
  private startNew(): void {
    const q = this.route.snapshot.queryParamMap;
    const type = isDocType(q.get('type')) ? (q.get('type') as DocType) : 'PurchaseReceipt';
    this.type.set(type);
    this.doc.set(null);
    const kind = q.get('receiptKind');
    const issueTo = q.get('issueTo');
    // `warehouseId` (another screen's link) lands on the type's own warehouse field.
    const wh = q.get('warehouseId');
    const fields = warehouseFields(type);
    const source = q.get('sourceWarehouseId') ?? (fields.source && wh ? wh : null);
    const target = q.get('targetWarehouseId') ?? (!fields.source && wh ? wh : null);
    this.header.set({
      ...EMPTY_HEADER,
      postingDate: q.get('date') ?? todayCairo(),
      sourceWarehouseId: source,
      targetWarehouseId: target,
      receiptKind: type === 'PurchaseReceipt' ? ((kind === 'Purchase' || kind === 'Donation' ? kind : 'Donation') as ReceiptKind) : null,
      supplierId: q.get('supplierId'),
      issueTo: type === 'StockIssue' ? ((issueTo === 'Internal' ? 'Internal' : 'Family') as IssueTo) : null,
      familyId: q.get('familyId'),
      reason: q.get('reason'),
      purchaseOrderId: type === 'PurchaseReceipt' ? q.get('purchaseOrderId') : null,
    });
    this.lines.set([this.blankLine()]);
    const po = type === 'PurchaseReceipt' ? q.get('purchaseOrderId') : null;
    if (po) void this.prefillFromPurchaseOrder(po);
  }

  /** `?type=pr&purchaseOrderId=` - a purchase receipt against an order: its vendor, its warehouse and one line per order
   * line still to receive (in the order line's own unit, `purchaseOrderLineId` set). */
  private async prefillFromPurchaseOrder(id: string): Promise<void> {
    try {
      const po = await firstValueFrom(this.poApi.get(id));
      if (!this.isNew()) return;
      this.header.update((h) => ({
        ...h,
        receiptKind: 'Purchase',
        supplierId: po.supplierId ?? h.supplierId,
        targetWarehouseId: po.warehouseId ?? h.targetWarehouseId,
        purchaseOrderId: po.id,
      }));
      const rows = po.lines
        .filter((l) => poRemaining(l) > 0)
        .map<LineRow>((l) => ({
          ...this.blankLine(),
          itemId: l.productId,
          uomId: l.uomId ?? null,
          qty: poRemaining(l),
          rate: l.estimatedUnitCost ?? null,
          purchaseOrderLineId: l.id,
        }));
      if (rows.length > 0) this.lines.set(rows);
      for (const r of rows) if (r.itemId) void this.ensureUoms(r.itemId);
      this.reference.resolveSuppliers(po.supplierId ? [po.supplierId] : []);
    } catch (error: unknown) {
      this.handleError(error);
    }
  }

  private applyDoc(doc: DocumentDetail): void {
    this.doc.set(doc);
    this.type.set(doc.header.docType);
    const h = doc.header;
    this.header.set({
      postingDate: h.postingDate,
      sourceWarehouseId: h.sourceWarehouseId,
      targetWarehouseId: h.targetWarehouseId,
      receiptKind: h.receiptKind,
      supplierId: h.supplierId,
      issueTo: h.issueTo,
      familyId: h.familyId,
      beneficiaryId: doc.beneficiaryId,
      purchaseOrderId: doc.purchaseOrderId,
      reason: doc.reason,
      referenceNumber: doc.referenceNumber,
      notes: doc.notes,
    });
    const rows = doc.lines.map<LineRow>((l) => ({
      key: ++this.keySeq,
      itemId: l.itemId,
      uomId: l.uomId === l.stockUomId ? null : l.uomId,
      qty: l.qty,
      rate: l.rate,
      countedQty: l.countedQty,
      notes: l.notes ?? '',
      systemQty: l.systemQty,
      returnAgainstLineId: l.returnAgainstLineId,
      purchaseOrderLineId: l.purchaseOrderLineId,
      serialNumbers: l.serialNumbers,
      autoNumber: l.isLendable && !(l.serialNumbers?.length),
      unitIds: l.unitIds,
    }));
    this.lines.set(rows.length || !this.actions().has('edit') ? rows : [this.blankLine()]);
    for (const r of rows) if (r.itemId) void this.ensureUoms(r.itemId);
    this.attachKind.set(doc.header.docType === 'StockIssue' && (doc.header.issueTo === 'Family' || doc.header.issueTo === 'Sponsor') ? 'Proof' : 'Other');
    this.dirty.set(false);
  }

  // ─── header ───
  protected patchHeader(patch: Partial<DocumentHeaderInput>): void {
    this.header.update((h) => ({ ...h, ...patch }));
    this.dirty.set(true);
  }

  protected setKind(kind: ReceiptKind): void {
    this.patchHeader({ receiptKind: kind, supplierId: null });
  }

  // ─── lines ───
  private blankLine(): LineRow {
    return {
      key: ++this.keySeq,
      itemId: null,
      uomId: null,
      qty: null,
      rate: null,
      countedQty: null,
      notes: '',
      systemQty: null,
      returnAgainstLineId: null,
      purchaseOrderLineId: null,
      serialNumbers: null,
      autoNumber: false,
      unitIds: null,
    };
  }

  protected addLine(): void {
    this.lines.update((ls) => [...ls, this.blankLine()]);
  }

  protected removeLine(key: number): void {
    this.lines.update((ls) => ls.filter((l) => l.key !== key));
    this.dirty.set(true);
    this.scheduleSave();
  }

  protected patchLine(key: number, patch: Partial<LineRow>): void {
    this.lines.update((ls) => ls.map((l) => (l.key === key ? { ...l, ...patch } : l)));
    this.dirty.set(true);
  }

  protected setItem(key: number, itemId: string | null): void {
    const item = itemId ? this.reference.items().get(itemId) : undefined;
    // A lending item in OB / PR is numbered automatically until the user switches to typed serials; in ST the units are
    // picked (the quantity is their count).
    this.patchLine(key, { itemId, uomId: null, autoNumber: !!item?.isLendable && this.hasRate(), serialNumbers: null, unitIds: null });
    if (itemId) void this.ensureUoms(itemId);
  }

  /** The lending items a type may hold: OB / PR (numbered on submit) and ST (picked units, one step only - the API
   * refuses a two-step target with its own text). SI and SA refuse them. */
  protected readonly lendableAllowed = computed(
    () => this.type() === 'OpeningBalance' || this.type() === 'PurchaseReceipt' || this.type() === 'StockTransfer',
  );

  protected isLendable(line: LineRow): boolean {
    return !!line.itemId && !!this.reference.items().get(line.itemId)?.isLendable;
  }

  /** OB / PR lending line: «ترقيم تلقائي» on, or one serial per unit. */
  protected setAutoNumber(key: number, on: boolean): void {
    this.patchLine(key, { autoNumber: on, serialNumbers: on ? null : [] });
  }

  protected setSerials(key: number, text: string): void {
    this.patchLine(key, { serialNumbers: parseSerials(text) });
  }

  protected serialsText(line: LineRow): string {
    return (line.serialNumbers ?? []).join('\n');
  }

  // ─── ST: pick the lending units that move ───
  protected async openUnitPicker(line: LineRow): Promise<void> {
    const source = this.header().sourceWarehouseId;
    this.unitPickError.set(null);
    if (!line.itemId || !source) {
      this.formError.set('اختر المخزن المُرسِل والصنف أولًا.');
      return;
    }
    this.unitPickKey.set(line.key);
    this.unitPickValue.set(line.unitIds ?? []);
    this.unitPickOptions.set([]);
    try {
      const page = await firstValueFrom(this.lendingApi.units({ productId: line.itemId, warehouseId: source, status: 'Available', page: 0, pageSize: 200 }));
      const picked = new Set(line.unitIds ?? []);
      const options = page.items.map((u) => ({ value: u.id, label: u.serialNumber ? `${u.unitNumber} · ${u.serialNumber}` : u.unitNumber }));
      // A unit already on the line stays listed (its status may have moved since).
      for (const id of picked) if (!options.some((o) => o.value === id)) options.push({ value: id, label: 'جهاز مختار سابقًا' });
      this.unitPickOptions.set(options);
    } catch (error: unknown) {
      this.unitPickError.set(this.textOf(error));
    }
  }

  protected confirmUnits(): void {
    const key = this.unitPickKey();
    if (key === null) return;
    const ids = this.unitPickValue();
    if (ids.length === 0) {
      this.unitPickError.set('اختر جهازًا واحدًا على الأقل.');
      return;
    }
    this.patchLine(key, { unitIds: ids, qty: ids.length, uomId: null });
    this.unitPickKey.set(null);
    this.scheduleSave();
  }

  private async ensureUoms(itemId: string): Promise<void> {
    if (this.uomsByItem().has(itemId)) return;
    this.uomsByItem.update((m) => new Map(m).set(itemId, []));
    try {
      const rows = await firstValueFrom(this.itemsApi.uoms(itemId));
      this.uomsByItem.update((m) => new Map(m).set(itemId, rows));
    } catch {
      this.uomsByItem.update((m) => {
        const next = new Map(m);
        next.delete(itemId);
        return next;
      });
    }
  }

  /** The units a line may choose: the stock unit first, then every unit with a conversion (factor and source shown). */
  protected unitOptions(line: LineRow): readonly FieldOption[] {
    if (!line.itemId) return [];
    const rows = this.uomsByItem().get(line.itemId) ?? [];
    return rows.map((u) => ({
      value: u.source === 'Stock' ? '' : u.uomId,
      label: u.source === 'Stock' ? `${u.nameAr} (وحدة المخزون)` : `${u.nameAr} = ${formatNumber(u.factor)} ${this.stockUnitName(line)}`,
    }));
  }

  protected stockUnitName(line: LineRow): string {
    return line.itemId ? this.reference.items().get(line.itemId)?.unitNameAr || '—' : '—';
  }

  protected unitName(line: LineRow): string {
    if (!line.itemId) return '—';
    if (!line.uomId) return this.stockUnitName(line);
    return (this.uomsByItem().get(line.itemId) ?? []).find((u) => u.uomId === line.uomId)?.nameAr ?? this.reference.units().get(line.uomId)?.nameAr ?? '—';
  }

  private factorOf(line: LineRow): number {
    if (!line.itemId || !line.uomId) return 1;
    return (this.uomsByItem().get(line.itemId) ?? []).find((u) => u.uomId === line.uomId)?.factor ?? 1;
  }

  /** Whole-number rule of the line unit (and of the stock quantity the line becomes). */
  private allowsFractions(line: LineRow): boolean {
    if (!line.itemId) return true;
    const stock = this.reference.items().get(line.itemId)?.allowsFractions ?? true;
    const unit = line.uomId ? (this.reference.units().get(line.uomId)?.allowsFractions ?? true) : stock;
    return unit && stock;
  }

  protected stepOf(line: LineRow): number {
    return this.allowsFractions(line) ? 0.001 : 1;
  }

  protected lineError(line: LineRow): string | null {
    const q = this.isAdjustment() ? line.countedQty : line.qty;
    if (q === null || q === undefined) return null;
    if (q < 0) return 'لا تكون الكمية سالبة.';
    if (!this.allowsFractions(line) && !Number.isInteger(q)) return 'هذه الوحدة لا تقبل الكسور.';
    if (this.isLendable(line) && this.hasRate() && !this.isReturn()) return serialsProblem(line.autoNumber, line.serialNumbers, q * this.factorOf(line));
    if (this.isLendable(line) && this.type() === 'StockTransfer' && (line.unitIds?.length ?? 0) !== q) return 'اختر الأجهزة التي تُنقل (عددها = الكمية).';
    return null;
  }

  protected stockQtyText(line: LineRow): string {
    if (line.qty === null || !line.uomId) return '';
    return `= ${formatNumber(line.qty * this.factorOf(line))} ${this.stockUnitName(line)}`;
  }

  protected lineAmount(line: LineRow): number | null {
    if (!this.hasRate() || line.qty === null || line.rate === null) return null;
    return Math.round(line.qty * line.rate * 100) / 100;
  }

  protected difference(line: LineRow): number | null {
    return line.countedQty === null || line.systemQty === null ? null : line.countedQty - line.systemQty;
  }

  protected readonly totalValue = computed(() => {
    if (!this.hasRate()) return this.doc()?.header.totalValue ?? null;
    return this.lines().reduce((sum, l) => sum + (this.lineAmount(l) ?? 0), 0);
  });

  protected itemName(id: string): string {
    return this.reference.items().get(id)?.nameAr ?? '—';
  }

  protected warehouseName(id: string | null): string {
    return id ? (this.reference.warehouses().get(id)?.nameAr ?? '—') : '—';
  }

  /** WC7: leaving the lines saves a draft (debounced) - never per keystroke. */
  protected onLinesBlur(): void {
    this.scheduleSave();
  }

  private scheduleSave(): void {
    if (this.isNew() || !this.editable() || !this.dirty()) return;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => void this.save({ quiet: true }), 900);
  }

  // ─── save / actions ───
  private body(): { header: DocumentHeaderInput; lines: DocumentLineInput[] } {
    const h = this.header();
    const lines = this.lines()
      .filter((l) => l.itemId)
      .map<DocumentLineInput>((l) => ({
        itemId: l.itemId!,
        uomId: l.uomId,
        qty: this.isAdjustment() ? (l.qty ?? 0) : (l.qty ?? 0),
        rate: this.hasRate() ? l.rate : null,
        countedQty: this.isAdjustment() ? l.countedQty : null,
        returnAgainstLineId: l.returnAgainstLineId,
        purchaseOrderLineId: l.purchaseOrderLineId,
        serialNumbers: l.serialNumbers,
        autoNumber: l.autoNumber,
        unitIds: l.unitIds,
        notes: l.notes.trim() || null,
      }));
    const clean = (v: string | null) => (v && v.trim() ? v.trim() : null);
    return {
      header: {
        ...h,
        reason: clean(h.reason),
        referenceNumber: clean(h.referenceNumber),
        notes: clean(h.notes),
        familyId: h.issueTo === 'Family' ? h.familyId : null,
        beneficiaryId: h.issueTo === 'Family' ? h.beneficiaryId : null,
      },
      lines,
    };
  }

  private validate(): string | null {
    if (this.lines().some((l) => this.lineError(l))) return 'صحّح الكميات المعلَّمة.';
    return null;
  }

  /** «حفظ»: a new document is created (then the page moves to its id); a draft saves its header and lines. Returns the
   * document id, or null when the save failed (the error is shown). */
  protected async save(options: { readonly quiet?: boolean } = {}): Promise<string | null> {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    const invalid = this.validate();
    if (invalid) {
      this.formError.set(invalid);
      return null;
    }
    this.busy.set(true);
    this.formError.set(null);
    this.fieldMessages.set([]);
    const { header, lines } = this.body();
    try {
      if (this.isNew()) {
        const created = await firstValueFrom(this.api.create(this.type(), header, lines));
        this.toast.show(`حُفظت المسودة ${created.number}.`, 'success');
        await this.router.navigate(['/inventory/documents', created.id], { replaceUrl: true });
        return created.id;
      }
      const id = this.doc()!.header.id;
      // AF-8: header then lines, each naming the version it was made from; the header's ETag is the lines' version.
      const afterHeader = await firstValueFrom(this.api.updateHeader(this.type(), id, header, this.doc()!.version));
      const version = afterHeader.version ?? (await firstValueFrom(this.api.getById(id))).version;
      await firstValueFrom(this.api.replaceLines(this.type(), id, lines, version));
      const doc = await firstValueFrom(this.api.getById(id));
      this.applyDoc(doc);
      if (!options.quiet) this.toast.show('حُفظت المسودة.', 'success');
      void this.refreshPreview();
      return id;
    } catch (error: unknown) {
      this.handleError(error);
      return null;
    } finally {
      this.busy.set(false);
    }
  }

  protected async refreshPreview(): Promise<void> {
    const d = this.doc();
    if (!d) return;
    try {
      this.preview.set(await firstValueFrom(this.api.preview(d.header.docType, d.header.id)));
    } catch {
      this.preview.set(null);
    }
  }

  protected async act(action: DocAction): Promise<void> {
    if (action === 'delete') {
      this.confirmDelete.set(true);
      return;
    }
    if (action === 'cancel') {
      this.cancelOpen.set(true);
      return;
    }
    if (action === 'receive') {
      this.openReceive();
      return;
    }
    const d = this.doc();
    if (!d) return;
    if ((action === 'submit' || action === 'dispatch') && this.dirty()) {
      if ((await this.save({ quiet: true })) === null) return;
    }
    this.busy.set(true);
    this.formError.set(null);
    try {
      const type = d.header.docType;
      const v = this.doc()?.version ?? d.version;
      switch (action) {
        case 'submit': {
          const r = (await firstValueFrom(this.api.submit(type, d.header.id, v))).body;
          this.toast.show(r.status === 'InTransit' ? `أُرسل ${r.number} — في الطريق حتى الاستلام.` : `اعتُمد ${r.number}.`, 'success');
          break;
        }
        case 'dispatch': {
          const r = (await firstValueFrom(this.api.dispatch(d.header.id, v))).body;
          this.toast.show(`أُرسل ${r.number} — في الطريق حتى الاستلام.`, 'success');
          break;
        }
        case 'amend': {
          const r = (await firstValueFrom(this.api.amend(type, d.header.id, v))).body;
          this.toast.show(`أُنشئت النسخة المعدّلة ${r.number}.`, 'success');
          await this.router.navigate(['/inventory/documents', r.id]);
          return;
        }
        case 'return': {
          const r = (await firstValueFrom(this.api.createReturn(type as 'PurchaseReceipt' | 'StockIssue', d.header.id, v))).body;
          this.toast.show(`أُنشئ المرتجع ${r.number} — حدّد الكميات المرتجعة.`, 'success');
          await this.router.navigate(['/inventory/documents', r.id]);
          return;
        }
        default:
          return;
      }
      await this.load(d.header.id);
    } catch (error: unknown) {
      this.handleError(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected async cancelDocument(reason: string): Promise<void> {
    const d = this.doc();
    if (!d) return;
    this.busy.set(true);
    try {
      const r = (await firstValueFrom(this.api.cancel(d.header.docType, d.header.id, reason, d.version))).body;
      this.cancelOpen.set(false);
      this.toast.show(`أُلغي ${r.number} وكُتبت حركات عكسية.`, 'success');
      await this.load(d.header.id);
    } catch (error: unknown) {
      this.cancelOpen.set(false);
      this.handleError(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected async discard(): Promise<void> {
    const d = this.doc();
    if (!d) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.delete(d.header.docType, d.header.id, d.version));
      this.confirmDelete.set(false);
      this.toast.show('حُذفت المسودة.', 'success');
      void this.router.navigate(['/inventory/documents'], { queryParams: { tab: null } });
    } catch (error: unknown) {
      this.confirmDelete.set(false);
      this.handleError(error);
    } finally {
      this.busy.set(false);
    }
  }

  // ─── ST receive ───
  private openReceive(): void {
    const d = this.doc();
    if (!d) return;
    this.receiveRows.set(
      d.lines.map((l) => ({ lineId: l.id, itemId: l.itemId, qty: l.qty, received: l.qty, unit: this.unitNameOf(l.itemId, l.uomId, l.stockUomId) })),
    );
    this.shortfallReason.set('');
    this.receiveError.set(null);
    this.receiveOpen.set(true);
  }

  private unitNameOf(itemId: string, uomId: string, stockUomId: string): string {
    return uomId === stockUomId ? (this.reference.items().get(itemId)?.unitNameAr ?? this.reference.units().get(uomId)?.nameAr ?? '—') : (this.reference.units().get(uomId)?.nameAr ?? '—');
  }

  protected setReceived(lineId: string, value: number | null): void {
    this.receiveRows.update((rows) => rows.map((r) => (r.lineId === lineId ? { ...r, received: value } : r)));
  }

  protected readonly receiveShort = computed(() => this.receiveRows().some((r) => (r.received ?? 0) < r.qty));

  protected async confirmReceive(): Promise<void> {
    const d = this.doc();
    if (!d) return;
    const problem = receiveProblem(this.receiveRows(), this.shortfallReason());
    if (problem) {
      this.receiveError.set(problem);
      return;
    }
    this.busy.set(true);
    try {
      const lines = this.receiveRows().map((r) => ({ lineId: r.lineId, receivedQty: r.received ?? 0 }));
      const reason = this.receiveShort() ? this.shortfallReason().trim() : null;
      const r = (await firstValueFrom(this.api.receive(d.header.id, lines, reason, d.version))).body;
      this.receiveOpen.set(false);
      this.toast.show(reason ? `استُلم ${r.number} مع عجز مسجَّل.` : `استُلم ${r.number} بالكامل.`, 'success');
      await this.load(d.header.id);
    } catch (error: unknown) {
      this.receiveOpen.set(false);
      this.handleError(error);
    } finally {
      this.busy.set(false);
    }
  }

  // ─── SA load lines ───
  protected openLoadLines(): void {
    this.loadMode.set('all');
    this.loadGroupId.set(null);
    this.loadItemIds.set([]);
    this.loadLinesError.set(null);
    this.loadOpen.set(true);
  }

  protected readonly loadModeOptions: readonly FieldOption[] = [
    { value: 'all', label: 'كل الأصناف التي لها رصيد في المخزن' },
    { value: 'group', label: 'أصناف قسم' },
    { value: 'items', label: 'أصناف أختارها' },
  ];
  protected readonly itemCheckOptions = computed<readonly CheckListOption[]>(() =>
    [...this.reference.activeItems().values()].filter((i) => !i.isLendable).map((i) => ({ value: i.id, label: `${i.code} · ${i.nameAr}` })),
  );

  protected async confirmLoadLines(): Promise<void> {
    const mode = this.loadMode();
    if (mode === 'group' && !this.loadGroupId()) return this.loadLinesError.set('اختر القسم.');
    if (mode === 'items' && this.loadItemIds().length === 0) return this.loadLinesError.set('اختر صنفًا واحدًا على الأقل.');
    const groupId = mode === 'group' ? this.loadGroupId() : null;
    const itemIds = mode === 'items' ? this.loadItemIds() : null;
    const done = (n: number) =>
      this.toast.show(n > 0 ? `حُمِّل ${formatNumber(n)} بندًا برصيد النظام — أدخل المعدود.` : 'لا توجد أصناف جديدة لتحميلها.', 'success');
    this.busy.set(true);
    try {
      if (this.isNew()) {
        // A new draft is created, its lines loaded, and only then the page moves to its id: `/new` and `/:id` are two
        // routes, so the move builds a new page that reads the finished document (this one is destroyed).
        const invalid = this.validate();
        if (invalid) return this.loadLinesError.set(invalid);
        const { header, lines } = this.body();
        const created = await firstValueFrom(this.api.create(this.type(), header, lines));
        const fresh = await firstValueFrom(this.api.getById(created.id));
        const r = (await firstValueFrom(this.api.loadLines(created.id, groupId, itemIds, fresh.version))).body;
        this.loadOpen.set(false);
        done(r.lines);
        await this.router.navigate(['/inventory/documents', created.id], { replaceUrl: true });
        return;
      }
      if (this.dirty() && (await this.save({ quiet: true })) === null) return;
      const id = this.doc()!.header.id;
      const r = (await firstValueFrom(this.api.loadLines(id, groupId, itemIds, this.doc()!.version))).body;
      this.loadOpen.set(false);
      done(r.lines);
      await this.load(id);
    } catch (error: unknown) {
      // KV2-RV: more than 2,000 items is refused (the API no longer cuts the list) - the dialog stays open on the server's
      // sentence so the user narrows it to a group.
      if (error instanceof HttpErrorResponse && this.errors.problemOf(error)?.title === 'Adjustment.TooManyItems') {
        this.loadLinesError.set(this.errors.messageFor(error));
        return;
      }
      this.loadOpen.set(false);
      this.handleError(error);
    } finally {
      this.busy.set(false);
    }
  }

  // ─── attachments ───
  protected async upload(file: File): Promise<void> {
    const d = this.doc();
    if (!d) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.uploadAttachment(d.header.docType, d.header.id, file, this.attachKind(), d.version));
      this.toast.show('أُرفق الملف.', 'success');
      await this.load(d.header.id);
    } catch (error: unknown) {
      this.handleError(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected async removeAttachment(a: DocumentAttachment): Promise<void> {
    const d = this.doc();
    if (!d) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.removeAttachment(d.header.docType, d.header.id, a.id, d.version));
      this.toast.show('أُزيل المرفق.', 'success');
      await this.load(d.header.id);
    } catch (error: unknown) {
      this.handleError(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected async download(a: DocumentAttachment): Promise<void> {
    const d = this.doc();
    if (!d) return;
    this.downloadingId.set(a.id);
    try {
      await downloadFile(this.http, this.api.attachmentUrl(d.header.docType, d.header.id, a.id), { fallbackName: a.originalName });
    } catch (error: unknown) {
      this.toast.show(this.textOf(await withParsedBlobError(error)), 'danger');
    } finally {
      this.downloadingId.set(null);
    }
  }

  private textOf(error: unknown): string {
    return error instanceof HttpErrorResponse ? this.errors.messageFor(error) : 'حدث خطأ غير متوقع.';
  }

  /** The server's own sentence; a 409 from a concurrent write reloads the page (WC7). */
  private handleError(error: unknown): void {
    if (!(error instanceof HttpErrorResponse)) {
      this.formError.set('حدث خطأ غير متوقع.');
      return;
    }
    const problem = this.errors.problemOf(error);
    if (error.status === 409 && problem && CONFLICT_TITLES.includes(problem.title ?? '') && this.doc()) {
      this.toast.show('تم تعديل المستند من مستخدم آخر — أُعيد التحميل.', 'info');
      void this.load(this.doc()!.header.id);
      return;
    }
    const message = this.errors.messageFor(error);
    this.formError.set(message);
    const fieldErrors = problem?.errors ? Object.values(problem.errors).flat() : [];
    this.fieldMessages.set([...new Set(fieldErrors.filter((m): m is string => typeof m === 'string' && m !== message))]);
  }
}
