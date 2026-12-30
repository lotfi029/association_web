import { HttpErrorResponse } from '@angular/common/http';
import { computed, effect, inject, Injectable, linkedSignal, signal, untracked } from '@angular/core';
import { firstValueFrom, map } from 'rxjs';
import { todayCairo } from '@core/date/date';
import { ErrorDisplayService } from '@core/errors/error-display.service';
import { PermissionService } from '@core/permissions/permission.service';
import { DocumentsApiService } from '@data/inventory/documents-api.service';
import { ItemsApiService } from '@data/inventory/items-api.service';
import type { ResolvableUom } from '@data/inventory/models/item.model';
import type { DocType, DocumentDetail, DocumentHeaderInput, DocumentLineInput, DocumentLineProblem, DocumentPreview } from '@data/inventory/models/document.model';
import { PurchaseOrdersApiService } from '@data/inventory/purchase-orders-api.service';
import { ReferenceStore } from '@data/reference/reference-store';
import { ScopeStore } from '@data/reference/scope.store';
import { isolate } from '@util/date';
import { safeRxResource } from '@util/safe-resource';
import { ToastBus } from '@util/toast-bus';
import { actionLabel, ADJUSTMENT_REASONS, DOC_GATES, poRemaining, warehouseFields } from '../shared/document-rules';
import { type DraftLine, headerInput, type LineFacts, lineInput, type Missing, missingData, missingInLine, newLine, overLeft, returnRows, savedLine } from './draft-rules';

const EMPTY_HEADER: DocumentHeaderInput = {
  postingDate: '', sourceWarehouseId: null, targetWarehouseId: null, receiptKind: null, supplierId: null, issueTo: null, familyId: null, beneficiaryId: null,
  purchaseOrderId: null, reason: null, referenceNumber: null, notes: null,
};

/** The titles a write from an older version is refused with (`inv3-baseline.ts` `concurrency`). */
const STALE: readonly string[] = ['Doc.Stale', 'Conflict', 'Concurrency.Conflict'];

/** The typing has stopped: the effect is asked for. */
const PAUSE = 300;

/** What the server is asked about: the lines that have a quantity (every line of a count), by their keys. */
interface Asked {
  readonly type: DocType;
  readonly header: DocumentHeaderInput;
  readonly keys: readonly number[];
  readonly lines: readonly DocumentLineInput[];
  readonly returnAgainstId: string | null;
}

/** What it would do, and what stands in the way of each line, by the line's key. */
interface Answered {
  readonly preview: DocumentPreview;
  readonly beside: ReadonlyMap<number, DocumentLineProblem>;
  /** Of a count: what the warehouse has of each item. */
  readonly balances: ReadonlyMap<number, number>;
}

/** The main warehouses the reader may move goods in. */
export const operable = (scope: ScopeStore) => scope.warehouseScope().warehouses.filter((w) => w.isActive && w.canOperate && !w.isKitchenStore);

export interface DraftFile {
  readonly file: File;
  readonly kind: string;
}

/**
 * One stock document while it is typed (association_docs#238, #239). Its window and its page each have their own.
 */
@Injectable()
export class DraftStore {
  private readonly api = inject(DocumentsApiService);
  private readonly items = inject(ItemsApiService);
  private readonly orders = inject(PurchaseOrdersApiService);
  private readonly errors = inject(ErrorDisplayService);
  private readonly toast = inject(ToastBus);
  private readonly permissions = inject(PermissionService);
  private readonly scope = inject(ScopeStore);
  readonly reference = inject(ReferenceStore);

  readonly type = signal<DocType>('PurchaseReceipt');
  readonly header = signal<DocumentHeaderInput>(EMPTY_HEADER);
  readonly lines = signal<readonly DraftLine[]>([]);
  /** The saved draft; null while nothing is saved. */
  readonly doc = signal<DocumentDetail | null>(null);
  /** The receipt or the issue that a return takes back from: its id, and the document itself once it is read. */
  private readonly returnAgainstId = signal<string | null>(null);
  readonly original = signal<DocumentDetail | null>(null);
  readonly isReturn = computed(() => this.returnAgainstId() !== null);
  /** Something was typed since it was opened or saved. */
  readonly changed = signal(false);
  readonly busy = signal(false);
  readonly error = signal<string | null>(null);
  /** The finishing was tried once: what is missing is said. */
  readonly tried = signal(false);
  /** How many presses were refused: each one brings what it says into sight. */
  readonly refusals = signal(0);
  private readonly lacks = computed(() => missingData(this.type(), this.header(), this.isReturn()));
  readonly missing = computed<Missing>(() => (this.tried() ? this.lacks() : {}));
  /** A return stays in the warehouse of its original. */
  readonly fields = computed(() => (this.isReturn() ? { source: false, target: false } : warehouseFields(this.type())));
  /** The warehouse it goes to confirms the receipt: it is sent now, and enters there when it is received. */
  readonly twoStep = computed(() => this.type() === 'StockTransfer' && !!this.reference.warehouses().get(this.header().targetWarehouseId ?? '')?.requireReceiving);
  /** The button that finishes it names what happens. */
  readonly verb = computed(() => actionLabel(this.twoStep() ? 'dispatch' : 'submit', { docType: this.type(), isReturn: this.isReturn() }));
  readonly mayFinish = computed(() => {
    const doc = this.doc();
    return doc ? doc.allowedActions.some((a) => a === 'submit' || a === 'dispatch') : this.permissions.has(DOC_GATES[this.type()].submit);
  });

  /** Made for a need: who receives what is the need's (the API answers 409 `Need.DocumentLocked`). */
  readonly forNeed = computed(() => !!this.doc()?.needs?.length);
  /** Received on an order: its supplier and its warehouse are the order's. */
  readonly onOrder = computed(() => !!this.header().purchaseOrderId);

  /** The papers that go with it once it is saved. */
  readonly files = signal<readonly DraftFile[]>([]);
  readonly unsaved = computed(() => this.changed() || this.files().length > 0);

  /** What the server has of it, and the version the next write is made from (null: not read back yet). */
  private saved: { readonly id: string; version: string | null } | null = null;
  private nextKey = 0;
  /** What was opened last: the answer of a slower one before it is dropped. */
  private turn = 0;

  constructor() {
    effect((onCleanup) => {
      const now = this.typed();
      const timer = setTimeout(() => this.asked.set(now), PAUSE);
      onCleanup(() => clearTimeout(timer));
    });
  }

  /** A new document; `known` is what the page or the link it comes from knows of it. Nothing of it counts as typed. */
  start(type: DocType, known: Partial<DocumentHeaderInput> = {}): void {
    const own = this.ownWarehouse();
    const { source, target } = warehouseFields(type);
    this.fresh(type, {
      ...EMPTY_HEADER, postingDate: todayCairo(), sourceWarehouseId: source ? own : null, targetWarehouseId: target && !source ? own : null, receiptKind: type === 'PurchaseReceipt' ? 'Purchase' : null, issueTo: type === 'StockIssue' ? 'Family' : null, reason: type === 'StockAdjustment' ? ADJUSTMENT_REASONS[0] : null, ...known,
    }, []);
    if (known.purchaseOrderId) void this.fillFromOrder(known.purchaseOrderId);
  }

  /** A return of this finished receipt or issue. Nothing of it is saved before it is asked for. */
  startReturn(original: DocumentDetail): void {
    const { id, docType, sourceWarehouseId, targetWarehouseId, supplierId, familyId } = original.header;
    // The goods go the other way: a receipt's leave the warehouse they entered.
    this.fresh(docType, { ...EMPTY_HEADER, postingDate: todayCairo(), sourceWarehouseId: targetWarehouseId, targetWarehouseId: sourceWarehouseId, supplierId, familyId },
      returnRows(original, [], () => ++this.nextKey));
    this.returnAgainstId.set(id);
    this.original.set(original);
  }

  /** The warehouse the reader works in: the one chosen at the top of the app, or their only one. */
  private ownWarehouse(): string | null {
    const mine = operable(this.scope);
    const chosen = this.scope.selectedWarehouseId();
    return mine.find((w) => w.id === chosen)?.id ?? (mine.length === 1 ? mine[0].id : null);
  }

  /** A saved draft, as it was typed; a return with every row of its original again. */
  async load(doc: DocumentDetail): Promise<void> {
    const h = doc.header;
    const turn = ++this.turn;
    // One the reader may not see any more leaves the saved rows: the server says what is wrong with them.
    const original = h.returnAgainstId ? await firstValueFrom(this.api.getById(h.returnAgainstId)).catch(() => null) : null;
    if (turn !== this.turn) return;
    const lines = doc.lines.map((l) => savedLine(++this.nextKey, l));
    this.fresh(h.docType, {
      postingDate: h.postingDate, sourceWarehouseId: h.sourceWarehouseId, targetWarehouseId: h.targetWarehouseId, receiptKind: h.receiptKind, supplierId: h.supplierId,
      issueTo: h.issueTo, familyId: h.familyId, beneficiaryId: doc.beneficiaryId, purchaseOrderId: doc.purchaseOrderId, reason: doc.reason, referenceNumber: doc.referenceNumber,
      notes: doc.notes,
    }, original ? returnRows(original, lines, () => ++this.nextKey) : lines);
    this.returnAgainstId.set(h.returnAgainstId);
    this.original.set(original);
    this.holds(doc);
  }

  /** Every line of the order that waits for goods, with what is left of it in its own unit. */
  private async fillFromOrder(id: string): Promise<void> {
    try {
      const order = await firstValueFrom(this.orders.get(id));
      if (this.header().purchaseOrderId !== id || this.doc()) return;
      this.header.update((h) => ({ ...h, receiptKind: 'Purchase', supplierId: order.supplierId ?? h.supplierId, targetWarehouseId: order.warehouseId ?? h.targetWarehouseId }));
      const left = order.lines.filter((l) => poRemaining(l) > 0);
      const inStock = (itemId: string, uomId?: string | null): boolean => !uomId || uomId === this.reference.items().get(itemId)?.stockUomId;
      this.fillLines(left.map((l) => ({
        ...newLine(++this.nextKey, l.productId), uomId: inStock(l.productId, l.uomId) ? null : (l.uomId ?? null), qty: poRemaining(l), rate: l.estimatedUnitCost ?? null, purchaseOrderLineId: l.id,
      })));
    } catch (e) {
      this.error.set(this.said(e));
    }
  }
  private fillLines(lines: readonly DraftLine[]): void {
    this.lines.set(lines);
    this.reference.resolveItems(lines.map((l) => l.itemId));
    for (const itemId of new Set(lines.map((l) => l.itemId))) void this.readUnits(itemId);
  }

  private fresh(type: DocType, header: DocumentHeaderInput, lines: readonly DraftLine[]): void {
    this.turn++;
    this.type.set(type);
    this.header.set(header);
    this.fillLines(lines);
    this.files.set([]);
    this.doc.set(null);
    this.returnAgainstId.set(null);
    this.original.set(null);
    this.saved = null;
    this.changed.set(false);
    this.tried.set(false);
    this.error.set(null);
  }

  /** `typed` is false for what nobody chose. */
  patch(change: Partial<DocumentHeaderInput>, typed = true): void {
    this.header.update((h) => ({ ...h, ...change }));
    // The devices that were ticked stand in the warehouse before.
    if ('sourceWarehouseId' in change) this.lines.update((all) => all.map((l) => (l.unitIds.length ? { ...l, unitIds: [], qty: null } : l)));
    if (typed) this.changed.set(true);
  }

  /** The lines that are saved: a row of a return with no quantity is left out. */
  private readonly kept = computed(() => (this.isReturn() ? this.lines().filter((l) => l.qty) : this.lines()));
  /** What is said when it has nothing to do, once the finishing was tried. */
  readonly noLines = computed(() => {
    if (!this.tried() || this.kept().length) return null;
    return this.isReturn() ? 'اكتب الكمية المرتجعة من صنف واحد على الأقل.' : 'أضف صنفًا واحدًا على الأقل.';
  });
  /** Everything that is left comes back. */
  returnAll(): void {
    this.lines.update((all) => all.map((l) => (l.remaining ? { ...l, uomId: null, qty: l.remaining } : l)));
    this.changed.set(true);
  }

  /** The key of the new line. */
  add(itemId: string): number {
    const line = newLine(++this.nextKey, itemId);
    this.lines.update((all) => [...all, line]);
    this.changed.set(true);
    void this.readUnits(itemId);
    return line.key;
  }
  /** There is a price to add up: without one there is no total to speak of. */
  readonly priced = computed(() => this.lines().some((l) => l.rate !== null));
  /** Known only when every line has its quantity and its price. */
  readonly total = computed<number | null>(() => {
    const values = this.lines().map((l) => (l.qty === null || l.rate === null ? null : Math.round(l.qty * l.rate * 100) / 100));
    return values.reduce<number | null>((sum, v) => (sum === null || v === null ? null : sum + v), 0);
  });
  edit(key: number, change: Partial<DraftLine>): void {
    this.lines.update((all) => all.map((l) => (l.key === key ? { ...l, ...change } : l)));
    this.changed.set(true);
  }
  remove(key: number): void {
    this.lines.update((all) => all.filter((l) => l.key !== key));
    this.changed.set(true);
  }

  // ─── the units a quantity may be in ──────────────────────────────────────────────────────────────────────────────────
  private readonly unitsRead = signal<ReadonlyMap<string, readonly ResolvableUom[]>>(new Map());
  /** The stock unit first, then every unit that turns into it. */
  units(itemId: string): readonly ResolvableUom[] {
    return this.unitsRead().get(itemId) ?? [];
  }
  private async readUnits(itemId: string): Promise<void> {
    // An item is counted in its stock unit, and a count has hundreds of them.
    if (this.isCount() || this.unitsRead().has(itemId)) return;
    try {
      const rows = await firstValueFrom(this.items.uoms(itemId));
      this.unitsRead.update((all) => new Map(all).set(itemId, rows));
    } catch {
      // The line stays in its stock unit; the item's next line asks again.
    }
  }
  /** What is typed, in the stock unit. */
  stockQty(l: DraftLine): number | null {
    if (l.qty === null) return null;
    const factor = l.uomId ? (this.units(l.itemId).find((u) => u.uomId === l.uomId)?.factor ?? null) : 1;
    return factor === null ? null : Math.round(l.qty * factor * 1000) / 1000;
  }
  readonly isCount = computed(() => this.type() === 'StockAdjustment');
  /** What the warehouse has of a counted item; null while it is not known. */
  balance(l: DraftLine): number | null {
    return this.answered()?.balances.get(l.key) ?? this.savedBalance(l);
  }
  /** What the warehouse had of it when the draft was saved. */
  savedBalance(l: DraftLine): number | null {
    const doc = this.doc();
    if (!this.isCount() || doc?.header.targetWarehouseId !== this.header().targetWarehouseId) return null;
    return doc?.lines.find((x) => x.itemId === l.itemId)?.systemQty ?? null;
  }
  /** The balance moved since the draft was saved: the server finishes only a count of the balance that is there. */
  moved(l: DraftLine): boolean {
    const was = this.savedBalance(l);
    return was !== null && was !== this.balance(l);
  }
  /** What was counted less what is there: what the count corrects. */
  difference(l: DraftLine): number | null {
    const balance = this.balance(l);
    return l.counted === null || balance === null ? null : Math.round((l.counted - balance) * 1000) / 1000;
  }
  /** What the warehouse it leaves has of the item; null when it leaves none, or nobody asked yet. */
  available(l: DraftLine): number | null {
    const from = this.header().sourceWarehouseId;
    return this.preview()?.rows.find((r) => r.itemId === l.itemId && r.warehouseId === from)?.qtyBefore ?? null;
  }

  isLendable(l: DraftLine): boolean {
    return !!this.reference.items().get(l.itemId)?.isLendable;
  }
  readonly isPurchase = computed(() => this.type() === 'PurchaseReceipt' && this.header().receiptKind === 'Purchase');
  private facts(l: DraftLine): LineFacts {
    return { type: this.type(), isPurchase: this.isPurchase(), isLendable: this.isLendable(l), stockQty: this.stockQty(l) };
  }
  private readonly input = (l: DraftLine): DocumentLineInput => lineInput(l, this.facts(l));
  private readonly lacksInLine = (l: DraftLine): string | null => missingInLine(l, this.facts(l));

  // ─── what it would do ────────────────────────────────────────────────────────────────────────────────────────────────
  /** As text, so that typing what the effect does not read asks for nothing. */
  private readonly typed = computed<string | null>(() => {
    const [type, h, f] = [this.type(), this.header(), this.fields()];
    const returnAgainstId = this.returnAgainstId();
    const lines = this.lines().filter((l) => this.isCount() || (l.qty ?? 0) > 0);
    if ((f.source && !h.sourceWarehouseId) || (f.target && !h.targetWarehouseId) || !lines.length) return null;
    const asked: Asked = {
      type,
      header: { ...EMPTY_HEADER, postingDate: untracked(todayCairo), sourceWarehouseId: h.sourceWarehouseId, targetWarehouseId: h.targetWarehouseId, receiptKind: h.receiptKind },
      keys: lines.map((l) => l.key),
      lines: lines.map(this.input),
      returnAgainstId,
    };
    return JSON.stringify(asked);
  });
  /** Enough is typed to say what it does. */
  readonly asks = computed(() => this.typed() !== null);
  private readonly asked = signal<string | null>(null);
  readonly effectRead = safeRxResource({
    params: () => this.asked() ?? undefined,
    stream: ({ params }) => {
      const { type, header, keys, lines, returnAgainstId } = JSON.parse(params) as Asked;
      return this.api.previewDraft(type, header, lines, returnAgainstId).pipe(map((preview): Answered => ({
        preview, beside: new Map(preview.lineProblems.map((p) => [keys[p.lineNo - 1], p])),
        balances: new Map(preview.lineBalances.map((b) => [keys[b.lineNo - 1], b.qty])),
      })));
    },
  });
  /** The last answer stays on screen while the next one is on its way. */
  private readonly answered = linkedSignal<{ readonly known: boolean; readonly now: Answered | null }, Answered | null>({
    source: () => ({ known: this.typed() !== null && !this.effectRead.error(), now: this.effectRead.value() ?? null }),
    computation: ({ known, now }, before) => (known ? (now ?? before?.value ?? null) : null),
  });
  readonly preview = computed(() => this.answered()?.preview ?? null);
  /** Something is typed whose effect is not on screen yet: nothing is finished before it is. */
  readonly waiting = computed(() => this.typed() !== this.asked() || this.effectRead.isLoading());

  /** What stands in the way of one line. A shortage, and more than is left to return, are said at once; what is only not typed yet, once
   * the finishing was tried. */
  beside(l: DraftLine): string | null {
    const missing = this.tried() && this.kept().includes(l) ? this.lacksInLine(l) : overLeft(l, this.stockQty(l));
    if (missing) return missing;
    const p = this.answered()?.beside.get(l.key);
    return p && (this.tried() || p.available !== null) ? p.message : null;
  }

  // ─── saving and finishing ────────────────────────────────────────────────────────────────────────────────────────────
  /** The draft as it is typed: made once, then changed by the version it was read in. With nothing new it is as it was. */
  private async store(): Promise<DocumentDetail> {
    const before = this.doc();
    if (before && !this.changed() && !this.lines().some((l) => l.counted !== null && this.moved(l))) return before;
    const [type, header, lines] = [this.type(), headerInput(this.header()), this.kept().map(this.input)];
    const original = this.original();
    // The server makes a return from its original; what is typed then takes the place of what it filled in.
    if (!this.saved && original) this.saved = { id: (await firstValueFrom(this.api.createReturn(type as 'PurchaseReceipt' | 'StockIssue', original.header.id, original.version))).body.id, version: null };
    const { saved } = this;
    if (saved) {
      saved.version = (await firstValueFrom(this.api.updateHeader(type, saved.id, header, saved.version))).version;
      saved.version = (await firstValueFrom(this.api.replaceLines(type, saved.id, lines, saved.version))).version;
    } else {
      this.saved = { id: (await firstValueFrom(this.api.create(type, header, lines))).id, version: null };
    }
    const doc = await firstValueFrom(this.api.getById(this.saved!.id));
    this.holds(doc);
    this.changed.set(false);
    return doc;
  }
  private holds(doc: DocumentDetail): void {
    this.doc.set(doc);
    this.saved = { id: doc.header.id, version: doc.version };
  }

  /** The papers go one after the other; one that is refused stays here, and so do those after it. */
  private async send({ header, version }: DocumentDetail): Promise<void> {
    for (const { file, kind } of this.files()) {
      await firstValueFrom(this.api.uploadAttachment(header.docType, header.id, file, kind, version));
      this.files.update(([, ...rest]) => rest);
    }
  }
  /** The papers of the saved draft are read again; what is typed stays. */
  async readFiles(): Promise<void> {
    const id = this.doc()?.header.id;
    const now = id ? await firstValueFrom(this.api.getById(id)).catch(() => null) : null;
    if (now) this.doc.update((d) => d && { ...d, attachments: now.attachments });
  }

  /** «حفظ كمسودة»: what cannot be finished yet is saved too, once its data is there. The id of the draft. */
  keep(): Promise<string | null> {
    return this.run(async () => {
      this.tried.set(true);
      if (Object.keys(this.lacks()).length) return null;
      const doc = await this.store();
      await this.send(doc);
      this.toast.show(`حُفظت المسودة ${isolate(doc.header.number)}.`, 'success');
      return doc.header.id;
    });
  }

  /** The items the warehouse has, of every group or of one: a row for each, in a saved draft. What is counted already stays. */
  loadRows(groupId: string | null): Promise<string | null> {
    return this.run(async () => {
      // Only its data is needed yet, not its items.
      this.tried.set(Object.keys(this.lacks()).length > 0);
      if (this.tried()) return null;
      const before = this.lines();
      const { header, version } = await this.store();
      await firstValueFrom(this.api.loadLines(header.id, groupId, null, version));
      const doc = await firstValueFrom(this.api.getById(header.id));
      this.holds(doc);
      // The server puts the loaded rows in the place of those that were there.
      const counted = new Map(before.map((l) => [l.itemId, l]));
      const rows = doc.lines.map((l) => {
        const line = savedLine(++this.nextKey, l);
        const was = counted.get(l.itemId);
        counted.delete(l.itemId);
        return was ? { ...line, counted: was.counted, notes: was.notes } : line;
      });
      this.fillLines([...rows, ...counted.values()]);
      this.changed.set(before.length > 0);
      const loaded = doc.lines.length;
      this.toast.show(loaded ? `حُمِّلت الأصناف (${loaded}) برصيدها. اكتب المعدود من كل صنف.` : 'لا أصناف لها رصيد هنا.', loaded ? 'success' : 'info');
      return header.id;
    });
  }

  /** Saves it and takes its step. The id of the finished document, or null when something stands in its way. */
  finish(): Promise<string | null> {
    return this.run(async () => {
      this.tried.set(true);
      if (Object.keys(this.lacks()).length || !this.kept().length || this.kept().some(this.lacksInLine)) return null;
      if (this.waiting()) return null;
      const stands = this.answered();
      if (stands?.preview.problems.length) {
        if (!stands.beside.size) this.error.set(stands.preview.problems[0]);
        return null;
      }
      // A balance that could not be read is null, and says nothing of whether it moved.
      const seen = new Map(this.lines().filter((l) => l.counted !== null).map((l) => [l.itemId, this.balance(l)]));
      const doc = await this.store();
      if (this.isCount() && doc.lines.some((l) => (seen.get(l.itemId) ?? l.systemQty) !== l.systemQty)) {
        this.effectRead.reload();
        this.error.set('تحرك الرصيد قبل التنفيذ فتغيّر الفرق. راجع الأصناف ثم اضغط «تسوية».');
        return null;
      }
      await this.send(doc);
      const { docType, id, number } = doc.header;
      try {
        await firstValueFrom(doc.twoStep ? this.api.dispatch(id, doc.version) : this.api.submit(docType, id, doc.version));
      } catch (e) {
        if (!(await this.wasDone(id, e))) {
          // The balance may have moved under it: what the count corrects is worked out again.
          if (this.isCount()) this.effectRead.reload();
          throw e;
        }
      }
      this.toast.show(doc.twoStep ? `أُرسل ${isolate(number)}، وينتظر الاستلام.` : `نُفِّذ ${isolate(number)}.`, 'success');
      return id;
    });
  }

  /** An answer that was lost on the way: the document itself says whether it was finished. */
  private async wasDone(id: string, e: unknown): Promise<boolean> {
    if (!(e instanceof HttpErrorResponse) || (e.status > 0 && e.status < 500)) return false;
    const doc = await firstValueFrom(this.api.getById(id)).catch(() => null);
    return !!doc && doc.header.status !== 'Draft';
  }

  private async run(work: () => Promise<string | null>): Promise<string | null> {
    if (this.busy()) return null;
    this.busy.set(true);
    this.error.set(null);
    let id: string | null = null;
    try {
      return (id = await work());
    } catch (e) {
      if (!(await this.reread(e))) this.error.set(this.said(e));
      return null;
    } finally {
      this.busy.set(false);
      if (!id) this.refusals.update((n) => n + 1);
    }
  }
  private said(e: unknown): string {
    return e instanceof HttpErrorResponse ? this.errors.refusalFor(e) : 'تعذّر الحفظ. أعد المحاولة.';
  }
  /** Somebody else changed the draft meanwhile: what is there now takes the place of what is typed, which would undo it. */
  private async reread(e: unknown): Promise<boolean> {
    const id = this.saved?.id ?? this.original()?.header.id;
    if (!id || !(e instanceof HttpErrorResponse) || e.status !== 409 || !STALE.includes(this.errors.problemOf(e)?.title ?? '')) return false;
    const doc = await firstValueFrom(this.api.getById(id)).catch(() => null);
    if (!doc) return false;
    if (!this.saved) {
      this.original.set(doc);
      this.lines.update((all) => returnRows(doc, all, () => ++this.nextKey));
      this.error.set('تغيّر المستند الأصلي، وهذا هو الباقي منه الآن. راجع الكميات ثم أعد المحاولة.');
      return true;
    }
    const files = this.files();
    await this.load(doc);
    this.files.set(files);
    this.error.set('غيّر شخص آخر هذه المسودة، وهذا ما فيها الآن. راجعها ثم احفظ.');
    return true;
  }
}
