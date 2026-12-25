import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { mayBeDone, mayBeMade, noAnswer } from './lost-answer';

describe('an answer that never came', () => {
  it.each([
    [0, true],
    [502, true],
    [504, true],
    [500, false],
    [409, false],
    [400, false],
  ])('status %s: %s', (status, lost) => {
    expect(noAnswer(new HttpErrorResponse({ status }))).toBe(lost);
  });

  it('a fault that is not of the connection is not one', () => {
    expect(noAnswer(new Error('x'))).toBe(false);
  });

  it('says what may have been made, and where to look', () => {
    expect(mayBeMade('البند', 'قائمة البنود')).toBe('انقطع الاتصال قبل وصول الرد، وقد يكون البند أُنشئ. راجع قائمة البنود قبل المحاولة مرة أخرى.');
    expect(mayBeDone('الصرف تم')).toBe('انقطع الاتصال قبل وصول الرد، وقد يكون الصرف تم. راجع حالته قبل المحاولة مرة أخرى.');
  });
});
