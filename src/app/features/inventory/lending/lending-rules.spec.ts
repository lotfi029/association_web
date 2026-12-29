import { describe, expect, it } from 'vitest';
import { extendsTo, registerProblem } from './lending-rules';

describe('the date «تمديد» starts at', () => {
  it('is 30 days after the date it replaces', () => {
    expect(extendsTo('2026-06-20', '2026-06-01')).toBe('2026-07-20');
    expect(extendsTo('2026-06-01', '2026-06-01')).toBe('2026-07-01');
  });
  it('is 30 days after today when the loan is late', () => {
    expect(extendsTo('2026-05-10', '2026-06-01')).toBe('2026-07-01');
  });
});

const ok = { productId: 'p', warehouseId: 'w', count: '2', unitValue: '' };

describe('registerProblem (INV3-W4)', () => {
  it('accepts a complete input with or without matching serials', () => {
    expect(registerProblem(ok, 0)).toBeNull();
    expect(registerProblem(ok, 2)).toBeNull();
    expect(registerProblem({ ...ok, unitValue: '0' }, 0)).toBeNull();
  });
  it('names the missing choice', () => {
    expect(registerProblem({ ...ok, productId: '' }, 0)).toBe('اختر الصنف.');
    expect(registerProblem({ ...ok, warehouseId: '' }, 0)).toBe('اختر المخزن.');
  });
  it('bounds the count and the serials', () => {
    expect(registerProblem({ ...ok, count: '0' }, 0)).toContain('من 1 إلى 500');
    expect(registerProblem({ ...ok, count: '1.5' }, 0)).toContain('من 1 إلى 500');
    expect(registerProblem({ ...ok, count: '501' }, 0)).toContain('من 1 إلى 500');
    expect(registerProblem(ok, 3)).toContain('يجب أن يساوي');
  });
  it('refuses a negative value', () => {
    expect(registerProblem({ ...ok, unitValue: '-1' }, 0)).toBe('قيمة الوحدة لا تكون سالبة.');
  });
});
