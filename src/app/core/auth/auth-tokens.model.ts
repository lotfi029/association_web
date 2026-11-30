/**
 * Wire shape of `AuthSessionResponse` (API `Hr.Contracts/Auth/AuthContracts.cs`), verbatim. SEC-3: there is no refresh
 * token here - it travels only in the HttpOnly cookie `ams_rt`, which page script can't read.
 */
export interface AuthTokens {
  readonly accessToken: string;
  readonly accessTokenExpiresAt: string;
  /** When the session ends whatever happens: sign-in + one work day (API `Auth:SessionMaxHours`). */
  readonly sessionExpiresAt: string;
  readonly mustChangePassword: boolean;
}
