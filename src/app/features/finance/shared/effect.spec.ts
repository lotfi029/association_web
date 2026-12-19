import { describe, expect, it } from 'vitest';
import { documentLegs, effectLines, plainMoney, signedMoney, type LegDoc } from './effect';

const doc = (patch: Partial<LegDoc>): LegDoc => ({
  type: 'Expense',
  accountId: 'a',
  accountNameAr: 'الخزينة الرئيسية',
  fromAccountId: null,
  fromAccountNameAr: null,
  toAccountId: null,
  toAccountNameAr: null,
  adjustmentSign: null,
  ...patch,
});
const balances = new Map([
  ['a', 42100],
  ['b', 1000],
]);

describe('FRD «ماذا بعد؟» legs', () => {
  it('income adds, expense takes', () => {
    expect(documentLegs(doc({ type: 'Income' }))).toEqual([{ accountId: 'a', accountNameAr: 'الخزينة الرئيسية', sign: 1 }]);
    expect(documentLegs(doc({}))[0].sign).toBe(-1);
  });

  it('a transfer takes from one and adds to the other', () => {
    const legs = documentLegs(doc({ type: 'Transfer', accountId: null, fromAccountId: 'a', fromAccountNameAr: 'أ', toAccountId: 'b', toAccountNameAr: 'ب' }));
    expect(legs.map((l) => [l.accountId, l.sign])).toEqual([
      ['a', -1],
      ['b', 1],
    ]);
  });

  it('an adjustment follows its sign', () => {
    expect(documentLegs(doc({ type: 'Adjustment', adjustmentSign: -1 }))[0].sign).toBe(-1);
    expect(documentLegs(doc({ type: 'Adjustment', adjustmentSign: 1 }))[0].sign).toBe(1);
    expect(documentLegs(doc({ type: 'Adjustment', adjustmentSign: null }))).toEqual([]);
  });

  it("a reversal inverts the original's legs, and has none before the original is known", () => {
    const original = doc({ type: 'Transfer', accountId: null, fromAccountId: 'a', toAccountId: 'b' });
    expect(documentLegs(doc({ type: 'Reversal' }), original).map((l) => l.sign)).toEqual([1, -1]);
    expect(documentLegs(doc({ type: 'Reversal' }))).toEqual([]);
  });
});

describe('FRD «ماذا بعد؟» lines', () => {
  it('says what the post moves and the balance after it', () => {
    const view = effectLines(documentLegs(doc({})), 2500, balances)!;
    expect(view.sentence).toBe('بعد الترحيل يخرج 2,500.00 من الخزينة الرئيسية.');
    expect(view.figures).toEqual([{ label: 'الرصيد بعدها', value: '39,600.00', tone: null }]);
  });

  it('a transfer shows both accounts after', () => {
    const view = effectLines(documentLegs(doc({ type: 'Transfer', fromAccountId: 'a', fromAccountNameAr: 'أ', toAccountId: 'b', toAccountNameAr: 'ب' })), 100, balances)!;
    expect(view.figures.map((f) => f.value)).toEqual(['42,000.00', '1,100.00']);
  });

  it('an unknown balance is «—», never 0; no amount yet says which way it moves; no account says nothing', () => {
    expect(effectLines(documentLegs(doc({ accountId: 'z' })), 5, balances)!.figures[0].value).toBe('—');
    expect(effectLines(documentLegs(doc({})), null, balances)!.sentence).toContain('ينقص بقيمة المبلغ الذي تكتبه');
    expect(effectLines(documentLegs(doc({ accountId: null })), 5, balances)).toBeNull();
  });

  it('formats signed amounts the canvas way', () => {
    expect(signedMoney(2500, -1)).toBe('\u22122,500.00');
    expect(signedMoney(1200, 1)).toBe('+1,200.00');
    expect(signedMoney(20000, 0)).toBe('20,000.00');
    expect(plainMoney(null)).toBe('—');
  });
});
