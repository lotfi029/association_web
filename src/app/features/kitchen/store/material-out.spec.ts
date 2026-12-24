import { describe, expect, it } from 'vitest';
import { itemsText, outRows, quantityText } from './material-out';
import { idAt, item, materialReturn, writeOff } from './material-out.fixture';

describe('outRows: returns and write-offs in one list', () => {
  it('newest first, a draft by the time it was written', () => {
    const rows = outRows(
      [materialReturn({ id: idAt('2026-12-24T10:00:00Z'), number: 'R2' }), materialReturn({ id: idAt('2026-12-20T10:00:00Z'), number: 'R1' })],
      [
        writeOff({ id: idAt('2026-12-25T10:00:00Z'), number: 'W3' }),
        writeOff({ id: idAt('2026-12-22T10:00:00Z'), number: 'W2' }),
        writeOff({ id: idAt('2026-12-19T10:00:00Z'), number: 'W1', status: 'Confirmed', confirmedAtUtc: '2026-12-25T11:00:00Z' }),
      ],
    );
    expect(rows.map((r) => [r.number, r.kind])).toEqual([['W3', 'writeOff'], ['R2', 'return'], ['W2', 'writeOff'], ['R1', 'return'], ['W1', 'writeOff']]);
  });

  it('an id that carries no time is placed by its confirmation, and each kind keeps the order the API sent', () => {
    const rows = outRows(
      [materialReturn({ id: 'r2', number: 'R2', confirmedAtUtc: '2026-12-24T10:00:00Z' }), materialReturn({ id: 'r1', number: 'R1', confirmedAtUtc: '2026-12-20T10:00:00Z' })],
      [writeOff({ id: 'w2', number: 'W2' }), writeOff({ id: 'w1', number: 'W1', status: 'Confirmed', confirmedAtUtc: '2026-12-22T10:00:00Z' })],
    );
    expect(rows.map((r) => r.number)).toEqual(['W2', 'R2', 'W1', 'R1']);
  });
});

describe('the words of a record', () => {
  it('names its first item and counts the rest', () => {
    const others = (n: number) => itemsText([item(), ...Array.from({ length: n }, (_, i) => item({ itemId: `x${i}`, itemNameAr: 'ملح' }))]);
    expect([0, 1, 2, 3, 11].map(others)).toEqual(['بصل', 'بصل وصنف آخر', 'بصل وصنفان آخران', 'بصل و3 أصناف أخرى', 'بصل و11 صنفًا آخر']);
    expect(itemsText([])).toBe('—');
    expect(itemsText([item({ itemNameAr: null })])).toBe('—');
  });

  it('gives a quantity only when there is one item', () => {
    expect(quantityText([item({ qty: 2.5 })])).toBe('2.5');
    expect(quantityText([item(), item({ itemId: 'i2' })])).toBe('صنفان');
  });
});
