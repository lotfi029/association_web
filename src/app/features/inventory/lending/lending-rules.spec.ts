import { describe, expect, it } from 'vitest';
import { registerProblem } from './lending-rules';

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
