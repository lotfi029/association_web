/**
 * The shape of every API failure — RFC7807 ProblemDetails from `ResultHttpExtensions.ToProblem`
 * (Api/BuildingBlocks.Web/Results/ResultHttpExtensions.cs), read from the API source, not
 * guessed. `title` is the stable error code (e.g. `"Leave.MaxHoursPerRequestExceeded"`) — switch
 * on this, never on `detail`'s wording. `errors` is field-keyed for FluentValidation failures,
 * with keys that are PascalCase C# property paths (`"FirstNameAr"`, `"Settings.MaxHoursPerRequest"`),
 * not camelCase wire names — the one place PascalCase leaks (G3's note).
 */
export interface ApiProblemDetails {
  readonly type?: string;
  readonly title: string;
  readonly status: number;
  readonly detail?: string;
  readonly errors?: Record<string, readonly string[]>;
  /** KXF-6/P6: the raw `Error.Args` — machine data (ids, numbers). A screen may read a value it knows; never render it raw. */
  readonly args?: readonly string[];
}

export function isApiProblemDetails(value: unknown): value is ApiProblemDetails {
  return (
    typeof value === 'object' &&
    value !== null &&
    typeof (value as { title?: unknown }).title === 'string' &&
    typeof (value as { status?: unknown }).status === 'number'
  );
}

/**
 * W0 (web chain): true when `error` is (or wraps, as an `HttpErrorResponse.error`) a ProblemDetails whose `title`
 * — the stable `Error.Code` — equals `code`. For the few screens that offer a way out of a specific failure
 * (plan rule 4); everything else just shows `detail` through `ErrorDisplayService`.
 */
export function hasCode(error: unknown, code: string): boolean {
  const body = typeof error === 'object' && error !== null && 'error' in error ? (error as { error: unknown }).error : error;
  return isApiProblemDetails(body) && body.title === code;
}

/** W0: the ProblemDetails `title` (error code) of `error`, or null. */
export function errorCode(error: unknown): string | null {
  const body = typeof error === 'object' && error !== null && 'error' in error ? (error as { error: unknown }).error : error;
  return isApiProblemDetails(body) ? body.title : null;
}
