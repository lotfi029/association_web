import { HttpErrorResponse } from '@angular/common/http';
import { Component, DestroyRef, computed, effect, inject, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { formatDateOnly, todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money as formatMoney, number as formatNumber } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import type { OpenKitchenRequestItem, OpenKitchenRequestPage } from '@data/inventory/models/kitchen-request.model';
import type { PurchaseOrderDetail } from '@data/inventory/models/purchase-order.model';
import type {
  AllocationPreview,
  AvailableStockRow,
  FamilyIssueHistoryItem,
  StockEntryDetail,
  StockEntryHeaderInput,
  StockEntryLineInput,
  StockEntryPurpose,
  StockEntryType,
  StockSource,
  StockSourceItem,
} from '@data/inventory/models/stock-entry.model';
import { KitchenRequestsApiService } from '@data/inventory/kitchen-requests-api.service';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { StockEntriesApiService } from '@data/inventory/stock-entries-api.service';
import type { FamilyMemberDto } from '@data/beneficiaries/models/family-member.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsField, FieldOption } from '@ui/field/field';
import { UnitCreateDialog } from '@features/inventory/units/unit-create-dialog';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill } from '@ui/pill/pill';
import { AmsSupplierLookupPicker } from '@ui/supplier-lookup-picker/supplier-lookup-picker';
import { enumLabel } from '@util/enum-labels';
import { quantityError, quantityRules } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';
import {
  PURPOSES_BY_TYPE,
  STOCK_ENTRY_TYPES,
  TYPE_CARDS,
  canCreatePurpose,
  canSubmitPurpose,
  isPickablePurpose,
  isStockEntryType,
  reasonRequired,
  stockEntryStatusPill,
  typeOfPurpose,
  typeTone,
  warehouseFields,
} from '../shared/stock-entry-rules';
import { EntryFamilyPicker, EntryProductPicker } from './entry-pickers';
import { safeHttpResource } from '@util/safe-resource';
import { AmsRovingRadio } from '@ui/roving/roving-radio';

interface HeaderModel {
  postingDate: string;
  sourceWarehouseId: string | null;
  targetWarehouseId: string | null;
  supplierId: string | null;
  familyId: string | null;
  beneficiaryId: string | null;
  kitchenId: string | null;
  kitchenRequestId: string | null;
  purchaseOrderId: string | null;
  sourceEntryId: string | null;
  stockSource: StockSource;
  stockSourceSupplierId: string | null;
  reason: string;
  referenceNumber: string;
  notes: string;
}

interface LineModel {
  readonly key: number;
  productId: string | null;
  quantity: number | null;
  batchId: string | null;
  batchNumber: string;
  expiryDate: string;
  unitValue: number | null;
  serials: string;
  notes: string;
  /** UOM: the line's unit (null until the item is chosen and has a default). A balance is per item AND unit. */
  unitId: string | null;
  /** UOM: a line prefilled from a purchase order or a kitchen request stays in the item's default unit (API rule). */
  unitLocked: boolean;
}

interface PreviewState {
  readonly sig: string;
  readonly loading: boolean;
  readonly data: AllocationPreview | null;
  readonly failed: boolean;
}

const EMPTY_HEADER: HeaderModel = {
  postingDate: '',
  sourceWarehouseId: null,
  targetWarehouseId: null,
  supplierId: null,
  familyId: null,
  beneficiaryId: null,
  kitchenId: null,
  kitchenRequestId: null,
  purchaseOrderId: null,
  sourceEntryId: null,
  stockSource: 'Any',
  stockSourceSupplierId: null,
  reason: '',
  referenceNumber: '',
  notes: '',
};

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const guidOrNull = (v: string | null | undefined): string | null => (v && GUID.test(v) ? v : null);
const textOrNull = (v: string): string | null => (v.trim() ? v.trim() : null);

/**
 * INV2-S7 — the stock entry form, a full page (prototype `formPage`): type cards → purpose chips (only the purposes the
 * caller may author, `StockEntryAccess`) → the header fields of that purpose (plan §2.2) → an editable line grid
 * (product, unit, quantity; for an Issue/Transfer the FEFO «المتاح / الدفعة» from `allocation-preview` and an explicit
 * batch with `Inventory.Batches.OverrideAllocation`; for a Receipt the batch number, expiry and unit value) → totals.
 * «حفظ وترحيل» (`submit: true`, D1) is the primary action; «حفظ كمسودة»; an existing Draft also has «حذف المسودة» (a soft
 * discard). `/new?type=&purpose=&familyId=&kitchenId=&requestId=&sourceEntryId=&purchaseOrderId=&supplierId=&warehouseId=` prefills
 * it; `/<id>/edit` edits a Draft. Every server refusal shows its Arabic `detail`.
 */
@Component({
  selector: 'app-stock-entry-form-page',
  imports: [AmsRovingRadio, AmsButton, AmsCard, AmsConfirmDialog, AmsField, AmsIcon, AmsPill, AmsSupplierLookupPicker, EntryFamilyPicker, EntryProductPicker, RouterLink, UnitCreateDialog],
  templateUrl: './stock-entry-form-page.html',
  styleUrl: './stock-entry-form-page.scss',
})
export class StockEntryFormPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(StockEntriesApiService);
  private readonly kitchenRequestsApi = inject(KitchenRequestsApiService);
  private readonly purchaseOrdersApi = inject(PurchaseOrdersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);
  protected readonly scope = inject(ScopeStore);

  protected readonly types = STOCK_ENTRY_TYPES;
  protected readonly typeCards = TYPE_CARDS;
  protected readonly typeTone = typeTone;
  protected readonly enumLabel = enumLabel;
  protected readonly formatNumber = formatNumber;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly today = todayCairo();
  private readonly has = (p: string) => this.permissions.has(p);

  // ─── mode ───
  protected readonly entryId = guidOrNull(this.route.snapshot.paramMap.get('id'));
  protected readonly editing = this.entryId !== null;
  protected readonly loadedEntry = signal<StockEntryDetail | null>(null);
  /** RVF (INV2 web rule): when editing, the buttons follow the server's `allowedActions`, not the purpose alone. */
  protected readonly canDeleteLoaded = computed(() => !!this.loadedEntry()?.allowedActions.includes('Delete'));
  protected readonly canSubmitLoaded = computed(() => !!this.loadedEntry()?.allowedActions.includes('Submit'));
  protected readonly loadError = signal<string | null>(null);
  protected readonly ready = signal(!this.editing);

  // ─── the document ───
  protected readonly type = signal<StockEntryType>('Receipt');
  protected readonly purpose = signal<StockEntryPurpose | null>(null);
  protected readonly header = signal<HeaderModel>({ ...EMPTY_HEADER, postingDate: this.today });
  protected readonly lines = signal<readonly LineModel[]>([]);
  private nextKey = 1;

  protected readonly saving = signal(false);
  protected readonly formError = signal<string | null>(null);
  protected readonly fieldMessages = signal<readonly string[]>([]);
  protected readonly confirmDelete = signal(false);

  // ─── what the caller may do ───
  protected readonly purposeChips = computed(() =>
    PURPOSES_BY_TYPE[this.type()].filter((p) => canCreatePurpose(p, this.has)).map((p) => ({ value: p, label: enumLabel('stockEntryPurpose', p) })),
  );
  protected readonly typeAllowed = (t: StockEntryType): boolean => PURPOSES_BY_TYPE[t].some((p) => canCreatePurpose(p, this.has));
  protected readonly canSubmit = computed(() => {
    const p = this.purpose();
    return !!p && canSubmitPurpose(p, this.has);
  });
  protected readonly canOverrideBatch = this.has('Inventory.Batches.OverrideAllocation') && this.has('Inventory.StockEntries.View');
  /** The source's stock rows (`available-stock`) are an inventory read; a kitchen-side caller never asks for them. */
  private readonly canReadStock = this.has('Inventory.StockEntries.View');
  protected readonly fields = computed(() => warehouseFields(this.type()));
  protected readonly needsReason = computed(() => {
    const p = this.purpose();
    return !!p && reasonRequired(p);
  });
  protected readonly isReceipt = computed(() => this.type() === 'Receipt');
  /** Lines draw from FEFO (Issue/Transfer) — the preview column. A family return puts goods back. */
  protected readonly drawsStock = computed(() => this.type() !== 'Receipt');

  // ─── warehouses ───
  private readonly operable = computed(() => this.scope.warehouseScope().warehouses.filter((w) => w.isActive && w.canOperate));
  /** INV2-S8: a warehouse a link named (`?warehouseId=`, e.g. a kitchen store's «استلام») that the main-warehouse scope
   * list doesn't carry — offered as is (the server decides; R1: its name, never the id). */
  private readonly linkedWarehouseId = guidOrNull(this.route.snapshot.queryParamMap.get('warehouseId'));
  protected readonly movedWarehouseOptions = computed<readonly FieldOption[]>(() => {
    // RVF: a family return never targets a kitchen store either (the API refuses StockEntry.FamilyReturnToKitchenStore).
    const family = this.purpose() === 'Family' || this.purpose() === 'FamilyReturn';
    const options = this.operable()
      .filter((w) => !(family && w.isKitchenStore))
      .map((w) => ({ value: w.id, label: w.nameAr }));
    const linked = this.linkedWarehouseId;
    if (linked && !family && !options.some((o) => o.value === linked)) {
      options.push({ value: linked, label: this.reference.warehouses().get(linked)?.nameAr ?? '—' });
    }
    return options;
  });
  protected readonly transferTargetOptions = computed<readonly FieldOption[]>(() => {
    const source = this.header().sourceWarehouseId;
    const all = this.has('Inventory.Warehouses.View')
      ? [...this.reference.activeWarehouses().values()].map((w) => ({ value: w.id, label: w.nameAr }))
      : this.scope.warehouseScope().warehouses.filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.nameAr }));
    return all.filter((o) => o.value !== source);
  });
  /** The warehouse the entry moves: the target of a receipt, the source otherwise. */
  protected readonly movedWarehouseId = computed(() => (this.type() === 'Receipt' ? this.header().targetWarehouseId : this.header().sourceWarehouseId));

  // ─── parties ───
  protected readonly searchSuppliers = this.reference.searchSuppliers;
  /** A donation accepts any non-vendor supplier (API StockEntryRules), wider than the lookup's `Donor` type. */
  protected readonly searchNonVendors: typeof this.reference.searchSuppliers = async (query) =>
    (await this.reference.searchSuppliers({ ...query, type: undefined })).filter((r) => r.supplierType !== 'Vendor');
  protected readonly supplierLabel = computed(() => {
    const id = this.header().supplierId;
    return id ? (this.reference.suppliers().get(id)?.nameAr ?? '—') : null;
  });
  protected readonly kitchenOptions = computed<readonly FieldOption[]>(() => [...this.reference.activeKitchens().values()].map((k) => ({ value: k.id, label: k.nameAr })));
  protected readonly canReadFamilies = this.has('Inventory.Beneficiaries.View');

  /** The family's people (optional `beneficiaryId`) — `Inventory.Beneficiaries.View`. */
  private readonly members = safeHttpResource<readonly FamilyMemberDto[]>(() => {
    const familyId = this.header().familyId;
    const p = this.purpose();
    return familyId && this.canReadFamilies && (p === 'Family' || p === 'FamilyReturn') ? `/api/families/${familyId}/beneficiaries` : undefined;
  });
  protected readonly memberOptions = computed<readonly FieldOption[]>(() =>
    (this.members.value() ?? []).map((m) => ({ value: m.id, label: `${m.fullNameAr} — ${m.relationAr}` })),
  );

  /** Family issue: the stock sources of the warehouse (DS-A) — `Inventory.StockEntries.View`. */
  private readonly sources = safeHttpResource<readonly StockSourceItem[]>(() => {
    const warehouseId = this.header().sourceWarehouseId;
    return this.purpose() === 'Family' && warehouseId && this.has('Inventory.StockEntries.View')
      ? { url: '/api/inventory/stock-entries/sources', params: { warehouseId } }
      : undefined;
  });
  protected readonly supplierSourceOptions = computed<readonly FieldOption[]>(() =>
    (this.sources.value() ?? []).filter((s) => s.source === 'Supplier' && s.supplierId).map((s) => ({ value: s.supplierId!, label: `${s.nameAr} — ${formatNumber(s.availableQuantity)}` })),
  );
  protected readonly hasAssociationStock = computed(() => (this.sources.value() ?? []).some((s) => s.source === 'Association'));
  protected readonly stockSourceOptions = computed<readonly FieldOption[]>(() => {
    const options: FieldOption[] = [
      { value: 'Any', label: enumLabel('stockSource', 'Any') },
      { value: 'Supplier', label: enumLabel('stockSource', 'Supplier') },
    ];
    if (this.hasAssociationStock() || this.header().stockSource === 'Association') options.push({ value: 'Association', label: enumLabel('stockSource', 'Association') });
    return options;
  });

  /** Kitchen issue: the kitchen's open requests. */
  private readonly kitchenRequests = safeHttpResource<OpenKitchenRequestPage>(() => {
    const kitchenId = this.header().kitchenId;
    return this.purpose() === 'Kitchen' && kitchenId ? { url: '/api/inventory/kitchen-requests', params: { kitchenId, page: '0', pageSize: '200' } } : undefined;
  });
  protected readonly requestOptions = computed<readonly FieldOption[]>(() =>
    (this.kitchenRequests.value()?.items ?? []).map((r) => ({ value: r.id, label: `${r.number} — يحتاج في ${formatDateOnly(r.neededBy)}` })),
  );

  /** Family return: the family's submitted Family issues into the receiving warehouse (D3, optional link). */
  private readonly familyIssues = safeHttpResource<readonly FamilyIssueHistoryItem[]>(() => {
    const familyId = this.header().familyId;
    return this.purpose() === 'FamilyReturn' && familyId && this.has('Inventory.StockEntries.View')
      ? `/api/inventory/stock-entries/by-family/${familyId}`
      : undefined;
  });
  protected readonly sourceEntryOptions = computed<readonly FieldOption[]>(() => {
    const target = this.header().targetWarehouseId;
    return (this.familyIssues.value() ?? [])
      .filter((i) => i.status === 'Submitted' && (!target || i.sourceWarehouseId === target))
      .map((i) => ({ value: i.id, label: `${i.number} — ${formatDateOnly(i.postingDate)}` }));
  });
  private readonly linkedIssue = safeHttpResource<StockEntryDetail>(() => {
    const id = this.header().sourceEntryId;
    return this.purpose() === 'FamilyReturn' && id ? `/api/inventory/stock-entries/${id}` : undefined;
  });

  /** Purchase: the linked purchase order (from `?purchaseOrderId=`), shown by its number. */
  private readonly purchaseOrder = safeHttpResource<PurchaseOrderDetail>(() => {
    const id = this.header().purchaseOrderId;
    return id && this.purpose() === 'Purchase' && (this.has('Inventory.PurchaseOrders.View') || this.has('Kitchen.Store.View'))
      ? `/api/inventory/purchase-orders/${id}`
      : undefined;
  });
  protected readonly purchaseOrderNumber = computed(() => (this.purchaseOrder.hasValue() ? this.purchaseOrder.value().number : '—'));

  // ─── line helpers ───
  protected product(id: string | null) {
    return id ? (this.reference.products().get(id) ?? null) : null;
  }
  /** A locked PO / kitchen-request line whose unit id isn't known here (a kitchen role's product lookup carries the
   * default unit's name, not its id) is in the item's default unit: the API fills it in when none is sent. */
  protected unitOf(line: LineModel): string {
    if (line.unitId) return this.reference.units().get(line.unitId)?.nameAr || '—';
    return (line.unitLocked && this.product(line.productId)?.unitNameAr) || '—';
  }
  /** UOM: the fraction rule follows the LINE's unit (a locked line with no unit id: the item's default unit). */
  private fractionsOf(line: LineModel): boolean | undefined {
    if (line.unitId) return this.reference.units().get(line.unitId)?.allowsFractions;
    return line.unitLocked ? this.product(line.productId)?.allowsFractions : undefined;
  }
  protected stepOf(line: LineModel): number {
    return quantityRules(this.fractionsOf(line)).step;
  }
  /** UOM: the units a line may use. A receipt: every active unit. An issue / transfer: the units the item has stock in at the
   * source (with the quantity). A family return: the linked issue's units. The current unit is always kept. */
  protected unitOptions(line: LineModel): readonly FieldOption[] {
    const name = (id: string) => this.reference.units().get(id)?.nameAr ?? '—';
    let options: FieldOption[];
    if (this.purpose() === 'FamilyReturn') {
      const issue = this.linkedIssue.hasValue() ? this.linkedIssue.value() : null;
      const ids = [...new Set((issue?.items ?? []).filter((i) => i.productId === line.productId && i.unitOfMeasureId).map((i) => i.unitOfMeasureId!))];
      options = ids.map((id) => ({ value: id, label: name(id) }));
    } else if (this.drawsStock() && this.canReadStock) {
      const key = this.batchKey(line);
      const byUnit = new Map<string, number>();
      for (const r of key ? (this.batchOptions().get(key) ?? []) : []) {
        if (r.unitOfMeasureId) byUnit.set(r.unitOfMeasureId, (byUnit.get(r.unitOfMeasureId) ?? 0) + r.quantity);
      }
      options = [...byUnit].map(([id, qty]) => ({ value: id, label: `${name(id)} — متاح ${formatNumber(qty)}` }));
    } else {
      options = [...this.reference.activeUnits().values()].map((u) => ({ value: u.id, label: u.nameAr }));
    }
    if (line.unitId && !options.some((o) => o.value === line.unitId)) options.unshift({ value: line.unitId, label: name(line.unitId) });
    return options;
  }
  protected readonly canCreateUnit = this.has('Inventory.Units.Create');
  protected readonly unitDialogOpen = signal(false);
  /** The line «+ وحدة جديدة» was pressed on (kept after the dialog closes: it closes before it reports the new id). */
  private unitDialogLine: number | null = null;
  protected openUnitDialog(key: number): void {
    this.unitDialogLine = key;
    this.unitDialogOpen.set(true);
  }
  protected unitCreated(id: string): void {
    if (this.unitDialogLine !== null) this.setUnit(this.unitDialogLine, id);
    this.unitDialogLine = null;
  }
  protected setUnit(key: number, unitId: string | null): void {
    this.patchLine(key, { unitId, batchId: null });
  }
  /** UOM: choosing an item gives the line the item's default unit. RVF: on an entry linked to a purchase order, or a
   * Kitchen / KitchenReturn one, the API accepts the default unit only, so a line added by hand is locked there too. */
  protected setProduct(key: number, productId: string | null): void {
    if (productId && this.defaultUnitOnly()) {
      this.patchLine(key, { productId, batchId: null, ...this.defaultUnit(productId) });
      return;
    }
    const unitId = productId ? (this.product(productId)?.unitOfMeasureId ?? null) : null;
    this.patchLine(key, { productId, batchId: null, unitId, unitLocked: false });
  }
  private defaultUnitOnly(): boolean {
    const purpose = this.purpose();
    return !!this.header().purchaseOrderId || purpose === 'Kitchen' || purpose === 'KitchenReturn';
  }
  protected isLendable(line: LineModel): boolean {
    return !!this.product(line.productId)?.isLendable;
  }

  protected readonly validLines = computed(() => this.lines().filter((l) => l.productId));
  protected readonly totalQuantity = computed(() => this.validLines().reduce((sum, l) => sum + (l.quantity ?? 0), 0));
  /** UOM: «الإجمالي» per unit when the lines use more than one («10 كرتونة + 5 زجاجة»). */
  protected readonly totalQuantityText = computed(() => {
    const byUnit = new Map<string, number>();
    for (const l of this.validLines()) {
      const key = l.unitId ?? '';
      byUnit.set(key, (byUnit.get(key) ?? 0) + (l.quantity ?? 0));
    }
    if (byUnit.size <= 1) return formatNumber(this.totalQuantity());
    return [...byUnit].map(([id, qty]) => `${formatNumber(qty)} ${(id && this.reference.units().get(id)?.nameAr) || ''}`.trim()).join(' + ');
  });
  protected readonly totalValue = computed(() => this.validLines().reduce((sum, l) => sum + (l.quantity ?? 0) * (l.unitValue ?? 0), 0));
  protected readonly totalValueText = computed(() => formatMoney(this.totalValue()));
  protected readonly productCount = computed(() => new Set(this.validLines().map((l) => l.productId)).size);

  // ─── «المتاح / الدفعة»: allocation preview + explicit-batch options ───
  protected readonly previews = signal<ReadonlyMap<number, PreviewState>>(new Map());
  private readonly previewTimers = new Map<number, ReturnType<typeof setTimeout>>();
  protected readonly batchOptions = signal<ReadonlyMap<string, readonly AvailableStockRow[]>>(new Map());
  private readonly batchLoads = new Set<string>();

  private previewQuery(line: LineModel): { readonly sig: string; readonly params: Record<string, string> } | null {
    const warehouseId = this.header().sourceWarehouseId;
    const purpose = this.purpose();
    if (!this.drawsStock() || !warehouseId || !purpose || !line.productId || !line.quantity || line.quantity <= 0) return null;
    const h = this.header();
    const params: Record<string, string> = { warehouseId, productId: line.productId, quantity: String(line.quantity), purpose };
    if (line.unitId) params['unitOfMeasureId'] = line.unitId;
    if (purpose === 'Family') {
      params['stockSource'] = h.stockSource;
      if (h.stockSource === 'Supplier' && h.stockSourceSupplierId) params['stockSourceSupplierId'] = h.stockSourceSupplierId;
    }
    if (purpose === 'SupplierReturn' && h.supplierId) params['supplierId'] = h.supplierId;
    return { sig: JSON.stringify(params), params };
  }

  /** The explicit-batch options key of a line (its warehouse, source and product). */
  protected batchKey(line: LineModel): string | null {
    const warehouseId = this.header().sourceWarehouseId;
    if (!warehouseId || !line.productId) return null;
    const h = this.header();
    // A supplier return takes only the chosen supplier's batches (API StockEntryRules: BatchNotFound otherwise).
    const supplierReturn = this.purpose() === 'SupplierReturn';
    if (supplierReturn && !h.supplierId) return null;
    const source = this.purpose() === 'Family' ? h.stockSource : supplierReturn ? 'Supplier' : 'Any';
    const supplier = supplierReturn ? (h.supplierId ?? '') : this.purpose() === 'Family' && h.stockSource === 'Supplier' ? (h.stockSourceSupplierId ?? '') : '';
    return `${warehouseId}|${source}|${supplier}|${line.productId}`;
  }

  protected batchSelectOptions(line: LineModel): readonly FieldOption[] {
    if (this.purpose() === 'FamilyReturn') {
      const issue = this.linkedIssue.hasValue() ? this.linkedIssue.value() : null;
      const seen = new Set<string>();
      return (issue?.items ?? [])
        .filter((i) => i.productId === line.productId && (!line.unitId || i.unitOfMeasureId === line.unitId) && i.batchId && !seen.has(i.batchId) && seen.add(i.batchId))
        .map((i) => ({ value: i.batchId!, label: i.batchNumber && i.batchNumber !== '(none)' ? i.batchNumber : 'بدون دفعة' }));
    }
    const key = this.batchKey(line);
    const rows = (key ? (this.batchOptions().get(key) ?? []) : []).filter((r) => !line.unitId || r.unitOfMeasureId === line.unitId);
    return rows.map((r) => ({
      value: r.batchId,
      label: `${r.batchNumber === '(none)' ? 'بدون دفعة' : r.batchNumber} · ${r.expiryDate ? formatDateOnly(r.expiryDate) : 'بدون انتهاء'} · ${formatNumber(r.quantity)}`,
    }));
  }

  protected previewOf(line: LineModel): PreviewState | null {
    const state = this.previews().get(line.key);
    const query = this.previewQuery(line);
    return state && query && state.sig === query.sig ? state : null;
  }

  protected previewBatches(preview: AllocationPreview): string {
    return preview.rows
      .filter((r) => r.take > 0)
      .map((r) => `${r.batchNumber === '(none)' ? 'بدون دفعة' : r.batchNumber} × ${formatNumber(r.take)}`)
      .join('، ');
  }

  constructor() {
    this.scope.ensureWarehouseScopeLoaded();
    const destroyRef = inject(DestroyRef);
    destroyRef.onDestroy(() => this.previewTimers.forEach((t) => clearTimeout(t)));

    if (this.editing) void this.loadEntry(this.entryId!);
    else this.applyPrefill();
    if (this.linkedWarehouseId) this.reference.resolveWarehouses([this.linkedWarehouseId]);

    // Defaults: the header warehouse (or the only one) for the moved warehouse, once the scope is in.
    effect(() => {
      const options = this.movedWarehouseOptions();
      if (!this.ready() || options.length === 0) return;
      untracked(() => {
        const h = this.header();
        const field = this.type() === 'Receipt' ? 'targetWarehouseId' : 'sourceWarehouseId';
        const current = h[field];
        if (current && options.some((o) => o.value === current)) return;
        if (this.editing && current) return;
        const selected = this.scope.selectedWarehouseId();
        const pick = selected && options.some((o) => o.value === selected) ? selected : options.length === 1 ? options[0].value : null;
        if (pick) this.patchHeader({ [field]: pick } as Partial<HeaderModel>);
      });
    });

    // The FEFO preview of each Issue/Transfer line (debounced per line), and the explicit-batch options.
    effect(() => {
      const lines = this.lines();
      this.header();
      this.purpose();
      untracked(() => {
        for (const line of lines) this.schedulePreview(line);
        // UOM: the source's stock rows also give a drawing line its unit choices. They need StockEntries.View (a kitchen
        // role on its own store has only the kitchen side): without it the line offers the active units (unitOptions).
        if (this.drawsStock() && this.purpose() !== 'FamilyReturn' && this.canReadStock) for (const line of lines) this.loadBatchOptions(line);
      });
    });

    // UOM: a line chosen or prefilled before the product list loaded gets its default unit once it is known.
    effect(() => {
      const products = this.reference.products();
      const missing = this.lines().filter((l) => l.productId && !l.unitId && products.get(l.productId)?.unitOfMeasureId);
      if (missing.length)
        untracked(() =>
          this.lines.set(this.lines().map((l) => (missing.includes(l) ? { ...l, unitId: products.get(l.productId!)!.unitOfMeasureId! } : l))),
        );
    });

    // R1: the names of everything a loaded or prefilled entry points at.
    effect(() => {
      const ids = this.lines().map((l) => l.productId).filter((id): id is string => !!id);
      if (ids.length) untracked(() => this.reference.resolveProducts([...new Set(ids)]));
      const supplier = this.header().supplierId;
      if (supplier) untracked(() => this.reference.resolveSuppliers([supplier]));
      const family = this.header().familyId;
      if (family) untracked(() => this.reference.resolveBeneficiaries([family]));
    });
  }

  // ─── loading / prefill ───
  private async loadEntry(id: string): Promise<void> {
    try {
      const entry = await firstValueFrom(this.api.get(id));
      if (entry.status !== 'Draft' || !entry.allowedActions.includes('Edit')) {
        void this.router.navigate(['/inventory/stock-entries', id], { replaceUrl: true });
        return;
      }
      this.loadedEntry.set(entry);
      this.type.set(entry.entryType);
      this.purpose.set(entry.purpose);
      this.header.set({
        postingDate: entry.postingDate,
        sourceWarehouseId: entry.sourceWarehouseId,
        targetWarehouseId: entry.targetWarehouseId,
        supplierId: entry.supplierId,
        familyId: entry.familyId,
        beneficiaryId: entry.beneficiaryId,
        kitchenId: entry.kitchenId,
        kitchenRequestId: entry.kitchenRequestId,
        purchaseOrderId: entry.purchaseOrderId,
        sourceEntryId: entry.sourceEntryId,
        stockSource: entry.stockSource ?? 'Any',
        stockSourceSupplierId: entry.stockSourceSupplierId,
        reason: entry.reason ?? '',
        referenceNumber: entry.referenceNumber ?? '',
        notes: entry.notes ?? '',
      });
      const byLine = new Map<number, (typeof entry.items)[number]>();
      for (const item of [...entry.items].sort((a, b) => a.lineNo - b.lineNo)) if (!byLine.has(item.lineNo)) byLine.set(item.lineNo, item);
      this.lines.set(
        [...byLine.values()].map((i) => ({
          key: this.nextKey++,
          productId: i.productId,
          quantity: i.quantity,
          batchId: i.isBatchOverridden || entry.purpose === 'FamilyReturn' ? i.batchId : null,
          batchNumber: i.batchNumber && i.batchNumber !== '(none)' ? i.batchNumber : '',
          expiryDate: i.expiryDate ?? '',
          unitValue: i.unitValue,
          serials: (i.serialNumbers ?? []).join('\n'),
          notes: i.notes ?? '',
          unitId: i.unitOfMeasureId ?? null,
          unitLocked: !!entry.purchaseOrderId || entry.purpose === 'Kitchen',
        })),
      );
      if (this.lines().length === 0) this.addLine();
      this.ready.set(true);
    } catch (error: unknown) {
      this.loadError.set(error instanceof HttpErrorResponse && (error.status === 404 || error.status === 403) ? 'غير موجود أو خارج نطاقك.' : 'تعذّر تحميل الحركة.');
    }
  }

  private applyPrefill(): void {
    const q = this.route.snapshot.queryParamMap;
    const purposeParam = q.get('purpose');
    const typeParam = q.get('type');
    let type: StockEntryType = isStockEntryType(typeParam) ? typeParam : 'Receipt';
    if (purposeParam && !isStockEntryType(typeParam)) {
      const derived = typeOfPurpose(purposeParam as StockEntryPurpose);
      if (isPickablePurpose(derived, purposeParam)) type = derived;
    }
    if (!this.typeAllowed(type)) type = STOCK_ENTRY_TYPES.find((t) => this.typeAllowed(t)) ?? type;
    this.type.set(type);
    const chips = this.purposeChips().map((c) => c.value);
    this.purpose.set(isPickablePurpose(type, purposeParam) && chips.includes(purposeParam) ? purposeParam : (chips[0] ?? null));

    const warehouseId = guidOrNull(q.get('warehouseId'));
    const patch: Partial<HeaderModel> = {
      familyId: guidOrNull(q.get('familyId')),
      kitchenId: guidOrNull(q.get('kitchenId')),
      kitchenRequestId: guidOrNull(q.get('requestId')),
      sourceEntryId: guidOrNull(q.get('sourceEntryId')),
      purchaseOrderId: guidOrNull(q.get('purchaseOrderId')),
      // INV2-S8: the supplier drawer's «+ وارد» (a Donation / Purchase from that supplier).
      supplierId: guidOrNull(q.get('supplierId')),
    };
    if (warehouseId) patch[type === 'Receipt' ? 'targetWarehouseId' : 'sourceWarehouseId'] = warehouseId;
    this.patchHeader(patch);
    this.addLine();

    if (patch.kitchenRequestId) void this.prefillFromRequest(patch.kitchenRequestId);
    if (patch.purchaseOrderId) void this.prefillFromPurchaseOrder(patch.purchaseOrderId);
    if (patch.sourceEntryId) void this.prefillFromIssue(patch.sourceEntryId);
  }

  /** A kitchen request's unissued remainder becomes the lines. */
  private async prefillFromRequest(requestId: string): Promise<void> {
    try {
      const request: OpenKitchenRequestItem = await firstValueFrom(this.kitchenRequestsApi.get(requestId));
      if (!['Submitted', 'PartiallyIssued'].includes(request.status)) {
        this.formError.set(`طلب المطبخ ${request.number} لم يعد مفتوحًا للصرف.`);
        return;
      }
      this.patchHeader({ kitchenId: request.kitchenId, kitchenRequestId: request.id });
      const lines = request.lines.filter((l) => l.requestedQty - l.issuedQty > 0).map((l) => this.newLine({ productId: l.productId, quantity: l.requestedQty - l.issuedQty, ...this.defaultUnit(l.productId) }));
      if (lines.length) this.lines.set(lines);
    } catch {
      this.formError.set('تعذّر تحميل طلب المطبخ — اختر الطلب يدويًا.');
    }
  }

  /** A purchase order's outstanding quantities become the lines; its supplier and warehouse the header. */
  private async prefillFromPurchaseOrder(id: string): Promise<void> {
    // The PO read is gated like the linked-PO resource (zero 403); without it the header link alone is kept.
    if (!this.has('Inventory.PurchaseOrders.View') && !this.has('Kitchen.Store.View')) {
      this.type.set('Receipt');
      this.purpose.set('Purchase');
      this.patchHeader({ purchaseOrderId: id });
      return;
    }
    try {
      const po = await firstValueFrom(this.purchaseOrdersApi.get(id));
      if (po.status !== 'Sent' && po.status !== 'PartiallyReceived') {
        this.formError.set(`أمر الشراء ${po.number} ليس مفتوحًا للاستلام.`);
        return;
      }
      this.type.set('Receipt');
      this.purpose.set('Purchase');
      this.patchHeader({ supplierId: po.supplierId, targetWarehouseId: po.warehouseId, purchaseOrderId: po.id });
      const lines = po.lines.filter((l) => l.quantity - l.receivedQuantity > 0).map((l) => this.newLine({ productId: l.productId, quantity: l.quantity - l.receivedQuantity, ...this.defaultUnit(l.productId) }));
      if (lines.length) this.lines.set(lines);
    } catch {
      this.formError.set('تعذّر تحميل أمر الشراء.');
    }
  }

  /** A family issue being returned: its family, warehouse and lines (the same batches). */
  private async prefillFromIssue(id: string): Promise<void> {
    try {
      const issue = await firstValueFrom(this.api.get(id));
      if (issue.purpose !== 'Family') return;
      this.type.set('Receipt');
      this.purpose.set('FamilyReturn');
      this.patchHeader({ familyId: issue.familyId, beneficiaryId: issue.beneficiaryId, targetWarehouseId: issue.sourceWarehouseId, sourceEntryId: issue.id });
      const lines = issue.items.map((i) => this.newLine({ productId: i.productId, quantity: i.quantity, batchId: i.batchId, unitId: i.unitOfMeasureId ?? null, unitLocked: true }));
      if (lines.length) this.lines.set(lines);
    } catch {
      this.formError.set('تعذّر تحميل حركة الصرف.');
    }
  }

  // ─── edits ───
  protected patchHeader(patch: Partial<HeaderModel>): void {
    this.header.set({ ...this.header(), ...patch });
    this.formError.set(null);
  }

  protected setType(type: StockEntryType): void {
    if (type === this.type() || !this.typeAllowed(type)) return;
    const h = this.header();
    const moved = type === 'Receipt' ? h.sourceWarehouseId : h.targetWarehouseId;
    this.type.set(type);
    this.purpose.set(this.purposeChips()[0]?.value ?? null);
    this.header.set({
      ...EMPTY_HEADER,
      postingDate: h.postingDate,
      notes: h.notes,
      referenceNumber: h.referenceNumber,
      sourceWarehouseId: type === 'Receipt' ? null : (h.sourceWarehouseId ?? moved),
      targetWarehouseId: type === 'Receipt' ? (h.targetWarehouseId ?? moved) : type === 'Transfer' ? h.targetWarehouseId : null,
    });
    this.lines.set(this.lines().map((l) => ({ ...l, batchId: null, batchNumber: '', expiryDate: '', unitValue: null, serials: '' })));
    this.formError.set(null);
  }

  protected setPurpose(purpose: StockEntryPurpose): void {
    if (purpose === this.purpose()) return;
    this.purpose.set(purpose);
    this.patchHeader({
      supplierId: null,
      familyId: null,
      beneficiaryId: null,
      kitchenId: null,
      kitchenRequestId: null,
      purchaseOrderId: null,
      sourceEntryId: null,
      stockSource: 'Any',
      stockSourceSupplierId: null,
    });
    this.lines.set(this.lines().map((l) => ({ ...l, batchId: null })));
  }

  private newLine(seed: Partial<LineModel> = {}): LineModel {
    return {
      key: this.nextKey++, productId: null, quantity: null, batchId: null, batchNumber: '', expiryDate: '', unitValue: null, serials: '', notes: '',
      unitId: null, unitLocked: false, ...seed,
    };
  }

  /** UOM: a PO / kitchen-request line is in the item's default unit and stays there. When the id isn't known here (a
   * kitchen role) the line sends no unit and the API uses the default one. */
  private defaultUnit(productId: string): Partial<LineModel> {
    return { unitId: this.product(productId)?.unitOfMeasureId ?? null, unitLocked: true };
  }

  protected addLine(): void {
    this.lines.set([...this.lines(), this.newLine()]);
  }

  protected removeLine(key: number): void {
    const next = this.lines().filter((l) => l.key !== key);
    this.lines.set(next.length ? next : [this.newLine()]);
  }

  protected patchLine(key: number, patch: Partial<LineModel>): void {
    this.lines.set(this.lines().map((l) => (l.key === key ? { ...l, ...patch } : l)));
    this.formError.set(null);
  }

  protected lineError(line: LineModel): string | null {
    if (!line.productId) return null;
    if (!line.unitId && !line.unitLocked) return 'اختر الوحدة.';
    return quantityError(line.quantity, this.fractionsOf(line));
  }

  private schedulePreview(line: LineModel): void {
    const query = this.previewQuery(line);
    const current = this.previews().get(line.key);
    if (!query) {
      if (current) this.setPreview(line.key, null);
      return;
    }
    if (current && current.sig === query.sig) return;
    this.setPreview(line.key, { sig: query.sig, loading: true, data: null, failed: false });
    const old = this.previewTimers.get(line.key);
    if (old) clearTimeout(old);
    this.previewTimers.set(
      line.key,
      setTimeout(async () => {
        try {
          const data = await firstValueFrom(
            this.api.allocationPreview({
              warehouseId: query.params['warehouseId'],
              productId: query.params['productId'],
              quantity: Number(query.params['quantity']),
              purpose: query.params['purpose'],
              stockSource: query.params['stockSource'] ?? null,
              stockSourceSupplierId: query.params['stockSourceSupplierId'] ?? null,
              supplierId: query.params['supplierId'] ?? null,
              unitOfMeasureId: query.params['unitOfMeasureId'] ?? null,
            }),
          );
          if (this.previews().get(line.key)?.sig === query.sig) this.setPreview(line.key, { sig: query.sig, loading: false, data, failed: false });
        } catch {
          if (this.previews().get(line.key)?.sig === query.sig) this.setPreview(line.key, { sig: query.sig, loading: false, data: null, failed: true });
        }
      }, 400),
    );
  }

  private setPreview(key: number, state: PreviewState | null): void {
    const next = new Map(this.previews());
    if (state) next.set(key, state);
    else next.delete(key);
    this.previews.set(next);
  }

  private loadBatchOptions(line: LineModel): void {
    const key = this.batchKey(line);
    if (!key || this.batchLoads.has(key)) return;
    this.batchLoads.add(key);
    const [warehouseId, source, supplierId, productId] = key.split('|');
    firstValueFrom(this.api.availableStock({ warehouseId, source, supplierId: supplierId || null, productId }))
      .then((rows) => {
        const next = new Map(this.batchOptions());
        next.set(key, rows);
        this.batchOptions.set(next);
      })
      .catch(() => this.batchLoads.delete(key));
  }

  // ─── save ───
  private validate(): string | null {
    const purpose = this.purpose();
    const h = this.header();
    if (!purpose) return 'اختر غرض الحركة.';
    if (!h.postingDate) return 'التاريخ مطلوب.';
    if (h.postingDate > this.today) return 'لا يمكن أن يكون التاريخ في المستقبل.';
    const f = this.fields();
    if (f.source && !h.sourceWarehouseId) return 'اختر المخزن المصدر.';
    if (f.target && !h.targetWarehouseId) return 'اختر المخزن المستلم.';
    if (this.type() === 'Transfer' && h.sourceWarehouseId === h.targetWarehouseId) return 'لا يمكن التحويل إلى نفس المخزن.';
    if ((purpose === 'Purchase' || purpose === 'SupplierReturn') && !h.supplierId) return 'اختر المورد.';
    // P4 (API `StockEntryRules`): a donation names its donor too — `StockReceived` carries the supplier.
    if (purpose === 'Donation' && !h.supplierId) return 'اختر المتبرع.';
    if ((purpose === 'Family' || purpose === 'FamilyReturn') && !h.familyId) return 'اختر المستفيد.';
    if (purpose === 'Kitchen' && !h.kitchenId) return 'اختر المطبخ.';
    if (purpose === 'Family' && h.stockSource === 'Supplier' && !h.stockSourceSupplierId) return 'اختر المورد أو المتبرع مصدر المخزون.';
    if (this.needsReason() && !h.reason.trim()) return 'السبب مطلوب لهذا الغرض.';
    const lines = this.validLines();
    if (lines.length === 0) return 'أضف صنفًا واحدًا على الأقل.';
    for (const line of lines) {
      const error = this.lineError(line);
      if (error) return `${this.product(line.productId)?.nameAr ?? 'الصنف'}: ${error}`;
    }
    return null;
  }

  private body(): { readonly header: StockEntryHeaderInput; readonly lines: readonly StockEntryLineInput[] } {
    const h = this.header();
    const purpose = this.purpose()!;
    const type = this.type();
    const f = this.fields();
    const party = (p: StockEntryPurpose[]) => p.includes(purpose);
    const header: StockEntryHeaderInput = {
      entryType: type,
      purpose,
      postingDate: h.postingDate,
      sourceWarehouseId: f.source ? h.sourceWarehouseId : null,
      targetWarehouseId: f.target ? h.targetWarehouseId : null,
      supplierId: party(['Donation', 'Purchase', 'SupplierReturn']) ? h.supplierId : null,
      familyId: party(['Family', 'FamilyReturn']) ? h.familyId : null,
      beneficiaryId: party(['Family', 'FamilyReturn']) ? h.beneficiaryId : null,
      kitchenId: purpose === 'Kitchen' ? h.kitchenId : null,
      kitchenRequestId: purpose === 'Kitchen' ? h.kitchenRequestId : null,
      // A PO may link a Purchase or a Donation (P4: migrated donor receipts keep theirs).
      purchaseOrderId: purpose === 'Purchase' || purpose === 'Donation' ? h.purchaseOrderId : null,
      sourceEntryId: purpose === 'FamilyReturn' ? h.sourceEntryId : null,
      stockSource: purpose === 'Family' ? h.stockSource : null,
      stockSourceSupplierId: purpose === 'Family' && h.stockSource === 'Supplier' ? h.stockSourceSupplierId : null,
      reason: textOrNull(h.reason),
      referenceNumber: textOrNull(h.referenceNumber),
      notes: textOrNull(h.notes),
    };
    const receipt = type === 'Receipt' && purpose !== 'FamilyReturn';
    const lines = this.validLines().map<StockEntryLineInput>((l) => {
      const serials = l.serials
        .split(/[\n,،]/)
        .map((s) => s.trim())
        .filter(Boolean);
      return {
        productId: l.productId!,
        quantity: l.quantity ?? 0,
        batchId: receipt ? null : l.batchId,
        batchNumber: receipt ? textOrNull(l.batchNumber) : null,
        expiryDate: receipt && l.expiryDate ? l.expiryDate : null,
        unitValue: receipt ? l.unitValue : null,
        serialNumbers: receipt && serials.length ? serials : null,
        notes: textOrNull(l.notes),
        unitOfMeasureId: l.unitId,
      };
    });
    return { header, lines };
  }

  protected async save(submit: boolean): Promise<void> {
    const invalid = this.validate();
    if (invalid) {
      this.formError.set(invalid);
      this.fieldMessages.set([]);
      return;
    }
    this.saving.set(true);
    this.formError.set(null);
    this.fieldMessages.set([]);
    const body = this.body();
    try {
      let id: string;
      let number: string;
      let status: string;
      if (this.editing) {
        id = this.entryId!;
        await firstValueFrom(this.api.update(id, body));
        number = this.loadedEntry()?.number ?? '';
        status = 'Draft';
        if (submit) ({ number, status } = await firstValueFrom(this.api.submit(id)));
      } else {
        ({ id, number, status } = await firstValueFrom(this.api.create({ ...body, submit })));
      }
      this.toast.show(
        submit ? (status === 'InTransit' ? `رُحّل التحويل ${number} — في انتظار الاستلام.` : `رُحّلت الحركة ${number}.`) : `حُفظت المسودة ${number}.`,
        'success',
      );
      void this.router.navigate(['/inventory/stock-entries', id]);
    } catch (error: unknown) {
      this.showError(error);
    } finally {
      this.saving.set(false);
    }
  }

  protected async discard(): Promise<void> {
    if (!this.entryId) return;
    this.saving.set(true);
    try {
      await firstValueFrom(this.api.delete(this.entryId));
      this.confirmDelete.set(false);
      this.toast.show('حُذفت المسودة.', 'success');
      void this.router.navigate(['/inventory/stock-entries']);
    } catch (error: unknown) {
      this.confirmDelete.set(false);
      this.showError(error);
    } finally {
      this.saving.set(false);
    }
  }

  private showError(error: unknown): void {
    if (!(error instanceof HttpErrorResponse)) {
      this.formError.set('حدث خطأ غير متوقع.');
      return;
    }
    const message = this.errors.messageFor(error);
    this.formError.set(message);
    const problem = this.errors.problemOf(error);
    const fieldErrors = problem?.errors ? Object.values(problem.errors).flat() : [];
    this.fieldMessages.set([...new Set(fieldErrors.filter((m): m is string => typeof m === 'string' && m !== message))]);
  }

  protected readonly heading = computed(() => enumLabel('stockEntryType', this.type()));
  protected readonly statusPill = stockEntryStatusPill;
  protected readonly familyLabel = computed(() => (this.purpose() === 'FamilyReturn' ? 'المستفيد (المرتجع منه)' : 'المستفيد'));
}
