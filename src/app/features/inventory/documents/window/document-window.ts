import { HttpErrorResponse } from '@angular/common/http';
import { NgTemplateOutlet } from '@angular/common';
import { Component, computed, DestroyRef, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { firstValueFrom, type Observable } from 'rxjs';
import { formatDateOnly } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { money, qty } from '@core/format/format';
import { PermissionService } from '@core/permissions/permission.service';
import { DocumentsApiService, type VersionedResult } from '@data/inventory/documents-api.service';
import { injectDocumentsExport } from '@data/exports/documents-export';
import type { DocAction, DocumentCreated, DocumentDetail, DocumentLine } from '@data/inventory/models/document.model';
import { OrganizationLetterheadStore } from '@data/reference/organization-letterhead.store';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsButton } from '@ui/button/button';
import { AmsConfirmDialog } from '@ui/confirm-dialog/confirm-dialog';
import { AmsDrawer } from '@ui/drawer/drawer';
import { AmsLoadError, AmsLoading } from '@ui/load-state/load-state';
import { AmsMenuButton } from '@ui/menu-button/menu-button';
import { AmsNeedChips } from '@ui/need-chips/need-chips';
import { AmsPill } from '@ui/pill/pill';
import { AmsReasonDialog } from '@ui/reason-dialog/reason-dialog';
import { AmsRecordTop } from '@ui/record-top/record-top';
import { AmsTableCards } from '@ui/table/table-cards';
import { isolate } from '@util/date';
import { Paper } from '@util/paper';
import { RecordCalls } from '@util/record-calls';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { actionLabel, DOC_TABS, docStatusPill, docTypeText, lineAmount, linesTotal } from '../shared/document-rules';
import { DocumentAttachments } from './document-attachments';
import { DocumentEffect } from './document-effect';
import { DocumentSheet } from './document-sheet';
import { TransferReceive, type TransferReceived } from './transfer-receive';

interface Fact {
  readonly label: string;
  readonly text: string;
  readonly link?: readonly string[];
}
interface Note {
  readonly text: string;
  readonly danger: boolean;
  readonly id: string;
}

/**
 * One stock document (association_docs#237), the same content in its side window (`?open=<id>`) and, `inPage`, on its own page:
 * its data, its items and its effect on the balance in one view. Its steps are the ones the server allows this reader
 * (`allowedActions`); each names the version on screen (`If-Match`), and a refusal stays here in the server's words. A window opens
 * on top only for the receipt of a transfer, a reason, and deleting a draft. Its lines are edited in the form (`?edit=1`), and a return is typed
 * in its own (`/new?returnOf=<id>`), which makes nothing before it is asked to.
 */
@Component({
  selector: 'app-document-window',
  imports: [
    AmsButton, AmsConfirmDialog, AmsDrawer, AmsLoadError, AmsLoading, AmsMenuButton, AmsNeedChips, AmsPill, AmsReasonDialog, AmsRecordTop, AmsTableCards, DocumentAttachments,
    DocumentEffect, DocumentSheet, NgTemplateOutlet, RouterLink, TransferReceive,
  ],
  templateUrl: './document-window.html',
  styleUrl: './document-parts.scss',
})
export class DocumentWindow {
  private readonly api = inject(DocumentsApiService);
  private readonly reference = inject(ReferenceStore);
  private readonly letterhead = inject(OrganizationLetterheadStore);
  private readonly permissions = inject(PermissionService);
  private readonly router = inject(Router);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly paper = inject(Paper);
  private readonly destroyed = inject(DestroyRef);

  readonly documentId = input<string | null>(null);
  /** Rendered on the document's own page (inside `amsDrawerPage`). */
  readonly inPage = input(false);
  /** Opened to receive a transfer: its receipt is on top at once. */
  readonly receive = input(false);
  /** That was seen to, whether the person could receive it or not. */
  readonly receiveOpened = output<void>();
  readonly closed = output<void>();
  /** Something was tried here: the list reads itself again. */
  readonly changed = output<void>();
  readonly deleted = output<void>();

  protected readonly formatDateOnly = formatDateOnly;
  protected readonly money = money;
  protected readonly qty = qty;

  // ─── the reads ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly detail = safeRxResource({
    params: () => this.documentId() ?? undefined,
    stream: ({ params }) => this.api.getById(params),
  });
  protected readonly d = computed(() => (this.detail.hasValue() ? this.detail.value() : null));
  protected readonly notFound = computed(() => {
    const e = this.detail.error();
    return e instanceof HttpErrorResponse && [400, 403, 404].includes(e.status);
  });
  /** Read again with the document itself, so it is never the effect of an older version. */
  protected readonly effectRead = safeRxResource({
    params: () => {
      const d = this.d();
      return d && d.header.status !== 'Cancelled' ? d : undefined;
    },
    stream: ({ params }) => this.api.preview(params.header.docType, params.header.id),
  });
  protected readonly preview = computed(() => (this.effectRead.hasValue() ? this.effectRead.value() : null));

  constructor() {
    effect(() => {
      const h = this.d()?.header;
      if (h?.supplierId) this.reference.resolveSuppliers([h.supplierId]);
      if (h?.familyId) this.reference.resolveBeneficiaries([h.familyId]);
    });
    // Another document: nothing refused or opened on the one before follows it.
    effect(() => {
      this.documentId();
      this.error.set(null);
      this.receiveRefused.set(null);
      this.receiveOpen.set(false);
      this.cancelOpen.set(false);
      this.deleteOpen.set(false);
    });
    effect(() => {
      const d = this.d();
      if (!this.receive() || !d || d.header.id !== this.documentId()) return;
      untracked(() => {
        if (this.actions().has('receive')) this.receiveOpen.set(true);
        this.receiveOpened.emit();
      });
    });
  }

  // ─── its steps ───────────────────────────────────────────────────────────────────────────────────────────────────────
  private readonly calls = new RecordCalls(this.documentId);
  protected readonly busy = this.calls.busy;
  protected readonly error = signal<string | null>(null);
  protected readonly receiveRefused = signal<string | null>(null);
  protected readonly receiveOpen = signal(false);
  protected readonly cancelOpen = signal(false);
  protected readonly deleteOpen = signal(false);
  private readonly actions = computed<ReadonlySet<DocAction>>(() => new Set(this.d()?.allowedActions ?? []));
  private readonly blocked = computed(() => (this.preview()?.problems.length ?? 0) > 0);

  /** The one main button. It waits for the effect, so nothing is finished before what it does is on screen. */
  protected readonly main = computed<{ readonly action: DocAction; readonly label: string; readonly wait: boolean } | null>(() => {
    const d = this.d();
    if (!d) return null;
    const may = this.actions();
    const finish = (['submit', 'dispatch', 'receive', 'amend'] as const).find((a) => may.has(a));
    const draft = d.header.status === 'Draft';
    if (draft && this.blocked()) return may.has('edit') ? { action: 'edit', label: 'إكمال البيانات', wait: false } : null;
    return finish ? { action: finish, label: actionLabel(finish, d.header), wait: draft && this.effectRead.isLoading() } : null;
  });
  protected readonly isFinished = computed(() => this.d()?.header.status === 'Submitted');
  protected readonly others = computed(() => (['edit', 'return'] as const).filter((a) => this.actions().has(a) && this.main()?.action !== a));
  protected readonly dangers = computed(() => (['cancel', 'delete'] as const).filter((a) => this.actions().has(a)));
  protected readonly exporting = injectDocumentsExport('documents', true);
  protected label(d: DocumentDetail, action: DocAction): string {
    return actionLabel(action, d.header);
  }

  protected act(d: DocumentDetail, action: DocAction): void {
    const { docType: type, id, number } = d.header;
    const v = d.version;
    switch (action) {
      case 'submit':
        return void this.run(this.api.submit(type, id, v), `نُفِّذ ${isolate(number)}.`);
      case 'dispatch':
        return void this.run(this.api.dispatch(id, v), `أُرسل ${isolate(number)}، وينتظر الاستلام.`);
      case 'edit':
        return this.openForm(id);
      case 'return':
        return void this.router.navigate(['/inventory/documents/new'], { queryParams: { returnOf: id } });
      case 'amend':
        return void this.correct(this.api.amend(type, id, v));
      case 'receive':
        this.receiveRefused.set(null);
        return this.receiveOpen.set(true);
      case 'cancel':
        return this.cancelOpen.set(true);
      case 'delete':
        return this.deleteOpen.set(true);
    }
  }

  protected confirmReceive(d: DocumentDetail, came: TransferReceived): Promise<void> {
    this.receiveRefused.set(null);
    return this.run(this.api.receive(d.header.id, came.lines, came.reason, d.version), `استُلم ${isolate(d.header.number)}${came.reason ? '، والعجز مسجَّل عليه' : ''}.`, {
      done: () => this.receiveOpen.set(false),
      refused: (why) => this.receiveRefused.set(why),
    });
  }

  protected cancel(d: DocumentDetail, reason: string): Promise<void> {
    return this.run(this.api.cancel(d.header.docType, d.header.id, reason, d.version), `أُلغي ${isolate(d.header.number)}، وعاد الرصيد كما كان.`);
  }

  protected async remove(d: DocumentDetail): Promise<void> {
    let gone = false;
    await this.run(this.api.delete(d.header.docType, d.header.id, d.version), 'حُذفت المسودة.', { done: () => (gone = true), gone: true });
    this.deleteOpen.set(false);
    if (gone && !this.destroyed.destroyed) this.deleted.emit();
  }

  protected print(d: DocumentDetail): void {
    if (this.busy()) return;
    this.paper.print(() => void this.printFile(d.header.id), (print) => void this.printSheet(d, print));
  }

  /** The server makes the sheet, with its names. */
  private async printFile(id: string): Promise<void> {
    await this.calls.run(async (here) => {
      this.error.set(null);
      await this.exporting.print(id, {
        wanted: () => here() && !this.destroyed.destroyed,
        refused: (why) => {
          if (here()) this.error.set(why);
        },
      });
    });
  }

  /** The sheet is beside this window. The paper cannot change once it is out, so every name on it is waited for. */
  private async printSheet(d: DocumentDetail, print: () => void): Promise<void> {
    const h = d.header;
    await this.calls.run(async (here) => {
      this.error.set(null);
      try {
        await Promise.all([
          this.letterhead.arrive(),
          this.reference.loadNames({
            items: [],
            // Their lookups refuse who may read neither: that name is «—», as on screen.
            warehouses: this.reference.canNameWarehouses() ? [h.sourceWarehouseId ?? '', h.targetWarehouseId ?? ''] : [],
            suppliers: [h.supplierId ?? ''],
            beneficiaries: this.reference.canNameBeneficiaries() ? [h.familyId ?? ''] : [],
            employees: [],
            units: d.lines.flatMap((l) => [l.uomId, l.stockUomId]),
          }),
        ]);
      } catch {
        if (here()) this.error.set('تعذّر تحميل الأسماء، فلم يُطبع المستند. أعد المحاولة.');
        return;
      }
      // Outside the redraw that puts the names on the sheet (`util/paper.ts`).
      setTimeout(() => {
        if (here() && !this.destroyed.destroyed) print();
      });
    });
  }

  protected onAttached(): void {
    this.detail.reload();
    this.changed.emit();
  }

  private openForm(id: string): void {
    void this.router.navigate(['/inventory/documents', id], { queryParams: { edit: '1' } });
  }

  /** A cancelled document is corrected in its copy: the form of the copy opens. */
  private async correct(call: Observable<VersionedResult<DocumentCreated>>): Promise<void> {
    if (this.busy()) return;
    await this.calls.run(async (here) => {
      this.error.set(null);
      try {
        const { id, number } = (await firstValueFrom(call)).body;
        this.toast.show(`أُنشئت النسخة ${isolate(number)}.`, 'success');
        if (here()) this.openForm(id);
      } catch (e) {
        if (here()) this.refused(e);
      }
    });
  }

  /** Runs one step: what is shown is read again whatever the answer, because a lost answer may still have been done. Its refusal is
   * said only on the document it is about. */
  private async run(call: Observable<unknown>, done: string, on: { readonly done?: () => void; readonly refused?: (why: string) => void; readonly gone?: true } = {}): Promise<void> {
    if (this.busy()) return;
    await this.calls.run(async (here) => {
      this.error.set(null);
      let ok = false;
      try {
        await firstValueFrom(call);
        ok = true;
        this.toast.show(done, 'success');
      } catch (e) {
        if (here()) this.refused(e, on.refused);
      }
      if (!here()) return;
      if (ok) on.done?.();
      if (!ok || !on.gone) this.detail.reload();
    });
    if (!this.destroyed.destroyed) this.changed.emit();
  }
  private refused(e: unknown, say: (why: string) => void = (why) => this.error.set(why)): void {
    say(e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر تنفيذ الخطوة. أعد المحاولة.');
  }

  // ─── what it says ────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly title = computed(() => {
    const d = this.d();
    return d ? docTypeText(d.header) : 'مستند مخزون';
  });
  protected readonly pageLink = computed(() => (this.inPage() || !this.documentId() ? null : `/inventory/documents/${this.documentId()}`));
  protected readonly backQuery = computed(() => {
    const d = this.d();
    return d ? { tab: DOC_TABS[d.header.docType] } : undefined;
  });
  protected pill(d: DocumentDetail) {
    return docStatusPill(d.header.status);
  }
  private warehouse(id: string | null): string {
    return (id && this.reference.warehouses().get(id)?.nameAr) || '—';
  }
  protected unit(id: string): string {
    return this.reference.units().get(id)?.nameAr ?? '';
  }
  protected inStock(l: DocumentLine, value: number | null): string {
    return qty(value, this.unit(l.stockUomId));
  }

  protected readonly facts = computed<readonly Fact[]>(() => {
    const d = this.d();
    if (!d) return [];
    const h = d.header;
    const out: Fact[] = [{ label: 'التاريخ', text: formatDateOnly(h.postingDate) }];
    const add = (label: string, text: string | null | undefined, link?: readonly string[]): void => {
      if (text) out.push({ label, text, link });
    };
    if (h.supplierId) {
      const label = h.issueTo === 'Sponsor' ? 'الكفيل' : h.receiptKind === 'Donation' ? 'المتبرع' : 'المورد';
      add(label, this.reference.suppliers().get(h.supplierId)?.nameAr ?? '—');
    }
    if (h.familyId) add('الأسرة', this.reference.beneficiaries().get(h.familyId)?.fullNameAr ?? '—');
    if (h.issueTo === 'Internal') add('الاستخدام', d.reason || 'استخدام داخلي');
    if (h.docType === 'StockTransfer') {
      add('من مخزن', this.warehouse(h.sourceWarehouseId));
      add('إلى مخزن', this.warehouse(h.targetWarehouseId));
    } else {
      add('المخزن', this.warehouse(h.sourceWarehouseId ?? h.targetWarehouseId));
    }
    if (h.issueTo !== 'Internal') add('السبب', d.reason);
    add('رقم مرجعي', d.referenceNumber);
    if (d.purchaseOrderId && this.permissions.has('Inventory.PurchaseOrders.View')) add('أمر الشراء', 'فتح أمر الشراء', ['/inventory/purchase-orders', d.purchaseOrderId]);
    if (h.returnAgainstId) add('المستند الأصلي', 'فتح المستند الأصلي', ['/inventory/documents', h.returnAgainstId]);
    if (h.amendedFromId) add('تصحيح لمستند', 'فتح المستند الملغى', ['/inventory/documents', h.amendedFromId]);
    if (d.amendedById) add('صُحِّح في', 'فتح النسخة الجديدة', ['/inventory/documents', d.amendedById]);
    add('ملاحظات', d.notes);
    return out;
  });

  /** What the reader must know first: why it cannot be finished, where the goods are, why it was cancelled or came short. */
  protected readonly notes = computed<readonly Note[]>(() => {
    const d = this.d();
    if (!d) return [];
    const h = d.header;
    const out: Note[] = (this.preview()?.problems ?? []).map((text) => ({ text, danger: false, id: 'doc-problem' }));
    const from = this.warehouse(h.sourceWarehouseId);
    const to = this.warehouse(h.targetWarehouseId);
    if (h.status === 'InTransit') out.push({ text: `خرجت الأصناف من ${from}، وتدخل ${to} عند استلامها.`, danger: false, id: 'doc-on-way' });
    if (h.status === 'Draft' && d.twoStep) out.push({ text: `عند الإرسال تخرج الأصناف من ${from}، ولا تدخل ${to} إلا عند استلامها.`, danger: false, id: 'doc-two-step' });
    if (h.status === 'Cancelled') out.push({ text: `أُلغي: ${d.cancelReason ?? '—'}`, danger: true, id: 'doc-cancelled' });
    if (d.shortfallReason) out.push({ text: `استُلم أقل مما أُرسل: ${d.shortfallReason}`, danger: false, id: 'doc-shortfall' });
    return out;
  });

  // ─── the items ───────────────────────────────────────────────────────────────────────────────────────────────────────
  protected readonly isCount = computed(() => this.d()?.header.docType === 'StockAdjustment');
  protected readonly wasReceived = computed(() => (this.d()?.lines ?? []).some((l) => l.receivedQty !== null));
  protected readonly hasPrices = computed(() => {
    const h = this.d()?.header;
    return !!h && !h.isReturn && (h.docType === 'PurchaseReceipt' || h.docType === 'OpeningBalance');
  });
  protected readonly amount = lineAmount;
  protected readonly total = computed(() => linesTotal(this.d()?.lines ?? []));
  /** What a line has beside its quantity: its note, and the devices of a «صنف عهدة». */
  protected readonly details = computed(() =>
    (this.d()?.lines ?? [])
      .map((l) => ({ id: l.id, item: l.itemNameAr, text: [this.devices(l), l.notes].filter(Boolean).join(' · '), serials: l.serialNumbers ?? [] }))
      .filter((x) => x.text || x.serials.length),
  );
  private devices(l: DocumentLine): string | null {
    if (!l.isLendable) return null;
    if (l.unitIds?.length) return `أجهزة مختارة: ${l.unitIds.length}`;
    return this.hasPrices() && !l.serialNumbers?.length && this.d()?.header.status === 'Draft' ? 'ترقيم تلقائي للأجهزة' : null;
  }
}
