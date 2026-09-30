import { describe, expect, it } from 'vitest';
import { errorCode, hasCode } from './api-error';

describe('hasCode / errorCode (W0)', () => {
  const problem = { title: 'Finance.SelfApproval', status: 409, detail: 'لا يمكنك اعتماد مستند أنشأته.' };

  it('reads the code from an HttpErrorResponse-like wrapper', () => {
    expect(hasCode({ status: 409, error: problem }, 'Finance.SelfApproval')).toBe(true);
    expect(hasCode({ status: 409, error: problem }, 'Finance.PeriodReconciled')).toBe(false);
    expect(errorCode({ status: 409, error: problem })).toBe('Finance.SelfApproval');
  });

  it('reads the code from a bare ProblemDetails, and is false for anything else', () => {
    expect(hasCode(problem, 'Finance.SelfApproval')).toBe(true);
    expect(hasCode(new Error('x'), 'Finance.SelfApproval')).toBe(false);
    expect(errorCode({ status: 0, error: 'offline' })).toBeNull();
  });
});
