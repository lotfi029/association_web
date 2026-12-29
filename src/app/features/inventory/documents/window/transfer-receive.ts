import { Component, computed, effect, inject, input, model, output, signal, untracked } from '@angular/core';
import { qty } from '@core/format/format';
import type { DocumentLine, ReceiveLineInput } from '@data/inventory/models/document.model';
import { ReferenceStore } from '@data/reference/reference-store';
import { AmsDialog } from '@ui/dialog/dialog';
import { AmsField } from '@ui/field/field';
import { receiveProblem } from '../shared/document-rules';

export interface TransferReceived {
  readonly lines: readonly ReceiveLineInput[];
  /** Only when less came than was sent. */
  readonly reason: string | null;
}

/** The second step of a two-step transfer: what really came of each item. Filled with what was sent; less needs its reason. */
@Component({
  selector: 'app-transfer-receive',
  imports: [AmsDialog, AmsField],
  template: `
    <ams-dialog
      [(open)]="open"
      title="استلام التحويل"
      subtitle="اكتب ما وصل فعلًا من كل صنف. الناقص لا يدخل أي مخزن، ويبقى مسجلًا على المستند مع سببه."
      size="md"
      saveLabel="تأكيد الاستلام"
      testId="doc-receive-dialog"
      [busy]="busy()"
      (saved)="confirm()"
    >
      <div class="record">
        @for (r of rows(); track r.lineId) {
          <ams-field
            kind="number"
            [label]="'المستلم من ' + r.name"
            [hint]="'أُرسل ' + r.sent"
            [minValue]="0"
            [maxValue]="r.qty"
            [value]="r.received"
            (valueChange)="set(r.lineId, $event)"
          />
        }
        @if (short()) {
          <ams-field kind="textarea" label="سبب العجز" data-testid="doc-shortfall-reason" [value]="reason()" (valueChange)="reason.set($event ?? '')" />
        }
        @if (problem() ?? refusal(); as e) {
          <p class="refusal" role="alert">{{ e }}</p>
        }
      </div>
    </ams-dialog>
  `,
  styleUrl: './document-parts.scss',
})
export class TransferReceive {
  private readonly reference = inject(ReferenceStore);

  readonly open = model(false);
  readonly lines = input.required<readonly DocumentLine[]>();
  readonly busy = input(false);
  /** Why the server refused what was sent, in its words. */
  readonly refusal = input<string | null>(null);
  readonly confirmed = output<TransferReceived>();

  private readonly typed = signal<Readonly<Record<string, number | null>>>({});
  protected readonly reason = signal('');
  protected readonly problem = signal<string | null>(null);
  protected readonly rows = computed(() =>
    this.lines().map((l) => ({
      lineId: l.id,
      name: l.itemNameAr,
      qty: l.qty,
      sent: qty(l.qty, this.reference.units().get(l.uomId)?.nameAr),
      received: l.id in this.typed() ? this.typed()[l.id] : l.qty,
    })),
  );
  protected readonly short = computed(() => this.rows().some((r) => (r.received ?? 0) < r.qty));

  constructor() {
    effect(() => {
      if (!this.open()) return;
      untracked(() => {
        this.typed.set({});
        this.reason.set('');
        this.problem.set(null);
      });
    });
  }

  protected set(lineId: string, value: number | null): void {
    this.typed.update((t) => ({ ...t, [lineId]: value }));
  }

  protected confirm(): void {
    const wrong = receiveProblem(this.rows(), this.reason());
    this.problem.set(wrong);
    if (wrong) return;
    this.confirmed.emit({
      lines: this.rows().map((r) => ({ lineId: r.lineId, receivedQty: r.received ?? 0 })),
      reason: this.short() ? this.reason().trim() : null,
    });
  }
}
