/**
 * The decoded claims this app reads out of the access token. `JwtProvider.cs:37-57` (read
 * verbatim, not guessed):
 * - `permissions` is a *repeated* claim, one per permission string. `System.IdentityModel.Tokens.Jwt`
 *   collapses same-name repeated claims when writing the JWT, so the decoded JSON payload is a
 *   bare string with exactly one permission, an array with 2+, and the key is absent with zero.
 *   Normalize all three — see `normalizePermissions` below.
 * - `roles` is the opposite shape on purpose: a single `JsonClaimValueTypes.JsonArray` claim,
 *   always an array even with one role.
 * - `must_change_password` is present (string `"true"`) only when set; absence means no
 *   restriction, not `false`.
 */
export interface DecodedAccessToken {
  readonly sub: string;
  readonly email: string;
  readonly name: string;
  readonly roles: readonly string[];
  readonly permissions: readonly string[];
  readonly mustChangePassword: boolean;
  readonly exp: number;
}

interface RawClaims {
  readonly sub?: string;
  readonly email?: string;
  readonly name?: string;
  readonly roles?: unknown;
  readonly permissions?: unknown;
  readonly must_change_password?: string;
  readonly exp?: number;
}

/** Decodes a JWT's payload without verifying the signature — verification is the API's job on
 * every request; this is UI convenience only (G3's comment, repeated at the point of use in
 * `PermissionService`). Never throws: an unparsable token decodes to an all-empty claim set. */
export function decodeAccessToken(token: string): DecodedAccessToken | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;

  try {
    const payload = JSON.parse(base64UrlDecode(parts[1])) as RawClaims;
    return {
      sub: payload.sub ?? '',
      email: payload.email ?? '',
      name: payload.name ?? '',
      roles: normalizeClaimArray(payload.roles),
      permissions: normalizeClaimArray(payload.permissions),
      mustChangePassword: payload.must_change_password === 'true',
      exp: payload.exp ?? 0,
    };
  } catch {
    return null;
  }
}

/** `permissions`/`roles` both need this: one string, an array, or undefined (absent claim). */
function normalizeClaimArray(value: unknown): readonly string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.filter((v): v is string => typeof v === 'string');
  return typeof value === 'string' ? [value] : [];
}

function base64UrlDecode(segment: string): string {
  const base64 = segment.replaceAll('-', '+').replaceAll('_', '/');
  const padded = base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=');
  const binary = atob(padded);
  // Decode as UTF-8 (the name/display-name claim is Arabic) rather than treating each byte as
  // one Latin-1 char.
  const bytes = Uint8Array.from(binary, (char) => char.charCodeAt(0));
  return new TextDecoder('utf-8').decode(bytes);
}
