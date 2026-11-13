import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { formatDateOnly, formatInstantCairo, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { number as formatNumber } from '@core/format/format';
import { clientPage } from '@core/paging/client-page';
import { PermissionService } from '@core/permissions/permission.service';
import type {
  CountReason,
  StockCountAction,
  StockCountDetail,
  StockCountItemDetail,
  StockCountLineInput,
} from '@data/inventory/models/stock-count.model';
import { StockCountsApiService } from '@data/inventory/stock-counts-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsDate } from '@ui/date/date';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPager } from '@ui/pager/pager';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { AmsQuickCreate } from '@ui/quick-create/quick-create';
import { enumLabel } from '@util/enum-labels';
import { quantityError, quantityRules } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';
import { EntryProductPicker } from '../../stock-entries/form/entry-pickers';
import { batchText, ledgerTypeLabel } from '../../stock-entries/shared/stock-entry-rules';
import {
  PICKABLE_COUNT_REASONS,
  addRowBlock,
  canCreateCount,
  countDifference,
  countProblemMessage,
  stockCountStatusPill,
  takesNewBatch,
} from '../shared/stock-count-rules';

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const PAGE_SIZE = 20;

/** One grid row: a loaded snapshot row (`itemId`) or a row added here (opening counts, `itemId` null until saved). */
interface CountRow {
  readonly key: string;
  readonly itemId: string | null;
  readonly productId: string;
  readonly batchId: string | null;
  readonly batchLabel: string | null;
  readonly batchExpiry: string | null;
  readonly system: number;
  /** UOM: the row's unit (a balance is per item AND unit). */
  readonly unitId: string | null;
  counted: number | null;
  unitValue: number | null;
  supplierId: string | null;
  batchNumber: string;
  expiryDate: string;
}

interface Fact {
  readonly label: string;
  readonly value: string;
  readonly ltr?: boolean;
}

const sameRow = (a: CountRow, b: CountRow) =>
  a.counted === b.counted && a.unitValue === b.unitValue && a.supplierId === b.supplierId && a.batchNumber === b.batchNumber && a.expiryDate === b.expiryDate;

/**
 * INV2-S8 — the stock count page (plan §2.6, §3 S8 «load → counted → differences → submit»).
 *
 * `/inventory/stock-counts/new` (`?opening=1` for an opening balance): pick the warehouse (one the caller may operate),
 * the date, the reason; «تحميل الأرصدة» creates the count, which loads the snapshot server side, and opens it.
 * `/inventory/stock-counts/<id>`: the snapshot grid — system quantity, the counted quantity (empty = not counted, left
 * out at submit), the difference. An opening count's rows without a batch take the new batch's number, expiry, unit value
 * and donor, and «إضافة صنف» adds a row. «حفظ» sends the changed rows (`PUT`), «ترحيل» saves then submits; «حذف المسودة»
 * and «إلغاء الجرد» (a Submitted count, reason required). The buttons are the detail's `allowedActions`; a second
 * confirmer's 409 shows the server's Arabic `detail`.
 */
@Component({
  selector: 'app-stock-count-page',
  imports: [AmsQuickCreate, 
    AmsButton,
    AmsCard,
    AmsConfirmDialog,
    AmsDate,
    AmsEmpty,
    AmsField,
    AmsIcon,
    AmsPager,
    AmsPill,
    AmsReasonDialog,
    AmsSupplierLookupPicker,
    EntryProductPicker,
    RouterLink,
  ],
  templateUrl: './stock-count-page.html',
  styleUrl: './stock-count-page.scss',
})
export class StockCountPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(StockCountsApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);
  private readonly scope = inject(ScopeStore);

  protected readonly formatNumber = formatNumber;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly enumLabel = enumLabel;
  protected readonly ledgerTypeLabel = ledgerTypeLabel;
  protected readonly statusPill = stockCountStatusPill;
  protected readonly today = todayCairo();
  protected readonly searchSuppliers = this.reference.searchSuppliers;

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  protected readonly isNew = computed(() => this.id() === null);

  // ─── new ───
  protected readonly canCreate = canCreateCount((p) => this.permissions.has(p));
  protected readonly newOpening = signal(this.route.snapshot.queryParamMap.get('opening') === '1');
  protected readonly newWarehouseId = signal<string | null>(null);
  protected readonly newDate = signal(this.today);
  protected readonly newReason = signal<CountReason>('Periodic');
  protected readonly newReasonText = signal('');
  protected readonly newNotes = signal('');
  protected readonly creating = signal(false);
  protected readonly createError = signal<string | null>(null);

  /** A warehouse a link named (`?warehouseId=` — a kitchen store's «جرد»), offered even when the main-warehouse scope
   * list doesn't carry it (the server decides; R1: its name). */
  private readonly linkedWarehouseId = (() => {
    const id = this.route.snapshot.queryParamMap.get('warehouseId');
    return id && GUID.test(id) ? id : null;
  })();
  protected readonly warehouseOptions = computed<readonly FieldOption[]>(() => {
    const options = this.scope
      .warehouseScope()
      .warehouses.filter((w) => w.isActive && w.canOperate)
      .map((w) => ({ value: w.id, label: w.nameAr }));
    const linked = this.linkedWarehouseId;
    if (linked && !options.some((o) => o.value === linked)) options.push({ value: linked, label: this.reference.warehouses().get(linked)?.nameAr ?? '—' });
    return options;
  });
  protected readonly reasonOptions: readonly FieldOption[] = PICKABLE_COUNT_REASONS.map((r) => ({ value: r, label: enumLabel('countReason', r) }));
  protected readonly kindOptions: readonly FieldOption[] = [
    { value: 'count', label: 'جرد (مطابقة الأرصدة)' },
    { value: 'opening', label: 'رصيد افتتاحي' },
  ];

  // ─── a count ───
  protected readonly count = signal<StockCountDetail | null>(null);
  protected readonly missing = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly actionError = signal<string | null>(null);
  protected readonly rows = signal<readonly CountRow[]>([]);
  private loadedRows = new Map<string, CountRow>();
  private nextKey = 1;

  protected readonly headerDate = signal('');
  protected readonly headerReason = signal<CountReason>('Periodic');
  protected readonly headerReasonText = signal('');
  protected readonly headerNotes = signal('');

  protected readonly filter = signal('');
  protected readonly onlyCounted = signal(false);
  protected readonly page = signal(1);
  protected readonly pageSize = signal(PAGE_SIZE);
  protected readonly addProductId = signal<string | null>(null);
  protected readonly addError = signal<string | null>(null);
  /** The row a refusal points at (a duplicate add, a server 409 naming a product) — highlighted in the grid. */
  protected readonly highlightKey = signal<string | null>(null);
  /** The «إضافة صنف» picker leaves out products that already have a row with no batch (the API refuses a second). */
  /** UOM: the unit of the row being added (the item's default when it has one). */
  protected readonly addUnitId = signal<string | null>(null);
  protected readonly addUnitOptions = computed(() => [...this.reference.activeUnits().values()].map((u) => ({ value: u.id, label: u.nameAr })));
  private loadNo = 0;

  protected readonly cancelOpen = signal(false);
  protected readonly deleteOpen = signal(false);

  protected can(action: StockCountAction): boolean {
    return this.count()?.allowedActions.includes(action) ?? false;
  }
  protected readonly editable = computed(() => this.can('Edit'));
  protected readonly opening = computed(() => this.count()?.isOpening ?? false);

  protected readonly filteredRows = computed(() => {
    const q = this.filter().trim();
    return this.rows().filter((r) => {
      if (this.onlyCounted() && r.counted === null) return false;
      if (!q) return true;
      return this.productName(r.productId).includes(q) || (r.batchLabel ?? '').includes(q) || r.batchNumber.includes(q);
    });
  });
  protected readonly visible = computed(() => clientPage(this.filteredRows(), this.page(), this.pageSize()));

  protected readonly countedLines = computed(() => this.rows().filter((r) => r.counted !== null).length);
  /** «صافي الفرق» — the signed Σ (counted − system) over counted rows, the list's figure. */
  protected readonly netDifference = computed(
    () => Math.round(this.rows().reduce((sum, r) => sum + (countDifference(r.system, r.counted) ?? 0), 0) * 1000) / 1000,
  );
  /** «مجموع الفروق المطلقة» — Σ |counted − system|, the figure the approval threshold reads. */
  protected readonly absoluteDifference = computed(
    () => Math.round(this.rows().reduce((sum, r) => sum + Math.abs(countDifference(r.system, r.counted) ?? 0), 0) * 1000) / 1000,
  );
  protected readonly dirty = computed(() => {
    const c = this.count();
    if (!c) return false;
    if (this.headerDate() !== c.countDate || this.headerReason() !== c.reason) return true;
    if (this.headerReasonText() !== (c.reasonText ?? '') || this.headerNotes() !== (c.notes ?? '')) return true;
    return this.rows().some((r) => !r.itemId || !sameRow(r, this.loadedRows.get(r.itemId)!));
  });

  protected readonly facts = computed<readonly Fact[]>(() => {
    const c = this.count();
    if (!c) return [];
    const out: Fact[] = [
      { label: 'المخزن', value: this.reference.warehouses().get(c.warehouseId)?.nameAr ?? '—' },
      { label: 'تاريخ الجرد', value: formatDateOnly(c.countDate) },
      { label: 'السبب', value: c.reasonText ? `${enumLabel('countReason', c.reason)} — ${c.reasonText}` : enumLabel('countReason', c.reason) },
      { label: 'أنشأه', value: this.employee(c.createdByEmployeeId) },
    ];
    if (c.submittedAtUtc) out.push({ label: 'رُحِّل', value: `${formatInstantCairo(c.submittedAtUtc)} — ${this.employee(c.submittedByEmployeeId)}` });
    if (c.cancelledAtUtc) out.push({ label: 'أُلغي', value: `${formatInstantCairo(c.cancelledAtUtc)} — ${this.employee(c.cancelledByEmployeeId)}` });
    if (c.notes) out.push({ label: 'ملاحظات', value: c.notes });
    return out;
  });

  constructor() {
    effect(() => {
      const id = this.id();
      untracked(() => {
        if (id === null) this.initNew();
        else void this.load(id);
      });
    });
    effect(() => {
      const c = this.count();
      if (!c) return;
      untracked(() => {
        this.reference.resolveProducts([...new Set([...c.items.map((i) => i.productId), ...c.ledger.map((l) => l.productId)])]);
        this.reference.resolveWarehouses([c.warehouseId]);
        this.reference.resolveSuppliers(c.items.map((i) => i.supplierId).filter((x): x is string => !!x));
        this.reference.resolveEmployeeNames(
          [c.createdByEmployeeId, c.submittedByEmployeeId, c.cancelledByEmployeeId].filter((x): x is string => !!x),
        );
      });
    });
    // New: the header warehouse (or the only one) once the scope is in.
    effect(() => {
      const options = this.warehouseOptions();
      if (!this.isNew() || options.length === 0) return;
      untracked(() => {
        if (this.newWarehouseId() && options.some((o) => o.value === this.newWarehouseId())) return;
        const header = this.scope.selectedWarehouseId();
        this.newWarehouseId.set(header && options.some((o) => o.value === header) ? header : options.length === 1 ? options[0].value : null);
      });
    });
    // A filter change goes back to the first page.
    effect(() => {
      this.filter();
      this.onlyCounted();
      untracked(() => this.page.set(1));
    });
  }

  private initNew(): void {
    if (this.linkedWarehouseId) {
      this.reference.resolveWarehouses([this.linkedWarehouseId]);
      this.newWarehouseId.set(this.linkedWarehouseId);
      return;
    }
    this.scope.ensureWarehouseScopeLoaded();
  }

  // ─── names (R1) ───
  protected productName(id: string): string {
    return this.reference.products().get(id)?.nameAr ?? '—';
  }
  protected unitOf(row: CountRow): string {
    return (row.unitId && this.reference.units().get(row.unitId)?.nameAr) || '';
  }
  private fractionsOf(row: CountRow): boolean | undefined {
    return row.unitId ? this.reference.units().get(row.unitId)?.allowsFractions : this.reference.products().get(row.productId)?.allowsFractions;
  }
  /** UOM: picking an item proposes its default unit. */
  protected pickAddProduct(id: string | null): void {
    this.addProductId.set(id);
    this.addUnitId.set(id ? (this.reference.products().get(id)?.unitOfMeasureId ?? null) : null);
  }
  private employee(id: string | null): string {
    return id ? (this.reference.employeeNames().get(id)?.fullNameAr ?? '—') : '—';
  }
  protected supplierLabel(id: string | null): string | null {
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : null;
  }
  protected batchOf(row: CountRow): string {
    if (row.batchId) return batchText(row.batchLabel);
    if (row.batchLabel) return batchText(row.batchLabel);
    return this.isNewBatch(row) ? 'دفعة جديدة' : 'بدون دفعة';
  }
  protected readonly difference = (row: CountRow) => countDifference(row.system, row.counted);
  /** A new batch's number and expiry only for a product not known to be untracked (the API ignores them otherwise). */
  protected readonly isNewBatch = (row: CountRow) =>
    takesNewBatch(this.opening(), row.batchId, this.reference.products().get(row.productId)?.isBatchTracked);
  /** An opening row with no batch takes its value and donor (tracked or not). */
  protected readonly takesOpeningValue = (row: CountRow) => this.opening() && row.batchId === null;

  /** FW: closing the new-count window goes back to the list. */
  protected leaveNew(): void {
    if (!this.creating()) void this.router.navigate(['/inventory/stock-counts']);
  }

  // ─── create ───
  protected async create(): Promise<void> {
    const warehouseId = this.newWarehouseId();
    if (!warehouseId) {
      this.createError.set('اختر المخزن.');
      return;
    }
    if (!this.newOpening() && this.newReason() === 'Other' && !this.newReasonText().trim()) {
      this.createError.set('اكتب السبب عند اختيار «غير ذلك».');
      return;
    }
    this.creating.set(true);
    this.createError.set(null);
    try {
      const created = await firstValueFrom(
        this.api.create({
          warehouseId,
          countDate: this.newDate() || this.today,
          isOpening: this.newOpening(),
          reason: this.newOpening() ? 'Opening' : this.newReason(),
          reasonText: this.newReasonText().trim() || null,
          notes: this.newNotes().trim() || null,
        }),
      );
      this.toast.show(`أُنشئ الجرد ${created.number} — أدخل الكميات المعدودة.`, 'success');
      void this.router.navigate(['/inventory/stock-counts', created.id], { replaceUrl: true });
    } catch (error: unknown) {
      this.createError.set(error instanceof HttpErrorResponse ? this.errors.messageFor(error) : 'حدث خطأ غير متوقع.');
    } finally {
      this.creating.set(false);
    }
  }

  // ─── load ───
  private async load(id: string): Promise<void> {
    const mine = ++this.loadNo;
    if (this.count()?.id !== id) {
      this.count.set(null);
      this.rows.set([]);
      this.loadedRows = new Map();
      this.missing.set(null);
      this.actionError.set(null);
      this.addError.set(null);
      this.highlightKey.set(null);
      this.addProductId.set(null);
      this.filter.set('');
      this.onlyCounted.set(false);
      this.page.set(1);
    }
    if (!GUID.test(id)) {
      this.missing.set('غير موجود أو خارج نطاقك.');
      return;
    }
    try {
      const c = await firstValueFrom(this.api.get(id));
      if (mine !== this.loadNo || this.id() !== id) return;
      this.apply(c);
      this.missing.set(null);
    } catch (error: unknown) {
      if (mine !== this.loadNo || this.id() !== id) return;
      this.missing.set(error instanceof HttpErrorResponse && (error.status === 404 || error.status === 403) ? 'غير موجود أو خارج نطاقك.' : 'تعذّر تحميل الجرد.');
    }
  }

  private toRow(i: StockCountItemDetail): CountRow {
    return {
      key: i.id,
      itemId: i.id,
      productId: i.productId,
      batchId: i.batchId,
      batchLabel: i.batchLabel,
      batchExpiry: i.batchExpiry,
      system: i.systemQuantity,
      unitId: i.unitOfMeasureId ?? null,
      counted: i.countedQuantity,
      unitValue: i.unitValue,
      supplierId: i.supplierId,
      batchNumber: i.batchNumber ?? '',
      expiryDate: i.expiryDate ?? '',
    };
  }

  private apply(c: StockCountDetail): void {
    this.count.set(c);
    const rows = c.items.map((i) => this.toRow(i));
    this.loadedRows = new Map(rows.map((r) => [r.itemId!, { ...r }]));
    this.rows.set(rows);
    this.headerDate.set(c.countDate);
    this.headerReason.set(c.reason);
    this.headerReasonText.set(c.reasonText ?? '');
    this.headerNotes.set(c.notes ?? '');
  }

  // ─── edit ───
  protected patchRow(key: string, patch: Partial<CountRow>): void {
    this.rows.update((rows) => rows.map((r) => (r.key === key ? { ...r, ...patch } : r)));
    this.actionError.set(null);
    if (this.highlightKey() === key) this.highlightKey.set(null);
  }

  protected countedError(row: CountRow): string | null {
    if (row.counted === null) return null;
    return quantityError(row.counted, this.fractionsOf(row), { allowZero: true, label: 'الكمية المعدودة' });
  }

  protected rules(row: CountRow) {
    return quantityRules(this.fractionsOf(row));
  }

  protected fillSystem(): void {
    this.rows.update((rows) => rows.map((r) => (r.counted === null ? { ...r, counted: r.system } : r)));
  }

  protected addRow(): void {
    const productId = this.addProductId();
    if (!productId) return;
    const unitId = this.addUnitId();
    if (!unitId) {
      this.addError.set('اختر وحدة الصنف المضاف.');
      return;
    }
    const block = addRowBlock(this.rows(), productId, this.reference.products().get(productId)?.isLendable, unitId);
    if (block?.reason === 'lendable') {
      this.addError.set(`«${this.productName(productId)}» صنف إعارة — يُجرد بوحداته من شاشة الإعارة، لا هنا.`);
      return;
    }
    if (block?.reason === 'exists') {
      this.addError.set(`«${this.productName(productId)}» موجود في الجرد — أدخل كميته في سطره (مظلّل أدناه).`);
      this.showRow(block.key, productId);
      this.pickAddProduct(null);
      return;
    }
    this.addError.set(null);
    this.highlightKey.set(null);
    this.rows.update((rows) => [
      {
        key: `new-${this.nextKey++}`,
        itemId: null,
        productId,
        batchId: null,
        batchLabel: null,
        batchExpiry: null,
        system: 0,
        unitId,
        counted: null,
        unitValue: null,
        supplierId: null,
        batchNumber: '',
        expiryDate: '',
      },
      ...rows,
    ]);
    this.pickAddProduct(null);
    this.filter.set('');
    this.page.set(1);
  }

  /** Brings a row into view: the grid filtered to its product, page 1, the row highlighted. */
  private showRow(key: string, productId: string): void {
    this.onlyCounted.set(false);
    this.filter.set(this.productName(productId) === '—' ? '' : this.productName(productId));
    this.page.set(1);
    this.highlightKey.set(key);
  }

  protected removeNewRow(key: string): void {
    this.rows.update((rows) => rows.filter((r) => r.key !== key));
  }

  private validate(): string | null {
    if (this.headerReason() === 'Other' && !this.headerReasonText().trim()) return 'اكتب السبب عند اختيار «غير ذلك».';
    const bad = this.rows().find((r) => this.countedError(r));
    if (bad) return `${this.productName(bad.productId)}: ${this.countedError(bad)}`;
    const negative = this.rows().find((r) => r.unitValue !== null && r.unitValue < 0);
    if (negative) return `${this.productName(negative.productId)}: قيمة الوحدة لا تكون سالبة.`;
    return null;
  }

  private lineOf(r: CountRow): StockCountLineInput {
    const value = this.takesOpeningValue(r);
    const batch = this.isNewBatch(r);
    return {
      itemId: r.itemId,
      productId: r.itemId ? null : r.productId,
      batchId: r.itemId ? null : r.batchId,
      unitOfMeasureId: r.itemId ? null : r.unitId,
      countedQuantity: r.counted,
      ...(value ? { unitValue: r.unitValue, supplierId: r.supplierId } : {}),
      ...(batch ? { batchNumber: r.batchNumber.trim() || null, expiryDate: r.expiryDate || null } : {}),
    };
  }

  private async save(): Promise<boolean> {
    const c = this.count();
    if (!c) return false;
    const invalid = this.validate();
    if (invalid) {
      this.actionError.set(invalid);
      return false;
    }
    const lines = this.rows()
      .filter((r) => !r.itemId || !sameRow(r, this.loadedRows.get(r.itemId)!))
      .map((r) => this.lineOf(r));
    await firstValueFrom(
      this.api.update(c.id, {
        countDate: this.headerDate() || c.countDate,
        reason: c.isOpening ? 'Opening' : this.headerReason(),
        reasonText: this.headerReasonText().trim() || null,
        notes: this.headerNotes().trim() || null,
        lines,
        removeItemIds: null,
      }),
    );
    return true;
  }

  protected async saveDraft(): Promise<void> {
    await this.run(async () => {
      if (!(await this.save())) return;
      this.toast.show('حُفظ الجرد.', 'success');
      await this.reload();
    });
  }

  protected async submit(): Promise<void> {
    await this.run(async () => {
      const c = this.count()!;
      if (this.dirty()) {
        if (!(await this.save())) return;
        // Saved: the grid shows the saved state even if the submit is refused.
        await this.reload();
      }
      await firstValueFrom(this.api.submit(c.id));
      this.toast.show(`رُحِّل الجرد ${c.number} وعُدِّلت الأرصدة.`, 'success');
      await this.reload();
    });
  }

  protected async cancel(reason: string): Promise<void> {
    this.cancelOpen.set(false);
    await this.run(async () => {
      const c = this.count()!;
      await firstValueFrom(this.api.cancel(c.id, reason));
      this.toast.show(`أُلغي الجرد ${c.number} وعادت الأرصدة كما كانت.`, 'success');
      await this.reload();
    });
  }

  protected async discard(): Promise<void> {
    await this.run(async () => {
      const c = this.count()!;
      await firstValueFrom(this.api.delete(c.id));
      this.deleteOpen.set(false);
      this.toast.show(`حُذفت مسودة الجرد ${c.number}.`, 'success');
      void this.router.navigate(['/inventory/stock-counts']);
    });
  }

  private async reload(): Promise<void> {
    const c = this.count();
    if (!c) return;
    this.apply(await firstValueFrom(this.api.get(c.id)));
  }

  private async run(action: () => Promise<void>): Promise<void> {
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await action();
    } catch (error: unknown) {
      this.actionError.set(error instanceof HttpErrorResponse ? this.messageFor(error) : 'حدث خطأ غير متوقع.');
    } finally {
      this.busy.set(false);
    }
  }

  /** A 409 naming a product by id (`args`) reads its name and the row's batch, never the GUID; the row is highlighted. */
  private messageFor(error: HttpErrorResponse): string {
    const problem = this.errors.problemOf(error);
    if (problem) {
      const named = countProblemMessage(
        problem.title,
        problem.args,
        (id) => this.productName(id),
        (productId, batchId) => {
          const row = this.rows().find((r) => r.productId === productId && r.batchId === batchId);
          if (!row) return batchId ? 'دفعة محددة' : 'بدون دفعة';
          return row.batchId ? `الدفعة ${this.batchOf(row)}` : this.batchOf(row);
        },
        (unitId) => this.reference.units().get(unitId)?.nameAr ?? '',
      );
      if (named) {
        this.reference.resolveProducts([named.productId]);
        const row = this.rows().find(
          (r) =>
            r.productId === named.productId &&
            (named.batchId === null || r.batchId === named.batchId) &&
            (named.unitId === null || r.unitId === named.unitId),
        );
        if (row) this.showRow(row.key, row.productId);
        return named.message;
      }
    }
    return this.errors.messageFor(error);
  }

  protected readonly rowKey = (row: CountRow) => row.key;
}
