import { Component, computed, input, signal } from '@angular/core';
import { AmsEntryRow } from '@ui/entry-row/entry-row';
import { AmsField } from '@ui/field/field';
import { AmsFileDrop } from '@ui/file-drop/file-drop';

/** One purchased item still to arrive. */
export interface ReceiveRow {
  /** The purchase-order line. */
  readonly id: string;
  readonly nameAr: string;
  readonly unitAr: string;
  readonly remaining: number;
  /** The price known before the invoice, per unit; null when there is none. */
  readonly price: number | null;
}

/** What `read()` gives the host: the receive call's body, and the supplier's invoice. */
export interface ReceiveEntry {
  readonly request: {
    readonly lines: readonly { readonly purchaseOrderLineId: string; readonly qty: number; readonly rate: number; readonly updatePrice: boolean }[];
    readonly notes: string | null;
  };
  readonly invoice: File | null;
}

interface Typed {
  readonly qty?: number | null;
  readonly rate?: number | null;
  readonly updatePrice?: boolean;
}
interface Problem {
  readonly text: string;
  readonly rowId?: string;
  readonly field?: 'qty' | 'rate';
}

const MAX_RATE = 10_000_000;
const round = (value: number, places: number): number => Math.round(value * 10 ** places) / 10 ** places;

let receiveRowsIds = 0;

/**
 * association_docs#97: receiving a purchase in its rows - in the order's window, and inside a production line (#91). Each
 * row starts with what remains and the known price; a row left empty stays open in the order. It has no button and sends
 * nothing: the host's «استلام» calls `read()` (null, with the reason shown here, when something is wrong), sends the
 * entry, and calls `reset()` once the receipt is made. What was typed survives a reload of `rows`.
 */
@Component({
  selector: 'ams-receive-rows',
  imports: [AmsEntryRow, AmsField, AmsFileDrop],
  templateUrl: './receive-rows.html',
  styleUrl: './receive-rows.scss',
  host: { style: 'display: block' },
})
export class AmsReceiveRows {
  readonly rows = input.required<readonly ReceiveRow[]>();
  /** The app's own formatters: `ui` imports none. */
  readonly number = input.required<(value: number) => string>();
  readonly money = input.required<(value: number) => string>();
  readonly disabled = input(false);

  protected readonly problemId = `ams-receive-problem-${++receiveRowsIds}`;
  protected readonly problem = signal<Problem | null>(null);
  protected readonly notes = signal('');
  private readonly invoice = signal<File | null>(null);
  private readonly typed = signal<Readonly<Record<string, Typed>>>({});
  /** The file box keeps its own file name, so a new receipt gets a new box. */
  protected readonly receipt = signal(0);

  protected readonly entries = computed(() =>
    this.rows().map((row) => {
      const typed = this.typed()[row.id] ?? {};
      return {
        row,
        qty: typed.qty === undefined ? row.remaining : typed.qty,
        rate: typed.rate === undefined ? row.price : typed.rate,
        updatePrice: typed.updatePrice ?? false,
      };
    }),
  );
  /** Null while something that arrived has no price: the invoice is then not known. */
  protected readonly total = computed(() => {
    const arrived = this.entries().filter((e) => e.qty);
    if (arrived.some((e) => e.rate === null)) return null;
    return round(arrived.reduce((sum, e) => sum + e.qty! * e.rate!, 0), 2);
  });

  protected edit(rowId: string, change: Typed): void {
    this.typed.update((all) => ({ ...all, [rowId]: { ...all[rowId], ...change } }));
    this.problem.set(null);
  }

  protected setInvoice(file: File | null): void {
    this.invoice.set(file);
  }

  protected refusedBy(rowId: string, field: 'qty' | 'rate'): string | null {
    const problem = this.problem();
    return problem?.rowId === rowId && problem.field === field ? this.problemId : null;
  }

  /** The receipt as typed, or null with the first thing that is wrong shown under the rows. */
  read(): ReceiveEntry | null {
    const lines: ReceiveEntry['request']['lines'][number][] = [];
    for (const { row, qty: typedQty, rate, updatePrice } of this.entries()) {
      if (!typedQty) continue;
      const qty = round(typedQty, 3);
      if (!(qty > 0)) return this.refuse(`كمية «${row.nameAr}» يجب أن تكون أكبر من صفر.`, row.id, 'qty');
      if (qty > row.remaining)
        return this.refuse(`كمية «${row.nameAr}» أكبر من الباقي في الأمر (${this.number()(row.remaining)} ${row.unitAr}).`, row.id, 'qty');
      if (rate === null || !(rate > 0) || rate > MAX_RATE) return this.refuse(`أدخل السعر الفعلي لـ«${row.nameAr}».`, row.id, 'rate');
      lines.push({ purchaseOrderLineId: row.id, qty, rate: round(rate, 6), updatePrice });
    }
    if (!lines.length) return this.refuse('أدخل كمية صنف واحد على الأقل.');
    this.problem.set(null);
    return { request: { lines, notes: this.notes().trim() || null }, invoice: this.invoice() };
  }

  /** The receipt was made: the next one starts from what remains. */
  reset(): void {
    this.typed.set({});
    this.notes.set('');
    this.invoice.set(null);
    this.problem.set(null);
    this.receipt.update((n) => n + 1);
  }

  private refuse(text: string, rowId?: string, field?: 'qty' | 'rate'): null {
    this.problem.set({ text, rowId, field });
    return null;
  }
}
