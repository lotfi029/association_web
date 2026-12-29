import { describe, expect, it } from 'vitest';
import { requestTitle } from './retirement-rules';

const items = (...all: readonly (readonly [string, number])[]) => ({ items: all.map(([nameAr, quantity]) => ({ nameAr, quantity })) });

describe('the name of a retirement request', () => {
  it('is what it takes out; past two items, the first one and how many others', () => {
    expect(requestTitle(items(['كرسي متحرك', 1]))).toBe('كرسي متحرك');
    expect(requestTitle(items(['سرير طبي', 1], ['كرسي متحرك', 2]))).toBe('سرير طبي، كرسي متحرك ×2');
    expect(requestTitle(items(['سرير طبي', 3], ['كرسي متحرك', 1], ['عكاز', 1]))).toBe('سرير طبي ×3 وصنفان آخران');
    expect(requestTitle(items(['سرير طبي', 1], ['كرسي متحرك', 1], ['عكاز', 1], ['بطانية', 4]))).toBe('سرير طبي و3 أصناف أخرى');
    expect(requestTitle(items())).toBe('—');
  });
});
