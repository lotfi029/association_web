import { Component, computed, input, output } from '@angular/core';

/**
 * J (D-7, W2): the display-order cell of a setup table - the row's order number and up / down buttons. It only emits;
 * the host sends the new order to the lookup's `PUT …/reorder` (the server decides, a 409 shows the server's text).
 * The buttons are not rendered without `canEdit`.
 *
 * In a list the number has a column of its own and the buttons stand with the row's others: `[showOrder]="false"`. Outside a
 * row (`size="md"`, the head of a card) the buttons have the height of any other button.
 */
@Component({
  selector: 'ams-order-cell',
  template: `
    <span class="ams-order-cell" [class.ams-order-cell--md]="size() === 'md'">
      @if (showOrder()) {
        <span class="ams-order-cell__n num" dir="ltr">{{ order() }}</span>
      }
      @if (canEdit()) {
        <button type="button" class="ams-order-cell__b" [disabled]="busy() || first()" (click)="moved.emit(-1)" data-testid="order-up">
          <span aria-hidden="true">▲</span><span class="sr-only">أعلى</span>
        </button>
        <button type="button" class="ams-order-cell__b" [disabled]="busy() || last()" (click)="moved.emit(1)" data-testid="order-down">
          <span aria-hidden="true">▼</span><span class="sr-only">أسفل</span>
        </button>
      }
    </span>
  `,
  styleUrl: './order-cell.scss',
})
export class AmsOrderCell {
  readonly order = input.required<number | null | undefined>();
  readonly index = input.required<number>();
  readonly count = input.required<number>();
  readonly canEdit = input(false);
  readonly busy = input(false);
  readonly showOrder = input(true);
  readonly size = input<'sm' | 'md'>('sm');
  /** -1 = up, +1 = down. */
  readonly moved = output<-1 | 1>();
  protected readonly first = computed(() => this.index() <= 0);
  protected readonly last = computed(() => this.index() >= this.count() - 1);
}

/** The two-row reorder body for moving `rows[index]` by `delta` within its own list: the two rows swap orders. */
export function swapOrders<T extends { readonly id: string; readonly sortOrder?: number }>(
  rows: readonly T[],
  index: number,
  delta: -1 | 1,
): { id: string; sortOrder: number }[] | null {
  const a = rows[index];
  const b = rows[index + delta];
  if (!a || !b || a.sortOrder == null || b.sortOrder == null) return null;
  return [
    { id: a.id, sortOrder: b.sortOrder },
    { id: b.id, sortOrder: a.sortOrder },
  ];
}
