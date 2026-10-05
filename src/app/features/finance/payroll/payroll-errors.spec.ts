import { lineNet } from './payroll-errors';

describe('payroll line net', () => {
  it('= gross − insurance − tax − other (the prototype sheet: 8,740)', () => {
    const rows = [
      [3600, 400, 150, 0],
      [1900, 210, 60, 0],
      [2100, 230, 0, 100],
      [1000, 110, 0, 0],
      [1500, 100, 0, 0],
    ] as const;
    expect(rows.map(([g, i, t, o]) => lineNet(g, i, t, o)).reduce((a, b) => a + b, 0)).toBe(8740);
  });
});
