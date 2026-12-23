import { describe, expect, it } from 'vitest';
import { lateDaysText } from './spn-due-tab';

describe('lateDaysText (BRD «المطلوب الآن»)', () => {
  it('says today, then the days late in Arabic number agreement', () => {
    expect(lateDaysText(0)).toBe('اليوم');
    expect(lateDaysText(1)).toBe('متأخرة يومًا واحدًا');
    expect(lateDaysText(2)).toBe('متأخرة يومين');
    expect(lateDaysText(3)).toBe('متأخرة 3 أيام');
    expect(lateDaysText(10)).toBe('متأخرة 10 أيام');
    expect(lateDaysText(11)).toBe('متأخرة 11 يومًا');
  });
});
