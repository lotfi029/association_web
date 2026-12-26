import type { PasswordRules } from '@data/identity/password-rules-api.service';
import { countAr } from '@util/date';

/** The saved password rules as one sentence; a rule that is off is not named. */
export function passwordRulesText(rules: PasswordRules): string {
  const kinds = [
    rules.requireUppercase && 'حرف كبير',
    rules.requireLowercase && 'حرف صغير',
    rules.requireDigit && 'رقم',
    rules.requireSymbol && 'رمز',
  ].filter(Boolean);
  const parts = [
    `${countAr(rules.minLength, 'حرف', 'حرفان', 'أحرف', 'حرفًا')} على الأقل`,
    kinds.length > 0 && `منها ${kinds.join(' و')}`,
    rules.historyCount > 0 && `ولا يمكن تكرار آخر ${countAr(rules.historyCount, 'كلمة مرور', 'كلمتي مرور', 'كلمات مرور', 'كلمة مرور')}`,
  ];
  return `${parts.filter(Boolean).join('، ')}.`;
}
