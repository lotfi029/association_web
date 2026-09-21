/** Wire shape of `AuthTokenResponse` (Hr.Contracts/Auth/AuthContracts.cs:32-37), verbatim. */
export interface AuthTokens {
  readonly accessToken: string;
  readonly accessTokenExpiresAt: string;
  readonly refreshToken: string;
  readonly refreshTokenExpiresAt: string;
  readonly mustChangePassword: boolean;
}
