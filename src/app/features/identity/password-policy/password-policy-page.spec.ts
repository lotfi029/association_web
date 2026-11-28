import { policyProblem } from './password-policy-page';

const base = {
  minLength: 8,
  requireUppercase: true,
  requireLowercase: true,
  requireDigit: true,
  requireSymbol: false,
  maxAgeDays: 90,
  historyCount: 5,
};

describe('FIX-I4 policyProblem', () => {
  it('accepts the seeded policy', () => {
    expect(policyProblem(base)).toBeNull();
  });

  it('refuses a minimum under 6 and over 128', () => {
    expect(policyProblem({ ...base, minLength: 3 })).toContain('أقل طول');
    expect(policyProblem({ ...base, minLength: 129 })).toContain('أقل طول');
  });

  it('refuses a fraction, a negative age and a history over 24', () => {
    expect(policyProblem({ ...base, maxAgeDays: 1.5 })).not.toBeNull();
    expect(policyProblem({ ...base, maxAgeDays: -1 })).not.toBeNull();
    expect(policyProblem({ ...base, historyCount: 25 })).not.toBeNull();
  });
});
