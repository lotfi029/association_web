import { swapOrders } from './order-cell';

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
