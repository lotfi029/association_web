import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, number as formatNumber } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type {
  DocAction,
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
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { ToastBus } from '@util/toast-bus';
import { ACTION_LABELS, ADJUSTMENT_REASONS, DOC_META, canCreateDoc, docStatusPill, docTypeText, flowSteps, isDocType, warehouseFields } from '../shared/document-rules';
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
    AmsCard,
    AmsConfirmDialog,
    AmsField,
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
    (['submit', 'dispatch', 'return', 'amend', 'cancel', 'delete'] as const).filter((a) => this.actions().has(a)),
  );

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
  protected readonly issueToOptions: readonly FieldOption[] = [
    { value: 'Family', label: 'أسرة' },
    { value: 'Internal', label: 'استخدام داخلي' },
  ];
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
    this.header.set({
      ...EMPTY_HEADER,
      postingDate: q.get('date') ?? todayCairo(),
      sourceWarehouseId: q.get('sourceWarehouseId'),
      targetWarehouseId: q.get('targetWarehouseId'),
      receiptKind: type === 'PurchaseReceipt' ? ((kind === 'Purchase' || kind === 'Donation' ? kind : 'Donation') as ReceiptKind) : null,
      supplierId: q.get('supplierId'),
      issueTo: type === 'StockIssue' ? ((issueTo === 'Internal' ? 'Internal' : 'Family') as IssueTo) : null,
      familyId: q.get('familyId'),
      reason: q.get('reason'),
      purchaseOrderId: q.get('purchaseOrderId'),
    });
    this.lines.set([this.blankLine()]);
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
    // A lending item in OB / PR is numbered automatically unless serials are typed (W2b adds the serials field).
    this.patchLine(key, { itemId, uomId: null, autoNumber: !!item?.isLendable && this.hasRate(), serialNumbers: null });
    if (itemId) void this.ensureUoms(itemId);
  }

  /** The lending items an OB / PR may hold (numbered units); SI and SA refuse them, ST picks units (W2b). */
  protected readonly lendableAllowed = computed(() => this.type() === 'OpeningBalance' || this.type() === 'PurchaseReceipt');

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
      await firstValueFrom(this.api.updateHeader(this.type(), id, header));
      await firstValueFrom(this.api.replaceLines(this.type(), id, lines));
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
    const d = this.doc();
    if (!d) return;
    if ((action === 'submit' || action === 'dispatch') && this.dirty()) {
      if ((await this.save({ quiet: true })) === null) return;
    }
    this.busy.set(true);
    this.formError.set(null);
    try {
      const type = d.header.docType;
      switch (action) {
        case 'submit': {
          const r = await firstValueFrom(this.api.submit(type, d.header.id));
          this.toast.show(r.status === 'InTransit' ? `أُرسل ${r.number} — في الطريق حتى الاستلام.` : `اعتُمد ${r.number}.`, 'success');
          break;
        }
        case 'dispatch': {
          const r = await firstValueFrom(this.api.dispatch(d.header.id));
          this.toast.show(`أُرسل ${r.number} — في الطريق حتى الاستلام.`, 'success');
          break;
        }
        case 'amend': {
          const r = await firstValueFrom(this.api.amend(type, d.header.id));
          this.toast.show(`أُنشئت النسخة المعدّلة ${r.number}.`, 'success');
          await this.router.navigate(['/inventory/documents', r.id]);
          return;
        }
        case 'return': {
          const r = await firstValueFrom(this.api.createReturn(type as 'PurchaseReceipt' | 'StockIssue', d.header.id));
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
      const r = await firstValueFrom(this.api.cancel(d.header.docType, d.header.id, reason));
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
      await firstValueFrom(this.api.delete(d.header.docType, d.header.id));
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
