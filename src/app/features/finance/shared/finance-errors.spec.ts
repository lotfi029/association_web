import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import type { ErrorDisplayService } from '@core/errors/error-display.service';
import { NOT_IN_SCOPE, financeErrorMessage } from './finance-errors';

const display = { messageFor: (e: HttpErrorResponse) => (e.error as { detail?: string })?.detail ?? 'حدث خطأ.' } as unknown as ErrorDisplayService;
const err = (status: number, title: string, detail = 'نص الخادم') => new HttpErrorResponse({ status, error: { title, status, detail } });

/** BS-W4: a beneficiary link refused because the beneficiary was deleted or deactivated is named as such — never the
 * fund-scope «غير موجود أو خارج صناديقك» a plain 404 reads. */
describe('financeErrorMessage — beneficiary links (BS-W4)', () => {
  it('404 Finance.BeneficiaryNotFound names the deleted beneficiary, not the fund scope', () => {
    const text = financeErrorMessage(err(404, 'Finance.BeneficiaryNotFound'), display);
    expect(text).toContain('المستفيد لم يعد موجودًا');
    expect(text).not.toBe(NOT_IN_SCOPE);
  });

  it('409 Finance.BeneficiaryInactive says how to get out', () => {
    expect(financeErrorMessage(err(409, 'Finance.BeneficiaryInactive'), display)).toContain('فعّله من «المستفيدون»');
  });

  it('any other 404 is still the fund-scope text; any other code the server detail', () => {
    expect(financeErrorMessage(err(404, 'Finance.TransactionNotFound'), display)).toBe(NOT_IN_SCOPE);
    expect(financeErrorMessage(err(409, 'Finance.Other', 'تفصيل'), display)).toBe('تفصيل');
  });
});
