import { describe, expect, it } from 'vitest';
import type { PasswordRules } from './password-rules-api.service';
import { meetsPasswordRules, passwordRulesText } from './password-rules-text';

const LENGTH_ONLY: PasswordRules = { minLength: 8, requireUppercase: false, requireLowercase: false, requireDigit: false, requireSymbol: false, historyCount: 0 };
const said = (rules: Partial<PasswordRules>): string => passwordRulesText({ ...LENGTH_ONLY, ...rules });

describe('meetsPasswordRules', () => {
  it.each([
    ['the length', {}, 'abcdefg', 'abcdefgh'],
    ['a capital letter', { requireUppercase: true }, 'abcdefg1', 'Abcdefg1'],
    ['a small letter', { requireLowercase: true }, 'ABCDEFG1', 'ABCDEFg1'],
    ['a digit', { requireDigit: true }, 'Abcdefgh', 'Abcdefg1'],
    ['a symbol, which an Arabic letter is not', { requireSymbol: true }, 'Abcdefgح1', 'Abcdefg1!'],
  ])('%s', (_name, on, weak, good) => {
    expect(meetsPasswordRules({ ...LENGTH_ONLY, ...on }, weak)).toBe(false);
    expect(meetsPasswordRules({ ...LENGTH_ONLY, ...on }, good)).toBe(true);
  });
});

describe('passwordRulesText', () => {
  it('says every rule that is on, in one sentence', () => {
    expect(said({ requireUppercase: true, requireLowercase: true, requireDigit: true, requireSymbol: true, historyCount: 5 })).toBe(
      '8 أحرف على الأقل، منها حرف كبير وحرف صغير ورقم ورمز، ولا يمكن تكرار آخر 5 كلمات مرور.',
    );
  });

  it('says the length alone when nothing else is on', () => {
    expect(said({})).toBe('8 أحرف على الأقل.');
  });

  it.each([
    ['requireUppercase', 'حرف كبير'],
    ['requireLowercase', 'حرف صغير'],
    ['requireDigit', 'رقم'],
    ['requireSymbol', 'رمز'],
  ] as const)('%s alone names that kind only', (key, kind) => {
    expect(said({ [key]: true })).toBe(`8 أحرف على الأقل، منها ${kind}.`);
  });

  it('the length agrees with its noun', () => {
    expect([1, 2, 6, 10, 11, 100, 101, 103, 128].map((minLength) => said({ minLength }))).toEqual([
      'حرف على الأقل.',
      'حرفان على الأقل.',
      '6 أحرف على الأقل.',
      '10 أحرف على الأقل.',
      '11 حرفًا على الأقل.',
      '100 حرف على الأقل.',
      '101 حرف على الأقل.',
      '103 أحرف على الأقل.',
      '128 حرفًا على الأقل.',
    ]);
  });

  it('the passwords that cannot be used again agree with their number', () => {
    expect([1, 2, 3, 10, 11, 24].map((historyCount) => said({ historyCount }))).toEqual([
      '8 أحرف على الأقل، ولا يمكن تكرار آخر كلمة مرور.',
      '8 أحرف على الأقل، ولا يمكن تكرار آخر كلمتي مرور.',
      '8 أحرف على الأقل، ولا يمكن تكرار آخر 3 كلمات مرور.',
      '8 أحرف على الأقل، ولا يمكن تكرار آخر 10 كلمات مرور.',
      '8 أحرف على الأقل، ولا يمكن تكرار آخر 11 كلمة مرور.',
      '8 أحرف على الأقل، ولا يمكن تكرار آخر 24 كلمة مرور.',
    ]);
  });
});
