import { TestBed } from '@angular/core/testing';
import { AmsOrderCell, swapOrders } from './order-cell';

describe('ams-order-cell', () => {
  it('without its number, in a list with an order column, it still moves the row', () => {
    const fixture = TestBed.createComponent(AmsOrderCell);
    for (const [name, value] of Object.entries({ order: 4, index: 1, count: 3, canEdit: true, showOrder: false })) fixture.componentRef.setInput(name, value);
    const moves: number[] = [];
    fixture.componentInstance.moved.subscribe((by) => moves.push(by));
    fixture.detectChanges();
    const el = fixture.nativeElement as HTMLElement;
    expect(el.textContent).not.toContain('4');
    el.querySelectorAll('button').forEach((b) => b.click());
    expect(moves).toEqual([-1, 1]);
  });
});

describe('swapOrders', () => {
  const rows = [
    { id: 'a', sortOrder: 1 },
    { id: 'b', sortOrder: 2 },
    { id: 'c', sortOrder: 5 },
  ];

  it('swaps a row with its neighbour', () => {
    expect(swapOrders(rows, 1, 1)).toEqual([
      { id: 'b', sortOrder: 5 },
      { id: 'c', sortOrder: 2 },
    ]);
    expect(swapOrders(rows, 1, -1)).toEqual([
      { id: 'b', sortOrder: 1 },
      { id: 'a', sortOrder: 2 },
    ]);
  });

  it('returns null at the edges', () => {
    expect(swapOrders(rows, 0, -1)).toBeNull();
    expect(swapOrders(rows, 2, 1)).toBeNull();
  });
});
