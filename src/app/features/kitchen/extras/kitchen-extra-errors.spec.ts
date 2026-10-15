import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { extraNumbers, kitchenExtraErrorMessage, reduceRange, reduceRangeText } from './kitchen-extra-errors';

const problem = (title: string, detail?: string) =>
  new HttpErrorResponse({ status: 409, error: { title, status: 409, ...(detail ? { detail } : {}) } });
const display = { messageFor: () => 'عام' } as unknown as ErrorDisplayService;

describe('kitchen-extra-errors (KXW-0)', () => {
  it('reads the reduce range from the 409 detail and words it «بين 2 و 4»', () => {
    const error = problem('Extra.ReduceInvalid', 'يجب أن تكون الكمية الجديدة بين 2 و4.');
    expect(reduceRange(error)).toEqual({ minimum: 2, maximum: 4 });
    expect(reduceRangeText(reduceRange(error)!)).toBe('بين 2 و 4');
    expect(kitchenExtraErrorMessage(error, display)).toBe('يجب أن تكون الكمية الجديدة بين 2 و 4.');
  });

  it('keeps fractional bounds', () => {
    expect(reduceRange(problem('Extra.ReduceInvalid', 'يجب أن تكون الكمية الجديدة بين 1.5 و2.75.'))).toEqual({ minimum: 1.5, maximum: 2.75 });
  });

  it('names the KXR numbers of a produce refusal, once each', () => {
    const error = problem('Production.ExtrasPending', 'في أمر الإنتاج مواد إضافية ما زالت بانتظار الاعتماد: KXR_000012، KXR_000013، KXR_000012.');
    expect(extraNumbers(error)).toEqual(['KXR_000012', 'KXR_000013']);
    expect(extraNumbers(problem('Extra.NotPending', 'KXR_000001'))).toEqual([]);
  });

  it('shows the server detail, then the resx text, never a code', () => {
    expect(kitchenExtraErrorMessage(problem('Extra.SelfApproval', 'نص الخادم'), display)).toBe('نص الخادم');
    expect(kitchenExtraErrorMessage(problem('Extra.SelfApproval'), display)).toBe('لا يمكن لطالب المادة الإضافية اعتمادها بنفسه.');
    expect(kitchenExtraErrorMessage(problem('Other.Code'), display)).toBe('عام');
    expect(reduceRange(problem('Extra.NotPending', '1 2'))).toBeNull();
  });
});
