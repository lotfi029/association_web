import { HttpErrorResponse } from '@angular/common/http';
import { Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { firstValueFrom, map } from 'rxjs';
import { formatDateOnly, formatInstantCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money as formatMoney, number as formatNumber } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { openBlob } from '@data/inventory/lending-api.service';
import type { OpenKitchenRequestItem } from '@data/inventory/models/kitchen-request.model';
import type { PurchaseOrderDetail } from '@data/inventory/models/purchase-order.model';
import type {
  StockEntryAction,
  StockEntryAttachment,
  StockEntryAttachmentKind,
  StockEntryDetail,
  StockEntryItemDetail,
} from '@data/inventory/models/stock-entry.model';
import { KitchenRequestsApiService } from '@data/inventory/kitchen-requests-api.service';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { StockEntriesApiService } from '@data/inventory/stock-entries-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsCard } from '@ui/card/card';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsEmpty } from '@ui/empty/empty';
import { AmsField, FieldOption } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';
import { AmsIcon } from '@ui/icon/icon';
import { AmsPill } from '@ui/pill/pill';
import { AmsPrintPage } from '@ui/print-page/print-page';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { enumLabel, enumOptions } from '@util/enum-labels';
import { quantityError } from '@util/quantity';
import { ToastBus } from '@util/toast-bus';
import { batchText, ledgerTypeLabel, stockEntryStatusPill, typeTone } from '../shared/stock-entry-rules';

interface KeyValue {
  readonly label: string;
  readonly value: string;
  readonly link?: readonly string[] | null;
  readonly ltr?: boolean;
}

const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;


const ALL_ATTACHMENT_KINDS: readonly FieldOption[] = enumOptions('stockEntryAttachmentKind');
/**
 * INV2-S7 — one stock entry as a page (prototype `viewPage`): its header, the lines with the actual batch rows they
 * became, the ledger rows it wrote, and its attachments. Every action comes from the API's `allowedActions` (zero 403):
 * «استلام» (an InTransit transfer or a kitchen return — received quantities, a reason for a shortfall), «تعديل» (a Draft →
 * the form), «ترحيل», «طباعة إذن», «إلغاء الحركة» (a required reason; reversing rows), «نسخ وتعديل» (a Cancelled entry → a new
 * Draft) and «حذف المسودة».
 */
@Component({
  selector: 'app-stock-entry-view-page',
  imports: [AmsButton, AmsCard, AmsConfirmDialog, AmsDialog, AmsEmpty, AmsField, AmsFileDrop, AmsIcon, AmsPill, AmsPrintPage, AmsReasonDialog, RouterLink],
  templateUrl: './stock-entry-view-page.html',
  styleUrl: './stock-entry-view-page.scss',
})
export class StockEntryViewPage {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly api = inject(StockEntriesApiService);
  private readonly kitchenRequestsApi = inject(KitchenRequestsApiService);
  private readonly purchaseOrdersApi = inject(PurchaseOrdersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  protected readonly reference = inject(ReferenceStore);

  protected readonly formatNumber = formatNumber;
  protected readonly formatDateOnly = formatDateOnly;
  protected readonly formatInstantCairo = formatInstantCairo;
  protected readonly typeTone = typeTone;
  protected readonly enumLabel = enumLabel;
  protected readonly batchText = batchText;
  protected readonly ledgerTypeLabel = ledgerTypeLabel;
  protected readonly statusPill = stockEntryStatusPill;

  protected readonly id = toSignal(this.route.paramMap.pipe(map((p) => p.get('id'))), { initialValue: this.route.snapshot.paramMap.get('id') });
  protected readonly entry = signal<StockEntryDetail | null>(null);
  protected readonly missing = signal<string | null>(null);
  protected readonly busy = signal(false);
  protected readonly actionError = signal<string | null>(null);

  private readonly request = signal<OpenKitchenRequestItem | null>(null);
  private readonly purchaseOrder = signal<PurchaseOrderDetail | null>(null);
  private readonly linkedNumbers = signal<ReadonlyMap<string, string>>(new Map());

  protected can(action: StockEntryAction): boolean {
    return this.entry()?.allowedActions.includes(action) ?? false;
  }

  // ─── header ───
  private warehouseName(id: string | null): string {
    return id ? (this.reference.warehouses().get(id)?.nameAr ?? '—') : '—';
  }

  protected readonly partyText = computed(() => {
    const e = this.entry();
    if (!e) return '—';
    if (e.entryType === 'Transfer') return `${this.warehouseName(e.sourceWarehouseId)} ← ${this.warehouseName(e.targetWarehouseId)}`;
    if (e.familyId) {
      const f = this.reference.beneficiaries().get(e.familyId);
      return f ? `${f.fullNameAr} (${f.number})` : '—';
    }
    if (e.kitchenId) return this.reference.kitchens().get(e.kitchenId)?.nameAr ?? '—';
    if (e.supplierId) return this.reference.suppliers().get(e.supplierId)?.nameAr ?? '—';
    if (e.purpose === 'Donation') return 'متبرع غير محدد';
    return e.reason ?? '—';
  });

  protected readonly sourceName = computed(() => this.warehouseName(this.entry()?.sourceWarehouseId ?? null));
  protected readonly targetName = computed(() => this.warehouseName(this.entry()?.targetWarehouseId ?? null));

  protected readonly subtitle = computed(() => {
    const e = this.entry();
    return e ? `${enumLabel('stockEntryPurpose', e.purpose)} · ${this.partyText()}` : '';
  });

  private employee(id: string | null): string {
    return id ? (this.reference.employeeNames().get(id)?.fullNameAr ?? '—') : '—';
  }

  protected readonly facts = computed<readonly KeyValue[]>(() => {
    const e = this.entry();
    if (!e) return [];
    const out: KeyValue[] = [];
    const warehouses =
      e.entryType === 'Transfer'
        ? `${this.warehouseName(e.sourceWarehouseId)} ← ${this.warehouseName(e.targetWarehouseId)}`
        : this.warehouseName(e.entryType === 'Receipt' ? e.targetWarehouseId : e.sourceWarehouseId);
    out.push({ label: 'المخزن', value: warehouses });
    out.push({ label: 'التاريخ', value: formatDateOnly(e.postingDate) });
    if (e.entryType !== 'Transfer') out.push({ label: 'الجهة', value: this.partyText() });
    if (e.purpose === 'Family' && e.stockSource) {
      const source = e.stockSource === 'Supplier' && e.stockSourceSupplierId ? (this.reference.suppliers().get(e.stockSourceSupplierId)?.nameAr ?? '—') : enumLabel('stockSource', e.stockSource);
      out.push({ label: 'مصدر المخزون', value: source });
    }
    if (e.kitchenRequestId) out.push({ label: 'طلب المطبخ', value: this.request()?.number ?? '—', ltr: true });
    if (e.purchaseOrderId) out.push({ label: 'أمر الشراء', value: this.purchaseOrder()?.number ?? '—', ltr: true });
    if (e.sourceEntryId) {
      out.push({
        label: e.purpose === 'Loss' ? 'خسارة نقل من' : 'مرتجع من الحركة',
        value: this.linkedNumbers().get(e.sourceEntryId) ?? '—',
        link: ['/inventory/stock-entries', e.sourceEntryId],
        ltr: true,
      });
    }
    if (e.amendedFromId) {
      out.push({ label: 'نسخة معدلة من', value: this.linkedNumbers().get(e.amendedFromId) ?? '—', link: ['/inventory/stock-entries', e.amendedFromId], ltr: true });
    }
    if (e.externalRefNumber) out.push({ label: 'المرجع الخارجي', value: e.externalRefNumber, ltr: true });
    if (e.reason && e.entryType !== 'Transfer') out.push({ label: 'السبب', value: e.reason });
    if (e.referenceNumber) out.push({ label: 'رقم مرجعي', value: e.referenceNumber, ltr: true });
    out.push({ label: 'أنشأها', value: this.employee(e.createdByEmployeeId) });
    if (e.submittedAtUtc) out.push({ label: 'رُحّلت', value: `${formatInstantCairo(e.submittedAtUtc)} — ${this.employee(e.submittedByEmployeeId)}` });
    if (e.receivedOn) out.push({ label: 'استُلمت', value: `${formatDateOnly(e.receivedOn)} — ${this.employee(e.receivedByEmployeeId)}` });
    if (e.cancelledAtUtc) out.push({ label: 'أُلغيت', value: `${formatInstantCairo(e.cancelledAtUtc)} — ${this.employee(e.cancelledByEmployeeId)}` });
    if (e.notes) out.push({ label: 'ملاحظات', value: e.notes });
    return out;
  });

  // ─── lines ───
  protected readonly items = computed(() => [...(this.entry()?.items ?? [])].sort((a, b) => a.lineNo - b.lineNo || (a.batchNumber ?? '').localeCompare(b.batchNumber ?? '')));
  protected readonly isReceiptIn = computed(() => {
    const e = this.entry();
    return !!e && e.entryType === 'Receipt' && e.purpose !== 'FamilyReturn';
  });
  protected readonly hasReceived = computed(() => this.items().some((i) => i.receivedQuantity !== null));
  protected readonly totalQuantity = computed(() => this.items().reduce((s, i) => s + i.quantity, 0));
  /** RVF (UOM): one total per unit when the lines differ («10 كرتونة + 5 زجاجة»), like the form - never kg + boxes summed. */
  protected readonly totalQuantityText = computed(() => {
    const byUnit = new Map<string, { qty: number; name: string }>();
    for (const i of this.items()) {
      const key = i.unitOfMeasureId ?? '';
      const row = byUnit.get(key) ?? { qty: 0, name: i.unitNameAr ?? '' };
      byUnit.set(key, { qty: row.qty + i.quantity, name: row.name });
    }
    if (byUnit.size <= 1) return formatNumber(this.totalQuantity());
    return [...byUnit.values()].map((u) => `${formatNumber(u.qty)} ${u.name}`.trim()).join(' + ');
  });
  protected readonly totalValue = computed(() => this.items().reduce((s, i) => s + i.quantity * (i.unitValue ?? 0), 0));
  protected readonly totalValueText = computed(() => formatMoney(this.totalValue()));

  protected productName(id: string): string {
    return this.reference.items().get(id)?.nameAr ?? '—';
  }
  /** UOM: the line's own unit. */
  protected unitOf(item: StockEntryItemDetail): string {
    return item.unitNameAr ?? ((item.unitOfMeasureId && this.reference.units().get(item.unitOfMeasureId)?.nameAr) || '');
  }
  protected firstOfLine(item: StockEntryItemDetail, index: number): boolean {
    return index === 0 || this.items()[index - 1].lineNo !== item.lineNo;
  }
  protected itemBatch(item: StockEntryItemDetail): string {
    if (item.batchNumber) return batchText(item.batchNumber);
    if (!item.batchId) return this.entry()?.status === 'Draft' ? 'تلقائي' : '—';
    const wh = this.entry()?.entryType === 'Receipt' ? this.entry()!.targetWarehouseId : this.entry()!.sourceWarehouseId;
    void wh; // INV3-W1: V3 has no batches (this INV2 screen is replaced in W2).
    return '—';
  }

  // ─── ledger ───
  protected readonly ledger = computed(() => [...(this.entry()?.ledger ?? [])].sort((a, b) => a.transactionDate.localeCompare(b.transactionDate)));
  protected ledgerBatch(warehouseId: string, batchId: string): string {
    const item = this.entry()?.items.find((i) => i.batchId === batchId && i.batchNumber);
    void warehouseId; // INV3-W1: V3 has no batches (replaced in W2).
    return item ? batchText(item.batchNumber) : '—';
  }

  // ─── attachments ───
  // The API (StockEntryAttachments.Allowed): a proof counts at submit, so it is added or removed only while Draft.
  protected readonly attachmentKind = signal<StockEntryAttachmentKind>('Proof');
  protected readonly attachmentKindOptions = computed<readonly FieldOption[]>(() =>
    this.entry()?.status === 'Draft' ? ALL_ATTACHMENT_KINDS : ALL_ATTACHMENT_KINDS.filter((o) => o.value !== 'Proof'),
  );
  protected canRemoveAttachment(a: StockEntryAttachment): boolean {
    return this.can('Attach') && (a.kind !== 'Proof' || this.entry()?.status === 'Draft');
  }
  protected readonly pendingFile = signal<File | null>(null);
  protected readonly removing = signal<StockEntryAttachment | null>(null);

  constructor() {
    effect(() => {
      const id = this.id();
      if (id) untracked(() => void this.load(id));
    });
    // R1: every id on the page resolves to a name.
    effect(() => {
      const e = this.entry();
      if (!e) return;
      untracked(() => {
        const products = [...new Set([...e.items.map((i) => i.productId), ...e.ledger.map((l) => l.productId)])];
        this.reference.resolveItems(products);
        this.reference.resolveWarehouses(
          [e.sourceWarehouseId, e.targetWarehouseId, ...e.ledger.map((l) => l.warehouseId)].filter((x): x is string => !!x),
        );
        this.reference.resolveSuppliers([e.supplierId, e.stockSourceSupplierId].filter((x): x is string => !!x));
        if (e.familyId) this.reference.resolveBeneficiaries([e.familyId]);
        this.reference.resolveEmployeeNames(
          [e.createdByEmployeeId, e.submittedByEmployeeId, e.receivedByEmployeeId, e.cancelledByEmployeeId, ...e.attachments.map((a) => a.uploadedByEmployeeId)].filter(
            (x): x is string => !!x,
          ),
        );
      });
    });
  }

  /** RVF-LOW (W1): every load takes a number; an answer for an older number (a quick A → B navigation) is dropped. */
  private loadSeq = 0;

  private async load(id: string): Promise<void> {
    const seq = ++this.loadSeq;
    // A link to another entry reuses this page: nothing from the previous entry survives.
    if (this.entry()?.id !== id) {
      this.entry.set(null);
      this.request.set(null);
      this.purchaseOrder.set(null);
      this.actionError.set(null);
    }
    if (!GUID.test(id)) {
      this.missing.set('غير موجود أو خارج نطاقك.');
      return;
    }
    try {
      const entry = await firstValueFrom(this.api.get(id));
      if (seq !== this.loadSeq) return;
      this.entry.set(entry);
      this.missing.set(null);
      if (entry.status !== 'Draft' && this.attachmentKind() === 'Proof') this.attachmentKind.set('Signature');
      void this.loadLinked(entry, seq);
      // INV2-S8: the kitchen returns waiting list's «استلام» lands here with `?receive=1` — the same dialog, once.
      if (this.route.snapshot.queryParamMap.get('receive') === '1' && entry.allowedActions.includes('Receive') && !this.receiveOpen()) {
        void this.router.navigate([], { relativeTo: this.route, queryParams: { receive: null }, queryParamsHandling: 'merge', replaceUrl: true });
        this.openReceive();
      }
    } catch (error: unknown) {
      if (seq !== this.loadSeq) return;
      this.missing.set(error instanceof HttpErrorResponse && (error.status === 404 || error.status === 403) ? 'غير موجود أو خارج نطاقك.' : 'تعذّر تحميل الحركة.');
    }
  }

  /** The numbers of the documents this entry points at (each read gated like its own list; a refusal leaves «—»). */
  private async loadLinked(entry: StockEntryDetail, seq: number): Promise<void> {
    const numbers = new Map<string, string>();
    for (const id of [entry.sourceEntryId, entry.amendedFromId]) {
      if (!id) continue;
      try {
        numbers.set(id, (await firstValueFrom(this.api.get(id))).number);
      } catch {
        /* out of scope — «—» */
      }
    }
    if (seq !== this.loadSeq) return;
    this.linkedNumbers.set(numbers);
    if (entry.kitchenRequestId) {
      firstValueFrom(this.kitchenRequestsApi.get(entry.kitchenRequestId))
        .then((r) => {
          if (seq === this.loadSeq) this.request.set(r);
        })
        .catch(() => undefined);
    }
    if (entry.purchaseOrderId && (this.permissions.has('Inventory.PurchaseOrders.View') || this.permissions.has('Kitchen.Store.View'))) {
      firstValueFrom(this.purchaseOrdersApi.get(entry.purchaseOrderId))
        .then((po) => {
          if (seq === this.loadSeq) this.purchaseOrder.set(po);
        })
        .catch(() => undefined);
    }
  }

  private reload(): void {
    const id = this.id();
    if (id) void this.load(id);
  }

  private fail(error: unknown): void {
    this.actionError.set(error instanceof HttpErrorResponse ? this.errors.messageFor(error) : 'حدث خطأ غير متوقع.');
  }

  // ─── actions ───
  protected async submit(): Promise<void> {
    const e = this.entry();
    if (!e) return;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      const result = await firstValueFrom(this.api.submit(e.id));
      this.toast.show(result.status === 'InTransit' ? `رُحّل التحويل ${result.number} — في انتظار الاستلام.` : `رُحّلت الحركة ${result.number}.`, 'success');
      this.reload();
    } catch (error: unknown) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected readonly cancelOpen = signal(false);
  protected async cancel(reason: string): Promise<void> {
    const e = this.entry();
    if (!e) return;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.cancel(e.id, reason));
      this.cancelOpen.set(false);
      this.toast.show(`أُلغيت الحركة ${e.number}.`, 'success');
      this.reload();
    } catch (error: unknown) {
      this.cancelOpen.set(false);
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected async amend(): Promise<void> {
    const e = this.entry();
    if (!e) return;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      const created = await firstValueFrom(this.api.amend(e.id));
      this.toast.show(`أُنشئت المسودة ${created.number} من ${e.number}.`, 'success');
      void this.router.navigate(['/inventory/stock-entries', created.id, 'edit']);
    } catch (error: unknown) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected readonly deleteOpen = signal(false);
  protected async discard(): Promise<void> {
    const e = this.entry();
    if (!e) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.delete(e.id));
      this.deleteOpen.set(false);
      this.toast.show('حُذفت المسودة.', 'success');
      void this.router.navigate(['/inventory/stock-entries']);
    } catch (error: unknown) {
      this.deleteOpen.set(false);
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected print(): void {
    window.print();
  }

  // ─── receive ───
  protected readonly receiveOpen = signal(false);
  protected readonly received = signal<ReadonlyMap<string, number | null>>(new Map());
  protected readonly receiveReason = signal('');
  protected readonly receiveError = signal<string | null>(null);

  protected openReceive(): void {
    this.received.set(new Map(this.items().map((i) => [i.id, i.quantity])));
    this.receiveReason.set('');
    this.receiveError.set(null);
    this.receiveOpen.set(true);
  }

  protected setReceived(itemId: string, value: number | null): void {
    const next = new Map(this.received());
    next.set(itemId, value);
    this.received.set(next);
    this.receiveError.set(null);
  }

  protected receivedError(item: StockEntryItemDetail): string | null {
    const value = this.received().get(item.id) ?? null;
    const base = quantityError(value, item.allowsFractions ?? this.reference.items().get(item.productId)?.allowsFractions, { allowZero: true, label: 'الكمية المستلمة' }); // RVF: the LINE's unit (UOM)
    if (base) return base;
    return value !== null && value > item.quantity ? 'لا يمكن استلام أكثر من المرسل.' : null;
  }

  protected readonly isShort = computed(() => this.items().some((i) => (this.received().get(i.id) ?? i.quantity) < i.quantity));

  protected async receive(): Promise<void> {
    const e = this.entry();
    if (!e) return;
    const invalid = this.items().map((i) => this.receivedError(i)).find((m) => !!m);
    if (invalid) {
      this.receiveError.set(invalid);
      return;
    }
    if (this.isShort() && !this.receiveReason().trim()) {
      this.receiveError.set('سبب النقص مطلوب عند استلام كمية أقل من المرسلة.');
      return;
    }
    this.busy.set(true);
    try {
      const items = this.isShort() ? this.items().map((i) => ({ itemId: i.id, receivedQuantity: this.received().get(i.id) ?? i.quantity })) : null;
      await firstValueFrom(this.api.receive(e.id, { items, reason: this.receiveReason().trim() || null }));
      this.receiveOpen.set(false);
      this.toast.show(`تم استلام ${e.number}.`, 'success');
      this.reload();
    } catch (error: unknown) {
      this.receiveError.set(error instanceof HttpErrorResponse ? this.errors.messageFor(error) : 'حدث خطأ غير متوقع.');
    } finally {
      this.busy.set(false);
    }
  }

  // ─── attachments ───
  protected async upload(): Promise<void> {
    const e = this.entry();
    const file = this.pendingFile();
    if (!e || !file) return;
    this.busy.set(true);
    this.actionError.set(null);
    try {
      await firstValueFrom(this.api.uploadAttachment(e.id, file, this.attachmentKind()));
      this.pendingFile.set(null);
      this.toast.show('أُرفق الملف.', 'success');
      this.reload();
    } catch (error: unknown) {
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected async download(attachment: StockEntryAttachment): Promise<void> {
    const e = this.entry();
    if (!e) return;
    try {
      openBlob(await firstValueFrom(this.api.downloadAttachment(e.id, attachment.id)), attachment.originalName);
    } catch (error: unknown) {
      this.fail(error);
    }
  }

  protected async removeAttachment(): Promise<void> {
    const e = this.entry();
    const attachment = this.removing();
    if (!e || !attachment) return;
    this.busy.set(true);
    try {
      await firstValueFrom(this.api.removeAttachment(e.id, attachment.id));
      this.removing.set(null);
      this.toast.show('أُزيل المرفق.', 'success');
      this.reload();
    } catch (error: unknown) {
      this.removing.set(null);
      this.fail(error);
    } finally {
      this.busy.set(false);
    }
  }

  protected employeeName(id: string): string {
    return this.employee(id);
  }

  protected sizeText(bytes: number): string {
    return bytes >= 1024 * 1024 ? `${formatNumber(Math.round((bytes / 1024 / 1024) * 10) / 10)} م.ب` : `${formatNumber(Math.max(1, Math.round(bytes / 1024)))} ك.ب`;
  }

  protected readonly removeOpen = computed(() => this.removing() !== null);
  protected closeRemove(open: boolean): void {
    if (!open) this.removing.set(null);
  }
}
