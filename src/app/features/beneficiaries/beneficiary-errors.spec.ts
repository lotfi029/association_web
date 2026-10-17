import { HttpErrorResponse } from '@angular/common/http';
import { describe, expect, it } from 'vitest';
import { beneficiaryUsages, usageText } from './beneficiary-errors';

const problem = (body: unknown, status = 409) => new HttpErrorResponse({ status, error: body });

/** BS-W4: the 409 `Beneficiary.InUse` usage list (the API's top-level `usages`) and its «(منها N ملغاة)» wording. */
describe('beneficiaryUsages / usageText (BS-W4)', () => {
  it('reads the usages of Beneficiary.InUse only', () => {
    const body = {
      title: 'Beneficiary.InUse',
      detail: 'لا يمكن حذف المستفيد لأنه مرتبط بسجلات أخرى (كفالات: 2 (منها 1 ملغاة)، توزيعات: 5).',
      usages: [
        { moduleAr: 'المالية', kindAr: 'كفالات', count: 2, cancelled: 1 },
        { moduleAr: 'المخزون', kindAr: 'توزيعات', count: 5, cancelled: 0 },
        { moduleAr: 'المطبخ', kindAr: 'وجبات', count: 0, cancelled: 0 },
      ],
    };
    const rows = beneficiaryUsages(problem(body));
    expect(rows.map(usageText)).toEqual(['كفالات: 2 (منها 1 ملغاة)', 'توزيعات: 5']);
    expect(rows[0].moduleAr).toBe('المالية');
  });

  it('nothing for another code, a body-less error or a non-HTTP error', () => {
    expect(beneficiaryUsages(problem({ title: 'Beneficiary.Active', usages: [{ kindAr: 'x', count: 1 }] }))).toEqual([]);
    expect(beneficiaryUsages(problem(null))).toEqual([]);
    expect(beneficiaryUsages(new Error('x'))).toEqual([]);
  });
});
