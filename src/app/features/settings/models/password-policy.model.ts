/** The 7 `Security.Password*` settings, as `GET`/`PUT /api/policy/password` read and write them —
 * one flat object, both directions (C2: the body is flat even though validation-error keys nest
 * under `Settings.*`, because the command wraps this same record as `UpdatePasswordPolicyCommand`). */
export interface PasswordPolicySettings {
  readonly minLength: number;
  readonly requireUppercase: boolean;
  readonly requireLowercase: boolean;
  readonly requireDigit: boolean;
  readonly requireSymbol: boolean;
  readonly historyCount: number;
  readonly maxAgeDays: number;
}
